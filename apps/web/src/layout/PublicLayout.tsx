import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import {
  BookOpen,
  Globe,
  GraduationCap,
  Home,
  Menu,
  Moon,
  Route,
  Shapes,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useUIStore } from '@/stores/useUIStore';
import { getStoredAuthUser } from '@/lib/apiClient';
import { learningEntry } from '@/lib/learningDestinations';
import { AuthPresentation } from '@/components/ui/AuthPresentation';
import '@/school.css';

export function MascotSvg({ className = 'brand-mascot' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 56 56" aria-hidden="true">
      <path
        d="M10 6h36a8 8 0 0 1 8 8v22a8 8 0 0 1-8 8H28l-9 8v-8h-9a8 8 0 0 1-8-8V14a8 8 0 0 1 8-8z"
        fill="#2A62E0"
      />
      <circle cx="20" cy="22" r="4.5" fill="#fff" />
      <circle cx="36" cy="22" r="4.5" fill="#fff" />
      <circle cx="21" cy="23" r="2.2" fill="#1F2A44" />
      <circle cx="37" cy="23" r="2.2" fill="#1F2A44" />
      <path
        d="M21 32c3 3.5 11 3.5 14 0"
        fill="none"
        stroke="#fff"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BrandMark() {
  const centerName = import.meta.env.VITE_CENTER_NAME?.trim() || 'WebEnglish';
  return (
    <span className="brand-mark inline-flex items-center gap-2.5">
      <MascotSvg className="brand-mascot" />
      <span className="school-wordmark">{centerName}</span>
    </span>
  );
}

export default function PublicLayout() {
  const { theme, toggleTheme, lang, toggleLang } = useUIStore();
  const vi = lang === 'vi';
  const [open, setOpen] = useState(false);
  const { pathname, hash } = useLocation();
  const menuButton = useRef<HTMLButtonElement>(null);
  const user = getStoredAuthUser();
  const nav = [
    { to: '/', label: vi ? 'Trang chủ' : 'Home', icon: Home, active: pathname === '/' && !hash },
    {
      to: '/#how-it-works',
      label: vi ? 'Cách học' : 'How it works',
      icon: Route,
      active: pathname === '/' && hash === '#how-it-works',
    },
    {
      to: '/#packages',
      label: vi ? 'Khóa học' : 'Courses',
      icon: BookOpen,
      active: pathname === '/' && hash === '#packages',
    },
    {
      to: '/#teachers',
      label: vi ? 'Giáo viên' : 'Teachers',
      icon: GraduationCap,
      active: pathname === '/' && hash === '#teachers',
    },
    {
      to: '/#activities',
      label: vi ? 'Góc luyện tập' : 'Practice',
      icon: Shapes,
      active: pathname === '/' && hash === '#activities',
    },
    {
      to: '/families',
      label: vi ? 'Phụ huynh' : 'Families',
      icon: Users,
      active: pathname === '/families',
    },
  ];
  useEffect(() => {
    setOpen(false);
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    else window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname, hash]);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        menuButton.current?.focus();
      }
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [open]);
  const navLinks = nav.map(({ to, label, icon: Icon, active }) => (
    <Link
      to={to}
      key={to}
      onClick={() => setOpen(false)}
      aria-current={active ? 'page' : undefined}
    >
      <Icon aria-hidden="true" />
      {label}
    </Link>
  ));
  const themeLabel =
    theme === 'light'
      ? vi
        ? 'Giao diện tối'
        : 'Dark theme'
      : vi
        ? 'Giao diện sáng'
        : 'Light theme';
  const ThemeIcon = theme === 'light' ? Moon : Sun;
  return (
    <div className="school-public">
      <a className="skip-content" href="#public-content">
        {vi ? 'Đến nội dung chính' : 'Skip to content'}
      </a>
      <header className="school-header">
        <div className="school-container school-header-row">
          <Link to="/">
            <BrandMark />
            <span className="sr-only">{vi ? ' – Trang chủ' : ' – Home'}</span>
          </Link>
          <nav className="school-nav" aria-label={vi ? 'Điều hướng chính' : 'Main navigation'}>
            {navLinks}
          </nav>
          <div className="school-header-actions">
            <button
              className="school-language"
              type="button"
              onClick={toggleLang}
              aria-label={vi ? 'Switch to English' : 'Chuyển sang tiếng Việt'}
            >
              <Globe aria-hidden="true" />
              {lang.toUpperCase()}
            </button>
            <Link className="school-signin" to={learningEntry(undefined, user)}>
              {user ? (vi ? 'Góc của tôi' : 'My space') : vi ? 'Đăng nhập' : 'Sign in'}
            </Link>
            <button
              ref={menuButton}
              className="school-menu-toggle"
              type="button"
              aria-expanded={open}
              aria-controls="school-mobile-menu"
              aria-label={open ? (vi ? 'Đóng menu' : 'Close menu') : vi ? 'Mở menu' : 'Open menu'}
              onClick={() => setOpen(!open)}
            >
              {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
            </button>
          </div>
        </div>
        {open && (
          <nav
            id="school-mobile-menu"
            className="school-mobile-menu"
            aria-label={vi ? 'Menu di động' : 'Mobile menu'}
          >
            {navLinks}
            <button type="button" onClick={toggleLang}>
              <Globe aria-hidden="true" />
              {vi ? 'English' : 'Tiếng Việt'}
            </button>
            <button type="button" onClick={toggleTheme}>
              <ThemeIcon aria-hidden="true" />
              {themeLabel}
            </button>
          </nav>
        )}
      </header>
      <main id="public-content" tabIndex={-1}>
        {pathname.startsWith('/auth/') ? (
          <AuthPresentation>
            <Outlet />
          </AuthPresentation>
        ) : (
          <Outlet />
        )}
      </main>
      <footer className="school-footer">
        <div className="school-container public-footer-grid">
          <div className="public-footer-intro">
            <Link to="/">
              <BrandMark />
            </Link>
            <p>
              {vi
                ? 'Không gian học tiếng Anh 1 kèm 1. Kết nối giáo viên, lộ trình và việc luyện tập theo mục tiêu của bạn.'
                : 'Your space for one-to-one English. Connecting your teacher, learning path, and practice around your goals.'}
            </p>
          </div>
          <div>
            <h2>{vi ? 'KHÁM PHÁ VIỆC HỌC' : 'EXPLORE YOUR LEARNING'}</h2>
            <nav aria-label={vi ? 'Khám phá cuối trang' : 'Explore learning'}>
              <Link to="/#how-it-works">
                {vi ? 'Cách học tại WebEnglish' : 'How WebEnglish works'}
              </Link>
              <Link to="/families#packages">{vi ? 'Gói học' : 'Plans'}</Link>
              <Link to="/families#teachers">{vi ? 'Giáo viên' : 'Teachers'}</Link>
              <Link to="/#activities">{vi ? 'Góc luyện tập' : 'Practice corner'}</Link>
            </nav>
          </div>
          <div>
            <h2>{vi ? 'THÔNG TIN HỮU ÍCH' : 'USEFUL INFORMATION'}</h2>
            <nav aria-label={vi ? 'Liên kết cuối trang' : 'Footer navigation'}>
              <Link to="/families">{vi ? 'Dành cho phụ huynh' : 'For families'}</Link>
              <Link to="/legal/privacy">{vi ? 'Quyền riêng tư' : 'Privacy'}</Link>
              <Link to="/legal/terms">{vi ? 'Điều khoản sử dụng' : 'Terms of use'}</Link>
              <Link to={learningEntry(undefined, user)}>
                {vi ? 'Đăng nhập tài khoản' : 'Sign in to your account'}
              </Link>
            </nav>
          </div>
        </div>
        <div className="school-container public-footer-bottom">
          <span>
            © {new Date().getFullYear()} WebEnglish ·{' '}
            {vi ? 'Học theo cách phù hợp với bạn.' : 'Learn in a way that fits you.'}
          </span>
          <button type="button" onClick={toggleTheme}>
            <ThemeIcon aria-hidden="true" />
            {themeLabel}
          </button>
        </div>
      </footer>
    </div>
  );
}
