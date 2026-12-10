import type { ApiBookedSlotDto, ApiEnrollmentDto, ApiSlotDto, BookedSlotReason } from './apiClient';
import { formatLocalDateTime } from './utils';

export type DayPeriod = 'morning' | 'afternoon' | 'evening';

export type UnifiedSlotStatus = 'available' | BookedSlotReason;

export interface UnifiedBookingSlot {
  id: string;
  dateIso: string;
  timeSlot: string;
  endTimeSlot: string;
  startAtUtc: string;
  endAtUtc: string;
  period: DayPeriod;
  status: UnifiedSlotStatus;
  teacherLocalLabel?: string;
  teacherTimezone?: string;
  studentTimezone?: string;
}

export interface BookingDayTab {
  dateKey: string;
  topLabel: string;
  dateShort: string;
  fullLabel: string;
  availableCount: number;
  bookedCount: number;
  isToday: boolean;
  isPast?: boolean;
}

const VN_WEEKDAY_LABELS = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];

/**
 * Builds a fixed Monday -> Sunday school timetable week (Thứ 2 .. Chủ nhật).
 * weekOffset = 0 is the current calendar week; 1 is next week; 2 is the week after.
 */
export function buildTimetableWeekDays(
  slots: UnifiedBookingSlot[],
  weekOffset = 0,
  userTz = 'Asia/Ho_Chi_Minh',
  now = new Date(),
): BookingDayTab[] {
  const countsByDate = new Map<string, { available: number; booked: number }>();
  for (const slot of slots) {
    const entry = countsByDate.get(slot.dateIso) ?? { available: 0, booked: 0 };
    if (slot.status === 'available') entry.available += 1;
    else entry.booked += 1;
    countsByDate.set(slot.dateIso, entry);
  }

  const todayKey = formatLocalDateTime(now.toISOString(), userTz).dateLabel;
  // Use noon UTC on todayKey so weekday math is DST/timezone safe
  const todayAnchor = new Date(`${todayKey}T12:00:00Z`);
  const utcDay = todayAnchor.getUTCDay(); // 0=Sun..6=Sat
  const offsetFromMonday = (utcDay + 6) % 7; // Mon=0..Sun=6
  const mondayMs = todayAnchor.getTime() + (weekOffset * 7 - offsetFromMonday) * 86_400_000;

  return Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(mondayMs + idx * 86_400_000);
    const dateKey = d.toISOString().slice(0, 10);
    const [, mm, dd] = dateKey.split('-');
    const dateShort = `${dd}/${mm}`;
    const topLabel = VN_WEEKDAY_LABELS[idx];
    const counts = countsByDate.get(dateKey) ?? { available: 0, booked: 0 };
    return {
      dateKey,
      topLabel,
      dateShort,
      fullLabel: `${topLabel}, ${dateShort}`,
      availableCount: counts.available,
      bookedCount: counts.booked,
      isToday: dateKey === todayKey,
      isPast: dateKey < todayKey,
    };
  });
}

export function formatWeekRange(days: BookingDayTab[]): string {
  if (!days.length) return '';
  return `${days[0].dateShort} – ${days[days.length - 1].dateShort}`;
}

export type BookingWorkspaceMode =
  | 'active_package'
  | 'fully_scheduled'
  | 'exhausted_package'
  | 'trial_available'
  | 'need_package';

export const PERIOD_META: Record<DayPeriod, { labelVi: string; rangeLabel: string }> = {
  morning: { labelVi: 'Buổi sáng', rangeLabel: '06:00 – 11:30' },
  afternoon: { labelVi: 'Buổi chiều', rangeLabel: '12:00 – 17:30' },
  evening: { labelVi: 'Buổi tối', rangeLabel: '18:00 – 22:00' },
};

