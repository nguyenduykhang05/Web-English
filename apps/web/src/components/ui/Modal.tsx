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
      className="learning-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--modal-backdrop)]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={cn(
          'learning-modal-panel w-full bg-surface border border-hairline rounded-[12px] shadow-[0_24px_48px_rgba(0,0,0,0.45)] overflow-hidden',
          maxWidthClass,
        )}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-hairline">
          <div>
            <h2
              id="modal-heading"
              className="text-lg font-semibold text-ink leading-tight"
            >
              {title}
            </h2>
            {subtitle && <p className="mt-1 text-sm font-normal text-ink-secondary">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="h-8 w-8 rounded-[6px] border border-transparent flex items-center justify-center text-ink-secondary hover:text-ink hover:bg-hover ui-transition cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-6 max-h-[80dvh] overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
