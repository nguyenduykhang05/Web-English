import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import { ActivityVisual, type ActivityVisualKind } from './LearningVisual';
import './desk.css';

export function DashboardDesk({ children, aside }: { children: ReactNode; aside: ReactNode }) {
  return (
    <div className="dashboard-desk">
      <div className="desk-main">{children}</div>
      <aside className="desk-rail" aria-label="Thông tin hỗ trợ">
        {aside}
      </aside>
    </div>
  );
}
export function DeskSection({
  title,
  description,
  children,
  action,
  id,
  icon: Icon,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  action?: ReactNode;
  id?: string;
  icon?: LucideIcon;
}) {
  return (
    <section className="desk-section" id={id}>
      <header className="desk-section-heading">
        <div>
          <h2>
            {Icon && <Icon size={19} strokeWidth={1.7} aria-hidden="true" />}
            {title}
          </h2>
          {description && <p>{description}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}
export function DeskLink({
  to,
  title,
  children,
  icon: Icon,
  count,
  visual,
}: {
  to: string;
  title: string;
  children: ReactNode;
  icon: LucideIcon;
  count?: number;
  visual?: ActivityVisualKind;
}) {
  return (
    <Link className="desk-link" to={to}>
      {visual ? (
        <ActivityVisual kind={visual} />
      ) : (
        <span className="desk-link-icon">
          <Icon size={20} strokeWidth={1.6} />
        </span>
      )}
      <span className="desk-link-copy">
        <strong>{title}</strong>
        <span>{children}</span>
      </span>
      {count !== undefined && <span className="desk-link-count">{count}</span>}
    </Link>
  );
}
