import cron, { type ScheduledTask } from 'node-cron';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';
import { withTransaction } from '../config/db.js';
import { Enrollment } from '../modules/enrollments/models/enrollment.model.js';
import { releaseExpiredEnrollmentHolds } from '../modules/enrollments/services/exclusivity.helper.js';
import { appendLedgerEntry, getEnrollmentBalance } from '../modules/ledger/services/ledger.service.js';
import { type NotificationType } from '../modules/notifications/models/notification.model.js';
import { notifyUser } from '../modules/notifications/services/notification.service.js';
import { createQualityAlertIdempotent } from '../modules/quality/services/quality.service.js';
import { SessionReport } from '../modules/reports/models/sessionReport.model.js';
import { sendStudentProgressDigest } from '../modules/reports/services/report.service.js';
import { Session } from '../modules/sessions/models/session.model.js';
import { AuditLog } from '../modules/settings/models/auditLog.model.js';
import { getBookingPolicies } from '../modules/settings/services/policy.service.js';
import { getSmsProvider } from '../modules/sms/sms.provider.js';
import { StudentProfile } from '../modules/students/models/studentProfile.model.js';
import { User } from '../modules/users/models/user.model.js';
import { emitToUser } from '../realtime/bus.js';
import { endSession } from '../modules/sessions/services/classroom.service.js';
import { expireLessonRequests } from '../modules/mentorship/services/mentorship.service.js';

dayjs.extend(utc);
dayjs.extend(timezone);

/** Close attended lessons at their scheduled end; the booking debit is already in the ledger. */
export async function runEndedSessionsJob(now = new Date()) {
  const overdue = await Session.find({ status: { $in: ['scheduled', 'in_progress'] },
    isActive: true, endAt: { $lte: now } }).lean();
  let processed = 0;
  for (const session of overdue) {
    // The no-show job owns absent participants and the associated refund policy.
    if (!session.teacherJoinedAt || !session.studentJoinedAt) continue;
    try {
      await endSession(String(session._id), { id: String(session.teacherId), role: 'teacher' });
      processed++;
    } catch (error) {
      if ((error as { code?: string }).code !== 'INVALID_STATE') throw error;
    }
  }
  return { processed };
}

function reminderTypeForOffset(offsetMinutes: number): NotificationType {
  if (offsetMinutes >= 720) return 'session_reminder_24h';
  if (offsetMinutes >= 60) return 'session_reminder_2h';
  return 'session_reminder_10m';
}

function reminderLabel(offsetMinutes: number): string {
  if (offsetMinutes >= 60) {
    const hrs = Math.round(offsetMinutes / 60);
    return `${hrs} giờ`;
  }
  return `${offsetMinutes} phút`;
}

/**
 * Sends idempotent session reminders (default 24h, 2h, 10m from Settings).
 * Guaranteed no duplicate alerts/emails via Notification.dedupeKey unique index.
 */
