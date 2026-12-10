import { Link, Outlet, useLocation } from 'react-router-dom';
import {
  Bell,
  ChartNoAxesCombined,
  Compass,
  History,
  NotebookPen,
  Receipt,
  User,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import './studentControlPanel.css';

interface ControlPanelItem {
  id: string;
  to: string;
  label: string;
  icon: LucideIcon;
  match: (pathname: string, tab: string | null) => boolean;
}

const CONTROL_PANEL_ITEMS: ControlPanelItem[] = [
  {
    id: 'profile',
    to: '/student/profile',
    label: 'Thông tin học viên',
    icon: User,
    match: (pathname) => pathname === '/student/profile',
  },
  {
    id: 'progress',
    to: '/student/progress',
    label: 'Năng lực & Đánh giá',
    icon: ChartNoAxesCombined,
    match: (pathname) => pathname === '/student/progress',
  },
  {
    id: 'plan',
    to: '/student/account/plan',
    label: 'Kế hoạch học 1-1',
    icon: Compass,
    match: (pathname) => pathname === '/student/account/plan',
  },
  {
    id: 'history',
    to: '/student/history',
    label: 'Lịch sử luyện tập',
    icon: History,
    match: (pathname) => pathname === '/student/history',
  },
  {
    id: 'homework',
    to: '/student/account/homework',
    label: 'Bài tập giáo viên giao',
    icon: NotebookPen,
    match: (pathname) => pathname === '/student/account/homework',
  },
  {
    id: 'notifications',
    to: '/student/notifications',
    label: 'Thông báo',
    icon: Bell,
    match: (pathname) => pathname === '/student/notifications',
  },
  {
    id: 'billing',
    to: '/student/billing',
    label: 'Gói học & Học phí',
    icon: Wallet,
    match: (pathname, tab) => pathname === '/student/billing' && tab !== 'invoices',
  },
  {
    id: 'invoices',
    to: '/student/billing?tab=invoices',
    label: 'Lịch sử mua hàng',
    icon: Receipt,
    match: (pathname, tab) => pathname === '/student/billing' && tab === 'invoices',
  },
];

export default function StudentDashboardShell() {
  const location = useLocation();
  const tab = new URLSearchParams(location.search).get('tab');

  return (
    <div className="scp-layout">
      <aside className="scp-rail" aria-label="Bảng điều khiển học viên">
        <p className="scp-rail-heading">Bảng điều khiển học viên</p>
        <nav className="scp-nav">
          {CONTROL_PANEL_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.match(location.pathname, tab);
            return (
              <Link
                key={item.id}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={cn('scp-nav-item', active && 'is-active')}
              >
                <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>

      <div className="scp-content">
        <Outlet />
      </div>
    </div>
  );
}
