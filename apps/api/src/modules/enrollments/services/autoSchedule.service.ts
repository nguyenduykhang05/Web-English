import { randomUUID } from 'node:crypto';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';
import mongoose, { type ClientSession } from 'mongoose';
import type { AutoScheduleEnrollmentInput, PreferredPeriod, UserRole } from '@webenglish/shared';
import { withTransaction } from '../../../config/db.js';
import { AppError } from '../../../middleware/errorHandler.js';
import { emitToAll, emitToUser } from '../../../realtime/bus.js';
import { Course } from '../../courses/models/course.model.js';
import { appendLedgerEntry, getEnrollmentBalance } from '../../ledger/services/ledger.service.js';
import { LearningPath } from '../../learningPaths/models/learningPath.model.js';
import { notifyUser } from '../../notifications/services/notification.service.js';
import { getMeetingProvider } from '../../sessions/meeting.provider.js';
import { Session } from '../../sessions/models/session.model.js';
import {
  getTeacherAvailabilityWindowsInUtc,
  intervalsOverlapWithBuffer,
} from '../../sessions/services/slot.service.js';
import { AuditLog } from '../../settings/models/auditLog.model.js';
import { getBookingPolicies } from '../../settings/services/policy.service.js';
import { StudentProfile } from '../../students/models/studentProfile.model.js';
import { TeacherProfile } from '../../teachers/models/teacherProfile.model.js';
import { User } from '../../users/models/user.model.js';
import { Enrollment, type IEnrollment } from '../models/enrollment.model.js';

dayjs.extend(utc);
dayjs.extend(timezone);

function matchesPeriod(localHour: number, period: PreferredPeriod): boolean {
  if (period === 'any') return true;
  if (period === 'morning') return localHour < 12;
  if (period === 'afternoon') return localHour >= 12 && localHour < 18;
  return localHour >= 18;
}

function getIsoWeekKey(dateKey: string): string {
  const anchor = new Date(`${dateKey}T12:00:00Z`);
  const offsetFromMonday = (anchor.getUTCDay() + 6) % 7;
  const monday = new Date(anchor.getTime() - offsetFromMonday * 86_400_000);
  return monday.toISOString().slice(0, 10);
}

export interface AutoScheduleResult {
  enrollmentId: string;
  scheduledCount: number;
  remainingSessions: number;
  sessions: {
    id: string;
    title: string;
    startAt: Date;
    endAt: Date;
    durationMinutes: number;
  }[];
}

/**
 * Automatically schedules remaining sessions of an active enrollment across open non-conflicting
 * teacher slots within the package's validity period, respecting buffer intervals, max 1 class/day,
 * weekly rhythm, preferred period, and single-source-of-truth SessionLedger debits.
 */
