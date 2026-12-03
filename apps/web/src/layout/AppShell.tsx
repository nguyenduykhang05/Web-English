import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  ClipboardCheck,
  GraduationCap,
  Headphones,
  House,
  Languages,
  Library,
  LogOut,
  Menu,
  Moon,
  MoreHorizontal,
  NotebookPen,
  Settings,
  Sun,
  Users,
  Video,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { io } from 'socket.io-client';
import {
  apiJson,
  clearAuthSession,
  computeSessionRoomState,
  ensureSessionAccessToken,
  getStoredAuthUser,
  type ApiSessionDto,
} from '@/lib/apiClient';
import { useUIStore } from '@/stores/useUIStore';
import { getInitials } from '@/lib/utils';
import type { UserRole } from '@/types/domain';
import { BrandMark } from './PublicLayout';
import '@/workspace.css';
import '@/components/ui/desk.css';
import '@/components/ui/motion.css';
import { MotionToggle } from '@/components/ui/LearningVisual';
import { WorkspaceSearch } from '@/components/ui/WorkspaceSearch';
import '@/components/ui/professional.css';

export const WORKSPACE_NAV: Record<UserRole, { to: string; label: string; description: string }[]> =
  {
    student: [
      { to: '/student', label: 'Trang chủ', description: 'Việc cần làm và buổi học sắp tới' },
      {
        to: '/student/path',
        label: 'Lộ trình',
        description: 'Mục tiêu, đánh giá năng lực và kế hoạch học',
      },
      {
        to: '/student/booking',
        label: 'Lịch học',
        description: 'Chọn giáo viên, gửi lịch và vào lớp',
      },
      {
        to: '/student/homework',
        label: 'Bài tập',
        description: 'Làm bài được giao và xem nhận xét',
      },
      {
        to: '/student/progress',
        label: 'Kết quả',
        description: 'Điểm đánh giá và tiến bộ thực tế',
      },
      { to: '/student/vocab', label: 'Ôn từ vựng', description: 'Ôn từ đã học' },
      { to: '/student/lab', label: 'Luyện nghe & nói', description: 'Luyện tập với tài liệu học' },
      {
        to: '/student/billing',
        label: 'Học phí',
        description: 'Đăng ký gói và theo dõi thanh toán',
      },
    ],
    teacher: [
      {
        to: '/teacher',
        label: 'Trang chủ',
        description: 'Buổi học sắp tới và việc cần xử lý',
      },
      {
        to: '/teacher/students',
        label: 'Học viên',
        description: 'Duyệt lịch, quản lý lộ trình và giao bài',
      },
      {
        to: '/teacher/reports',
        label: 'Đánh giá',
        description: 'Nhận xét và ghi nhận năng lực học viên',
      },
      {
        to: '/teacher/availability',
        label: 'Hồ sơ & lịch rảnh',
        description: 'Thông tin giảng dạy và thời gian nhận lớp',
      },
      {
        to: '/teacher/earnings',
        label: 'Thù lao',
        description: 'Buổi dạy đã ghi nhận và bảng lương',
      },
    ],
    admin: [
      { to: '/admin', label: 'Tổng quan', description: 'Việc chờ xử lý và số liệu hệ thống' },
      { to: '/admin/teachers', label: 'Giáo viên', description: 'Mời giáo viên và duyệt hồ sơ' },
      { to: '/admin/students', label: 'Học viên', description: 'Hồ sơ và tình trạng học tập' },
      {
        to: '/admin/placement',
        label: 'Kiểm tra đầu vào',
        description: 'Quản lý đề và phân công chấm bài',
      },
      { to: '/admin/schedule', label: 'Lịch học', description: 'Theo dõi lịch toàn hệ thống' },
      {
        to: '/admin/courses',
        label: 'Khóa học & gói học',
        description: 'Nội dung khóa học, số buổi và học phí',
      },
      {
        to: '/admin/enrollments',
        label: 'Học phí',
        description: 'Xác nhận học phí và quản lý ghi danh',
      },
      { to: '/admin/settings', label: 'Cài đặt', description: 'Chính sách và nhật ký hoạt động' },
    ],
  };
interface Notification {
  id: string;
  title: string;
  body: string;
  readAt?: string;
  referenceType?: string;
}
function notificationTarget(role: UserRole, type?: string) {
  type = type?.toLowerCase();
  if (role === 'student')
    return /payment|invoice|enrollment/.test(type ?? '')
      ? '/student/billing'
      : /session|booking|lesson/.test(type ?? '')
        ? '/student/booking'
        : /assessment|placement|level/.test(type ?? '')
          ? '/student/path?tab=assessment'
          : '/student/path';
  if (role === 'teacher')
    return /report/.test(type ?? '') ? '/teacher/reports' : '/teacher/students';
  return /teacher/.test(type ?? '')
    ? '/admin/teachers'
    : /payment|invoice|enrollment/.test(type ?? '')
      ? '/admin/enrollments'
      : '/admin/placement';
}
const NAV_ICONS: Record<string, LucideIcon> = {
  '/student': House,
  '/student/path': BookOpen,
  '/student/booking': CalendarDays,
  '/student/homework': NotebookPen,
  '/student/progress': ChartNoAxesCombined,
  '/student/vocab': Languages,
  '/student/lab': Headphones,
  '/student/billing': Wallet,
  '/teacher': House,
  '/teacher/students': Users,
  '/teacher/reports': ClipboardCheck,
  '/teacher/availability': CalendarDays,
  '/teacher/earnings': Wallet,
  '/admin': House,
  '/admin/teachers': GraduationCap,
  '/admin/students': Users,
  '/admin/schedule': CalendarDays,
  '/admin/enrollments': Wallet,
  '/admin/courses': Library,
  '/admin/placement': NotebookPen,
  '/admin/settings': Settings,
};

