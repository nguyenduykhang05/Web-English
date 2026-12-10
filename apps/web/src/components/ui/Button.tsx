import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger' | 'white' | 'reward';
type ButtonSize = 'sm' | 'md' | 'lg' | 'hero';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  white: 'learning-button-white',
  reward: 'learning-button-reward',
  primary:
    'bg-[var(--primary)] text-white hover:bg-[var(--primary-hover)] border border-transparent',
  accent:
    'bg-[var(--primary)] text-white hover:bg-[var(--primary-hover)] border border-transparent',
  secondary:
    'learning-button-secondary bg-[var(--surface-elevated)] text-[var(--text-primary)] border border-[var(--border)] hover:bg-[var(--surface-hover)]',
  ghost:
    'bg-transparent text-ink-secondary hover:bg-hover hover:text-ink border border-transparent',
  danger:
    'bg-[var(--status-alert-bg)] text-[var(--status-alert-text)] border border-[var(--status-alert-border)] hover:opacity-90',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  hero: 'learning-button-hero min-h-11 px-5 py-2.5 text-base rounded-[8px] gap-2',
  sm: 'min-h-8 px-3 py-1.5 text-xs rounded-[6px] gap-1.5',
  md: 'min-h-9 px-4 py-2 text-sm rounded-[8px] gap-2',
  lg: 'min-h-10 px-5 py-2.5 text-sm rounded-[8px] gap-2',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  type = 'button',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'learning-button inline-flex items-center justify-center font-medium whitespace-nowrap ui-transition cursor-pointer select-none',
        'disabled:opacity-50 disabled:pointer-events-none',
        VARIANT_CLASSES[variant],
        (variant === 'primary' || variant === 'accent') && 'learning-button-primary',
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
