import { CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';
import { useUIStore } from '@/stores/useUIStore';

export function ToastViewport() {
  const { toasts, dismissToast } = useUIStore();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed right-4 bottom-4 left-4 sm:left-auto z-50 flex flex-col items-end gap-2.5 pointer-events-none"
    >
      {toasts.map((toast) => {
        const isError = toast.tone === 'danger';
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto w-full sm:w-[380px] max-w-full flex items-start gap-3 px-4 py-3.5 rounded-xl bg-white dark:bg-slate-800 border shadow-[0_8px_28px_rgba(31,42,68,0.12)] ${
              isError
                ? 'border-red-200 dark:border-red-800'
                : 'border-slate-200 dark:border-slate-700'
            }`}
          >
            <div className="mt-0.5 shrink-0">
              {toast.tone === 'success' ? (
                <CheckCircle2
                  className="h-[18px] w-[18px] text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
              ) : toast.tone === 'warning' || isError ? (
                <AlertTriangle
                  className={`h-[18px] w-[18px] ${isError ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}
                  aria-hidden="true"
                />
              ) : (
                <Info
                  className="h-[18px] w-[18px] text-blue-600 dark:text-blue-400"
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold leading-snug text-slate-800 dark:text-slate-100">
                {toast.title}
              </p>
              {toast.description && (
                <p className="mt-1 text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Đóng thông báo"
              className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
