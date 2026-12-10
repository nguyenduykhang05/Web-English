import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CalendarDays, Video, type LucideIcon } from 'lucide-react';
import { computeSessionRoomState, getStoredAuthUser } from '@/lib/apiClient';
import { formatLocalDateTime } from '@/lib/utils';
import { sessionStatusLabel } from '@/lib/sessionPresentation';
import { LearningVisual } from './LearningVisual';
import { EmptyArtwork, SectionBanner, type SectionVisual } from './SectionBanner';

export function WorkspaceHeading({
  title,
  description,
  action,
  visual,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  visual?: SectionVisual;
}) {
  const heading = (
    <div className="workspace-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
  return visual ? <SectionBanner kind={visual}>{heading}</SectionBanner> : heading;
}

export function WorkspaceHero({
  eyebrow,
  title,
  description,
  action,
  icon: Icon = BookOpen,
  tone = 'blue',
}: {
  eyebrow: string;
  title: string;
  description?: string;
  action: ReactNode;
  icon?: LucideIcon;
  tone?: 'blue' | 'teal';
}) {
  return (
    <section className={'workspace-hero workspace-hero-' + tone}>
      <div className="workspace-hero-copy">
        <span className="workspace-eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
        <div className="workspace-hero-actions">{action}</div>
      </div>
      <LearningVisual icon={Icon} />
    </section>
  );
}

export function TaskLink({
  to,
  title,
  children,
  count,
  primary = false,
  icon: Icon = BookOpen,
}: {
  to: string;
  title: string;
  children?: ReactNode;
  count?: number;
  primary?: boolean;
  icon?: LucideIcon;
}) {
  return (
    <Link
      to={to}
      className={'workspace-task' + (primary ? ' workspace-task-primary' : '')}
      title={typeof children === 'string' ? children : undefined}
    >
      <span className="workspace-task-icon">
        <Icon size={21} strokeWidth={1.7} />
      </span>
      <h3>{title}</h3>
      {count !== undefined && <span className="workspace-task-count">{count}</span>}
    </Link>
  );
}

export function WorkspaceMetric({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: LucideIcon;
}) {
  return (
    <div className="workspace-metric" title={hint}>
      <div>
        <p>{label}</p>
        {Icon && <Icon size={18} strokeWidth={1.6} />}
      </div>
      <strong>{value ?? '—'}</strong>
    </div>
  );
}

export function WorkspaceEmpty({
  title,
  children,
  to,
  action,
  icon: Icon = CalendarDays,
  detail = false,
}: {
  title: string;
  children?: ReactNode;
  to?: string;
  action?: string;
  icon?: LucideIcon;
  detail?: boolean;
}) {
  return (
    <div className="workspace-empty">
      <span className="workspace-empty-icon">
        <span className="empty-orbit" />
        <Icon size={27} strokeWidth={1.4} />
      </span>
      <span className="workspace-empty-illustration">
        <EmptyArtwork icon={Icon} />
      </span>
      <h3>{title}</h3>
      {detail && children && <p>{children}</p>}
      {to && action && (
        <Link className="workspace-empty-link" to={to}>
          {action}
        </Link>
      )}
    </div>
  );
}

export function SectionHeading({
  title,
  to,
  action = 'Xem tất cả',
}: {
  title: string;
  to?: string;
  action?: string;
}) {
  return (
    <div className="workspace-section-title">
      <h2>{title}</h2>
      {to && <Link to={to}>{action}</Link>}
    </div>
  );
}

interface Session {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
  status?: string;
  teacherName?: string;
  studentName?: string;
  roomCode?: string;
}
export function WorkspaceSessions({
  sessions,
  role,
}: {
  sessions: Session[];
  role: 'student' | 'teacher' | 'admin';
}) {
  const zone = getStoredAuthUser()?.timezone || 'Asia/Ho_Chi_Minh';
  return (
    <div className="workspace-sessions">
      {sessions.map((session) => {
        const start = formatLocalDateTime(session.startAt, zone),
          end = formatLocalDateTime(session.endAt, zone);
        const room = computeSessionRoomState({ ...session, status: session.status ?? 'scheduled' });
        const date = new Intl.DateTimeFormat('vi-VN', {
          day: '2-digit',
          month: 'short',
          timeZone: zone,
        }).format(new Date(session.startAt));
        return (
          <article key={session.id} data-session-id={session.id}>
            <div className="workspace-session-date">
              <CalendarDays size={17} />
              <span>{date}</span>
            </div>
            <div className="flex-1 min-w-0">
              <h3>{session.title}</h3>
              <p>
                {start.timeLabel}–{end.timeLabel} ·{' '}
                {role === 'admin'
                  ? [session.studentName || 'Học viên', session.teacherName || 'Giáo viên'].join(
                      ' · ',
                    )
                  : role === 'student'
                    ? session.teacherName || 'Giáo viên'
                    : session.studentName || 'Học viên'}
              </p>
              {role === 'admin' && (
                <small className="workspace-session-state">
                  {sessionStatusLabel(session.status)}
                </small>
              )}
            </div>
            {role === 'admin' ? (
              <Link className="desk-text-link" to="/admin/schedule?tab=today">
                Xem lịch
              </Link>
            ) : room.isOpen ? (
              <Link className="workspace-button" to={'/classroom/' + session.id}>
                <Video size={16} />
                Vào lớp
              </Link>
            ) : (
              <span className="workspace-status">
                {Date.parse(session.endAt) <= Date.now()
                  ? 'Đã kết thúc'
                  : sessionStatusLabel(session.status)}
              </span>
            )}
          </article>
        );
      })}
    </div>
  );
}