export default function AppShell({ forcedRole }: { forcedRole?: UserRole }) {
  const location = useLocation();
  const moreRef = useRef<HTMLDetailsElement>(null);
  const accountRef = useRef<HTMLDetailsElement>(null);
  const notificationRef = useRef<HTMLDivElement>(null);
  const { theme, toggleTheme } = useUIStore();
  useEffect(() => {
    const updateVisibility = () => {
      document.documentElement.dataset.pageVisible = String(!document.hidden);
    };
    updateVisibility();
    document.addEventListener('visibilitychange', updateVisibility);
    return () => {
      document.removeEventListener('visibilitychange', updateVisibility);
      delete document.documentElement.dataset.pageVisible;
    };
  }, []);
  const [authUser, setAuthUser] = useState(getStoredAuthUser);
  const [ready, setReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notificationError, setNotificationError] = useState(false);
  const [classroom, setClassroom] = useState<string | null>(null);
  const role = authUser?.role ?? forcedRole ?? 'student';
  useEffect(() => {
    let cancelled = false;
    void ensureSessionAccessToken().then(() => {
      if (!cancelled) {
        setAuthUser(getStoredAuthUser());
        setReady(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    setMenuOpen(false);
    moreRef.current?.removeAttribute('open');
    accountRef.current?.removeAttribute('open');
    setNotificationsOpen(false);
    window.scrollTo(0, 0);
  }, [location.pathname, location.search]);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      const node = event.target as Node;
      if (!moreRef.current?.contains(node)) moreRef.current?.removeAttribute('open');
      if (!accountRef.current?.contains(node)) accountRef.current?.removeAttribute('open');
      if (!notificationRef.current?.contains(node)) setNotificationsOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        moreRef.current?.removeAttribute('open');
        accountRef.current?.removeAttribute('open');
        setMenuOpen(false);
        setNotificationsOpen(false);
      }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  useEffect(() => {
    if (!ready || !authUser) return;
    let cancelled = false;
    let socket: ReturnType<typeof io> | undefined;
    const load = async () => {
      const response = await apiJson<{ items: (Omit<Notification, 'id'> & { _id: string })[] }>(
        '/api/v1/notifications',
      );
      if (cancelled) return;
      setNotificationError(!response.ok);
      if (response.ok)
        setNotifications(response.data.items.map((item) => ({ ...item, id: item._id })));
      if (role !== 'admin') {
        const sessions = await apiJson<{ items: ApiSessionDto[] }>('/api/v1/sessions?limit=30');
        if (!cancelled && sessions.ok)
          setClassroom(
            sessions.data.items.find((item) => computeSessionRoomState(item).isOpen)?.id ?? null,
          );
      }
    };
    void load();
    void ensureSessionAccessToken(role).then((token) => {
      if (cancelled || !token) return;
      socket = io('/', { auth: { token } });
      socket.on('notification:new', () => void load());
      socket.on('classroom:session:updated', () => void load());
    });
    const timer = window.setInterval(() => void load(), 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      socket?.disconnect();
    };
  }, [ready, authUser, role]);
  if (!ready)
    return (
      <div role="status" className="workspace-loading">
        Đang mở không gian của bạn…
      </div>
    );
  if (!authUser)
    return (
      <Navigate
        replace
        to={'/auth/login?returnTo=' + encodeURIComponent(location.pathname + location.search)}
      />
    );
  if (forcedRole && forcedRole !== authUser.role)
    return <Navigate replace to={'/' + authUser.role} />;
  const items = WORKSPACE_NAV[role];
  const extraPaths =
    role === 'student'
      ? ['/student/progress', '/student/vocab', '/student/lab']
      : role === 'admin'
        ? ['/admin/courses', '/admin/placement', '/admin/settings']
        : [];
  const primaryItems = items.filter((item) => !extraPaths.includes(item.to));
  const extraItems = items.filter((item) => extraPaths.includes(item.to));
  const unread = notifications.filter((item) => !item.readAt).length;
  const logout = async () => {
    await apiJson('/api/v1/auth/logout', { method: 'POST' });
    clearAuthSession();
    window.location.assign('/auth/login');
  };
  const readAll = async () => {
    const response = await apiJson('/api/v1/notifications/read-all', { method: 'POST' });
    if (response.ok)
      setNotifications((current) =>
        current.map((item) => ({ ...item, readAt: new Date().toISOString() })),
      );
  };
  return (
    <div className={'workspace-shell workspace-' + role}>
      <a className="skip-content" href="#role-content">
        Đến nội dung chính
      </a>
      <header className="workspace-header">
        <div className="workspace-header-inner">
          <Link to={'/' + role} aria-label="Trang chủ" className="workspace-brand">
            <BrandMark />
            <span className="workspace-role-label">
              {
                {
                  student: 'KHÔNG GIAN HỌC VIÊN',
                  teacher: 'KHÔNG GIAN GIÁO VIÊN',
                  admin: 'QUẢN TRỊ ĐÀO TẠO',
                }[role]
              }
            </span>
          </Link>
          <nav
            aria-label="Điều hướng chính"
            className={'workspace-navigation' + (menuOpen ? ' is-open' : '')}
          >
            <div>
              {primaryItems.map((item) => {
                const Icon = NAV_ICONS[item.to] ?? BookOpen;
                return (
                  <NavLink
                    key={item.to}
                    end={item.to === '/' + role}
                    to={item.to}
                    onClick={() => setMenuOpen(false)}
                  >
                    <Icon size={17} strokeWidth={1.8} />
                    {item.label}
                  </NavLink>
                );
              })}
              {extraItems.length > 0 && (
                <details ref={moreRef} className="workspace-more">
                  <summary
                    className={
                      extraItems.some((item) => item.to === location.pathname) ? 'is-active' : ''
                    }
                  >
                    <MoreHorizontal size={18} />
                    Thêm
                    <ChevronDown size={13} />
                  </summary>
                  <div>
                    {extraItems.map((item) => {
                      const Icon = NAV_ICONS[item.to] ?? BookOpen;
                      return (
                        <NavLink key={item.to} to={item.to}>
                          <Icon size={18} />
                          {item.label}
                        </NavLink>
                      );
                    })}
                  </div>
                </details>
              )}
              <div className="workspace-mobile-extra">
                {extraItems.map((item) => {
                  const Icon = NAV_ICONS[item.to] ?? BookOpen;
                  return (
                    <NavLink key={item.to} to={item.to} onClick={() => setMenuOpen(false)}>
                      <Icon size={18} />
                      {item.label}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          </nav>
          <div className="workspace-utilities">
            <WorkspaceSearch
              items={WORKSPACE_NAV[role].map((item) => ({
                ...item,
                icon: NAV_ICONS[item.to] ?? BookOpen,
              }))}
            />
            {classroom && (
              <Link className="workspace-live-link" to={'/classroom/' + classroom}>
                <Video size={17} />
                Vào lớp
              </Link>
            )}
            <div className="relative" ref={notificationRef}>
              <button
                type="button"
                aria-label="Thông báo"
                aria-expanded={notificationsOpen}
                onClick={() => setNotificationsOpen(!notificationsOpen)}
              >
                <Bell size={19} />
                {unread > 0 && <span className="workspace-unread">{unread}</span>}
              </button>
              {notificationsOpen && (
                <section className="workspace-notifications" aria-label="Danh sách thông báo">
                  <div className="flex items-center justify-between gap-3">
                    <strong>Thông báo</strong>
                    {unread > 0 && (
                      <button type="button" onClick={() => void readAll()}>
                        Đánh dấu đã đọc
                      </button>
                    )}
                  </div>
                  {notificationError ? (
                    <p role="alert">Chưa tải được thông báo.</p>
                  ) : !notifications.length ? (
                    <p>Chưa có thông báo mới.</p>
                  ) : (
                    notifications.slice(0, 10).map((item) => (
                      <Link
                        key={item.id}
                        to={notificationTarget(role, item.referenceType)}
                        onClick={() => setNotificationsOpen(false)}
                      >
                        <strong>{item.title}</strong>
                        <span>{item.body}</span>
                      </Link>
                    ))
                  )}
                </section>
              )}
            </div>
            <details className="workspace-account-control" ref={accountRef}>
              <summary aria-label="Tài khoản">
                <span className="workspace-avatar">
                  {getInitials(authUser.fullName ?? authUser.email ?? 'U', 'U')}
                </span>
                <ChevronDown size={13} />
              </summary>
              <div className="workspace-account-menu">
                <strong>{authUser.fullName ?? authUser.email}</strong>
                <span>{authUser.email}</span>
                <small>
                  {{ student: 'Học viên', teacher: 'Giáo viên', admin: 'Quản trị viên' }[role]}
                </small>
                <button
                  type="button"
                  onClick={() => {
                    toggleTheme();
                    accountRef.current?.removeAttribute('open');
                  }}
                >
                  {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
                  {theme === 'light' ? 'Giao diện tối' : 'Giao diện sáng'}
                </button>
                <MotionToggle />
                <button type="button" onClick={() => void logout()}>
                  <LogOut size={17} />
                  Đăng xuất
                </button>
              </div>
            </details>
            <button
              type="button"
              className="workspace-menu-button"
              aria-label={menuOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {menuOpen ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      <main id="role-content" lang="vi" tabIndex={-1} className="workspace-content">
        <div id="page-body">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
