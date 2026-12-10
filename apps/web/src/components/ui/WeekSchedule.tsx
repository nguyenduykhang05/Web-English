import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays } from 'lucide-react';
import { getStoredAuthUser } from '@/lib/apiClient';
import { sessionOccursOnDate } from '@/lib/sessionPresentation';
import { WorkspaceEmpty, WorkspaceSessions } from './Workspace';

interface Session {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
  status?: string;
  teacherName?: string;
  studentName?: string;
  roomCode: string;
}
function dateKey(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  return ['year', 'month', 'day']
    .map((name) => parts.find((part) => part.type === name)!.value)
    .join('-');
}
export function WeekSchedule({
  sessions,
  role,
}: {
  sessions: Session[];
  role: 'student' | 'teacher';
}) {
  const timezone = getStoredAuthUser()?.timezone || 'Asia/Ho_Chi_Minh';
  const today = dateKey(new Date(), timezone);
  const [picked, setPicked] = useState<string | null>(null);
  const days = useMemo(() => {
    const anchor = new Date(today + 'T12:00:00Z').getTime();
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(anchor + index * 86400000);
      return {
        key: date.toISOString().slice(0, 10),
        day: date.getUTCDate(),
        label:
          index === 0
            ? 'Hôm nay'
            : new Intl.DateTimeFormat('vi-VN', { weekday: 'short', timeZone: 'UTC' }).format(date),
      };
    });
  }, [today]);
  const selectedDay = picked && days.some((day) => day.key === picked) ? picked : null;
  const shown = selectedDay
    ? sessions.filter((session) => sessionOccursOnDate(session, selectedDay, timezone))
    : sessions;
  return (
    <div className="week-schedule">
      <div className="week-schedule-strip" role="group" aria-label="Lọc lịch trong bảy ngày tới">
        {days.map((day) => {
          const hasClass = sessions.some((session) =>
            sessionOccursOnDate(session, day.key, timezone),
          );
          return (
            <button
              key={day.key}
              type="button"
              aria-label={'Xem lịch ngày ' + day.key}
              aria-pressed={selectedDay === day.key}
              className={
                (day.key === today ? ' is-today' : '') +
                (selectedDay === day.key ? ' is-picked' : '')
              }
              onClick={() => setPicked(selectedDay === day.key ? null : day.key)}
            >
              <span>{day.label}</span>
              <strong>{day.day}</strong>
              <i
                className={hasClass ? 'has-class' : ''}
                aria-label={hasClass ? 'Có buổi học' : undefined}
              />
            </button>
          );
        })}
      </div>
      {shown.length ? (
        <WorkspaceSessions sessions={shown.slice(0, 3)} role={role} />
      ) : (
        <WorkspaceEmpty
          title={
            selectedDay
              ? 'Ngày này chưa có lịch học'
              : role === 'student'
                ? 'Chưa có lịch học'
                : 'Chưa có lịch dạy'
          }
          icon={CalendarDays}
          to={role === 'student' ? '/student/booking?view=book' : '/teacher/students?tab=requests'}
          action={role === 'student' ? 'Đặt lịch' : 'Xem yêu cầu học'}
          detail
        >
          {selectedDay
            ? 'Bạn có thể chọn ngày khác hoặc mở toàn bộ lịch để xem các buổi sắp tới.'
            : role === 'student'
              ? 'Chọn giáo viên và khung giờ phù hợp để bắt đầu buổi học 1 kèm 1. Lịch đã đặt sẽ được hiển thị tại đây.'
              : 'Lịch dạy sẽ xuất hiện khi yêu cầu học được xác nhận. Bạn có thể kiểm tra các yêu cầu mới hoặc cập nhật giờ nhận lớp.'}
        </WorkspaceEmpty>
      )}
      {selectedDay && (
        <button type="button" className="week-schedule-reset" onClick={() => setPicked(null)}>
          Tất cả buổi sắp tới
        </button>
      )}
      {role === 'student' && sessions.length > 0 && (
        <Link className="sr-only" to="/student/booking">
          Xem toàn bộ lịch học
        </Link>
      )}
    </div>
  );
}
