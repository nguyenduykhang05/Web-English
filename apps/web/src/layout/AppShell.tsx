import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  Braces,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  ClipboardCheck,
  GraduationCap,
  Headphones,
  History,
  House,
  Languages,
  Library,
  LogOut,
  Menu,
  Minimize2,
  Moon,
  NotebookPen,
  Receipt,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Bot,
  Sun,
  User,
  Users,
  Video,
  Wallet,
  Wrench,
  X,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { io } from 'socket.io-client';
import {
  apiJson,
  clearAuthSession,
  computeSessionRoomState,
  ensureSessionAccessToken,
  getStoredAuthUser,
  setAccessToken,
  setStoredAuthUser,
  type ApiSessionDto,
} from '@/lib/apiClient';
import {
  DEV_TEST_ACCOUNTS,
  SHOW_DEV_TEST_ACCOUNTS,
  type DevTestAccount,
} from '@/lib/devTestAccounts';
import {
  resolveEffectiveTheme,
  useUIStore,
  type FontScale,
  type ThemeMode,
} from '@/stores/useUIStore';
import { getInitials } from '@/lib/utils';
import type { UserRole } from '@/types/domain';
import { MascotSvg } from './PublicLayout';
import '@/workspace.css';
import '@/components/ui/desk.css';
import '@/components/ui/motion.css';
import { MotionToggle } from '@/components/ui/LearningVisual';
import { WorkspaceSearch } from '@/components/ui/WorkspaceSearch';
import '@/components/ui/professional.css';
import './appSidebar.css';

