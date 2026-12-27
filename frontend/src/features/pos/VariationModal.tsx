import { useMemo, useState, useEffect } from 'react';
import { AlertTriangle, Minus, Plus, SlidersHorizontal } from 'lucide-react';
import type { Product, SelectedAddon, SelectedVariation } from '@/types/api';
import {
  getMaxAdditionalQtyForSelection,
  getMaxAddonQty,
  type StockReservationPool,
} from './stockEngine';
import { cn, formatRupiah } from '@/lib/format';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';

export function VariationModal({
  product,
  open,
  onClose,
  onAdd,
  stockPool,
}: {
  product: Product | null;
  open: boolean;
  onClose: () => void;
  stockPool?: StockReservationPool;
  onAdd: (params: {
    product: Product;
    quantity: number;
    variations: SelectedVariation[];
    addons: SelectedAddon[];
    notes: string;
  }) => void;
}) {
  const [selectedByGroup, setSelectedByGroup] = useState<Record<number, number[]>>({});
  const [addonQty, setAddonQty] = useState<Record<number, number>>({});
  const [quantity, setQuantity] = useState(1);
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    if (!open || !product) return;
    const defaults: Record<number, number[]> = {};
    for (const g of product.variation_groups ?? []) {
      const defOpts = g.options.filter((o) => o.is_active && o.is_default).map((o) => o.id);
      if (defOpts.length > 0) {
        defaults[g.id] = g.type === 'single' ? [defOpts[0]] : defOpts;
      } else if (g.is_required && g.type === 'single' && g.options.length > 0) {
        const firstActive = g.options.find((o) => o.is_active);
        if (firstActive) defaults[g.id] = [firstActive.id];
      }
    }
    setSelectedByGroup(defaults);
    setAddonQty({});
    setQuantity(1);
    setValidationError('');
  }, [open, product]);

  const computed = useMemo(() => {
    if (!product) return { unitPrice: 0, total: 0, variations: [] as SelectedVariation[], addons: [] as SelectedAddon[] };
    const variations: SelectedVariation[] = [];
    for (const g of product.variation_groups ?? []) {
      const ids = selectedByGroup[g.id] ?? [];
      for (const id of ids) {
        const opt = g.options.find((o) => o.id === id);
        if (opt) {
          variations.push({
            groupId: g.id,
            groupName: g.name,
            optionId: opt.id,
            optionName: opt.name,
            shortName: opt.short_name || opt.name,
            priceModifier: opt.price_modifier,
          });
        }
      }
    }

    const addons: SelectedAddon[] = [];
    for (const a of product.addons ?? []) {
      const q = addonQty[a.id] ?? 0;
      if (q > 0) {
        addons.push({ id: a.id, name: a.name, price: a.selling_price, quantity: q });
      }
    }

    const varDelta = variations.reduce((acc, v) => acc + v.priceModifier, 0);
    const addonTotal = addons.reduce((acc, a) => acc + a.price * a.quantity, 0);
    const unitPrice = Math.max(0, product.selling_price + varDelta + addonTotal);
    return { unitPrice, total: unitPrice * quantity, variations, addons };
  }, [product, selectedByGroup, addonQty, quantity]);

  const maxAllowedQty = useMemo(() => {
    if (!product || !stockPool) return 9999;
    return getMaxAdditionalQtyForSelection(product, stockPool, computed.variations, computed.addons);
  }, [product, stockPool, computed.variations, computed.addons]);

  useEffect(() => {
    if (!open || !stockPool?.enabled) return;
    if (maxAllowedQty >= 1 && quantity > maxAllowedQty) {
      setQuantity(maxAllowedQty);
    }
  }, [open, stockPool?.enabled, maxAllowedQty, quantity]);

  if (!product) return null;

  const isStockLimited = Boolean(stockPool?.enabled);
  const canSubmit = !isStockLimited || maxAllowedQty >= 1;

  const toggleOption = (groupId: number, optionId: number, type: 'single' | 'multiple', isRequired: boolean) => {
    setValidationError('');
    setSelectedByGroup((prev) => {
      const current = prev[groupId] ?? [];
      if (type === 'single') {
        if (current.includes(optionId) && !isRequired) {
          return { ...prev, [groupId]: [] };
        }
        return { ...prev, [groupId]: [optionId] };
      }
      return {
        ...prev,
        [groupId]: current.includes(optionId)
          ? current.filter((id) => id !== optionId)
          : [...current, optionId],
      };
    });
  };

  const handleSubmit = () => {
    for (const g of product.variation_groups ?? []) {
      if (g.is_required && !(selectedByGroup[g.id]?.length)) {
        setValidationError(`Pilih opsi wajib untuk "${g.name}".`);
        return;
      }
    }
    if (isStockLimited && maxAllowedQty <= 0) {
      setValidationError('Stok bahan baku tidak mencukupi untuk kombinasi ini. Kurangi add-on atau pilih variasi tanpa bahan yang habis.');
      return;
    }
    const finalQty = isStockLimited ? Math.min(quantity, maxAllowedQty) : quantity;
    onAdd({
      product,
      quantity: finalQty,
      variations: computed.variations,
      addons: computed.addons,
      notes: '',
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={product.name}
      subtitle={`Harga dasar ${formatRupiah(product.selling_price)}`}
      size="sm"
      footer={
        <div className="flex items-center gap-2.5">
          <div className="flex shrink-0 items-center gap-1 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-1">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[#0F172A] transition-colors hover:bg-white"
              aria-label="Kurangi jumlah"
            >
              <Minus className="h-4 w-4" />
            </button>
            <span className="min-w-[24px] text-center text-sm font-bold tabular-nums">
              {quantity}
            </span>
            <button
              type="button"
              disabled={isStockLimited && quantity >= maxAllowedQty}
              onClick={() => setQuantity((q) => (isStockLimited ? Math.min(maxAllowedQty, q + 1) : q + 1))}
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[#0A56C8] transition-colors hover:bg-[#EFF6FF] disabled:opacity-35"
              aria-label="Tambah jumlah"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <Button
            size="lg"
            variant="primary"
            disabled={!canSubmit}
            className="flex-1 justify-between px-4 tabular-nums"
            onClick={handleSubmit}
          >
            <span className="text-sm font-semibold">{canSubmit ? 'Tambah' : 'Stok Habis'}</span>
            <span className="rounded-lg bg-white/15 px-2.5 py-1 text-sm font-bold text-white tabular-nums">
              {formatRupiah(computed.total)}
            </span>
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {isStockLimited && (
          <div
            className={cn(
              'flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold tabular-nums',
              maxAllowedQty <= 0
                ? 'border-red-200 bg-red-50 text-[#EF4444]'
                : maxAllowedQty <= 10
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
            )}
          >
            <span className="flex items-center gap-1.5">
              {maxAllowedQty <= 10 && <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
              {maxAllowedQty <= 0
                ? 'Stok habis untuk kombinasi ini'
                : `Sisa stok tersedia: ${maxAllowedQty} porsi`}
            </span>
            {maxAllowedQty > 0 && quantity >= maxAllowedQty && (
              <span className="text-[11px] font-bold">Maks.</span>
            )}
          </div>
        )}
        {validationError && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
            {validationError}
          </div>
        )}

        {(product.variation_groups ?? []).map((group) => {
          const activeOptions = group.options.filter((o) => o.is_active);
          if (!activeOptions.length) return null;
          const selectedIds = selectedByGroup[group.id] ?? [];

          return (
            <div key={group.id}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#64748B]" />
                  <h3 className="text-sm font-semibold text-[#0F172A]">{group.name}</h3>
                </div>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase',
                    group.is_required
                      ? 'bg-[#EFF6FF] text-[#0A56C8]'
                      : 'bg-[#F1F5F9] text-[#64748B]'
                  )}
                >
                  {group.is_required ? 'Wajib' : 'Opsional'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {activeOptions.map((opt) => {
                  const selected = selectedIds.includes(opt.id);
                  const isNegative = opt.price_modifier < 0;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleOption(group.id, opt.id, group.type, group.is_required)}
                      className={cn(
                        'flex min-h-[50px] min-w-0 flex-col items-start justify-center rounded-2xl border-2 px-3.5 py-2 text-left transition-colors duration-150',
                        selected
                          ? isNegative
                            ? 'border-red-400 bg-red-50 text-red-700'
                            : 'border-[#0A56C8] bg-[#EFF6FF] text-[#0A56C8]'
                          : isNegative
                          ? 'border-[#E2E8F0] bg-white text-[#0F172A] hover:border-red-200 hover:bg-red-50/40'
                          : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#CBD5E1] hover:bg-[#F8FAFC]'
                      )}
                    >
                      <span className="text-xs font-semibold leading-tight">{opt.name}</span>
                      {opt.price_modifier !== 0 && (
                        <span
                          className={cn(
                            'mt-0.5 text-[11px] font-semibold tabular-nums',
                            isNegative ? 'text-red-600' : selected ? 'text-[#0A56C8]' : 'text-[#64748B]'
                          )}
                        >
                          {opt.price_modifier > 0 ? '+' : ''}
                          {formatRupiah(opt.price_modifier)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}

        {(product.addons ?? []).length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-semibold text-[#0F172A]">Tambahan / Add-on</h3>
            <div className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white">
              {(product.addons ?? []).map((addon) => {
                const qty = addonQty[addon.id] ?? 0;
                const maxAddon = stockPool?.enabled
                  ? getMaxAddonQty(product, stockPool, computed.variations, computed.addons, addon, quantity)
                  : 99;
                const unavailable = !addon.is_active || !addon.is_available || (stockPool?.enabled && maxAddon <= 0 && qty <= 0);
                const plusDisabled = unavailable || (Boolean(stockPool?.enabled) && qty >= maxAddon);
                return (
                  <div
                    key={addon.id}
                    className={cn(
                      'flex min-h-[52px] items-center justify-between gap-3 px-3.5 py-2',
                      unavailable && 'opacity-50'
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#0F172A]">{addon.name}</p>
                      <p className="text-xs font-semibold text-[#64748B] tabular-nums">
                        +{formatRupiah(addon.selling_price)}
                        {unavailable
                          ? ' • Stok habis'
                          : stockPool?.enabled && maxAddon <= 5
                          ? ` • Maks. ${maxAddon}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={qty <= 0}
                        onClick={() => setAddonQty((p) => ({ ...p, [addon.id]: Math.max(0, qty - 1) }))}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E2E8F0] text-[#0F172A] disabled:opacity-40"
                        aria-label={`Kurangi ${addon.name}`}
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="w-6 text-center text-sm font-bold tabular-nums">{qty}</span>
                      <button
                        type="button"
                        disabled={plusDisabled}
                        onClick={() => setAddonQty((p) => ({ ...p, [addon.id]: qty + 1 }))}
                        className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#0A56C8] hover:bg-[#DBEAFE] disabled:opacity-40"
                        aria-label={`Tambah ${addon.name}`}
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