export async function autoScheduleEnrollmentInSession(params: {
  enrollment: IEnrollment;
  sessionsPerWeek?: number;
  preferredPeriod?: PreferredPeriod;
  startFrom?: Date;
  actorId?: string;
  ip?: string;
  dbSession: ClientSession | null;
}): Promise<AutoScheduleResult> {
  const { enrollment, dbSession } = params;
  const txOpts = dbSession ? { session: dbSession } : undefined;
  const enrollmentId = String(enrollment._id);
  const studentId = String(enrollment.studentId);

  if (!enrollment.teacherId) {
    return {
      enrollmentId,
      scheduledCount: 0,
      remainingSessions: await getEnrollmentBalance(enrollmentId, dbSession),
      sessions: [],
    };
  }
  const teacherId = String(enrollment.teacherId);

  // Serialize concurrent bookings against teacher, student, and enrollment
  await Promise.all([
    TeacherProfile.findOneAndUpdate({ userId: teacherId }, { $inc: { bookingLockSeq: 1 } }, txOpts),
    StudentProfile.findOneAndUpdate(
      { userId: studentId },
      { $inc: { bookingLockSeq: 1 }, $setOnInsert: { userId: studentId } },
      { ...txOpts, upsert: true },
    ),
    Enrollment.findOneAndUpdate({ _id: enrollment._id }, { $inc: { bookingLockSeq: 1 } }, txOpts),
  ]);

  const remainingBefore = await getEnrollmentBalance(enrollmentId, dbSession);
  if (remainingBefore <= 0) {
    return {
      enrollmentId,
      scheduledCount: 0,
      remainingSessions: 0,
      sessions: [],
    };
  }

  const [teacherProfile, teacherUser, studentUser, studentProfile, activePath, course, policies] =
    await Promise.all([
      TeacherProfile.findOne({ userId: teacherId }).session(dbSession).lean(),
      User.findById(teacherId).select('fullName timezone').session(dbSession).lean(),
      User.findById(studentId).select('fullName timezone').session(dbSession).lean(),
      StudentProfile.findOne({ userId: studentId }).session(dbSession).lean(),
      LearningPath.findOne({ studentId }).sort({ createdAt: -1 }).session(dbSession).lean(),
      Course.findById(enrollment.courseId).select('title').session(dbSession).lean(),
      getBookingPolicies(),
    ]);

  if (!teacherProfile || !teacherUser || !studentUser) {
    return {
      enrollmentId,
      scheduledCount: 0,
      remainingSessions: remainingBefore,
      sessions: [],
    };
  }

  const now = new Date();
  const minNoticeAt = new Date(now.getTime() + policies.minBookingNoticeHours * 3_600_000);
  const rangeStart =
    params.startFrom && params.startFrom > minNoticeAt ? params.startFrom : minNoticeAt;

  const fallbackExpiry = new Date(now.getTime() + Math.max(30, enrollment.validityDays) * 86_400_000);
  const rawEnd = enrollment.expiresAt && enrollment.expiresAt > rangeStart ? enrollment.expiresAt : fallbackExpiry;
  const maxHorizon = new Date(now.getTime() + 180 * 86_400_000);
  const rangeEnd = rawEnd < maxHorizon ? rawEnd : maxHorizon;

  if (rangeEnd <= rangeStart) {
    return {
      enrollmentId,
      scheduledCount: 0,
      remainingSessions: remainingBefore,
      sessions: [],
    };
  }

  const durationMinutes = enrollment.durationMinutes || 45;
  const durationMs = durationMinutes * 60_000;
  const stepMs = policies.slotStepMinutes * 60_000;
  const bufferMs = policies.bufferMinutes * 60_000;
  const studentTz = studentUser.timezone || 'Asia/Ho_Chi_Minh';
  const sessionsPerWeek = Math.max(
    1,
    Math.min(7, params.sessionsPerWeek ?? enrollment.autoScheduleSessionsPerWeek ?? 2),
  );
  const preferredPeriod: PreferredPeriod =
    params.preferredPeriod ?? enrollment.autoSchedulePreferredPeriod ?? 'any';

  const existingActiveSessions = await Session.find({
    isActive: true,
    $or: [{ teacherId }, { studentId }],
    startAt: { $lt: new Date(rangeEnd.getTime() + bufferMs) },
    endAt: { $gt: new Date(rangeStart.getTime() - bufferMs) },
  })
    .select('teacherId studentId startAt endAt')
    .session(dbSession)
    .lean();

  const studentBusyDays = new Set<string>();
  const studentWeekCounts = new Map<string, number>();
  for (const s of existingActiveSessions) {
    if (String(s.studentId) === studentId) {
      const dateKey = dayjs(s.startAt).tz(studentTz).format('YYYY-MM-DD');
      studentBusyDays.add(dateKey);
      const wk = getIsoWeekKey(dateKey);
      studentWeekCounts.set(wk, (studentWeekCounts.get(wk) ?? 0) + 1);
    }
  }

  const windows = getTeacherAvailabilityWindowsInUtc(teacherProfile, rangeStart, rangeEnd);
  const candidatesByDay = new Map<
    string,
    { startAt: Date; endAt: Date; localHour: number; localMinute: number; hhmm: string }[]
  >();
  const seenStarts = new Set<number>();

  for (const win of windows) {
    const alignedMs = Math.ceil(win.start.getTime() / stepMs) * stepMs;
    for (let t = alignedMs; t + durationMs <= win.end.getTime(); t += stepMs) {
      if (t < rangeStart.getTime() || t + durationMs > rangeEnd.getTime() || seenStarts.has(t)) {
        continue;
      }
      seenStarts.add(t);

      const slotStart = new Date(t);
      const slotEnd = new Date(t + durationMs);
      const conflicts = existingActiveSessions.some((busy) =>
        intervalsOverlapWithBuffer(slotStart, slotEnd, busy.startAt, busy.endAt, policies.bufferMinutes),
      );
      if (conflicts) continue;

      const local = dayjs(slotStart).tz(studentTz);
      const dateKey = local.format('YYYY-MM-DD');
      if (studentBusyDays.has(dateKey)) continue;

      const arr = candidatesByDay.get(dateKey) ?? [];
      arr.push({
        startAt: slotStart,
        endAt: slotEnd,
        localHour: local.hour(),
        localMinute: local.minute(),
        hhmm: local.format('HH:mm'),
      });
      candidatesByDay.set(dateKey, arr);
    }
  }

  const sortedDays = Array.from(candidatesByDay.keys()).sort();
  const picked: { startAt: Date; endAt: Date; dateKey: string; hhmm: string }[] = [];
  const chosenDays = new Set<string>();
  const weekCounts = new Map<string, number>(studentWeekCounts);
  let preferredHhmm: string | null = null;

  const pickForDay = (dateKey: string) => {
    const dayOptions = candidatesByDay.get(dateKey) ?? [];
    if (!dayOptions.length) return null;

    // 1. Keep familiar recurring time when available & matches period
    if (preferredHhmm) {
      const exactFamiliar = dayOptions.find(
        (opt) => opt.hhmm === preferredHhmm && matchesPeriod(opt.localHour, preferredPeriod),
      );
      if (exactFamiliar) return exactFamiliar;
    }

    // 2. Otherwise prefer matching period (for 'any', gently prefer kid-friendly evening/afternoon slots over very early morning)
    const periodMatches = dayOptions.filter((opt) => matchesPeriod(opt.localHour, preferredPeriod));
    const pool = periodMatches.length > 0 ? periodMatches : dayOptions;

    if (preferredPeriod === 'any') {
      const eveningOrAfternoon = pool.find((opt) => opt.localHour >= 15 && opt.localHour <= 20);
      if (eveningOrAfternoon) return eveningOrAfternoon;
    }
    return pool[0];
  };

  // Pass 1: Respect sessionsPerWeek cap for comfortable weekly pacing
  for (const dateKey of sortedDays) {
    if (picked.length >= remainingBefore) break;
    const wk = getIsoWeekKey(dateKey);
    if ((weekCounts.get(wk) ?? 0) >= sessionsPerWeek) continue;

    const chosen = pickForDay(dateKey);
    if (!chosen) continue;

    if (!preferredHhmm) preferredHhmm = chosen.hhmm;
    picked.push({ startAt: chosen.startAt, endAt: chosen.endAt, dateKey, hhmm: chosen.hhmm });
    chosenDays.add(dateKey);
    weekCounts.set(wk, (weekCounts.get(wk) ?? 0) + 1);
  }

  // Pass 2: If package validity is tight and still has remaining sessions, use extra open days (still max 1 class/day)
  if (picked.length < remainingBefore) {
    for (const dateKey of sortedDays) {
      if (picked.length >= remainingBefore) break;
      if (chosenDays.has(dateKey)) continue;
      const chosen = pickForDay(dateKey);
      if (!chosen) continue;

      picked.push({ startAt: chosen.startAt, endAt: chosen.endAt, dateKey, hhmm: chosen.hhmm });
      chosenDays.add(dateKey);
    }
  }

  picked.sort((a, b) => a.startAt.getTime() - b.startAt.getTime());

  if (picked.length === 0) {
    return {
      enrollmentId,
      scheduledCount: 0,
      remainingSessions: remainingBefore,
      sessions: [],
    };
  }

  const learningGoals: { code: string; label: string }[] = [];
  if (studentProfile?.goal?.goalType) {
    learningGoals.push({
      code: 'learning_goal',
      label: `${studentProfile.goal.goalType.toUpperCase()}${studentProfile.goal.targetScore ? ` · ${studentProfile.goal.targetScore}` : ''}`,
    });
  }
  const currentStage = activePath?.milestones.find(
    (m) => m.status !== 'completed' && m.status !== 'rejected',
  );
  if (currentStage && (currentStage.status === 'in_progress' || currentStage.status === 'pending')) {
    learningGoals.push({ code: `stage:${currentStage.id}`, label: currentStage.title });
  }
  if (!learningGoals.length) {
    learningGoals.push({
      code: 'general',
      label: course?.title ?? 'Lớp tiếng Anh 1 kèm 1 theo lộ trình cá nhân',
    });
  }

  const alreadyScheduledCount = Math.max(0, enrollment.purchasedSessions - remainingBefore);
  const seriesId = `course-${randomUUID().slice(0, 8)}`;
  const provider = getMeetingProvider('jitsi');
  const createdSessions: AutoScheduleResult['sessions'] = [];

  for (let i = 0; i < picked.length; i += 1) {
    const slot = picked[i];
    const lessonNumber = alreadyScheduledCount + i + 1;
    const newId = new mongoose.Types.ObjectId();
    const title = `Buổi ${lessonNumber}/${enrollment.purchasedSessions}: ${course?.title ?? teacherUser.fullName}`;
    const room = await provider.createRoom({ sessionId: String(newId), title });

    const [createdDoc] = await Session.create(
      [
        {
          _id: newId,
          studentId: enrollment.studentId,
          teacherId: enrollment.teacherId,
          enrollmentId: enrollment._id,
          courseId: enrollment.courseId,
          isTrial: false,
          title,
          startAt: slot.startAt,
          endAt: slot.endAt,
          durationMinutes,
          status: 'scheduled',
          isActive: true,
          rescheduleCount: 0,
          seriesId,
          meetingProvider: room.provider,
          roomCode: room.roomCode,
          joinUrl: room.joinUrl,
          learningGoals,
        },
      ],
      txOpts,
    );

    await appendLedgerEntry(
      {
        studentId: enrollment.studentId,
        enrollmentId: enrollment._id,
        type: 'booking_debit',
        delta: -1,
        reason: `Tự động xếp lịch buổi ${lessonNumber}/${enrollment.purchasedSessions} (${slot.dateKey} ${slot.hhmm})`,
        referenceType: 'Session',
        referenceId: String(createdDoc._id),
        actorId: params.actorId ?? studentId,
      },
      dbSession,
    );

    createdSessions.push({
      id: String(createdDoc._id),
      title: createdDoc.title,
      startAt: createdDoc.startAt,
      endAt: createdDoc.endAt,
      durationMinutes: createdDoc.durationMinutes,
    });
  }

  await AuditLog.create(
    [
      {
        actorId: params.actorId ?? studentId,
        action: 'enrollment.auto_scheduled',
        entity: 'Enrollment',
        entityId: enrollmentId,
        after: {
          scheduledCount: createdSessions.length,
          sessionsPerWeek,
          preferredPeriod,
          seriesId,
        },
        ip: params.ip,
      },
    ],
    txOpts,
  );

  const remainingAfter = await getEnrollmentBalance(enrollmentId, dbSession);
  return {
    enrollmentId,
    scheduledCount: createdSessions.length,
    remainingSessions: remainingAfter,
    sessions: createdSessions,
  };
}