export const WORKSPACE_NAV: Record<UserRole, { to: string; label: string; description: string }[]> =
  {
    student: [
      { to: '/student', label: 'Trang chủ', description: 'Việc cần làm và buổi học sắp tới' },
      {
        to: '/student/path',
        label: 'Khóa học',
        description: 'Khóa học & lộ trình 1-1: đăng ký mở khóa và học từng chặng',
      },
      {
        to: '/student/vocab',
        label: 'Ôn tập',
        description: 'Ôn thẻ từ vựng SRS, ngữ pháp CEFR và từ vựng theo chủ đề',
      },
      {
        to: '/student/booking',
        label: 'Lớp học 1-1',
        description: 'Lịch học, bài tập giáo viên giao và kế hoạch 1-1',
      },
      {
        to: '/student/lab',
        label: 'Phòng luyện tập',
        description: 'Nghe chép, phát âm IPA, chấm Writing AI và tra từ nhanh',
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
        label: 'Học viên & Lộ trình',
        description: 'Duyệt lịch, lập lộ trình cá nhân hóa và giao bài',
      },
      {
        to: '/teacher/final-review',
        label: 'Đánh giá cuối khóa',
        description: 'Đánh giá tiếp thu, chấm test cuối khóa và gửi phụ huynh',
      },
      {
        to: '/teacher/reports',
        label: 'Nhận xét & Đầu vào',
        description: 'Báo cáo sau buổi học và chấm bài đầu vào',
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
      {
        to: '/admin/quality',
        label: 'Chất lượng giảng dạy',
        description: 'Cảnh báo chất lượng và chỉ số đánh giá giáo viên',
      },
      {
        to: '/admin/automation',
        label: 'Tự động hóa',
        description: 'Nhắc lịch, báo cáo định kỳ và đối soát webhook',
      },
      {
        to: '/admin/ai',
        label: 'Trợ lý AI',
        description: 'Kiểm duyệt đề xuất và phân tích năng lực AI',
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
  '/student/tools': Wrench,
  '/student/history': History,
  '/student/grammar': Braces,
  '/student/billing': Wallet,
  '/teacher': House,
  '/teacher/students': Users,
  '/teacher/final-review': ClipboardCheck,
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
  '/admin/quality': ShieldCheck,
  '/admin/automation': Workflow,
  '/admin/ai': Bot,
  '/admin/settings': Settings,
};

export default function AppShell({ forcedRole }: { forcedRole?: UserRole }) {
  const location = useLocation();
  const accountRef = useRef<HTMLDetailsElement>(null);
  const notificationRef = useRef<HTMLDivElement>(null);
  const {
    theme,
    setTheme,
    fontScale,
    setFontScale,
    zenMode,
    setZenMode,
    setPreviewRole,
    pushToast,
  } = useUIStore();
  const effectiveTheme = resolveEffectiveTheme(theme);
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
  const [dueVocabCount, setDueVocabCount] = useState(0);
  const [switchingRole, setSwitchingRole] = useState<UserRole | null>(null);
  const role = authUser?.role ?? forcedRole ?? 'student';

  const switchTestAccount = async (acc: DevTestAccount) => {
    setSwitchingRole(acc.role);
    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: acc.email, password: acc.password }),
      });
      if (!res.ok) {
        pushToast({ tone: 'danger', title: 'Không thể chuyển tài khoản test' });
        setSwitchingRole(null);
        return;
      }
      const payload = (await res.json()) as {
        data?: {
          accessToken?: string;
          user?: {
            id?: string;
            email?: string;
            fullName?: string;
            role?: UserRole;
            timezone?: string;
            locale?: string;
          };
        };
      };
      const nextRole = payload.data?.user?.role ?? acc.role;
      if (payload.data?.accessToken) {
        setAccessToken(payload.data.accessToken);
      }
      setStoredAuthUser({
        id: payload.data?.user?.id,
        email: payload.data?.user?.email,
        fullName: payload.data?.user?.fullName,
        role: nextRole,
        timezone: payload.data?.user?.timezone,
        locale: payload.data?.user?.locale,
      });
      setPreviewRole(nextRole);
      accountRef.current?.removeAttribute('open');
      window.location.assign('/' + nextRole);
    } catch {
      pushToast({ tone: 'danger', title: 'Không thể chuyển tài khoản test' });
      setSwitchingRole(null);
    }
  };
  useEffect(() => {
    let cancelled = false;
    const handleExpired = () => {
      if (!cancelled) {
        setAuthUser(null);
      }
    };
    window.addEventListener('auth-session-expired', handleExpired);
    void ensureSessionAccessToken().then(() => {
      if (!cancelled) {
        setAuthUser(getStoredAuthUser());
        setReady(true);
      }
    });
    return () => {
      cancelled = true;
      window.removeEventListener('auth-session-expired', handleExpired);
    };
  }, []);
  useEffect(() => {
    setMenuOpen(false);
    accountRef.current?.removeAttribute('open');
    setNotificationsOpen(false);
    setZenMode(false);
    window.scrollTo(0, 0);
  }, [location.pathname, location.search, setZenMode]);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      const node = event.target as Node;
      if (!accountRef.current?.contains(node)) accountRef.current?.removeAttribute('open');
      if (!notificationRef.current?.contains(node)) setNotificationsOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        accountRef.current?.removeAttribute('open');
        setMenuOpen(false);
        setNotificationsOpen(false);
        if (!document.querySelector('[role="dialog"]')) {
          setZenMode(false);
        }
      }
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  }, [setZenMode]);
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
      if (role === 'student') {
        const stats = await apiJson<{ dueVocabCount?: number }>('/api/v1/practice/stats');
        if (!cancelled && stats.ok) setDueVocabCount(stats.data.dueVocabCount ?? 0);
      }
    };
    const refreshSrs = () => {
      if (role !== 'student') return;
      void apiJson<{ dueVocabCount?: number }>('/api/v1/practice/stats').then((stats) => {
        if (!cancelled && stats.ok) setDueVocabCount(stats.data.dueVocabCount ?? 0);
      });
    };
    window.addEventListener('practice-srs-updated', refreshSrs);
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
      window.removeEventListener('practice-srs-updated', refreshSrs);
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
      ? ['/student/lab']
      : role === 'admin'
        ? ['/admin/quality', '/admin/automation', '/admin/ai', '/admin/settings']
        : [];
  const primaryItems = items.filter((item) => !extraPaths.includes(item.to));
  const extraItems = items.filter((item) => extraPaths.includes(item.to));
  const searchItems = [
    ...WORKSPACE_NAV[role].map((item) => ({
      ...item,
      icon: NAV_ICONS[item.to] ?? BookOpen,
    })),
    ...(role === 'student'
      ? [
          {
            to: '/student/profile',
            label: 'Thông tin học viên',
            description: 'Hồ sơ năng lực, mục tiêu học tập và phụ huynh',
            icon: User,
          },
          {
            to: '/student/progress',
            label: 'Năng lực & Đánh giá',
            description: 'Hồ sơ 7 kỹ năng và nhận xét từ giảng viên',
            icon: ChartNoAxesCombined,
          },
          {
            to: '/student/vocab?tab=grammar',
            label: 'Ngữ pháp & Từ vựng CEFR',
            description: 'Ôn tập ngữ pháp A1–C2, từ vựng chủ đề và thi vượt cấp',
            icon: Braces,
          },
          {
            to: '/student/booking?tab=homework',
            label: 'Bài tập giáo viên giao',
            description: 'Làm bài được giao và xem nhận xét trong Lớp học 1-1',
            icon: NotebookPen,
          },
          {
            to: '/student/booking?tab=plan',
            label: 'Kế hoạch học 1-1',
            description: 'Theo dõi chặng học được giáo viên xác nhận',
            icon: CalendarDays,
          },
          {
            to: '/student/lab?tab=ipa',
            label: 'Phát âm IPA',
            description: 'Luyện 44 âm IPA chuẩn trong Phòng luyện tập',
            icon: Headphones,
          },
          {
            to: '/student/lab?tab=tools',
            label: 'Công cụ AI & Tra từ',
            description: 'Chấm IELTS Writing AI và tra cứu từ vựng nhanh',
            icon: Wrench,
          },
          {
            to: '/student/history',
            label: 'Lịch sử luyện tập',
            description: 'Nhật ký luyện tập ngữ pháp và thi vượt cấp',
            icon: History,
          },
          {
            to: '/student/billing',
            label: 'Gói học & Học phí',
            description: 'Đăng ký gói và theo dõi thanh toán',
            icon: Wallet,
          },
        ]
      : []),
  ];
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
  const roleCaption = {
    student: 'Không gian học viên',
    teacher: 'Không gian giáo viên',
    admin: 'Quản trị đào tạo',
  }[role];
  const centerName = import.meta.env.VITE_CENTER_NAME?.trim() || 'WebEnglish';
  const topExtraPaths =
    role === 'admin' ? ['/admin/quality', '/admin/automation', '/admin/ai', '/admin/settings'] : [];
  const topItems = items.filter((item) => !topExtraPaths.includes(item.to));
  const topExtras = items.filter((item) => topExtraPaths.includes(item.to));

  return (
    <div className={'workspace-shell has-top-nav workspace-' + role}>
      <a className="skip-content" href="#role-content">
        Đến nội dung chính
      </a>

      {/* Left sidebar (fixed on desktop for Admin/Teacher; slide-in drawer on mobile) */}
      <aside
        aria-label="Menu điều hướng di động"
        className={'ws-sidebar' + (menuOpen ? ' is-open' : '')}
      >
        <div className="ws-sidebar-header">
          <Link
            to={'/' + role}
            aria-label="Trang chủ"
            className="ws-sidebar-brand"
            onClick={() => setMenuOpen(false)}
          >
            <MascotSvg className="brand-mascot" />
            <div className="ws-sidebar-brand-copy">
              <span className="school-wordmark">{centerName}</span>
              <span className="ws-role-caption">{roleCaption}</span>
            </div>
          </Link>

          <button
            type="button"
            className="ws-sidebar-close"
            aria-label="Đóng thanh điều hướng"
            onClick={() => setMenuOpen(false)}
          >
            <X size={16} />
          </button>
        </div>

        <nav aria-label="Điều hướng di động" className="ws-sidebar-nav">
          <div className="ws-nav-group">
            {primaryItems.map((item) => {
              const Icon = NAV_ICONS[item.to] ?? BookOpen;
              return (
                <NavLink
                  key={item.to}
                  end={item.to === '/' + role}
                  to={item.to}
                  aria-label={item.label}
                  className="ws-nav-item"
                  onClick={() => setMenuOpen(false)}
                >
                  <Icon size={18} strokeWidth={1.8} />
                  <span className="ws-nav-label">{item.label}</span>
                  {item.to === '/student/vocab' && dueVocabCount > 0 && (
                    <span className="workspace-nav-badge" title="Thẻ từ vựng tới hạn ôn">
                      {dueVocabCount}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </div>

          {extraItems.length > 0 && (
            <>
              <div className="ws-nav-divider" role="separator" />
              <div className="ws-nav-group">
                {extraItems.map((item) => {
                  const Icon = NAV_ICONS[item.to] ?? BookOpen;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      aria-label={item.label}
                      className="ws-nav-item"
                      onClick={() => setMenuOpen(false)}
                    >
                      <Icon size={18} strokeWidth={1.8} />
                      <span className="ws-nav-label">{item.label}</span>
                    </NavLink>
                  );
                })}
              </div>
            </>
          )}
        </nav>

        <div className="ws-sidebar-footer">
          {role === 'student' && (
            <>
              <NavLink
                to="/student/profile"
                aria-label="Bảng điều khiển học viên"
                className="ws-nav-item"
                onClick={() => setMenuOpen(false)}
              >
                <User size={18} strokeWidth={1.8} />
                <span className="ws-nav-label">Bảng điều khiển học viên</span>
              </NavLink>
              <NavLink
                to="/student/billing"
                aria-label="Gói học & Học phí"
                className="ws-nav-item"
                onClick={() => setMenuOpen(false)}
              >
                <Wallet size={18} strokeWidth={1.8} />
                <span className="ws-nav-label">Gói học &amp; Học phí</span>
              </NavLink>
            </>
          )}
          {
            <div className="ws-sidebar-user">
              <span className="workspace-avatar">
                {getInitials(authUser.fullName ?? authUser.email ?? 'U', 'U')}
              </span>
              <div className="ws-sidebar-user-meta">
                <strong>{authUser.fullName ?? authUser.email}</strong>
                <span>{role === 'admin' ? 'Quản trị viên' : role === 'teacher' ? 'Giáo viên' : 'Học viên'}</span>
              </div>
            </div>
          }

          <button
            type="button"
            className="ws-footer-btn"
            aria-label={
              effectiveTheme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'
            }
            onClick={() => setTheme(effectiveTheme === 'dark' ? 'light' : 'dark')}
          >
            {effectiveTheme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            <span className="ws-nav-label">
              {effectiveTheme === 'dark' ? 'Giao diện sáng' : 'Giao diện tối'}
            </span>
          </button>

          <button
            type="button"
            className="ws-footer-btn"
            aria-label="Đăng xuất"
            onClick={() => void logout()}
          >
            <LogOut size={18} />
            <span className="ws-nav-label">Đăng xuất</span>
          </button>
        </div>
      </aside>

      {menuOpen && (
        <button
          type="button"
          className="ws-sidebar-backdrop"
          aria-label="Đóng thanh điều hướng"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <div className="ws-main-column">
        <header className="ws-topbar">
          <div className="ws-topbar-inner">
            <div className="ws-topbar-left">
              <button
                type="button"
                className="workspace-menu-button"
                aria-label={menuOpen ? 'Đóng menu điều hướng' : 'Mở menu điều hướng'}
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen(!menuOpen)}
              >
                {menuOpen ? <X size={18} /> : <Menu size={18} />}
              </button>
              <Link to={'/' + role} aria-label="Trang chủ" className="ws-sidebar-brand">
                <MascotSvg className="brand-mascot" />
                <div className="ws-sidebar-brand-copy">
                  <span className="school-wordmark">{centerName}</span>
                  <span className="ws-role-caption">{roleCaption}</span>
                </div>
              </Link>
            </div>

            {
              <nav aria-label="Điều hướng chính" className="ws-topnav">
                {topItems.map((item) => {
                  const Icon = NAV_ICONS[item.to] ?? BookOpen;
                  return (
                    <NavLink
                      key={item.to}
                      end={item.to === '/' + role}
                      to={item.to}
                      className="ws-topnav-item"
                    >
                      <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
                      <span>{item.label}</span>
                      {item.to === '/student/vocab' && dueVocabCount > 0 && (
                        <span className="workspace-nav-badge" title="Thẻ từ vựng tới hạn ôn">
                          {dueVocabCount}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
                {topExtras.length > 0 && (
                  <details
                    className="workspace-nav-more"
                    onBlur={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                        event.currentTarget.open = false;
                    }}
                  >
                    <summary
                      className={
                        'ws-topnav-item' +
                        (topExtras.some((item) => location.pathname.startsWith(item.to))
                          ? ' is-active'
                          : '')
                      }
                    >
                      <Settings size={16} aria-hidden="true" /> <span>Vận hành</span>
                      <ChevronDown size={13} aria-hidden="true" />
                    </summary>
                    <div className="workspace-nav-more-menu">
                      {topExtras.map((item) => {
                        const Icon = NAV_ICONS[item.to] ?? Settings;
                        return (
                          <NavLink
                            key={item.to}
                            to={item.to}
                            onClick={(event) =>
                              event.currentTarget.closest('details')?.removeAttribute('open')
                            }
                          >
                            <Icon size={17} aria-hidden="true" />
                            <span>
                              <strong>{item.label}</strong>
                              <small>{item.description}</small>
                            </span>
                          </NavLink>
                        );
                      })}
                    </div>
                  </details>
                )}
              </nav>
            }

            <div className="workspace-utilities">
              <WorkspaceSearch items={searchItems} />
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
                    {role === 'student' && (
                      <Link
                        to="/student/notifications"
                        onClick={() => setNotificationsOpen(false)}
                        className="text-xs font-semibold text-accent"
                      >
                        Xem tất cả thông báo →
                      </Link>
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
                  {role === 'student' && (
                    <div className="ws-account-links">
                      <Link
                        to="/student/profile"
                        onClick={() => accountRef.current?.removeAttribute('open')}
                      >
                        <User size={15} />
                        <span>Thông tin học viên</span>
                      </Link>
                      <Link
                        to="/student/progress"
                        onClick={() => accountRef.current?.removeAttribute('open')}
                      >
                        <ChartNoAxesCombined size={15} />
                        <span>Năng lực &amp; Đánh giá</span>
                      </Link>
                      <Link
                        to="/student/history"
                        onClick={() => accountRef.current?.removeAttribute('open')}
                      >
                        <History size={15} />
                        <span>Lịch sử luyện tập</span>
                      </Link>
                      <Link
                        to="/student/billing"
                        onClick={() => accountRef.current?.removeAttribute('open')}
                      >
                        <ShoppingBag size={15} />
                        <span>Mua gói</span>
                      </Link>
                      <Link
                        to="/student/billing?tab=invoices"
                        onClick={() => accountRef.current?.removeAttribute('open')}
                      >
                        <Receipt size={15} />
                        <span>Lịch sử mua hàng</span>
                      </Link>
                    </div>
                  )}
                  <div className="workspace-pref-section">
                    <span className="workspace-pref-label">Giao diện</span>
                    <div className="workspace-pref-pills" role="group" aria-label="Giao diện">
                      {(
                        [
                          { id: 'light', label: 'Sáng' },
                          { id: 'dark', label: 'Tối' },
                          { id: 'system', label: 'Theo máy' },
                        ] as { id: ThemeMode; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={theme === opt.id}
                          onClick={() => setTheme(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="workspace-pref-section">
                    <span className="workspace-pref-label">Cỡ chữ</span>
                    <div className="workspace-pref-pills" role="group" aria-label="Cỡ chữ">
                      {(
                        [
                          { id: 'sm', label: 'Nhỏ' },
                          { id: 'md', label: 'Vừa' },
                          { id: 'lg', label: 'Lớn' },
                        ] as { id: FontScale; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={fontScale === opt.id}
                          onClick={() => setFontScale(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {SHOW_DEV_TEST_ACCOUNTS && (
                    <div className="workspace-pref-section">
                      <span className="workspace-pref-label">Chuyển nhanh (Test)</span>
                      <div
                        className="workspace-pref-pills"
                        role="group"
                        aria-label="Chuyển nhanh tài khoản test"
                      >
                        {DEV_TEST_ACCOUNTS.map((acc) => (
                          <button
                            key={acc.role}
                            type="button"
                            disabled={switchingRole !== null}
                            aria-pressed={
                              authUser.role === acc.role && authUser.email === acc.email
                            }
                            onClick={() => void switchTestAccount(acc)}
                          >
                            {switchingRole === acc.role ? '…' : acc.shortLabel}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <MotionToggle />
                  <button type="button" onClick={() => void logout()}>
                    <LogOut size={17} />
                    Đăng xuất
                  </button>
                </div>
              </details>
            </div>
          </div>
        </header>

        <main id="role-content" lang="vi" tabIndex={-1} className="workspace-content">
          <div id="page-body">
            <Outlet />
          </div>
        </main>
      </div>

      {zenMode && (
        <button
          type="button"
          className="workspace-zen-exit"
          onClick={() => setZenMode(false)}
          aria-label="Tắt chế độ Zen"
        >
          <Minimize2 size={16} aria-hidden="true" />
          <span>Tắt Zen</span>
        </button>
      )}
    </div>
  );
}
