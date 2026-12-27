import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronUp,
  Minus,
  Pencil,
  Plus,
  ShoppingBag,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { authApi, posApi } from '@/api/endpoints';
import type { OrderChannel } from '@/types/api';
import { cn, formatRupiah } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';
import { getItemUnitPrice, useCartStore } from '@/stores/cartStore';
import { useUiStore } from '@/stores/uiStore';
import { canIncrementCartItem, type StockReservationPool } from './stockEngine';
import { Button } from '@/components/ui/Button';

const CHANNELS: Array<{ value: OrderChannel; label: string }> = [
  { value: 'takeaway', label: 'Takeaway' },
  { value: 'dine_in', label: 'Dine-in' },
  { value: 'gofood', label: 'GoFood' },
  { value: 'grabfood', label: 'GrabFood' },
  { value: 'shopeefood', label: 'ShopeeFood' },
];

export function CartPanel({
  onProceedToPayment,
  onCloseDrawer,
  stockPool,
}: {
  onProceedToPayment: () => void;
  onCloseDrawer?: () => void;
  stockPool?: StockReservationPool;
}) {
  const activeBranch = useAuthStore((s) => s.activeBranch);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const user = useAuthStore((s) => s.user);
  const isCashier = user?.role === 'cashier';
  const items = useCartStore((s) => s.items);
  const customerName = useCartStore((s) => s.customerName);
  const orderChannel = useCartStore((s) => s.orderChannel);
  const discountType = useCartStore((s) => s.discountType);
  const discountValue = useCartStore((s) => s.discountValue);
  const voucherCode = useCartStore((s) => s.voucherCode);
  const updateQty = useCartStore((s) => s.updateQty);
  const updateNotes = useCartStore((s) => s.updateNotes);
  const setCustomerName = useCartStore((s) => s.setCustomerName);
  const setOrderChannel = useCartStore((s) => s.setOrderChannel);
  const setDiscount = useCartStore((s) => s.setDiscount);
  const setVoucher = useCartStore((s) => s.setVoucher);
  const clearCart = useCartStore((s) => s.clearCart);
  const getTotals = useCartStore((s) => s.getTotals);

  const toast = useUiStore((s) => s.toast);
  const isOnline = useUiStore((s) => s.isOnline);

  const [promoOpen, setPromoOpen] = useState(false);
  const [voucherInput, setVoucherInput] = useState('');
  const [validatingVoucher, setValidatingVoucher] = useState(false);

  const settingsQuery = useQuery({
    queryKey: ['settings', typeof activeBranchId === 'number' ? activeBranchId : null],
    enabled: isOnline,
    staleTime: 30_000,
    queryFn: async () => (await authApi.getSettings()).data,
  });

  const totals = getTotals();
  const hasPromo = totals.discountAmount > 0 || totals.voucherDiscountAmount > 0;
  const maxCashierDiscountPct = Number(settingsQuery.data?.max_cashier_discount_percent ?? 100);
  const effectiveDiscountPct = totals.subtotal > 0 ? (totals.discountAmount / totals.subtotal) * 100 : 0;
  const cashierDiscountExceeded =
    isCashier && totals.discountAmount > 0 && maxCashierDiscountPct < 100 && effectiveDiscountPct > maxCashierDiscountPct + 0.01;

  const handleApplyVoucher = async () => {
    const code = voucherInput.trim().toUpperCase();
    if (!code) return;
    if (!items.length) {
      toast({ type: 'warning', title: 'Keranjang masih kosong' });
      return;
    }
    if (!isOnline) {
      toast({ type: 'warning', title: 'Validasi voucher butuh koneksi online' });
      return;
    }

    setValidatingVoucher(true);
    try {
      const res = await posApi.validateVoucher({
        voucher_code: code,
        cart_subtotal: totals.subtotal,
        cart_items: items.map((i) => ({ id: i.productId })),
      });
      setVoucher(res.data.voucher_code, res.data.discount_amount);
      setVoucherInput('');
      toast({
        type: 'success',
        title: `Voucher ${res.data.voucher_code} dipakai`,
        message: `Hemat ${formatRupiah(res.data.discount_amount)}`,
      });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Voucher tidak valid',
        message: err instanceof Error ? err.message : 'Periksa kode voucher.',
      });
    } finally {
      setValidatingVoucher(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-x-hidden bg-white">
      {/* Header */}
      <div className="shrink-0 space-y-2.5 border-b border-[#F1F5F9] px-4 pt-3.5 pb-3">
        <div className="relative flex items-center justify-center">
          <div className="min-w-0 px-9 text-center">
            <h2 className="text-base font-bold tracking-tight text-[#0F172A]">
              Ringkasan Pesanan
            </h2>
            <p className="text-[11px] font-semibold text-[#0A56C8] tabular-nums">
              {activeBranch?.code ?? 'POS'} • {totals.itemCount} item aktif
            </p>
          </div>
          {items.length > 0 && (
            <button
              type="button"
              onClick={clearCart}
              title="Kosongkan keranjang"
              className="absolute right-0 flex h-8 w-8 items-center justify-center rounded-full text-[#94A3B8] hover:bg-red-50 hover:text-[#EF4444]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          {onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              aria-label="Tutup keranjang"
              className="absolute left-0 flex h-8 w-8 items-center justify-center rounded-full text-[#64748B] hover:bg-[#F1F5F9]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Customer Name (left) + Order Channel (right, default Takeaway) */}
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <input
              type="text"
              maxLength={20}
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Nama Pelanggan"
              className="min-h-[40px] w-full rounded-full border border-[#E2E8F0] bg-[#F1F5F9] pl-3.5 pr-8 text-base font-medium text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#0A56C8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A56C8]/15 sm:text-xs"
            />
            <Pencil className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
          </div>

          <div className="relative w-[124px] shrink-0">
            <select
              value={orderChannel}
              onChange={(e) => setOrderChannel(e.target.value as OrderChannel)}
              className="min-h-[40px] w-full appearance-none rounded-full border border-[#E2E8F0] bg-[#F8FAFC] pl-3 pr-7 text-base font-semibold text-[#0F172A] focus:border-[#0A56C8] focus:outline-none sm:text-xs"
            >
              {CHANNELS.map((ch) => (
                <option key={ch.value} value={ch.value}>
                  {ch.label}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
          </div>
        </div>
      </div>

      {/* Spacious Cart Item List with inline notes */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-2 scrollbar-thin">
        {items.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center text-center text-[#94A3B8]">
            <div className="mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F1F5F9]">
              <ShoppingBag className="h-6 w-6 stroke-[1.6]" />
            </div>
            <p className="text-sm font-semibold text-[#475569]">Keranjang kosong</p>
            <p className="mt-0.5 text-xs">Ketuk menu untuk menambah pesanan.</p>
          </div>
        ) : (
          <div className="divide-y divide-[#F1F5F9]">
            {items.map((item) => {
              const unitPrice = getItemUnitPrice(item);
              const incCheck = stockPool
                ? canIncrementCartItem(item, stockPool)
                : { allowed: true, maxMore: 9999 };
              const subText = [
                ...item.variations.map((v) => v.shortName || v.optionName),
                ...item.addons.map((a) => (a.quantity > 1 ? `${a.quantity}x ${a.name}` : a.name)),
              ].join(', ');

              return (
                <div key={item.signature} className="flex gap-3 py-3">
                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-[#F1F5F9]">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.productName}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[10px] font-bold text-[#94A3B8]">
                        GB
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate text-[13px] font-semibold text-[#0F172A]">
                        {item.productName}
                      </p>
                      <span className="shrink-0 text-[13px] font-bold text-[#0F172A] tabular-nums">
                        {formatRupiah(unitPrice * item.quantity)}
                      </span>
                    </div>

                    {subText && (
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[#64748B]">
                        {subText}
                      </p>
                    )}

                    {/* Inline Notes (replaces Delete button) + circular (- qty +) */}
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <div className="relative min-w-0 flex-1">
                        <input
                          type="text"
                          maxLength={255}
                          value={item.notes}
                          onChange={(e) => updateNotes(item.signature, e.target.value)}
                          placeholder="Catatan item..."
                          className="h-9 w-full rounded-lg border border-transparent bg-[#F8FAFC] px-2.5 text-base text-[#334155] placeholder:text-[#94A3B8] transition-colors hover:border-[#E2E8F0] focus:border-[#0A56C8] focus:bg-white focus:outline-none sm:h-8 sm:text-[11px]"
                        />
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateQty(item.signature, -1)}
                          className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] hover:bg-[#E2E8F0]"
                          aria-label="Kurangi"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="min-w-[20px] text-center text-xs font-bold text-[#0F172A] tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={!incCheck.allowed}
                          title={!incCheck.allowed ? incCheck.reason : 'Tambah'}
                          onClick={() => {
                            if (!incCheck.allowed) {
                              toast({
                                type: 'warning',
                                title: 'Batas stok tercapai',
                                message: incCheck.reason,
                              });
                              return;
                            }
                            updateQty(item.signature, 1);
                          }}
                          className="flex h-10 w-10 items-center justify-center rounded-full bg-[#0A56C8] text-white hover:bg-[#0844A0] disabled:cursor-not-allowed disabled:bg-[#E2E8F0] disabled:text-[#94A3B8]"
                          aria-label="Tambah"
                        >
                          <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Minimal Elevated Footer: Collapsible Promo/Voucher + Totals + Pay Button */}
      <div className="shrink-0 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-1 lg:pb-3">
        <div className="space-y-2.5 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 shadow-sm">
          {/* Collapsible Promo / Diskon / Voucher Dropdown */}
          <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
            <button
              type="button"
              onClick={() => setPromoOpen((v) => !v)}
              className="flex min-h-[38px] w-full items-center justify-between px-3 text-xs font-semibold text-[#334155] transition-colors hover:bg-[#F8FAFC]"
            >
              <span className="flex items-center gap-1.5">
                <Tag className={cn('h-3.5 w-3.5', hasPromo ? 'text-[#10B981]' : 'text-[#64748B]')} />
                {hasPromo
                  ? `Promo aktif (-${formatRupiah(totals.discountAmount + totals.voucherDiscountAmount)})`
                  : 'Tambah Diskon / Voucher'}
              </span>
              {promoOpen ? (
                <ChevronUp className="h-4 w-4 text-[#64748B]" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[#64748B]" />
              )}
            </button>

            {promoOpen && (
              <div className="space-y-2.5 border-t border-[#F1F5F9] p-3">
                {/* Manual Discount */}
                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                    Diskon Manual
                  </p>
                  <div className="flex gap-1.5">
                    <select
                      value={discountType ?? ''}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (!v) setDiscount(null, 0);
                        else setDiscount(v as 'nominal' | 'percentage', discountValue);
                      }}
                      className="h-10 w-[104px] rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-base font-semibold text-[#0F172A] sm:h-9 sm:w-[96px] sm:text-xs"
                    >
                      <option value="">Tidak ada</option>
                      <option value="nominal">Rp</option>
                      <option value="percentage">%</option>
                    </select>
                    {discountType && (
                      <input
                        type="number"
                        min={0}
                        max={discountType === 'percentage' ? 100 : undefined}
                        value={discountValue || ''}
                        onChange={(e) => setDiscount(discountType, Number(e.target.value || 0))}
                        placeholder={discountType === 'percentage' ? '0–100' : 'Nominal Rp'}
                        className="h-10 min-w-0 flex-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-base font-semibold tabular-nums focus:border-[#0A56C8] focus:outline-none sm:h-9 sm:text-xs"
                      />
                    )}
                  </div>
                  {cashierDiscountExceeded && (
                    <p className="text-[11px] font-semibold text-[#EF4444]">
                      Maksimal diskon kasir adalah {maxCashierDiscountPct}%. Kurangi diskon atau minta otorisasi Owner.
                    </p>
                  )}
                </div>

                {/* Voucher Code */}
                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                    Kode Voucher
                  </p>
                  {voucherCode ? (
                    <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                      <span>{voucherCode} (-{formatRupiah(totals.voucherDiscountAmount)})</span>
                      <button
                        type="button"
                        onClick={() => setVoucher(null, 0)}
                        className="hover:underline"
                      >
                        Hapus
                      </button>
                    </div>
                  ) : (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={voucherInput}
                        onChange={(e) => setVoucherInput(e.target.value.toUpperCase())}
                        placeholder="Contoh: GLAEZE10"
                        className="h-10 min-w-0 flex-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-base font-medium uppercase placeholder:normal-case placeholder:text-[#94A3B8] focus:border-[#0A56C8] focus:outline-none sm:h-9 sm:text-xs"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-9 px-3"
                        loading={validatingVoucher}
                        onClick={handleApplyVoucher}
                      >
                        Pakai
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Clean Totals (PB1 hidden as requested) */}
          <div className="space-y-1 text-xs tabular-nums">
            <div className="flex justify-between text-[#64748B]">
              <span>Subtotal ({totals.itemCount} item)</span>
              <span className="font-semibold text-[#0F172A]">{formatRupiah(totals.subtotal)}</span>
            </div>
            {totals.discountAmount > 0 && (
              <div className="flex justify-between text-[#EF4444]">
                <span>Diskon</span>
                <span>-{formatRupiah(totals.discountAmount)}</span>
              </div>
            )}
            {totals.voucherDiscountAmount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Voucher ({voucherCode})</span>
                <span>-{formatRupiah(totals.voucherDiscountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-[#E2E8F0] pt-1.5 text-sm font-bold text-[#0F172A]">
              <span>Total Bayar</span>
              <span>{formatRupiah(totals.total)}</span>
            </div>
          </div>

          {/* Primary Button -> Opens PaymentModal */}
          <Button
            size="lg"
            variant="primary"
            className="w-full justify-between px-4 rounded-xl tabular-nums"
            disabled={items.length === 0 || cashierDiscountExceeded}
            onClick={onProceedToPayment}
          >
            <span className="text-sm font-semibold">Bayar Sekarang</span>
            <span className="rounded-lg bg-white/15 px-2.5 py-1 text-sm font-bold text-white tabular-nums">
              {formatRupiah(totals.total)}
            </span>
          </Button>
        </div>
      </div>
    </div>
  );
}
