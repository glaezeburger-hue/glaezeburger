import { useEffect, useMemo } from 'react';
import { Banknote, CheckCircle2, QrCode, WifiOff } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { PaymentMethod } from '@/types/api';
import { cn, formatRupiah } from '@/lib/format';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';

/**
 * Generate realistic Indonesian Rupiah cash suggestions strictly above total.
 */
function getSmartCashSuggestions(total: number): number[] {
  if (total <= 0) return [];
  const candidates = new Set<number>();

  const steps = [5000, 10000, 20000, 50000, 100000];
  for (const step of steps) {
    const rounded = Math.ceil(total / step) * step;
    if (rounded > total) {
      candidates.add(rounded);
    } else if (rounded === total && step >= 10000) {
      candidates.add(total + step);
    }
  }

  for (const bill of [50000, 100000, 150000, 200000]) {
    if (bill > total) candidates.add(bill);
  }

  return Array.from(candidates)
    .sort((a, b) => a - b)
    .slice(0, 4);
}

export function PaymentModal({
  open,
  onClose,
  total,
  itemCount,
  paymentMethod,
  cashReceived,
  isOnline,
  submitting,
  staticQrisPayload,
  onPaymentMethodChange,
  onCashReceivedChange,
  onConfirmPay,
}: {
  open: boolean;
  onClose: () => void;
  total: number;
  itemCount: number;
  paymentMethod: PaymentMethod;
  cashReceived: number | null;
  isOnline: boolean;
  submitting: boolean;
  staticQrisPayload?: string | null;
  onPaymentMethodChange: (method: PaymentMethod) => void;
  onCashReceivedChange: (amount: number | null) => void;
  onConfirmPay: () => void;
}) {
  const suggestions = useMemo(() => getSmartCashSuggestions(total), [total]);
  const hasCachedStaticQris = Boolean(staticQrisPayload && staticQrisPayload.trim().length >= 20);
  const qrisDisabledOffline = !isOnline && !hasCachedStaticQris;

  useEffect(() => {
    if (open && qrisDisabledOffline && paymentMethod === 'QRIS') {
      onPaymentMethodChange('Cash');
    }
  }, [open, qrisDisabledOffline, paymentMethod, onPaymentMethodChange]);

  const effectiveCash = cashReceived !== null && cashReceived > 0 ? cashReceived : total;
  const isCashShort =
    paymentMethod === 'Cash' && cashReceived !== null && cashReceived > 0 && cashReceived < total;
  const changeAmount =
    paymentMethod === 'Cash' && effectiveCash >= total ? Math.round(effectiveCash - total) : 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pilih Pembayaran"
      subtitle={`${itemCount} item pesanan`}
      size="sm"
      hideClose={submitting}
      footer={
        <div className="flex flex-col gap-2">
          <Button
            size="lg"
            variant="primary"
            className="w-full justify-between px-4 tabular-nums"
            disabled={isCashShort || (paymentMethod === 'QRIS' && qrisDisabledOffline)}
            loading={submitting}
            onClick={onConfirmPay}
          >
            <span className="flex items-center gap-2 text-sm font-semibold">
              {!isOnline ? (
                <WifiOff className="h-4 w-4" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              {isCashShort
                ? 'Uang Kurang'
                : !isOnline
                ? paymentMethod === 'QRIS'
                  ? 'Konfirmasi QRIS & Simpan Offline'
                  : 'Simpan Offline & Struk'
                : paymentMethod === 'QRIS'
                ? 'Tampilkan QRIS'
                : 'Selesaikan Pembayaran'}
            </span>
            <span className="rounded-lg bg-white/15 px-2.5 py-1 text-sm font-bold text-white tabular-nums">
              {formatRupiah(total)}
            </span>
          </Button>
          <Button variant="ghost" className="w-full" disabled={submitting} onClick={onClose}>
            Kembali ke Pesanan
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {!isOnline && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p className="leading-relaxed">
              {hasCachedStaticQris ? (
                <>
                  <strong>Mode Offline:</strong> QRIS Dinamis membutuhkan internet. Gunakan{' '}
                  <strong>Tunai (Cash)</strong> atau <strong>QRIS Statis</strong> (verifikasi manual).
                </>
              ) : (
                <>
                  <strong>Mode Offline:</strong> QRIS Dinamis membutuhkan koneksi internet.
                  Silakan gunakan <strong>Tunai (Cash)</strong> — struk sementara tetap dicetak.
                </>
              )}
            </p>
          </div>
        )}

        {/* Big Total Display */}
        <div className="rounded-2xl bg-[#F8FAFC] px-4 py-4 text-center">
          <p className="text-xs font-medium text-[#64748B]">Total Pembayaran</p>
          <p className="mt-0.5 text-3xl font-bold tracking-tight text-[#0F172A] tabular-nums">
            {formatRupiah(total)}
          </p>
        </div>

        {/* Method Selection */}
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onPaymentMethodChange('Cash')}
            className={cn(
              'flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 text-xs font-bold transition-colors',
              paymentMethod === 'Cash'
                ? 'border-[#0A56C8] bg-[#EFF6FF] text-[#0A56C8]'
                : 'border-[#E2E8F0] bg-white text-[#475569] hover:border-[#CBD5E1]'
            )}
          >
            <Banknote className="h-5 w-5" />
            Tunai (Cash)
          </button>

          <button
            type="button"
            disabled={qrisDisabledOffline}
            onClick={() => onPaymentMethodChange('QRIS')}
            className={cn(
              'flex min-h-[64px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              paymentMethod === 'QRIS'
                ? 'border-[#0A56C8] bg-[#EFF6FF] text-[#0A56C8]'
                : 'border-[#E2E8F0] bg-white text-[#475569] hover:border-[#CBD5E1]'
            )}
          >
            <QrCode className="h-5 w-5" />
            {!isOnline && hasCachedStaticQris ? 'QRIS Statis' : 'QRIS Dinamis'}
          </button>
        </div>

        {/* Smart Cash Controls */}
        {paymentMethod === 'Cash' ? (
          <div className="space-y-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#334155]">
                Uang Diterima (Rp)
              </label>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={cashReceived ?? ''}
                onChange={(e) =>
                  onCashReceivedChange(e.target.value === '' ? null : Number(e.target.value))
                }
                placeholder={`Default Uang Pas (${formatRupiah(total)})`}
                className="min-h-[48px] w-full rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-4 text-base font-bold text-[#0F172A] tabular-nums placeholder:text-sm placeholder:font-normal placeholder:text-[#94A3B8] focus:border-[#0A56C8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A56C8]/15"
              />
            </div>

            {/* Smart Cash Nominal Chips */}
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-[#64748B]">Pilihan Cepat</p>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                <button
                  type="button"
                  onClick={() => onCashReceivedChange(total)}
                  className={cn(
                    'flex min-h-[44px] items-center justify-center rounded-xl border px-2 text-xs font-bold transition-colors tabular-nums',
                    cashReceived === total || cashReceived === null
                      ? 'border-[#0A56C8] bg-[#EFF6FF] text-[#0A56C8]'
                      : 'border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]'
                  )}
                >
                  Pas
                </button>
                {suggestions.map((nom) => (
                  <button
                    key={nom}
                    type="button"
                    onClick={() => onCashReceivedChange(nom)}
                    className={cn(
                      'flex min-h-[44px] items-center justify-center rounded-xl border px-2 text-[11px] font-semibold transition-colors tabular-nums',
                      cashReceived === nom
                        ? 'border-[#0A56C8] bg-[#EFF6FF] text-[#0A56C8]'
                        : 'border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]'
                    )}
                  >
                    {formatRupiah(nom).replace('Rp ', '')}
                  </button>
                ))}
              </div>
            </div>

            {/* Live Change Display */}
            <div
              className={cn(
                'flex items-center justify-between rounded-xl px-4 py-3 text-sm tabular-nums',
                isCashShort
                  ? 'border border-red-200 bg-red-50 text-red-700'
                  : 'border border-emerald-200 bg-emerald-50 text-emerald-700'
              )}
            >
              <span className="font-semibold">
                {isCashShort ? 'Uang Kurang' : 'Kembalian'}
              </span>
              <span className="text-base font-bold">
                {isCashShort
                  ? formatRupiah(total - (cashReceived ?? 0))
                  : formatRupiah(changeAmount)}
              </span>
            </div>
          </div>
        ) : !isOnline && hasCachedStaticQris ? (
          <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-center">
            <div className="mx-auto w-full max-w-[210px] rounded-xl border border-[#E2E8F0] bg-white p-2.5">
              <QRCodeSVG
                value={staticQrisPayload!}
                size={190}
                level="M"
                style={{ width: '100%', maxWidth: '190px', height: 'auto' }}
              />
            </div>
            <p className="text-xs leading-relaxed text-amber-800">
              Pelanggan harus mengetik nominal <strong>{formatRupiah(total)}</strong> manual.
              Verifikasi mutasi masuk di HP merchant sebelum menekan konfirmasi.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-blue-100 bg-[#EFF6FF] px-4 py-3 text-xs leading-relaxed text-[#1E40AF]">
            QRIS dinamis sesuai nominal <strong>{formatRupiah(total)}</strong> akan dibuat otomatis
            setelah kamu menekan <strong>Tampilkan QRIS</strong>.
          </div>
        )}
      </div>
    </Modal>
  );
}
