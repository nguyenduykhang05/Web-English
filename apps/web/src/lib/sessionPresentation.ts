import { formatLocalDateTime } from './utils';

export const SESSION_STATUS_LABELS: Record<string, string> = {
  scheduled: 'Đã xếp lịch',
  in_progress: 'Đang học',
  completed: 'Đã kết thúc',
  cancelled_by_student: 'Học viên hủy',
  cancelled_by_teacher: 'Giáo viên hủy',
  cancelled_by_admin: 'Trung tâm hủy',
  rescheduled: 'Đã đổi lịch',
  no_show_student: 'Học viên vắng',
  no_show_teacher: 'Giáo viên vắng',
};

export function sessionStatusLabel(status?: string) {
  return status ? (SESSION_STATUS_LABELS[status] ?? 'Chưa xác định') : 'Đã xếp lịch';
}

export function sessionOccursOnDate(
  session: { startAt: string; endAt: string },
  date: string,
  timezone: string,
) {
  const start = Date.parse(session.startAt);
  const end = Date.parse(session.endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return false;
  const firstDay = formatLocalDateTime(session.startAt, timezone).dateLabel;
  const lastDay = formatLocalDateTime(new Date(end - 1).toISOString(), timezone).dateLabel;
  return firstDay <= date && date <= lastDay;
}
