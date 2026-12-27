import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Banknote,
  ChevronDown,
  ChevronUp,
  History,
  Minus,
  Pencil,
  Plus,
  QrCode,
  RotateCcw,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { authApi } from '@/api/endpoints';
import type { OrderChannel, Product } from '@/types/api';
import { cn, formatRupiah } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import {
  getImportItemUnitPrice,
  useImportCartStore,
} from '@/stores/importCartStore';
import { canIncrementCartItem, type StockReservationPool } from './stockEngine';

const CHANNELS: Array<{ value: OrderChannel; label: string }> = [
  { value: 'takeaway', label: 'Takeaway' },
  { value: 'dine_in', label: 'Dine-in' },
  { value: 'gofood', label: 'GoFood' },
  { value: 'grabfood', label: 'GrabFood' },
  { value: 'shopeefood', label: 'ShopeeFood' },
  { value: 'pos', label: 'POS' },
];

export function ImportCartPanel({
  products,
  submitting,
  onSubmitImport,
  onCloseDrawer,
  stockPool,
}: {
  products: Product[];
  submitting: boolean;
  onSubmitImport: () => void;
  onCloseDrawer?: () => void;
  stockPool?: StockReservationPool;
}) {
  const activeBranch = useAuthStore((s) => s.activeBranch);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const isOnline = useUiStore((s) => s.isOnline);
  const toast = useUiStore((s) => s.toast);

  const settingsQuery = useQuery({
    queryKey: ['settings', typeof activeBranchId === 'number' ? activeBranchId : null],
    enabled: isOnline,
    staleTime: 30_000,
    queryFn: async () => (await authApi.getSettings()).data,
  });
  const items = useImportCartStore((s) => s.items);
  const transactionDate = useImportCartStore((s) => s.transactionDate);
  const transactionTime = useImportCartStore((s) => s.transactionTime);
  const customerName = useImportCartStore((s) => s.customerName);
  const orderChannel = useImportCartStore((s) => s.orderChannel);
  const paymentMethod = useImportCartStore((s) => s.paymentMethod);
  const platformCommission = useImportCartStore((s) => s.platformCommission);
  const deductStock = useImportCartStore((s) => s.deductStock);
  const discountType = useImportCartStore((s) => s.discountType);
  const discountValue = useImportCartStore((s) => s.discountValue);

  const updateQty = useImportCartStore((s) => s.updateQty);
  const updateNotes = useImportCartStore((s) => s.updateNotes);
  const updateCustomUnitPrice = useImportCartStore((s) => s.updateCustomUnitPrice);
  const setTransactionDate = useImportCartStore((s) => s.setTransactionDate);
  const setTransactionTime = useImportCartStore((s) => s.setTransactionTime);
  const setCustomerName = useImportCartStore((s) => s.setCustomerName);
  const setOrderChannel = useImportCartStore((s) => s.setOrderChannel);
  const setPaymentMethod = useImportCartStore((s) => s.setPaymentMethod);
  const setPlatformCommission = useImportCartStore((s) => s.setPlatformCommission);
  const setDeductStock = useImportCartStore((s) => s.setDeductStock);
  const setDiscount = useImportCartStore((s) => s.setDiscount);
  const clearCart = useImportCartStore((s) => s.clearCart);
  const getTotals = useImportCartStore((s) => s.getTotals);

  const [promoOpen, setPromoOpen] = useState(false);
  const [editingPriceSig, setEditingPriceSig] = useState<string | null>(null);

  const totals = getTotals();
  const isDeliveryChannel = ['gofood', 'grabfood', 'shopeefood'].includes(orderChannel);
  const todayIso = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });

  const stockInfoByProduct = useMemo(() => {
    const map = new Map<number, { available: number; totalQty: number }>();
    for (const item of items) {
      const product = products.find((p) => p.id === item.productId);
      const available = product
        ? product.is_recipe_based
          ? product.calculated_stock
          : product.stock
        : 0;
      const existing = map.get(item.productId);
      map.set(item.productId, {
        available,
        totalQty: (existing?.totalQty ?? 0) + item.quantity,
      });
    }
    return map;
  }, [items, products]);

  const conflictingItems = useMemo(() => {
    if (!deductStock) return [];
    return items.filter((item) => {
      const info = stockInfoByProduct.get(item.productId);
      return !info || info.available <= 0 || info.totalQty > info.available;
    });
  }, [deductStock, items, stockInfoByProduct]);

  const hasStockConflict = deductStock && conflictingItems.length > 0;

  const handleToggleDeductStock = (checked: boolean) => {
    setDeductStock(checked);
    if (checked && items.length > 0) {
      const conflicts = items.filter((item) => {
        const info = stockInfoByProduct.get(item.productId);
        return !info || info.available <= 0 || info.totalQty > info.available;
      });
      if (conflicts.length > 0) {
        toast({
          type: 'warning',
          title: `${conflicts.length} item melebihi stok tersedia`,
          message: 'Kurangi / hapus item tersebut atau matikan Potong Stok.',
        });
      }
    }
  };

  const handleRemoveInsufficientItems = () => {
    for (const item of conflictingItems) {
      updateQty(item.signature, -item.quantity);
    }
    toast({
      type: 'info',
      title: 'Item stok kurang dihapus',
      message: `${conflictingItems.length} baris telah dibersihkan dari keranjang import.`,
    });
  };

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col overflow-x-hidden bg-white">
      {/* Header */}
      <div className="shrink-0 space-y-2.5 border-b border-amber-100 bg-amber-50/40 px-4 pt-3.5 pb-3">
        <div className="relative flex items-center justify-center">
          <div className="min-w-0 px-9 text-center">
            <h2 className="flex items-center justify-center gap-1.5 text-base font-bold tracking-tight text-[#0F172A]">
              <History className="h-4 w-4 text-amber-600" />
              Import Data Transaksi
            </h2>
            <p className="text-[11px] font-semibold text-amber-700 tabular-nums">
              {activeBranch?.code ?? 'POS'} • {totals.itemCount} item • Tidak masuk KDS/Shift
            </p>
          </div>
          {items.length > 0 && (
            <button
              type="button"
              onClick={clearCart}
              title="Kosongkan keranjang import"
              className="absolute right-0 flex h-8 w-8 items-center justify-center rounded-full text-[#94A3B8] hover:bg-red-50 hover:text-[#EF4444]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
          {onCloseDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              className="absolute left-0 flex h-8 w-8 items-center justify-center rounded-full text-[#64748B] hover:bg-white lg:hidden"
              aria-label="Tutup panel import"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Date + Optional Time (iOS Safari safe) */}
        <div className="grid grid-cols-1 gap-2 min-[390px]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <div className="min-w-0 overflow-hidden">
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-amber-800">
              Tanggal Transaksi
            </label>
            <input
              type="date"
              max={todayIso}
              value={transactionDate}
              onChange={(e) => setTransactionDate(e.target.value)}
              className="block h-[42px] w-full min-w-0 max-w-full appearance-none overflow-hidden rounded-xl border border-amber-200 bg-white px-3 text-base font-semibold leading-none text-[#0F172A] focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/15 sm:text-xs"
            />
          </div>
          <div className="min-w-0 overflow-hidden">
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
              Jam (Opsional)
            </label>
            <input
              type="time"
              value={transactionTime}
              onChange={(e) => setTransactionTime(e.target.value)}
              className="block h-[42px] w-full min-w-0 max-w-full appearance-none overflow-hidden rounded-xl border border-[#E2E8F0] bg-white px-3 text-base font-semibold leading-none text-[#0F172A] focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/15 sm:text-xs"
            />
          </div>
        </div>

        {/* Customer Name + Channel */}
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Nama Pelanggan"
              className="min-h-[42px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-white pl-3 pr-8 text-base font-medium text-[#0F172A] placeholder:text-[#94A3B8] focus:border-amber-500 focus:outline-none sm:text-xs"
            />
            <Pencil className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
          </div>
          <div className="relative w-[132px] shrink-0">
            <select
              value={orderChannel}
              onChange={(e) => setOrderChannel(e.target.value as OrderChannel)}
              className="min-h-[42px] w-full min-w-0 appearance-none rounded-xl border border-[#E2E8F0] bg-white pl-3 pr-7 text-base font-semibold text-[#0F172A] focus:border-amber-500 focus:outline-none sm:text-xs"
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

        {/* Platform Commission (only shown for GoFood / GrabFood / ShopeeFood) */}
        {isDeliveryChannel && (() => {
          const defaultPct =
            orderChannel === 'gofood'
              ? Number(settingsQuery.data?.commission_gofood_pct ?? 20)
              : orderChannel === 'grabfood'
              ? Number(settingsQuery.data?.commission_grabfood_pct ?? 20)
              : Number(settingsQuery.data?.commission_shopeefood_pct ?? 20);
          const suggestedAmount = Math.round(Math.max(0, totals.subtotal - totals.discountAmount) * (defaultPct / 100));
          return (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-200 bg-white px-3 py-1.5">
              <div className="min-w-0">
                <span className="block text-[11px] font-semibold text-amber-800">Komisi Platform (Rp)</span>
                {defaultPct > 0 && totals.subtotal > 0 && (
                  <button
                    type="button"
                    onClick={() => setPlatformCommission(suggestedAmount)}
                    className="text-[10px] font-semibold text-[#0A56C8] hover:underline tabular-nums"
                  >
                    Pakai default {defaultPct}% ({formatRupiah(suggestedAmount)})
                  </button>
                )}
              </div>
              <input
                type="number"
                min={0}
                value={platformCommission || ''}
                onChange={(e) => setPlatformCommission(Number(e.target.value || 0))}
                placeholder="0"
                className="w-28 shrink-0 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-1 text-right text-base font-bold tabular-nums focus:border-amber-500 focus:bg-white focus:outline-none sm:text-xs"
              />
            </div>
          );
        })()}
      </div>

      {/* Scrollable Item List */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 space-y-2.5 scrollbar-thin">
        {items.length === 0 ? (
          <div className="flex h-full min-h-[160px] flex-col items-center justify-center rounded-2xl border border-dashed border-amber-200 bg-amber-50/30 p-6 text-center">
            <History className="mb-2 h-7 w-7 text-amber-400" />
            <p className="text-sm font-semibold text-[#475569]">Keranjang import kosong</p>
            <p className="mt-0.5 text-xs text-[#64748B]">
              Ketuk menu di sebelah kiri (lengkap dengan variasi &amp; add-on).
            </p>
          </div>
        ) : (
          items.map((item) => {
            const unitPrice = getImportItemUnitPrice(item);
            const hasCustomPrice = item.customUnitPrice !== null;
            const stockInfo = stockInfoByProduct.get(item.productId);
            const available = stockInfo?.available ?? 0;
            const totalQtyForProduct = stockInfo?.totalQty ?? item.quantity;
            const itemStockConflict =
              deductStock && (available <= 0 || totalQtyForProduct > available);
            const incCheck =
              deductStock && stockPool
                ? canIncrementCartItem(item, stockPool)
                : { allowed: true, maxMore: 9999 };
            const plusBlocked =
              deductStock && (totalQtyForProduct >= available || !incCheck.allowed);
            const subDetails: string[] = [
              ...item.variations.map((v) => v.shortName || v.optionName),
              ...item.addons.map((a) => `${a.quantity > 1 ? `${a.quantity}x ` : ''}${a.name}`),
            ];

            return (
              <div
                key={item.signature}
                className={cn(
                  'flex gap-2.5 pb-2.5',
                  itemStockConflict
                    ? 'rounded-xl border border-red-200 bg-red-50/70 p-2'
                    : 'border-b border-[#F1F5F9] last:border-b-0'
                )}
              >
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[#F1F5F9]">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.productName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[10px] font-bold text-[#94A3B8]">
                      GLZ
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-[#0F172A]">
                        {item.productName}
                      </p>
                      {subDetails.length > 0 && (
                        <p className="mt-0.5 truncate text-[11px] text-[#64748B]">
                          {subDetails.join(', ')}
                        </p>
                      )}
                      {itemStockConflict && (
                        <p className="mt-0.5 flex items-center gap-1 text-[10px] font-bold text-[#EF4444] tabular-nums">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          {available <= 0
                            ? 'Stok habis — tidak bisa potong stok'
                            : `Melebihi stok (sisa ${available})`}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 text-[13px] font-bold text-[#0F172A] tabular-nums">
                      {formatRupiah(unitPrice * item.quantity)}
                    </span>
                  </div>

                  {/* Custom Price Editor */}
                  {editingPriceSig === item.signature ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        autoFocus
                        value={hasCustomPrice ? item.customUnitPrice ?? 0 : unitPrice}
                        onChange={(e) =>
                          updateCustomUnitPrice(
                            item.signature,
                            e.target.value === '' ? null : Number(e.target.value)
                          )
                        }
                        className="h-9 w-28 rounded-lg border border-amber-400 bg-amber-50 px-2 text-base font-bold tabular-nums focus:outline-none sm:h-8 sm:text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          updateCustomUnitPrice(item.signature, null);
                          setEditingPriceSig(null);
                        }}
                        title="Reset ke harga katalog"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E2E8F0] text-[#64748B] hover:bg-[#F1F5F9]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingPriceSig(null)}
                        className="h-8 rounded-lg bg-amber-600 px-2.5 text-[11px] font-semibold text-white"
                      >
                        OK
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditingPriceSig(item.signature)}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums transition-colors',
                        hasCustomPrice
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-[#F8FAFC] text-[#64748B] hover:bg-amber-50 hover:text-amber-700'
                      )}
                    >
                      <Pencil className="h-2.5 w-2.5" />
                      {formatRupiah(unitPrice)} / pcs{hasCustomPrice ? ' (custom)' : ''}
                    </button>
                  )}

                  {/* Inline Note + Stepper */}
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={item.notes}
                      onChange={(e) => updateNotes(item.signature, e.target.value)}
                      placeholder="Catatan item..."
                      className="h-9 min-w-0 flex-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-base text-[#0F172A] placeholder:text-[#94A3B8] focus:border-amber-500 focus:bg-white focus:outline-none sm:h-8 sm:text-[11px]"
                    />
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateQty(item.signature, -1)}
                        className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F1F5F9]"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-[20px] text-center text-xs font-bold tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        disabled={plusBlocked}
                        onClick={() => updateQty(item.signature, 1)}
                        className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-600 text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:bg-[#E2E8F0] disabled:text-[#94A3B8]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Sticky Footer */}
      <div className="shrink-0 space-y-2.5 border-t border-[#E2E8F0] bg-white px-4 pb-[calc(0.875rem+env(safe-area-inset-bottom))] pt-3 lg:pb-3.5">
        {/* Accordion Discount */}
        <button
          type="button"
          onClick={() => setPromoOpen((v) => !v)}
          className="flex w-full items-center justify-between rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-xs font-semibold text-[#334155] hover:bg-[#F1F5F9]"
        >
          <span className="flex items-center gap-1.5">
            <Tag className="h-3.5 w-3.5 text-amber-600" />
            {totals.discountAmount > 0
              ? `Diskon Aktif (-${formatRupiah(totals.discountAmount)})`
              : 'Tambah Diskon Manual'}
          </span>
          {promoOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {promoOpen && (
          <div className="grid grid-cols-12 gap-2">
            <select
              value={discountType ?? ''}
              onChange={(e) => {
                const v = e.target.value as '' | 'percentage' | 'nominal';
                setDiscount(v || null, v ? discountValue : 0);
              }}
              className="col-span-5 min-h-[38px] rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-base font-semibold sm:text-xs"
            >
              <option value="">Tanpa</option>
              <option value="nominal">Rp</option>
              <option value="percentage">%</option>
            </select>
            <input
              type="number"
              min={0}
              disabled={!discountType}
              value={discountType ? discountValue || '' : ''}
              onChange={(e) => setDiscount(discountType, Number(e.target.value || 0))}
              placeholder={discountType === 'percentage' ? '0–100' : '0'}
              className="col-span-7 min-h-[38px] rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-base font-bold tabular-nums disabled:opacity-50 sm:text-xs"
            />
          </div>
        )}

        {/* Payment Method + Deduct Stock Toggle */}
        <div className="flex items-center justify-between gap-2">
          <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5 rounded-xl bg-[#F1F5F9] p-1">
            <button
              type="button"
              onClick={() => setPaymentMethod('Cash')}
              className={cn(
                'flex min-h-[34px] items-center justify-center gap-1 rounded-lg text-[11px] font-bold transition-colors',
                paymentMethod === 'Cash'
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#64748B]'
              )}
            >
              <Banknote className="h-3.5 w-3.5" />
              Cash
            </button>
            <button
              type="button"
              onClick={() => setPaymentMethod('QRIS')}
              className={cn(
                'flex min-h-[34px] items-center justify-center gap-1 rounded-lg text-[11px] font-bold transition-colors',
                paymentMethod === 'QRIS'
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#64748B]'
              )}
            >
              <QrCode className="h-3.5 w-3.5" />
              QRIS
            </button>
          </div>

          <label className="flex min-h-[42px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-[11px] font-semibold text-[#334155]">
            <input
              type="checkbox"
              checked={deductStock}
              onChange={(e) => handleToggleDeductStock(e.target.checked)}
              className="h-3.5 w-3.5 rounded text-amber-600"
            />
            Potong Stok
          </label>
        </div>

        {/* Real-time Stock Conflict Alert */}
        {hasStockConflict && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
            <span className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              {conflictingItems.length} item melebihi stok
            </span>
            <button
              type="button"
              onClick={handleRemoveInsufficientItems}
              className="shrink-0 rounded-lg bg-red-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-red-700"
            >
              Hapus Otomatis
            </button>
          </div>
        )}

        {/* Summary */}
        <div className="space-y-1 border-t border-[#F1F5F9] pt-2 text-xs tabular-nums">
          <div className="flex justify-between text-[#64748B]">
            <span>Subtotal ({totals.itemCount} item)</span>
            <span>{formatRupiah(totals.subtotal)}</span>
          </div>
          {totals.discountAmount > 0 && (
            <div className="flex justify-between text-[#EF4444]">
              <span>Diskon</span>
              <span>-{formatRupiah(totals.discountAmount)}</span>
            </div>
          )}
          <div className="flex justify-between text-sm font-bold text-[#0F172A]">
            <span>Total Import</span>
            <span className="text-amber-700">{formatRupiah(totals.total)}</span>
          </div>
        </div>

        <button
          type="button"
          disabled={items.length === 0 || !transactionDate || submitting || hasStockConflict}
          onClick={onSubmitImport}
          className="flex min-h-[52px] w-full items-center justify-between rounded-2xl bg-amber-600 px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span>
            {submitting
              ? 'Menyimpan...'
              : hasStockConflict
              ? 'Stok Tidak Cukup'
              : 'Simpan Import'}
          </span>
          <span className="rounded-lg bg-white/15 px-2.5 py-1 text-sm tabular-nums">
            {formatRupiah(totals.total)}
          </span>
        </button>
      </div>
    </div>
  );
}
