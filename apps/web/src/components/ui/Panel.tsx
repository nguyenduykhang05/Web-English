import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface PanelProps extends HTMLAttributes<HTMLElement> {
  children: ReactNode;
  className?: string;
  padded?: boolean;
  soft?: boolean;
}

export function Panel({ children, className, padded = true, soft = false, ...props }: PanelProps) {
  return (
    <section
      {...props}
      className={cn(
        'learning-card border-2 border-hairline rounded-[var(--radius-card)] ui-transition',
        soft ? 'surface-bezel' : 'bg-surface',
        padded && 'p-5 sm:p-6',
        className,
      )}
    >
      {children}
    </section>
  );
}
