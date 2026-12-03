import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ModalProps {
  open?: boolean;
  isOpen?: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  maxWidthClass?: string;
}

export function Modal({
  open,
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  maxWidthClass = 'max-w-lg',
}: ModalProps) {
  const isModalOpen = open ?? isOpen ?? false;

  useEffect(() => {
    if (!isModalOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isModalOpen, onClose]);

  if (!isModalOpen) return null;

  return (
    <div
      className="learning-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          'learning-modal-panel w-full bg-surface border-2 border-hairline rounded-[28px] shadow-[0_20px_60px_rgba(31,42,68,0.28)] overflow-hidden',
          maxWidthClass,
        )}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b-2 border-[var(--learning-line)]">
          <div>
            <h2
              id="modal-heading"
              className="text-[22px] sm:text-[25px] font-extrabold text-ink leading-tight"
            >
              {title}
            </h2>
            {subtitle && <p className="mt-1 text-sm font-bold text-ink-secondary">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="h-10 w-10 rounded-full border-2 border-hairline flex items-center justify-center text-ink-secondary hover:text-ink hover:bg-subtle ui-transition cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-6 max-h-[80dvh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
