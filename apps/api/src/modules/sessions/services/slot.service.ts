import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc.js';
import timezone from 'dayjs/plugin/timezone.js';
import { AppError } from '../../../middleware/errorHandler.js';
import { Enrollment } from '../../enrollments/models/enrollment.model.js';
import {
  getTeacherOccupancyMap,
  releaseExpiredEnrollmentHolds,
} from '../../enrollments/services/exclusivity.helper.js';
import { getBookingPolicies, type BookingPolicies } from '../../settings/services/policy.service.js';
import { TeacherProfile, type ITeacherException, type ITeacherProfile } from '../../teachers/models/teacherProfile.model.js';
import { User } from '../../users/models/user.model.js';
import { Session } from '../models/session.model.js';

dayjs.extend(utc);
dayjs.extend(timezone);

export interface UtcInterval {
  start: Date;
  end: Date;
}

function subtractInterval(base: UtcInterval, blocker: UtcInterval): UtcInterval[] {
  if (blocker.end <= base.start || blocker.start >= base.end) {
    return [base];
  }
  const result: UtcInterval[] = [];
  if (blocker.start > base.start) {
    result.push({ start: base.start, end: blocker.start });
  }
  if (blocker.end < base.end) {
    result.push({ start: blocker.end, end: base.end });
  }
  return result;
}

function parseTeacherDateTimeToUtc(dateStr: string, hhmm: string, tz: string): Date {
  const safeTz = tz || 'Asia/Ho_Chi_Minh';
  try {
    return dayjs.tz(`${dateStr} ${hhmm}`, 'YYYY-MM-DD HH:mm', safeTz).toDate();
  } catch {
    return dayjs.tz(`${dateStr} ${hhmm}`, 'YYYY-MM-DD HH:mm', 'Asia/Ho_Chi_Minh').toDate();
  }
}

export function getTeacherAvailabilityWindowsInUtc(
  profile: Pick<ITeacherProfile, 'timezone' | 'weeklyAvailability' | 'exceptions'>,
  rangeStartUtc: Date,
  rangeEndUtc: Date,
): UtcInterval[] {
  const tz = profile.timezone || 'Asia/Ho_Chi_Minh';
  let cursor = dayjs(rangeStartUtc).tz(tz).subtract(1, 'day').startOf('day');
  const endCursor = dayjs(rangeEndUtc).tz(tz).add(1, 'day').startOf('day');

  const windows: UtcInterval[] = [];

  while (!cursor.isAfter(endCursor)) {
    const dateStr = cursor.format('YYYY-MM-DD');
    const dow = cursor.day();

    const dayExceptions: ITeacherException[] = (profile.exceptions ?? []).filter(
      (ex) => ex.date === dateStr,
    );
    const fullDayOff = dayExceptions.some((ex) => ex.type === 'off' && (!ex.startTime || !ex.endTime));

    let dayIntervals: UtcInterval[] = [];

    if (!fullDayOff) {
      const weeklyRules = (profile.weeklyAvailability ?? []).filter((r) => r.dayOfWeek === dow);
      for (const rule of weeklyRules) {
        const start = parseTeacherDateTimeToUtc(dateStr, rule.startTime, tz);
        const end = parseTeacherDateTimeToUtc(dateStr, rule.endTime, tz);
        if (end > start) {
          dayIntervals.push({ start, end });
        }
      }

      for (const ex of dayExceptions) {
        if (ex.type === 'extra' && ex.startTime && ex.endTime) {
          const start = parseTeacherDateTimeToUtc(dateStr, ex.startTime, tz);
          const end = parseTeacherDateTimeToUtc(dateStr, ex.endTime, tz);
          if (end > start) {
            dayIntervals.push({ start, end });
          }
        }
      }

      for (const ex of dayExceptions) {
        if (ex.type === 'off' && ex.startTime && ex.endTime) {
          const blockerStart = parseTeacherDateTimeToUtc(dateStr, ex.startTime, tz);
          const blockerEnd = parseTeacherDateTimeToUtc(dateStr, ex.endTime, tz);
          if (blockerEnd > blockerStart) {
            dayIntervals = dayIntervals.flatMap((interval) =>
              subtractInterval(interval, { start: blockerStart, end: blockerEnd }),
            );
          }
        }
      }
    }

    for (const iv of dayIntervals) {
      if (iv.end > rangeStartUtc && iv.start < rangeEndUtc) {
        windows.push({
          start: iv.start < rangeStartUtc ? rangeStartUtc : iv.start,
          end: iv.end > rangeEndUtc ? rangeEndUtc : iv.end,
        });
      }
    }

    cursor = cursor.add(1, 'day');
  }

  return windows.sort((a, b) => a.start.getTime() - b.start.getTime());
}

