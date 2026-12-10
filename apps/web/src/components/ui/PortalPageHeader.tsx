import type { ReactNode } from 'react';
import { CalendarDays } from 'lucide-react';
import { getStoredAuthUser } from '@/lib/apiClient';
import { WorkspaceHeading } from './Workspace';

export function PortalPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  const timezone = getStoredAuthUser()?.timezone || 'Asia/Ho_Chi_Minh';
  const now = new Date();
  return (
    <header className="portal-page-heading">
      <WorkspaceHeading
        title={title}
        description={description}
        action={
          <div className="portal-heading-actions">
            <time
              dateTime={new Intl.DateTimeFormat('en-CA', {
                timeZone: timezone,
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
              }).format(now)}
            >
              <CalendarDays size={14} aria-hidden="true" />
              {new Intl.DateTimeFormat('vi-VN', {
                timeZone: timezone,
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              }).format(now)}
            </time>
            {actions && <div className="admin-actions">{actions}</div>}
          </div>
        }
      />
    </header>
  );
}