export async function runSessionRemindersJob(now = new Date()): Promise<{
  checked: number;
  createdCount: number;
}> {
  const policies = await getBookingPolicies();
  let checked = 0;
  let createdCount = 0;

  for (const offsetMin of policies.reminderOffsetsMinutes) {
    const windowLowMin =
      offsetMin <= 15 ? 0 : Math.max(0, offsetMin - Math.max(15, Math.round(offsetMin * 0.25)));
    const fromAt = new Date(now.getTime() + windowLowMin * 60_000);
    const toAt = new Date(now.getTime() + offsetMin * 60_000);

    const upcoming = await Session.find({
      status: 'scheduled',
      isActive: true,
      startAt: { $gt: fromAt, $lte: toAt },
    })
      .select('studentId teacherId startAt title')
      .lean();

    checked += upcoming.length;
    const type = reminderTypeForOffset(offsetMin);
    const label = reminderLabel(offsetMin);

    for (const ses of upcoming) {
      const studentIdStr = String(ses.studentId);
      const teacherIdStr = String(ses.teacherId);
      const [users, studentProfile] = await Promise.all([
        User.find({ _id: { $in: [ses.studentId, ses.teacherId] } })
          .select('timezone phone fullName')
          .lean(),
        StudentProfile.findOne({ userId: ses.studentId }).select('isMinor guardian').lean(),
      ]);
      const userMap = new Map(users.map((u) => [String(u._id), u]));

      for (const userId of [studentIdStr, teacherIdStr]) {
        const isStudent = userId === studentIdStr;
        const recipient = userMap.get(userId);
        const tz = recipient?.timezone || 'Asia/Ho_Chi_Minh';
        const localLabel = dayjs(ses.startAt).tz(tz).format('HH:mm DD/MM/YYYY');
        const ccEmails =
          isStudent && studentProfile?.guardian?.email
            ? [studentProfile.guardian.email]
            : undefined;

        const res = await notifyUser({
          userId,
          type,
          title: `Nhắc lịch học 1-1 trước ${label}`,
          body: `Buổi học "${ses.title}" sẽ bắt đầu lúc ${localLabel} (giờ địa phương). Vui lòng chuẩn bị vào lớp đúng giờ.`,
          ccEmails,
          dedupeKey: `reminder:${String(ses._id)}:${offsetMin}:${userId}`,
          referenceType: 'Session',
          referenceId: String(ses._id),
          sendEmail: true,
        });
        if (res.created) {
          createdCount += 1;
          if (offsetMin <= 120) {
            const phones = new Set<string>();
            if (recipient?.phone) phones.add(recipient.phone);
            if (isStudent && studentProfile?.isMinor && studentProfile.guardian?.phone) {
              phones.add(studentProfile.guardian.phone);
            }
            for (const phone of phones) {
              await getSmsProvider()
                .sendSms({
                  to: phone,
                  body: `[WebEnglish 1-1] Nhắc lịch trước ${label}: "${ses.title}" lúc ${localLabel}.`,
                })
                .catch(() => undefined);
            }
          }
          if (offsetMin <= policies.roomOpenBeforeMinutes) {
            emitToUser(userId, 'classroom:room-opened', {
              sessionId: String(ses._id),
              title: ses.title,
              startAt: ses.startAt,
            });
          }
        }
      }
    }
  }

  return { checked, createdCount };
}

/**
 * Automatically transitions overdue scheduled sessions past policies.noShowMinutes:
 * - If teacher joined & student absent -> no_show_student (booked debit remains forfeited)
 * - If teacher absent -> no_show_teacher (+1 makeup_credit refunded if paid enrollment + alert admin)
 */
