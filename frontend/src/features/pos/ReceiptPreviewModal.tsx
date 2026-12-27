import { useState } from 'react';
import { Printer } from 'lucide-react';
import type { ReceiptPayload } from '@/types/api';
import { formatQrisReceiptStatus, formatRupiah } from '@/lib/format';
import { printerService } from '@/services/printer/bluetoothPrinter';
import { useUiStore } from '@/stores/uiStore';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';

export function ReceiptPreviewModal({
  open,
  receipt,
  onClose,
}: {
  open: boolean;
  receipt: ReceiptPayload | null;
  onClose: () => void;
}) {
  const [printing, setPrinting] = useState(false);
  const toast = useUiStore((s) => s.toast);

  if (!receipt) return null;

  const opts = {
    showLogo: receipt.receipt_options?.show_logo ?? true,
    showNotes: receipt.receipt_options?.show_notes ?? true,
    showSocial: receipt.receipt_options?.show_social ?? true,
    showCashier: receipt.receipt_options?.show_cashier ?? true,
    paperWidth: receipt.receipt_options?.paper_width ?? '58mm',
    copies: receipt.receipt_options?.copies ?? 1,
  };

  const handlePrint = async () => {
    setPrinting(true);
    try {
      if (!printerService.isConnected()) {
        const auto =
          printerService.hasSavedPrinter() && printerService.supportsAutoConnect()
            ? await printerService.autoConnect({ attempts: 1 })
            : { success: false, error: '' };
        if (!auto.success) {
          const manual = await printerService.connect();
          if (!manual.success) {
            toast({
              type: 'warning',
              title: 'Printer belum terhubung',
              message: manual.error || 'Hubungkan printer Bluetooth VSC MP-58A.',
            });
            return;
          }
        }
      }

      const res = await printerService.printReceipt(receipt);
      if (res.success) {
        toast({ type: 'success', title: 'Struk berhasil dicetak' });
      } else {
        toast({ type: 'error', title: 'Gagal mencetak struk', message: res.error });
      }
    } finally {
      setPrinting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Preview Struk Thermal (${opts.paperWidth})`}
      subtitle={`${receipt.invoice_number}${opts.copies > 1 ? ` • ${opts.copies}x rangkap` : ''}`}
      size="sm"
      footer={
        <div className="flex items-center gap-2.5">
          <Button variant="outline" className="flex-1" onClick={onClose}>
            Tutup
          </Button>
          <Button variant="primary" className="flex-1" loading={printing} onClick={handlePrint}>
            <Printer className="h-4 w-4" />
            {opts.copies > 1 ? `Cetak (${opts.copies}x)` : 'Cetak Struk'}
          </Button>
        </div>
      }
    >
      <div
        className={`mx-auto w-full rounded-xl border border-[#CBD5E1] bg-white p-4 font-mono text-[11px] leading-snug text-[#0F172A] shadow-inner ${
          opts.paperWidth === '80mm' ? 'max-w-[340px]' : 'max-w-[280px]'
        }`}
      >
        <div className="text-center">
          {opts.showLogo && receipt.logo_url && (
            <img
              src={receipt.logo_url}
              alt={receipt.brand_name}
              className="mx-auto mb-1.5 h-10 w-10 object-contain grayscale"
            />
          )}
          <p className="text-sm font-bold">{receipt.brand_name}</p>
          <p className="text-[10px]">{receipt.branch?.receipt_header || receipt.receipt_header}</p>
          <p>{receipt.branch?.name || receipt.branch_name}</p>
          {(receipt.branch?.address || receipt.branch_address) && (
            <p className="text-[10px]">{receipt.branch?.address || receipt.branch_address}</p>
          )}
          <p className="text-[10px]">{receipt.branch?.city || receipt.branch_city}</p>
          {receipt.branch?.phone && <p className="text-[10px]">Tel: {receipt.branch.phone}</p>}
        </div>

        <div className="my-2 border-t border-dashed border-slate-400" />
        {receipt.is_offline_temp && (
          <div className="mb-2 rounded-lg border border-amber-400 bg-amber-50 px-2 py-1 text-center text-[10px] font-bold uppercase tracking-wide text-amber-800">
            STRUK SEMENTARA • MENUNGGU SINKRON
          </div>
        )}
        <div className="space-y-0.5">
          <div className="flex justify-between gap-2">
            <span>No.</span>
            <span className="text-right">{receipt.invoice_number}</span>
          </div>
          {receipt.local_invoice && receipt.server_invoice && (
            <div className="flex justify-between gap-2 text-[10px] text-slate-600">
              <span>Ref. Offline</span>
              <span className="text-right">{receipt.local_invoice}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>Tgl</span>
            <span>{receipt.created_at}</span>
          </div>
          {opts.showCashier && (
            <div className="flex justify-between">
              <span>Kasir</span>
              <span>{receipt.cashier}</span>
            </div>
          )}
          {receipt.customer_name && (
            <div className="flex justify-between">
              <span>Nama</span>
              <span>{receipt.customer_name}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>Bayar</span>
            <span>{receipt.payment_method}</span>
          </div>
        </div>

        <div className="my-2 border-t border-dashed border-slate-400" />
        <div className="space-y-1.5">
          {receipt.items.map((item, idx) => (
            <div key={idx}>
              <p className="font-bold">{item.product_name}</p>
              {item.variations.map((v, vi) => (
                <div key={vi} className="flex justify-between pl-2 text-[10px]">
                  <span>
                    {v.price_modifier < 0 ? '-' : '+'} {v.option}
                  </span>
                  {v.price_modifier !== 0 && <span>{formatRupiah(v.price_modifier)}</span>}
                </div>
              ))}
              {item.addons.map((a, ai) => (
                <div key={ai} className="flex justify-between pl-2 text-[10px]">
                  <span>
                    * {a.quantity > 1 ? `${a.quantity}x ` : ''}
                    {a.name}
                  </span>
                  {a.price > 0 && <span>+{formatRupiah(a.price * a.quantity)}</span>}
                </div>
              ))}
              {opts.showNotes && item.notes && <p className="pl-2 text-[10px]">Catatan: {item.notes}</p>}
              <div className="flex justify-between pl-2 tabular-nums">
                <span>
                  {item.quantity}x {formatRupiah(item.price)}
                </span>
                <span>{formatRupiah(item.subtotal)}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="my-2 border-t border-dashed border-slate-400" />
        <div className="space-y-0.5 tabular-nums">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatRupiah(receipt.subtotal)}</span>
          </div>
          {receipt.discount_amount > 0 && (
            <div className="flex justify-between">
              <span>Diskon</span>
              <span>-{formatRupiah(receipt.discount_amount)}</span>
            </div>
          )}
          {receipt.voucher_discount_amount > 0 && (
            <div className="flex justify-between">
              <span>Voucher ({receipt.voucher_code})</span>
              <span>-{formatRupiah(receipt.voucher_discount_amount)}</span>
            </div>
          )}
          {receipt.tax_amount > 0 && (
            <div className="flex justify-between">
              <span>PB1 ({receipt.tax_rate}%)</span>
              <span>{formatRupiah(receipt.tax_amount)}</span>
            </div>
          )}
        </div>

        <div className="my-2 border-y border-double border-slate-700 py-1">
          <div className="flex justify-between text-xs font-bold tabular-nums">
            <span>TOTAL</span>
            <span>{formatRupiah(receipt.total_amount)}</span>
          </div>
        </div>

        {receipt.payment_method.toUpperCase() === 'CASH' ? (
          <div className="space-y-0.5 tabular-nums">
            <div className="flex justify-between">
              <span>Tunai</span>
              <span>{formatRupiah(receipt.cash_received)}</span>
            </div>
            <div className="flex justify-between font-bold">
              <span>Kembali</span>
              <span>{formatRupiah(receipt.change_amount)}</span>
            </div>
          </div>
        ) : (
          <div className="flex justify-between font-bold">
            <span>Status</span>
            <span>{formatQrisReceiptStatus(receipt.payment_status)}</span>
          </div>
        )}

        <div className="mt-3 border-t border-dotted border-slate-400 pt-2 text-center text-[10px]">
          <p>{receipt.branch?.receipt_footer || receipt.receipt_footer}</p>
          {opts.showSocial && (
            <p>
              IG &amp; TikTok:{' '}
              {receipt.branch?.receipt_instagram || receipt.receipt_instagram || '@glaezeburger'}
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