export function formatFriendlyTimezone(tz?: string): string {
  if (!tz || tz === 'Asia/Ho_Chi_Minh' || tz === 'Asia/Saigon') return 'Giờ Việt Nam';
  if (tz === 'America/New_York') return 'Giờ New York';
  if (tz === 'Europe/London') return 'Giờ London';
  if (tz === 'Asia/Tokyo') return 'Giờ Tokyo';
  if (tz === 'Asia/Singapore') return 'Giờ Singapore';
  return tz.replace(/_/g, ' ').split('/').pop() || 'Giờ địa phương';
}

export function classifyDayPeriod(hhmm: string): DayPeriod {
  const hour = Number(hhmm.slice(0, 2));
  if (!Number.isFinite(hour) || hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

export function mergeTeacherSlots(
  openSlots: ApiSlotDto[],
  bookedSlots: ApiBookedSlotDto[] = [],
  fallbackTz = 'Asia/Ho_Chi_Minh',
): UnifiedBookingSlot[] {
  const byStart = new Map<string, UnifiedBookingSlot>();

  const toUnified = (
    slot: ApiSlotDto,
    status: UnifiedSlotStatus,
  ): UnifiedBookingSlot => {
    const tz = slot.studentTimezone || fallbackTz;
    const endLocal = formatLocalDateTime(slot.endAt, tz);
    const dateIso = slot.studentLocalLabel.slice(0, 10);
    const timeSlot = slot.studentLocalLabel.slice(11, 16);
    return {
      id: slot.startAt,
      dateIso,
      timeSlot,
      endTimeSlot: endLocal.timeLabel,
      startAtUtc: slot.startAt,
      endAtUtc: slot.endAt,
      period: classifyDayPeriod(timeSlot),
      status,
      teacherLocalLabel: slot.teacherLocalLabel,
      teacherTimezone: slot.teacherTimezone,
      studentTimezone: tz,
    };
  };

  for (const booked of bookedSlots) {
    byStart.set(booked.startAt, toUnified(booked, booked.reason));
  }
  // Open slots always take precedence if present
  for (const open of openSlots) {
    byStart.set(open.startAt, toUnified(open, 'available'));
  }

  return Array.from(byStart.values()).sort((a, b) => a.startAtUtc.localeCompare(b.startAtUtc));
}

export function buildBookingDayTabs(
  slots: UnifiedBookingSlot[],
  daysCount: number,
  userTz = 'Asia/Ho_Chi_Minh',
  now = new Date(),
): BookingDayTab[] {
  const countsByDate = new Map<string, { available: number; booked: number }>();
  for (const slot of slots) {
    const entry = countsByDate.get(slot.dateIso) ?? { available: 0, booked: 0 };
    if (slot.status === 'available') entry.available += 1;
    else entry.booked += 1;
    countsByDate.set(slot.dateIso, entry);
  }

  return Array.from({ length: daysCount }, (_, idx) => {
    const d = new Date(now.getTime() + idx * 86_400_000);
    const dateKey = formatLocalDateTime(d.toISOString(), userTz).dateLabel;
    const weekdayShort = new Intl.DateTimeFormat('vi-VN', {
      timeZone: userTz,
      weekday: 'short',
    }).format(d);
    const weekdayLong = new Intl.DateTimeFormat('vi-VN', {
      timeZone: userTz,
      weekday: 'long',
    }).format(d);
    const dateShort = new Intl.DateTimeFormat('vi-VN', {
      timeZone: userTz,
      day: '2-digit',
      month: '2-digit',
    }).format(d);
    const counts = countsByDate.get(dateKey) ?? { available: 0, booked: 0 };
    const topLabel = idx === 0 ? 'Hôm nay' : idx === 1 ? 'Ngày mai' : weekdayShort;
    return {
      dateKey,
      topLabel,
      dateShort,
      fullLabel:
        idx === 0
          ? `Hôm nay, ${dateShort}`
          : idx === 1
            ? `Ngày mai, ${dateShort}`
            : `${weekdayLong}, ${dateShort}`,
      availableCount: counts.available,
      bookedCount: counts.booked,
      isToday: idx === 0,
    };
  });
}

export function groupSlotsByPeriod(slots: UnifiedBookingSlot[]): {
  period: DayPeriod;
  labelVi: string;
  rangeLabel: string;
  items: UnifiedBookingSlot[];
}[] {
  const order: DayPeriod[] = ['morning', 'afternoon', 'evening'];
  return order
    .map((period) => ({
      period,
      ...PERIOD_META[period],
      items: slots.filter((s) => s.period === period),
    }))
    .filter((group) => group.items.length > 0);
}

export function resolveBookingWorkspaceMode(params: {
  enrollments: ApiEnrollmentDto[];
  hasUsedTrial: boolean;
  upcomingCount?: number;
}): {
  mode: BookingWorkspaceMode;
  activeEnrollment: ApiEnrollmentDto | null;
  exhaustedEnrollment: ApiEnrollmentDto | null;
} {
  const activeWithBalance =
    params.enrollments.find((e) => e.status === 'active' && e.remainingSessions > 0) ?? null;
  if (activeWithBalance) {
    return {
      mode: 'active_package',
      activeEnrollment: activeWithBalance,
      exhaustedEnrollment: null,
    };
  }

  const activeFullyScheduled =
    params.enrollments.find((e) => e.status === 'active' && e.remainingSessions <= 0) ?? null;
  if (activeFullyScheduled && (params.upcomingCount ?? 0) > 0) {
    return {
      mode: 'fully_scheduled',
      activeEnrollment: activeFullyScheduled,
      exhaustedEnrollment: null,
    };
  }

  const exhausted =
    activeFullyScheduled ??
    params.enrollments.find((e) => e.status === 'completed' || e.status === 'expired') ??
    null;
  if (exhausted) {
    return {
      mode: 'exhausted_package',
      activeEnrollment: null,
      exhaustedEnrollment: exhausted,
    };
  }

  return {
    mode: params.hasUsedTrial ? 'need_package' : 'trial_available',
    activeEnrollment: null,
    exhaustedEnrollment: null,
  };
}

export function formatFriendlyDate(dateIso?: string): string {
  if (!dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(dateIso)) return dateIso ?? '';
  const instant = new Date(`${dateIso}T12:00:00Z`);
  if (!Number.isFinite(instant.getTime())) return dateIso;
  return new Intl.DateTimeFormat('vi-VN', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    timeZone: 'UTC',
  }).format(instant);
}

export function formatFriendlyCountdown(startAtIso?: string, nowMs = Date.now()): string {
  if (!startAtIso) return '';
  const diffMin = Math.round((Date.parse(startAtIso) - nowMs) / 60_000);
  if (!Number.isFinite(diffMin)) return '';
  if (diffMin <= 0) return 'Đang trong giờ học';
  if (diffMin < 60) return `Còn ${diffMin} phút nữa`;
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours < 24) {
    return mins > 0 ? `Còn ${hours} tiếng ${mins} phút nữa` : `Còn ${hours} tiếng nữa`;
  }
  const days = Math.floor(hours / 24);
  return days === 1 ? 'Vào ngày mai' : `Còn ${days} ngày nữa`;
}

export function formatPackageOutcome(range?: string[], fallbackTargetCefr?: string): string {
  if (range && range.length >= 2) {
    return `Đầu ra ${range[0]} → ${range[range.length - 1]}`;
  }
  if (range && range.length === 1) {
    return `Mục tiêu ${range[0]}`;
  }
  if (fallbackTargetCefr) {
    return `Mục tiêu ${fallbackTargetCefr}`;
  }
  return '';
}

export function bookedSlotLabel(reason: BookedSlotReason): string {
  if (reason === 'booked_by_you') return 'Lịch của em';
  if (reason === 'student_conflict') return 'Trùng lịch em';
  return 'Đã kín';
}
