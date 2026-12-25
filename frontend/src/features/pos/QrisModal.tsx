import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import type { QrisCharge, Transaction } from '@/types/api';
import { formatRupiah, formatTime } from '@/lib/format';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { ConfirmModal } from '@/components/ui/ConfirmModal';

export function QrisModal({
  open,
  transaction,
  charge,
  loadingConfirm,
  loadingVoid,
  onConfirmPaid,
  onCancelOrder,
  onClose,
}: {
  open: boolean;
  transaction: Transaction | null;
  charge: QrisCharge | null;
  loadingConfirm: boolean;
  loadingVoid: boolean;
  onConfirmPaid: () => void;
  onCancelOrder: (reason: string) => void;
  onClose: () => void;
}) {
  const [confirmVoidOpen, setConfirmVoidOpen] = useState(false);

  if (!transaction) return null;

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Pembayaran QRIS Dinamis"
        subtitle={`No. Pesanan ${transaction.invoice_number}`}
        size="sm"
        hideClose={loadingConfirm || loadingVoid}
        footer={
          <div className="flex flex-col gap-2">
            <Button
              size="lg"
              variant="primary"
              className="w-full"
              loading={loadingConfirm}
              disabled={loadingVoid}
              onClick={onConfirmPaid}
            >
              <CheckCircle2 className="h-5 w-5" />
              Konfirmasi Lunas
            </Button>
            <Button
              size="md"
              variant="outline"
              className="w-full border-red-200 text-[#EF4444] hover:bg-red-50"
              disabled={loadingConfirm || loadingVoid}
              onClick={() => setConfirmVoidOpen(true)}
            >
              <XCircle className="h-4 w-4" />
              Batalkan Pesanan
            </Button>
          </div>
        }
      >
        <div className="flex flex-col items-center text-center">
          <p className="text-xs font-medium text-[#64748B]">Total Tagihan</p>
          <p className="mt-0.5 text-3xl font-bold tracking-tight text-[#0F172A] tabular-nums">
            {formatRupiah(charge?.amount ?? transaction.total_amount)}
          </p>

          <div className="my-5 flex w-full max-w-[252px] items-center justify-center rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
            {charge?.qris_string ? (
              <QRCodeSVG
                value={charge.qris_string}
                size={220}
                level="M"
                includeMargin
                style={{ width: '100%', maxWidth: '220px', height: 'auto' }}
              />
            ) : (
              <div className="flex aspect-square w-full max-w-[220px] items-center justify-center rounded-xl bg-[#F1F5F9] px-4 text-xs text-[#64748B]">
                QRIS dinamis belum tersedia. Pastikan payload statis dikonfigurasi di server.
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700 tabular-nums">
            <Clock className="h-3.5 w-3.5" />
            {charge?.expires_at
              ? `Berlaku s/d ${formatTime(charge.expires_at)} WIB`
              : 'Menunggu pembayaran pelanggan'}
          </div>

          <p className="mt-3 text-xs text-[#64748B]">
            Pastikan dana masuk di mutasi QRIS outlet sebelum menekan{' '}
            <span className="font-semibold text-[#0F172A]">Konfirmasi Lunas</span>.
          </p>
        </div>
      </Modal>

      <ConfirmModal
        open={confirmVoidOpen}
        onClose={() => setConfirmVoidOpen(false)}
        onConfirm={(reason) => {
          setConfirmVoidOpen(false);
          onCancelOrder(reason || 'Dibatalkan kasir di layar QRIS');
        }}
        title="Batalkan Pesanan QRIS?"
        description={`Pesanan ${transaction.invoice_number} akan di-void dan stok bahan baku akan dikembalikan otomatis ke inventori cabang.`}
        confirmLabel="Ya, Batalkan & Void"
        loading={loadingVoid}
        requireReason
        reasonLabel="Alasan Pembatalan"
        reasonPlaceholder="Contoh: Pelanggan batal pesan / ganti metode ke Cash"
      />
    </>
  );
}