export async function runNoShowSweeperJob(now = new Date()): Promise<{
  processed: number;
}> {
  const policies = await getBookingPolicies();
  const cutoff = new Date(now.getTime() - policies.noShowMinutes * 60_000);

  const overdueSessions = await Session.find({
    status: 'scheduled',
    isActive: true,
    startAt: { $lte: cutoff },
  })
    .select('_id')
    .lean();

  let processed = 0;

  for (const stub of overdueSessions) {
    const outcome = await withTransaction(async (dbSession) => {
      const doc = await Session.findById(stub._id).session(dbSession);
      if (!doc || doc.status !== 'scheduled' || !doc.isActive) {
        return null;
      }

      if (doc.teacherJoinedAt && doc.studentJoinedAt) {
        doc.status = 'in_progress';
        doc.startedAt = doc.startedAt ?? now;
        await doc.save({ session: dbSession ?? undefined });
        return { kind: 'in_progress' as const, doc };
      }

      if (doc.teacherJoinedAt && !doc.studentJoinedAt) {
        doc.status = 'no_show_student';
        doc.isActive = false;
        doc.endedAt = now;
        await doc.save({ session: dbSession ?? undefined });

        await AuditLog.create(
          [
            {
              action: 'session.no_show_student',
              entity: 'Session',
              entityId: String(doc._id),
              after: { cutoff, studentId: String(doc.studentId) },
            },
          ],
          dbSession ? { session: dbSession } : undefined,
        );
        return { kind: 'no_show_student' as const, doc };
      }

      // Teacher absent past no-show threshold -> protect student with makeup credit
      doc.status = 'no_show_teacher';
      doc.isActive = false;
      doc.endedAt = now;
      await doc.save({ session: dbSession ?? undefined });

      if (!doc.isTrial && doc.enrollmentId) {
        await appendLedgerEntry(
          {
            studentId: doc.studentId,
            enrollmentId: doc.enrollmentId,
            type: 'makeup_credit',
            delta: 1,
            reason: `Hoàn +1 buổi học bù do giáo viên vắng quá ${policies.noShowMinutes} phút`,
            referenceType: 'Session',
            referenceId: String(doc._id),
          },
          dbSession,
        );
      }

      await AuditLog.create(
        [
          {
            action: 'session.no_show_teacher',
            entity: 'Session',
            entityId: String(doc._id),
            after: { cutoff, teacherId: String(doc.teacherId) },
          },
        ],
        dbSession ? { session: dbSession } : undefined,
      );

      return { kind: 'no_show_teacher' as const, doc };
    });

    if (!outcome) continue;
    processed += 1;

    if (outcome.kind === 'no_show_student') {
      await notifyUser({
        userId: String(outcome.doc.studentId),
        type: 'session_no_show',
        title: 'Ghi nhận vắng mặt buổi học (no_show_student)',
        body: `Bạn đã không tham gia buổi học quá ${policies.noShowMinutes} phút theo quy định.`,
        dedupeKey: `noshow:${String(outcome.doc._id)}:student`,
        referenceType: 'Session',
        referenceId: String(outcome.doc._id),
        sendEmail: true,
      });
    } else if (outcome.kind === 'no_show_teacher') {
      const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').lean();
      await Promise.allSettled([
        notifyUser({
          userId: String(outcome.doc.studentId),
          type: 'session_no_show',
          title: 'Đã hoàn +1 buổi học bù (giáo viên vắng)',
          body: 'Giáo viên không vào lớp đúng giờ. Hệ thống đã tự động cộng +1 buổi học bù vào sổ cái của bạn.',
          dedupeKey: `noshow:${String(outcome.doc._id)}:student`,
          referenceType: 'Session',
          referenceId: String(outcome.doc._id),
          sendEmail: true,
        }),
        notifyUser({
          userId: String(outcome.doc.teacherId),
          type: 'session_no_show',
          title: 'Cảnh báo vắng mặt lớp dạy 1-1',
          body: `Hệ thống ghi nhận bạn vắng mặt buổi học ${String(outcome.doc._id)} quá ${policies.noShowMinutes} phút.`,
          dedupeKey: `noshow:${String(outcome.doc._id)}:teacher`,
          referenceType: 'Session',
          referenceId: String(outcome.doc._id),
          sendEmail: true,
        }),
        ...admins.map((adm) =>
          notifyUser({
            userId: String(adm._id),
            type: 'session_no_show',
            title: 'Báo động: Giáo viên no-show lớp 1-1',
            body: `Buổi học ${String(outcome.doc._id)} bị đánh dấu no_show_teacher và đã hoàn buổi cho học viên.`,
            dedupeKey: `noshow:${String(outcome.doc._id)}:admin:${String(adm._id)}`,
            referenceType: 'Session',
            referenceId: String(outcome.doc._id),
          }),
        ),
        createQualityAlertIdempotent({
          type: 'no_show_teacher',
          severity: 'high',
          title: 'Giáo viên vắng lớp (No-show)',
          detail: `Buổi học ${String(outcome.doc._id)} quá ${policies.noShowMinutes} phút mà giáo viên chưa vào phòng.`,
          teacherId: String(outcome.doc.teacherId),
          studentId: String(outcome.doc.studentId),
          sessionId: String(outcome.doc._id),
          dedupeKey: `alert:no_show_teacher:${String(outcome.doc._id)}`,
        }),
      ]);
    }
  }

  return { processed };
}

/**
 * Flags completed sessions missing teacher report past policies.reportDueHours (idempotent).
 */
