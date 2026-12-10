import { WorkspaceEmpty } from '@/components/ui/Workspace';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { BookOpen, ChevronLeft, ChevronRight, Files, Search, X } from 'lucide-react';
import { PortalPageHeader } from '@/components/ui/PortalPageHeader';
import { SESSION_STATUS_LABELS } from '@/lib/sessionPresentation';
import './adminWorkspace.css';

export function AdminPage({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { pathname } = useLocation();
  return (
    <div
      className="admin-page dashboard-editorial"
      data-admin-area={pathname.split('/')[2] || 'overview'}
    >
      <PortalPageHeader title={title} description={description} actions={actions} />
      {children}
    </div>
  );
}

export function AdminSection({
  title,
  description,
  actions,
  children,
  className = '',
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={'admin-surface ' + className}>
      {(title || actions) && (
        <header className="admin-section-heading">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function AdminMetrics({
  items,
}: {
  items: { label: string; value: ReactNode; detail?: string; icon?: ReactNode }[];
}) {
  return (
    <dl className="admin-metrics">
      {items.map((item) => (
        <div key={item.label}>
          <dt>
            {item.icon}
            {item.label}
          </dt>
          <dd>{item.value ?? '—'}</dd>
          {item.detail && <span>{item.detail}</span>}
        </div>
      ))}
    </dl>
  );
}

export function AdminTabs<T extends string>({
  value,
  onChange,
  items,
  label = 'Phân mục quản trị',
}: {
  value: T;
  onChange: (value: T) => void;
  items: { value: T; label: string; count?: number }[];
  label?: string;
}) {
  return (
    <nav className="admin-tabs" aria-label={label}>
      {items.map((item) => (
        <button
          type="button"
          key={item.value}
          aria-current={value === item.value ? 'page' : undefined}
          onClick={() => onChange(item.value)}
        >
          {item.label}
          {item.count !== undefined && <span>{item.count}</span>}
        </button>
      ))}
    </nav>
  );
}

export function AdminSearch({
  value,
  onChange,
  placeholder = 'Tìm kiếm…',
  label = 'Tìm kiếm',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
}) {
  return (
    <div className="admin-search">
      <Search size={17} aria-hidden="true" />
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {value && (
        <button type="button" aria-label="Xóa tìm kiếm" onClick={() => onChange('')}>
          <X size={15} />
        </button>
      )}
    </div>
  );
}

export function AdminPager({
  page,
  total,
  limit,
  onChange,
  disabled = false,
}: {
  page: number;
  total: number;
  limit: number;
  onChange: (page: number) => void;
  disabled?: boolean;
}) {
  const pages = Math.max(1, Math.ceil(total / limit));
  return (
    <footer className="admin-pagination">
      <span>
        {total
          ? `${(page - 1) * limit + 1}–${Math.min(page * limit, total)} / ${total} kết quả`
          : '0 kết quả'}
      </span>
      <div>
        <button
          type="button"
          aria-label="Trang trước"
          disabled={disabled || page <= 1}
          onClick={() => onChange(page - 1)}
        >
          <ChevronLeft size={16} />
        </button>
        <span>
          Trang {page} / {pages}
        </span>
        <button
          type="button"
          aria-label="Trang sau"
          disabled={disabled || page >= pages}
          onClick={() => onChange(page + 1)}
        >
          <ChevronRight size={16} />
        </button>
      </div>
    </footer>
  );
}

export function AdminEmpty({
  title = 'Chưa có dữ liệu',
  description,
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div className="admin-empty">
      <WorkspaceEmpty title={title} icon={Files} detail>
        {description}
      </WorkspaceEmpty>
    </div>
  );
}

/** An inline heading for an operational queue, within its existing surface. */
export function AdminQueueHeading({
  title,
  description,
  count,
}: {
  title: string;
  description: string;
  count: number | null;
}) {
  return (
    <header className="admin-queue-heading">
      <div className="admin-queue-illustration" aria-hidden="true">
        <Files size={38} strokeWidth={1.25} />
      </div>
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      <div className="admin-queue-count">
        <strong>{count ?? '—'}</strong>
        <span>hồ sơ chờ</span>
      </div>
    </header>
  );
}

export function AdminCourseIdentity({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="admin-course-identity">
      <span className="admin-course-spine" aria-hidden="true">
        <BookOpen size={22} strokeWidth={1.4} />
        <i>1:1</i>
      </span>
      <div>
        <strong>{title}</strong>
        {description && <small className="admin-course-description">{description}</small>}
      </div>
    </div>
  );
}

export function AdminProfileHeading({
  name,
  email,
  detail,
}: {
  name: string;
  email?: string;
  detail?: string;
}) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((part) => part.charAt(0))
    .join('');
  return (
    <header className="admin-profile-heading">
      <span className="admin-profile-initials" aria-hidden="true">
        {initials}
      </span>
      <div>
        <h3>{name}</h3>
        {email && <p>{email}</p>}
      </div>
      {detail && <span className="admin-profile-detail">{detail}</span>}
    </header>
  );
}

export function AdminSessionTime({
  startAt,
  durationMinutes,
  isTrial,
}: {
  startAt: string;
  durationMinutes: number;
  isTrial?: boolean;
}) {
  const start = new Date(startAt);
  const date = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(start);
  const part = (type: string) => date.find((item) => item.type === type)?.value;
  return (
    <time className="admin-session-time" dateTime={startAt} aria-label={adminDate(startAt)}>
      <span className="admin-calendar-tile" aria-hidden="true">
        <span>
          {part('month')}/{part('year')}
        </span>
        <b>{part('day')}</b>
      </span>
      <span>
        <strong>
          {new Intl.DateTimeFormat('vi-VN', {
            timeZone: 'Asia/Ho_Chi_Minh',
            hour: '2-digit',
            minute: '2-digit',
          }).format(start)}
        </strong>
        <small>
          {durationMinutes} phút{isTrial ? ' · Học thử' : ''}
        </small>
      </span>
    </time>
  );
}

export const GOAL_NAMES: Record<string, string> = {
  ielts: 'IELTS',
  toeic: 'TOEIC',
  communication: 'Giao tiếp',
  business: 'Tiếng Anh công việc',
  kids: 'Tiếng Anh thiếu nhi',
  interview: 'Phỏng vấn',
  other: 'Mục tiêu khác',
};
export const LIFECYCLE_NAMES: Record<string, string> = {
  lead: 'Mới đăng ký',
  trial: 'Học thử',
  active: 'Đang học',
  paused: 'Tạm dừng',
  completed: 'Hoàn thành',
  churned: 'Ngừng học',
};
export const SESSION_NAMES = SESSION_STATUS_LABELS;

export function adminDate(value?: string, withTime = true) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Chưa có';
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(withTime ? ({ hour: '2-digit', minute: '2-digit' } as const) : {}),
  }).format(new Date(value));
}
