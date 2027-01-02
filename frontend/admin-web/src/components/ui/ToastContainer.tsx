'use client';

import { useToastStore, type ToastPriority } from '@/store/toastStore';

const ACCENT_BAR: Record<ToastPriority, string> = {
  success: 'bg-emerald-500',
  error: 'bg-rose-500',
  warning: 'bg-amber-500',
  info: 'bg-[#3760F8]',
};

const TITLE_COLOR: Record<ToastPriority, string> = {
  success: 'text-slate-900',
  error: 'text-rose-700',
  warning: 'text-amber-700',
  info: 'text-slate-900',
};

export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed top-5 right-5 z-[9999] flex flex-col gap-2.5 w-[340px] max-w-[calc(100vw-2.5rem)] pointer-events-none print:hidden"
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => dismiss(t.id)}
          className="pointer-events-auto group relative flex items-start justify-between gap-3 w-full text-left bg-white rounded-[10px] border border-slate-200/80 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.16)] pl-4 pr-4 py-3.5 overflow-hidden transition-all duration-200 hover:shadow-[0_16px_36px_-8px_rgba(15,23,42,0.2)] cursor-pointer animate-in fade-in slide-in-from-right-4"
        >
          {/* Left Priority Accent Bar (no profile icon, matching clean minimal card) */}
          <span
            className={`absolute left-0 top-2.5 bottom-2.5 w-1 rounded-r-full ${ACCENT_BAR[t.priority]}`}
          />

          <div className="min-w-0 flex-1 pl-1">
            <div className={`text-[13px] font-semibold leading-snug ${TITLE_COLOR[t.priority]}`}>
              {t.title}
            </div>
            <p className="text-[12px] text-slate-500 leading-snug mt-0.5 break-words">
              {t.message}
            </p>
          </div>

          <span className="text-[10.5px] font-medium text-slate-400 shrink-0 mt-0.5 tabular-nums">
            Just now
          </span>
        </button>
      ))}
    </div>
  );
}
