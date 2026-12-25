import { AlertCircle, CheckCircle2, Info, X, AlertTriangle } from 'lucide-react';
import { useUiStore, type ToastType } from '@/stores/uiStore';

const styles: Record<ToastType, { wrap: string; icon: typeof CheckCircle2; iconColor: string }> = {
  success: {
    wrap: 'border-emerald-200 bg-white',
    icon: CheckCircle2,
    iconColor: 'text-[#10B981]',
  },
  error: {
    wrap: 'border-red-200 bg-white',
    icon: AlertCircle,
    iconColor: 'text-[#EF4444]',
  },
  warning: {
    wrap: 'border-amber-200 bg-white',
    icon: AlertTriangle,
    iconColor: 'text-[#F59E0B]',
  },
  info: {
    wrap: 'border-blue-200 bg-white',
    icon: Info,
    iconColor: 'text-[#0A56C8]',
  },
};

export function ToastContainer() {
  const toasts = useUiStore((s) => s.toasts);
  const dismiss = useUiStore((s) => s.dismissToast);

  if (!toasts.length) return null;

  return (
    <div className="pointer-events-none fixed right-4 top-[calc(1rem+env(safe-area-inset-top))] z-[100] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2">
      {toasts.map((toast) => {
        const cfg = styles[toast.type];
        const Icon = cfg.icon;
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 shadow-lg transition-all duration-150 ${cfg.wrap}`}
          >
            <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${cfg.iconColor}`} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#0F172A]">{toast.title}</p>
              {toast.message && (
                <p className="mt-0.5 text-xs text-[#64748B] leading-snug">{toast.message}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              className="rounded-lg p-1 text-[#94A3B8] hover:bg-[#F1F5F9] hover:text-[#475569]"
              aria-label="Tutup notifikasi"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
