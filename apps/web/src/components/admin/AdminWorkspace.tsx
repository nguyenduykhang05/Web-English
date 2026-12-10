import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Files,
  GraduationCap,
  LayoutDashboard,
  Search,
  Settings2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import './adminWorkspace.css';

const AREAS = {
  teachers: { label: 'Giảng dạy', icon: GraduationCap, number: '02' },
  students: { label: 'Học viên', icon: Users, number: '03' },
  placement: { label: 'Học thuật', icon: ClipboardCheck, number: '04' },
  schedule: { label: 'Lớp học', icon: CalendarDays, number: '05' },
  courses: { label: 'Chương trình', icon: BookOpen, number: '06' },
  enrollments: { label: 'Tài chính', icon: Wallet, number: '07' },
  settings: { label: 'Hệ thống', icon: Settings2, number: '08' },
};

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
  const area = AREAS[pathname.split('/')[2] as keyof typeof AREAS] ?? {
    label: 'Điều hành',
    icon: LayoutDashboard,
    number: '01',
  };
  const AreaIcon = area.icon;
  return (
    <div className="admin-page" data-admin-area={pathname.split('/')[2] || 'overview'}>
      <div className="admin-context">
        <nav aria-label="Vị trí trang quản trị">
          <Link to="/admin">WebEnglish</Link>
          <ChevronRight size={13} aria-hidden="true" />
          <span>{area.label}</span>
        </nav>
        <time
          dateTime={new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Ho_Chi_Minh',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date())}
        >
          <CalendarDays size={14} aria-hidden="true" />
          {new Intl.DateTimeFormat('vi-VN', {
            timeZone: 'Asia/Ho_Chi_Minh',
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          }).format(new Date())}
        </time>
      </div>
      <header className="admin-page-heading">
        <div className="admin-heading-copy">
          <div className="admin-heading-signature" aria-hidden="true">
            <AreaIcon size={22} strokeWidth={1.6} />
            <span>
              QUẢN TRỊ ĐÀO TẠO <i>/ {area.number}</i>
            </span>
          </div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {actions && <div className="admin-actions">{actions}</div>}
      </header>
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
      <svg className="admin-empty-art" viewBox="0 0 120 92" fill="none" aria-hidden="true">
        <path className="admin-art-floor" d="M12 81h96" />
        <path
          className="admin-art-sheet-back"
          d="M35 14h48a5 5 0 0 1 5 5v57H30V19a5 5 0 0 1 5-5Z"
          transform="rotate(9 59 45)"
        />
        <rect className="admin-art-sheet" x="27" y="12" width="57" height="68" rx="5" />
        <path className="admin-art-rule" d="M39 29h31M39 39h31M39 49h17M39 59h12" />
        <path className="admin-art-seal" d="m78 48 19 10v22H63V58l15-10Z" />
        <path className="admin-art-check" d="m71 67 5 5 10-12" />
        <circle className="admin-art-dot" cx="15" cy="45" r="3" />
        <path className="admin-art-rule" d="M100 24v8m-4-4h8" />
      </svg>
      <strong>{title}</strong>
      {description && <p>{description}</p>}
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
export const SESSION_NAMES: Record<string, string> = {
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