export function isIntervalWithinAvailability(
  profile: Pick<ITeacherProfile, 'timezone' | 'weeklyAvailability' | 'exceptions'>,
  startUtc: Date,
  endUtc: Date,
): boolean {
  const windows = getTeacherAvailabilityWindowsInUtc(profile, startUtc, endUtc);
  return windows.some((w) => w.start <= startUtc && w.end >= endUtc);
}

export function intervalsOverlapWithBuffer(
  startA: Date,
  endA: Date,
  startB: Date,
  endB: Date,
  bufferMinutes: number,
): boolean {
  const bufferMs = bufferMinutes * 60_000;
  return (
    startA.getTime() < endB.getTime() + bufferMs &&
    endA.getTime() + bufferMs > startB.getTime()
  );
}

export function validateBookingTiming(
  startAt: Date,
  durationMinutes: number,
  policies: BookingPolicies,
  now = new Date(),
  maxOverrideDate?: Date,
): void {
  if (!policies.sessionDurationOptions.includes(durationMinutes)) {
    throw new AppError(
      400,
      'INVALID_DURATION',
      `Allowed durations are ${policies.sessionDurationOptions.join(', ')} minutes`,
    );
  }
  const minStart = new Date(now.getTime() + policies.minBookingNoticeHours * 3_600_000);
  if (startAt < minStart) {
    throw new AppError(
      400,
      'MIN_BOOKING_NOTICE',
      `Sessions must be booked at least ${policies.minBookingNoticeHours} hours in advance`,
    );
  }
  const policyMaxStart = new Date(now.getTime() + policies.maxBookingAdvanceDays * 86_400_000);
  const maxStart =
    maxOverrideDate && maxOverrideDate > policyMaxStart ? maxOverrideDate : policyMaxStart;
  if (startAt > maxStart) {
    throw new AppError(
      400,
      'MAX_BOOKING_ADVANCE',
      `Sessions cannot be booked more than ${policies.maxBookingAdvanceDays} days in advance`,
    );
  }
}

export interface ComputedSlot {
  startAt: string;
  endAt: string;
  teacherTimezone: string;
  teacherLocalLabel: string;
  studentTimezone: string;
  studentLocalLabel: string;
}

export type BookedSlotReason = 'teacher_booked' | 'booked_by_you' | 'student_conflict';

export interface BookedSlotMarker extends ComputedSlot {
  reason: BookedSlotReason;
}

