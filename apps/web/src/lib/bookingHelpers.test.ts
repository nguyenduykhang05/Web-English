import { describe, expect, it } from 'vitest';
import {
  bookedSlotLabel,
  buildBookingDayTabs,
  buildTimetableWeekDays,
  classifyDayPeriod,
  formatFriendlyCountdown,
  formatFriendlyTimezone,
  formatPackageOutcome,
  formatWeekRange,
  groupSlotsByPeriod,
  mergeTeacherSlots,
  resolveBookingWorkspaceMode,
} from './bookingHelpers';
import type { ApiBookedSlotDto, ApiEnrollmentDto, ApiSlotDto } from './apiClient';

describe('bookingHelpers', () => {
  it('formats timezones into kid/parent-friendly Vietnamese labels', () => {
    expect(formatFriendlyTimezone('Asia/Ho_Chi_Minh')).toBe('Giờ Việt Nam');
    expect(formatFriendlyTimezone('America/New_York')).toBe('Giờ New York');
    expect(formatFriendlyTimezone(undefined)).toBe('Giờ Việt Nam');
  });

  it('classifies morning, afternoon, and evening slots accurately', () => {
    expect(classifyDayPeriod('08:30')).toBe('morning');
    expect(classifyDayPeriod('14:30')).toBe('afternoon');
    expect(classifyDayPeriod('19:00')).toBe('evening');
  });

  it('merges open slots and booked slots chronologically without losing booked markers', () => {
    const open: ApiSlotDto[] = [
      {
        startAt: '2026-12-12T08:30:00.000Z',
        endAt: '2026-12-12T09:15:00.000Z',
        teacherTimezone: 'Asia/Ho_Chi_Minh',
        teacherLocalLabel: '2026-12-12 15:30',
        studentTimezone: 'Asia/Ho_Chi_Minh',
        studentLocalLabel: '2026-12-12 15:30',
      },
      {
        startAt: '2026-12-12T12:00:00.000Z',
        endAt: '2026-12-12T12:45:00.000Z',
        teacherTimezone: 'Asia/Ho_Chi_Minh',
        teacherLocalLabel: '2026-12-12 19:00',
        studentTimezone: 'Asia/Ho_Chi_Minh',
        studentLocalLabel: '2026-12-12 19:00',
      },
    ];
    const booked: ApiBookedSlotDto[] = [
      {
        startAt: '2026-12-12T07:30:00.000Z',
        endAt: '2026-12-12T08:15:00.000Z',
        teacherTimezone: 'Asia/Ho_Chi_Minh',
        teacherLocalLabel: '2026-12-12 14:30',
        studentTimezone: 'Asia/Ho_Chi_Minh',
        studentLocalLabel: '2026-12-12 14:30',
        reason: 'teacher_booked',
      },
    ];

    const merged = mergeTeacherSlots(open, booked);
    expect(merged.map((s) => `${s.timeSlot}:${s.status}`)).toEqual([
      '14:30:teacher_booked',
      '15:30:available',
      '19:00:available',
    ]);

    const grouped = groupSlotsByPeriod(merged);
    expect(grouped.map((g) => g.period)).toEqual(['afternoon', 'evening']);
    expect(grouped[0].items).toHaveLength(2);
    expect(grouped[1].items).toHaveLength(1);

    const tabs = buildBookingDayTabs(merged, 7, 'Asia/Ho_Chi_Minh', new Date('2026-12-10T02:00:00.000Z'));
    const dec12 = tabs.find((t) => t.dateKey === '2026-12-12');
    expect(dec12?.availableCount).toBe(2);
    expect(dec12?.bookedCount).toBe(1);
    expect(tabs[0].topLabel).toBe('Hôm nay');
    expect(tabs[1].topLabel).toBe('Ngày mai');
  });

  it('resolves booking workspace modes cleanly without showing trial to paid learners', () => {
    const activeEnr: ApiEnrollmentDto = {
      id: 'enr-1',
      studentId: 'st-1',
      teacherId: 'tc-1',
      teacherName: 'Coach Claire',
      courseId: 'c-1',
      packageId: 'p-1',
      status: 'active',
      purchasedSessions: 12,
      durationMinutes: 45,
      remainingSessions: 12,
    };

    expect(resolveBookingWorkspaceMode({ enrollments: [activeEnr], hasUsedTrial: false }).mode).toBe(
      'active_package',
    );
    expect(
      resolveBookingWorkspaceMode({
        enrollments: [{ ...activeEnr, remainingSessions: 0 }],
        hasUsedTrial: false,
        upcomingCount: 12,
      }).mode,
    ).toBe('fully_scheduled');
    expect(
      resolveBookingWorkspaceMode({
        enrollments: [{ ...activeEnr, remainingSessions: 0 }],
        hasUsedTrial: false,
        upcomingCount: 0,
      }).mode,
    ).toBe('exhausted_package');
    expect(resolveBookingWorkspaceMode({ enrollments: [], hasUsedTrial: false }).mode).toBe(
      'trial_available',
    );
    expect(resolveBookingWorkspaceMode({ enrollments: [], hasUsedTrial: true }).mode).toBe(
      'need_package',
    );
  });

  it('formats package outcomes, booked reasons, and countdowns clearly', () => {
    expect(formatPackageOutcome(['A1', 'A2'])).toBe('Đầu ra A1 → A2');
    expect(formatPackageOutcome(undefined, 'B1')).toBe('Mục tiêu B1');
    expect(bookedSlotLabel('teacher_booked')).toBe('Đã kín');
    expect(bookedSlotLabel('booked_by_you')).toBe('Lịch của em');
    expect(bookedSlotLabel('student_conflict')).toBe('Trùng lịch em');
    expect(
      formatFriendlyCountdown('2026-12-10T10:45:00.000Z', Date.parse('2026-12-10T10:00:00.000Z')),
    ).toBe('Còn 45 phút nữa');
  });

  it('builds a fixed Monday-to-Sunday Vietnamese school timetable week', () => {
    // 2026-12-09 is Wednesday -> Monday is 2026-12-07, Sunday is 2026-12-13
    const days = buildTimetableWeekDays([], 0, 'Asia/Ho_Chi_Minh', new Date('2026-12-09T10:00:00.000Z'));
    expect(days).toHaveLength(7);
    expect(days[0].topLabel).toBe('Thứ 2');
    expect(days[0].dateKey).toBe('2026-12-07');
    expect(days[0].isPast).toBe(true);
    expect(days[2].topLabel).toBe('Thứ 4');
    expect(days[2].isToday).toBe(true);
    expect(days[6].topLabel).toBe('Chủ nhật');
    expect(days[6].dateKey).toBe('2026-12-13');
    expect(formatWeekRange(days)).toBe('07/12 – 13/12');
  });
});
