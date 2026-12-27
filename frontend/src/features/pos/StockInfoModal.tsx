import { AlertTriangle, ArrowRight, CheckCircle2, Package, Receipt, XCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Product } from '@/types/api';
import type { ProductStockSnapshot } from './stockEngine';
import { cn, formatNumber } from '@/lib/format';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

export function StockInfoModal({
  open,
  onClose,
  product,
  snapshot,
  canManageStock,
  onOpenVariations,
}: {
  open: boolean;
  onClose: () => void;
  product: Product | null;
  snapshot: ProductStockSnapshot | null;
  canManageStock: boolean;
  onOpenVariations?: (product: Product) => void;
}) {
  if (!product || !snapshot) return null;

  const isOut = snapshot.remainingStock <= 0;
  const isLimitByCart = snapshot.isLimitReachedByCart;
  const statusLabel = isLimitByCart
    ? 'Habis di Keranjang'
    : isOut
    ? 'Stok Habis'
    : snapshot.effectiveStatus === 'low_stock'
    ? `Menipis (Sisa ${snapshot.remainingStock})`
    : `Tersedia (${snapshot.remainingStock})`;

  const statusVariant = isOut
    ? isLimitByCart
      ? 'warning'
      : 'danger'
    : snapshot.effectiveStatus === 'low_stock'
    ? 'warning'
    : 'success';

  const displayedIngredients = snapshot.ingredients;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={product.name}
      subtitle="Rincian stok real-time & penyebab bahan baku"
      size="sm"
      footer={
        <div className="flex flex-col gap-2">
          {snapshot.canOrderViaExclusion && onOpenVariations && (
            <Button
              variant="primary"
              className="w-full"
              onClick={() => {
                onClose();
                onOpenVariations(product);
              }}
            >
              Pilih Variasi Tanpa Bahan Habis
              <ArrowRight className="h-4 w-4" />
            </Button>
          )}

          {canManageStock ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Link to="/products?tab=materials" onClick={onClose} className="w-full">
                <Button variant={snapshot.canOrderViaExclusion ? 'outline' : 'primary'} className="w-full">
                  <Package className="h-4 w-4" />
                  Buka Stok Bahan
                </Button>
              </Link>
              <Link to="/expenses" onClick={onClose} className="w-full">
                <Button variant="outline" className="w-full">
                  <Receipt className="h-4 w-4" />
                  Catat Restock
                </Button>
              </Link>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-center text-[11px] font-medium text-[#64748B]">
                Hubungi Owner / Super Owner untuk melakukan restok bahan baku.
              </p>
              <Button variant="outline" className="w-full" onClick={onClose}>
                Tutup
              </Button>
            </div>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        {/* Status Banner */}
        <div
          className={cn(
            'flex items-start gap-3 rounded-2xl border p-3.5',
            isOut
              ? isLimitByCart
                ? 'border-amber-200 bg-amber-50'
                : 'border-red-200 bg-red-50'
              : snapshot.effectiveStatus === 'low_stock'
              ? 'border-amber-200 bg-amber-50'
              : 'border-emerald-200 bg-emerald-50'
          )}
        >
          {isOut ? (
            isLimitByCart ? (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            ) : (
              <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#EF4444]" />
            )
          ) : snapshot.effectiveStatus === 'low_stock' ? (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#10B981]" />
          )}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={statusVariant}>{statusLabel}</Badge>
            </div>
            <p className="text-xs leading-relaxed text-[#334155]">
              {snapshot.hasMissingRecipe
                ? 'Resep bahan baku untuk produk ini belum diatur sehingga stok terbaca 0.'
                : isLimitByCart
                ? 'Seluruh stok yang tersedia sudah terpakai oleh item di keranjang aktif saat ini (termasuk produk lain yang memakai bahan baku sama).'
                : isOut
                ? 'Produk tidak dapat ditambahkan ke keranjang karena ada stok yang sudah habis.'
                : snapshot.effectiveStatus === 'low_stock'
                ? `Hanya tersisa ${snapshot.remainingStock} porsi lagi yang bisa ditambahkan ke keranjang.`
                : `Stok aman — masih dapat dibuat hingga ${snapshot.remainingStock} porsi.`}
            </p>
          </div>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
              Stok Server
            </p>
            <p className="mt-0.5 text-base font-bold text-[#0F172A]">{snapshot.serverStock}</p>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
              Di Keranjang
            </p>
            <p className="mt-0.5 text-base font-bold text-[#0A56C8]">{snapshot.inCartQty}</p>
          </div>
          <div
            className={cn(
              'rounded-xl border px-2 py-2.5',
              isOut
                ? 'border-red-200 bg-red-50'
                : snapshot.effectiveStatus === 'low_stock'
                ? 'border-amber-200 bg-amber-50'
                : 'border-emerald-200 bg-emerald-50'
            )}
          >
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
              Sisa Bisa Jual
            </p>
            <p
              className={cn(
                'mt-0.5 text-base font-bold',
                isOut
                  ? 'text-[#EF4444]'
                  : snapshot.effectiveStatus === 'low_stock'
                  ? 'text-amber-700'
                  : 'text-emerald-700'
              )}
            >
              {snapshot.remainingStock}
            </p>
          </div>
        </div>

        {/* Ingredient Breakdown */}
        {!snapshot.hasMissingRecipe && displayedIngredients.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-bold text-[#0F172A]">
              {snapshot.isRecipeBased ? 'Rincian Bahan Baku Resep' : 'Stok Langsung Produk'}
            </p>
            <div className="divide-y divide-[#E2E8F0] rounded-2xl border border-[#E2E8F0] bg-white">
              {displayedIngredients.map((ing) => (
                <div
                  key={`${ing.id}-${ing.sku ?? ''}`}
                  className={cn(
                    'flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs tabular-nums',
                    ing.status === 'out_of_stock' && 'bg-red-50/40',
                    ing.status === 'low_stock' && 'bg-amber-50/40'
                  )}
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#0F172A]">{ing.name}</p>
                    <p className="mt-0.5 text-[11px] text-[#64748B]">
                      Butuh {formatNumber(ing.requiredPerPortion)} {ing.unit}/porsi
                      {ing.reservedInCart > 0 && (
                        <span className="ml-1.5 text-[#0A56C8] font-medium">
                          • Terpakai {formatNumber(ing.reservedInCart)} {ing.unit}
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p
                      className={cn(
                        'font-bold',
                        ing.status === 'out_of_stock'
                          ? 'text-[#EF4444]'
                          : ing.status === 'low_stock'
                          ? 'text-amber-700'
                          : 'text-[#0F172A]'
                      )}
                    >
                      {formatNumber(ing.remainingStock)} {ing.unit}
                    </p>
                    <p className="text-[10px] font-medium text-[#64748B]">
                      {ing.status === 'out_of_stock'
                        ? 'Habis'
                        : `Cukup ${ing.maxPortionsFromThis} porsi`}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
