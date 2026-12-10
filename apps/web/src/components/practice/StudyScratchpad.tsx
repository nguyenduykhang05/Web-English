import { useEffect, useState } from 'react';
import { Check, Copy, NotebookPen, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export interface StudyScratchpadProps {
  storageKey: string;
  contextTitle: string;
  open: boolean;
  onClose: () => void;
  lang: 'vi' | 'en';
}

export function StudyScratchpad({
  storageKey,
  contextTitle,
  open,
  onClose,
  lang,
}: StudyScratchpadProps) {
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      setText(localStorage.getItem(storageKey) ?? '');
    } catch {
      setText('');
    }
    setCopied(false);
  }, [storageKey]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleChange = (nextValue: string) => {
    setText(nextValue);
    try {
      localStorage.setItem(storageKey, nextValue);
    } catch {
      // ignore storage quota errors
    }
  };

  const handleCopy = async () => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleClear = () => {
    handleChange('');
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label={lang === 'vi' ? 'Sổ tay ghi chú' : 'Study scratchpad'}
      className="fixed inset-y-0 right-0 z-50 w-full max-w-[380px] bg-surface border-l border-hairline shadow-2xl flex flex-col"
    >
      <div className="flex items-start justify-between gap-3 p-4 border-b border-hairline">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="p-2 rounded-[6px] bg-subtle text-ink-secondary border border-hairline shrink-0">
            <NotebookPen className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-ink">
              {lang === 'vi' ? 'Sổ tay ghi chú nhanh' : 'Study scratchpad'}
            </h2>
            <p className="text-xs text-ink-muted truncate">{contextTitle}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={lang === 'vi' ? 'Đóng sổ tay' : 'Close scratchpad'}
          className="p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-subtle cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 p-4 flex flex-col gap-2 min-h-0">
        <textarea
          value={text}
          onChange={(e) => handleChange(e.target.value)}
          placeholder={
            lang === 'vi'
              ? 'Ghi lại ví dụ, cụm từ hay hoặc câu hỏi để trao đổi với giáo viên ở buổi 1-1 tới...'
              : 'Jot down example sentences, collocations, or questions for your next 1-on-1 session...'
          }
          className="flex-1 w-full resize-none rounded-[8px] border border-hairline bg-subtle p-3 text-sm text-ink leading-relaxed focus:outline-none focus:border-[var(--primary)]"
        />
        <p className="text-[11px] text-ink-muted">
          {lang === 'vi' ? 'Đã tự động lưu trên thiết bị này.' : 'Saved automatically on this device.'}
        </p>
      </div>

      <div className="flex items-center justify-between gap-2 p-4 border-t border-hairline bg-subtle/30">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={!text}
          onClick={handleClear}
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{lang === 'vi' ? 'Xoá ghi chú' : 'Clear'}</span>
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!text.trim()}
          onClick={() => void handleCopy()}
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          ) : (
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>
            {copied
              ? lang === 'vi'
                ? 'Đã sao chép'
                : 'Copied'
              : lang === 'vi'
                ? 'Sao chép'
                : 'Copy'}
          </span>
        </Button>
      </div>
    </div>
  );
}