export async function runOverdueReportsSweeperJob(now = new Date()): Promise<{
  flaggedCount: number;
}> {
  const policies = await getBookingPolicies();
  const cutoff = new Date(now.getTime() - policies.reportDueHours * 3_600_000);

  const overdueSessions = await Session.find({
    status: 'completed',
    $or: [
      { endedAt: { $lte: cutoff } },
      { endedAt: { $exists: false }, endAt: { $lte: cutoff } },
    ],
  })
    .select('_id teacherId studentId title')
    .lean();

  if (overdueSessions.length === 0) return { flaggedCount: 0 };

  const sessionIds = overdueSessions.map((s) => s._id);
  const submitted = await SessionReport.find({ sessionId: { $in: sessionIds } })
    .select('sessionId')
    .lean();
  const submittedSet = new Set(submitted.map((r) => String(r.sessionId)));

  let flaggedCount = 0;
  for (const s of overdueSessions) {
    const sid = String(s._id);
    if (submittedSet.has(sid)) continue;
    const res = await createQualityAlertIdempotent({
      type: 'report_overdue',
      severity: 'medium',
      title: `Quá hạn báo cáo ${policies.reportDueHours}h`,
      detail: `Buổi học "${s.title}" (${sid}) đã hoàn tất quá ${policies.reportDueHours} giờ nhưng chưa nộp báo cáo.`,
      teacherId: String(s.teacherId),
      studentId: String(s.studentId),
      sessionId: sid,
      dedupeKey: `alert:report_overdue:${sid}`,
    });
    if (res.created) flaggedCount += 1;
  }

  return { flaggedCount };
}

/**
 * Expires overdue active enrollments (appending idempotent 'expire' ledger entry to zero balance)
 * and automatically unfreezes paused enrollments whose freezeUntil timestamp has elapsed.
 */
export async function runExpiredEnrollmentsJob(now = new Date()): Promise<{
  expiredCount: number;
  unfrozenCount: number;
  releasedHoldCount: number;
}> {
  const releasedHoldCount = await releaseExpiredEnrollmentHolds(now);

  const unfreezeResult = await Enrollment.updateMany(
    {
      status: 'paused',
      freezeUntil: { $lte: now },
    },
    {
      $set: { status: 'active' },
      $unset: { freezeUntil: '' },
    },
  );

  const expiredEnrollments = await Enrollment.find({
    status: 'active',
    expiresAt: { $lte: now },
  })
    .select('_id')
    .lean();

  let expiredCount = 0;

  for (const stub of expiredEnrollments) {
    const didExpire = await withTransaction(async (dbSession) => {
      const enr = await Enrollment.findById(stub._id).session(dbSession);
      if (!enr || enr.status !== 'active' || !enr.expiresAt || enr.expiresAt > now) {
        return false;
      }
      const remaining = await getEnrollmentBalance(String(enr._id), dbSession);
      if (remaining > 0) {
        await appendLedgerEntry(
          {
            studentId: enr.studentId,
            enrollmentId: enr._id,
            type: 'expire',
            delta: -remaining,
            reason: `Hết hạn gói học vào ${now.toISOString().slice(0, 10)} (đưa số dư về 0)`,
            referenceType: 'Enrollment',
            referenceId: String(enr._id),
          },
          dbSession,
        );
      }
      enr.status = 'completed';
      await enr.save({ session: dbSession ?? undefined });
      await AuditLog.create(
        [
          {
            action: 'enrollment.expired',
            entity: 'Enrollment',
            entityId: String(enr._id),
            after: { expiredRemainingSessions: remaining },
          },
        ],
        dbSession ? { session: dbSession } : undefined,
      );
      return true;
    });
    if (didExpire) expiredCount += 1;
  }

  return {
    expiredCount,
    unfrozenCount: unfreezeResult.modifiedCount ?? 0,
    releasedHoldCount,
  };
}

/**
 * Automatically reminds students (and guardians) when an active enrollment has <= 2 sessions left
 * or expires within 7 days so their learning path is never interrupted.
 */
