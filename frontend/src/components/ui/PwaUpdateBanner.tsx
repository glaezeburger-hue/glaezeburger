import { RefreshCw, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from './Button';

/**
 * Non-intrusive PWA update prompt.
 * Prevents silent mid-transaction reloads on cashier tablets.
 */
export function PwaUpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW() {
      // Service worker registered cleanly
    },
  });

  if (!needRefresh) return null;

  return (
    <div className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#0A56C8]/25 bg-white px-4 py-3 shadow-xl sm:inset-x-auto sm:left-4 sm:max-w-sm md:bottom-4 md:left-[88px]">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#0A56C8]">
          <RefreshCw className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-bold text-[#0F172A]">Pembaruan aplikasi tersedia</p>
          <p className="text-[11px] text-[#64748B]">
            Selesaikan transaksi aktif sebelum memperbarui.
          </p>
        </div>
      </div>

      <div className="flex w-full items-center gap-2 sm:w-auto">
        <Button
          variant="primary"
          size="sm"
          className="flex-1 sm:flex-none"
          onClick={() => updateServiceWorker(true)}
        >
          Perbarui Sekarang
        </Button>
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          aria-label="Tutup pemberitahuan"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