export async function calculateAvailableSlots(params: {
  teacherId: string;
  studentId?: string;
  fromIso?: string;
  days: number;
  durationMinutes: number;
  studentTimezone?: string;
  excludeSessionId?: string;
}) {
  await releaseExpiredEnrollmentHolds();

  const [teacherUser, teacherProfile, policies] = await Promise.all([
    User.findOne({ _id: params.teacherId, role: 'teacher', status: 'active' })
      .select('fullName timezone')
      .lean(),
    TeacherProfile.findOne({ userId: params.teacherId }).lean(),
    getBookingPolicies(),
  ]);

  if (!teacherUser || !teacherProfile) {
    throw new AppError(404, 'NOT_FOUND', 'Teacher profile not found or inactive');
  }
  if (teacherProfile.reviewStatus && teacherProfile.reviewStatus !== 'approved')
    throw new AppError(409, 'TEACHER_NOT_APPROVED', 'Giảng viên chưa được duyệt hồ sơ chuyên môn');

  if (!policies.sessionDurationOptions.includes(params.durationMinutes)) {
    throw new AppError(
      400,
      'INVALID_DURATION',
      `Allowed durations are ${policies.sessionDurationOptions.join(', ')} minutes`,
    );
  }

  const occupancy = (
    await getTeacherOccupancyMap({
      teacherIds: [params.teacherId],
      viewerStudentId: params.studentId,
      defaultMaxStudents: policies.defaultMaxStudentsPerTeacher,
      profileMaxMap: new Map([[params.teacherId, teacherProfile.maxStudents]]),
    })
  ).get(params.teacherId);

  const teacherTz = teacherProfile.timezone || teacherUser.timezone || 'Asia/Ho_Chi_Minh';
  if (occupancy && !occupancy.isAvailableForPairing) {
    return {
      teacherId: params.teacherId,
      teacherName: teacherUser.fullName,
      teacherTimezone: teacherTz,
      occupancyStatus: occupancy.occupancyStatus,
      teacherOccupied: true,
      slots: [] as ComputedSlot[],
      bookedSlots: [] as BookedSlotMarker[],
    };
  }

  const now = new Date();
  const minNoticeAt = new Date(now.getTime() + policies.minBookingNoticeHours * 3_600_000);
  let maxAdvanceAt = new Date(now.getTime() + policies.maxBookingAdvanceDays * 86_400_000);
  if (params.studentId) {
    const activeEnr = await Enrollment.findOne({
      studentId: params.studentId,
      teacherId: params.teacherId,
      status: 'active',
      expiresAt: { $gt: maxAdvanceAt },
    })
      .select('expiresAt')
      .lean();
    if (activeEnr?.expiresAt) {
      const cap = new Date(now.getTime() + 120 * 86_400_000);
      maxAdvanceAt = activeEnr.expiresAt < cap ? activeEnr.expiresAt : cap;
    }
  }

  const requestedFrom = params.fromIso ? new Date(params.fromIso) : now;
  const rangeStart = requestedFrom > minNoticeAt ? requestedFrom : minNoticeAt;
  const rangeEndCandidate = new Date(requestedFrom.getTime() + params.days * 86_400_000);
  const rangeEnd = rangeEndCandidate < maxAdvanceAt ? rangeEndCandidate : maxAdvanceAt;

  if (rangeEnd <= rangeStart) {
    return {
      teacherId: params.teacherId,
      teacherName: teacherUser.fullName,
      teacherTimezone: teacherTz,
      occupancyStatus: occupancy?.occupancyStatus ?? 'available',
      teacherOccupied: false,
      slots: [] as ComputedSlot[],
      bookedSlots: [] as BookedSlotMarker[],
    };
  }

  const conflictParticipants = params.studentId
    ? [{ teacherId: params.teacherId }, { studentId: params.studentId }]
    : [{ teacherId: params.teacherId }];

  const busyFilter: Record<string, unknown> = {
    isActive: true,
    $or: conflictParticipants,
    startAt: { $lt: new Date(rangeEnd.getTime() + policies.bufferMinutes * 60_000) },
    endAt: { $gt: new Date(rangeStart.getTime() - policies.bufferMinutes * 60_000) },
  };
  if (params.excludeSessionId && /^[a-f0-9]{24}$/i.test(params.excludeSessionId)) {
    busyFilter._id = { $ne: params.excludeSessionId };
  }

  const [windows, busySessions] = await Promise.all([
    Promise.resolve(getTeacherAvailabilityWindowsInUtc(teacherProfile, rangeStart, rangeEnd)),
    Session.find(busyFilter)
      .select('startAt endAt teacherId studentId')
      .lean(),
  ]);

  const stepMs = policies.slotStepMinutes * 60_000;
  const durationMs = params.durationMinutes * 60_000;
  const studentTz = params.studentTimezone || 'Asia/Ho_Chi_Minh';

  const seenStarts = new Set<number>();
  const slots: ComputedSlot[] = [];
  const bookedSlots: BookedSlotMarker[] = [];

  for (const win of windows) {
    // Align first candidate to exact slot step boundary on UTC clock (00 / 30 min)
    const alignedMs = Math.ceil(win.start.getTime() / stepMs) * stepMs;
    for (let t = alignedMs; t + durationMs <= win.end.getTime(); t += stepMs) {
      if (t < rangeStart.getTime() || t > maxAdvanceAt.getTime() || seenStarts.has(t)) continue;
      seenStarts.add(t);

      const slotStart = new Date(t);
      const slotEnd = new Date(t + durationMs);
      const overlapping = busySessions.filter((busy) =>
        intervalsOverlapWithBuffer(
          slotStart,
          slotEnd,
          busy.startAt,
          busy.endAt,
          policies.bufferMinutes,
        ),
      );

      const baseSlot: ComputedSlot = {
        startAt: slotStart.toISOString(),
        endAt: slotEnd.toISOString(),
        teacherTimezone: teacherTz,
        teacherLocalLabel: dayjs(slotStart).tz(teacherTz).format('YYYY-MM-DD HH:mm'),
        studentTimezone: studentTz,
        studentLocalLabel: dayjs(slotStart).tz(studentTz).format('YYYY-MM-DD HH:mm'),
      };

      if (overlapping.length > 0) {
        const viewerId = params.studentId;
        const bookedByViewerWithTeacher =
          viewerId &&
          overlapping.some(
            (b) => String(b.studentId) === viewerId && String(b.teacherId) === params.teacherId,
          );
        const bookedByOtherWithTeacher = overlapping.some(
          (b) => String(b.teacherId) === params.teacherId && String(b.studentId) !== viewerId,
        );
        const reason: BookedSlotReason = bookedByViewerWithTeacher
          ? 'booked_by_you'
          : bookedByOtherWithTeacher
            ? 'teacher_booked'
            : 'student_conflict';
        bookedSlots.push({ ...baseSlot, reason });
        continue;
      }

      slots.push(baseSlot);
    }
  }

  return {
    teacherId: params.teacherId,
    teacherName: teacherUser.fullName,
    teacherTimezone: teacherTz,
    occupancyStatus: occupancy?.occupancyStatus ?? 'available',
    teacherOccupied: false,
    slots,
    bookedSlots,
  };
}