export async function runRenewalRemindersJob(now = new Date()): Promise<{
  checked: number;
  remindedCount: number;
}> {
  const activeEnrollments = await Enrollment.find({ status: 'active' })
    .select('_id studentId purchasedSessions expiresAt')
    .lean();

  const weekKey = dayjs(now).format('YYYY-MM-DD');
  const sevenDaysMs = 7 * 86_400_000;
  let remindedCount = 0;

  for (const enr of activeEnrollments) {
    const [remaining, upcomingCount, profile] = await Promise.all([
      getEnrollmentBalance(String(enr._id)),
      Session.countDocuments({
        enrollmentId: enr._id,
        status: { $in: ['scheduled', 'in_progress'] },
        isActive: true,
      }),
      StudentProfile.findOne({ userId: enr.studentId }).select('guardian').lean(),
    ]);

    const totalLeft = remaining + upcomingCount;
    const ccEmails = profile?.guardian?.email ? [profile.guardian.email] : undefined;

    if (totalLeft > 0 && totalLeft <= 2) {
      const res = await notifyUser({
        userId: String(enr.studentId),
        type: 'system',
        title: `Gói học sắp hết buổi (còn ${totalLeft} buổi)`,
        body: `Gói học 1-1 của bạn hiện còn ${totalLeft} buổi học. Hãy gia hạn sớm để giữ lịch học ổn định với giáo viên.`,
        ccEmails,
        dedupeKey: `renewal:low-sessions:${String(enr._id)}:${totalLeft}`,
        referenceType: 'Enrollment',
        referenceId: String(enr._id),
        sendEmail: true,
      });
      if (res.created) remindedCount += 1;
    }

    if (enr.expiresAt && enr.expiresAt > now && enr.expiresAt.getTime() - now.getTime() <= sevenDaysMs) {
      const daysLeft = Math.max(1, Math.ceil((enr.expiresAt.getTime() - now.getTime()) / 86_400_000));
      const res = await notifyUser({
        userId: String(enr.studentId),
        type: 'system',
        title: `Gói học sắp hết hạn trong ${daysLeft} ngày`,
        body: `Gói học 1-1 của bạn sẽ hết hạn vào ${dayjs(enr.expiresAt).tz('Asia/Ho_Chi_Minh').format('DD/MM/YYYY')}. Vui lòng sắp xếp hoàn thành các buổi còn lại hoặc gia hạn thêm.`,
        ccEmails,
        dedupeKey: `renewal:expiring:${String(enr._id)}:${weekKey.slice(0, 7)}`,
        referenceType: 'Enrollment',
        referenceId: String(enr._id),
        sendEmail: true,
      });
      if (res.created) remindedCount += 1;
    }
  }

  return { checked: activeEnrollments.length, remindedCount };
}

/**
 * Sends idempotent weekly progress digests for students who completed >= 1 session in the last 7 days.
 */
export async function runWeeklyProgressDigestJob(now = new Date()): Promise<{
  sentCount: number;
}> {
  const sevenDaysAgo = new Date(now.getTime() - 7 * 86_400_000);
  const recentStudentIds = await Session.distinct('studentId', {
    status: 'completed',
    endedAt: { $gte: sevenDaysAgo },
  });

  const weekBucket = dayjs(now).startOf('week').format('YYYY-MM-DD');
  let sentCount = 0;

  for (const sid of recentStudentIds) {
    const studentId = String(sid);
    try {
      const res = await sendStudentProgressDigest(
        studentId,
        7,
        { id: studentId, role: 'admin' },
        `weekly-digest:${studentId}:${weekBucket}`,
      );
      if (res.sent) sentCount += 1;
    } catch {
      // Skip individual failures without halting batch
    }
  }

  return { sentCount };
}

export function startBackgroundJobs(): ScheduledTask {
  cron.schedule('0 */6 * * *', async () => {
    try {
      await runRenewalRemindersJob();
    } catch (err) {
      console.error('Renewal reminder job failed:', err);
    }
  });

  cron.schedule('0 20 * * 0', async () => {
    try {
      await runWeeklyProgressDigestJob();
    } catch (err) {
      console.error('Weekly progress digest job failed:', err);
    }
  });

  return cron.schedule('* * * * *', async () => {
    try {
      await runSessionRemindersJob();
      await runNoShowSweeperJob();
      await runEndedSessionsJob();
      await expireLessonRequests();
      await runOverdueReportsSweeperJob();
      await runExpiredEnrollmentsJob();
    } catch (err) {
      console.error('Background session job failed:', err);
    }
  });
}
