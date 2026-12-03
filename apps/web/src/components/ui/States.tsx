import type { ReactNode } from 'react';
import { AlertCircle, type LucideIcon } from 'lucide-react';
import { Button } from './Button';
import { EmptyArtwork } from './SectionBanner';

export function LoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="workspace-loading space-y-3" aria-busy="true" aria-label="Đang tải dữ liệu">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="workspace-skeleton h-14 rounded-[var(--radius-md)] bg-subtle" />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  action,
  icon,
}: {
  title: string;
  hint: string;
  action?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div className="workspace-empty-state flex flex-col items-center justify-center text-center py-10 px-4 rounded-[var(--radius-md)] bg-subtle/70">
      <EmptyArtwork icon={icon} />
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="mt-1 text-xs text-ink-secondary max-w-sm">{hint}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-[var(--radius-md)] bg-[var(--status-alert-bg)] text-[var(--status-alert-text)] border border-[var(--status-alert-border)]"
    >
      <div className="flex items-center gap-2.5 text-sm">
        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Thử lại
        </Button>
      )}
    </div>
  );
}