export async function autoScheduleEnrollment(
  enrollmentId: string,
  input: AutoScheduleEnrollmentInput,
  actor: { id: string; role: UserRole; ip?: string },
): Promise<AutoScheduleResult> {
  const preCheck = await Enrollment.findById(enrollmentId).lean();
  if (!preCheck) {
    throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy gói học');
  }
  if (actor.role === 'student' && String(preCheck.studentId) !== actor.id) {
    throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền xếp lịch cho gói học này');
  }
  if (preCheck.status !== 'active') {
    throw new AppError(409, 'INVALID_STATE', 'Chỉ có thể tự xếp lịch cho gói học đang hoạt động');
  }
  if (preCheck.mentorshipStatus === 'pending') {
    throw new AppError(
      409,
      'TEACHER_APPROVAL_REQUIRED',
      'Hãy chờ thầy/cô xác nhận buổi đầu tiên trước khi xếp lịch tự động',
    );
  }
  if (!preCheck.teacherId) {
    throw new AppError(400, 'TEACHER_REQUIRED', 'Gói học chưa gắn giảng viên phụ trách');
  }

  const outcome = await withTransaction(async (dbSession) => {
    const enrollment = await Enrollment.findById(enrollmentId).session(dbSession);
    if (!enrollment || enrollment.status !== 'active') {
      throw new AppError(409, 'INVALID_STATE', 'Gói học không còn ở trạng thái hoạt động');
    }
    enrollment.autoSchedule = true;
    enrollment.autoScheduleSessionsPerWeek = input.sessionsPerWeek;
    enrollment.autoSchedulePreferredPeriod = input.preferredPeriod;
    await enrollment.save({ session: dbSession ?? undefined });

    return autoScheduleEnrollmentInSession({
      enrollment,
      sessionsPerWeek: input.sessionsPerWeek,
      preferredPeriod: input.preferredPeriod,
      startFrom: input.startFrom ? new Date(input.startFrom) : undefined,
      actorId: actor.id,
      ip: actor.ip,
      dbSession,
    });
  });

  if (outcome.scheduledCount > 0) {
    emitToAll('booking:availability-changed', {
      teacherId: String(preCheck.teacherId),
      studentId: String(preCheck.studentId),
    });
    emitToUser(String(preCheck.studentId), 'classroom:session:updated', {
      enrollmentId,
      scheduledCount: outcome.scheduledCount,
    });
    await notifyUser({
      userId: String(preCheck.studentId),
      type: 'booking_confirmed',
      title: `Đã tự động xếp ${outcome.scheduledCount} buổi học 1-1`,
      body: `Thời khóa biểu của bạn đã được xếp tự động ${outcome.scheduledCount} buổi. Bạn có thể đổi giờ từng buổi trước khi lớp diễn ra.`,
      dedupeKey: `auto-schedule:${enrollmentId}:${outcome.sessions[0]?.id ?? Date.now()}`,
      referenceType: 'Enrollment',
      referenceId: enrollmentId,
      sendEmail: false,
    }).catch(() => undefined);
  }

  return outcome;
}
