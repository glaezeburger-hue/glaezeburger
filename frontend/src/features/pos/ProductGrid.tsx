import { useMemo, type ReactNode } from 'react';
import {
  History,
  ImageOff,
  Minus,
  Plus,
  Search,
  Utensils,
} from 'lucide-react';
import type { Category, Product } from '@/types/api';
import { cn, formatRupiah, normalizeStockStatus } from '@/lib/format';

function getCategoryImage(name: string, slug?: string): string | null {
  const s = (slug ?? '').toLowerCase();
  const n = name.toLowerCase();
  if (s.includes('burger') || n.includes('burger') || n.includes('smash')) {
    return '/spa/categories/burger.png';
  }
  if (s.includes('hotdog') || s.includes('hot-dog') || n.includes('hotdog') || n.includes('hot dog')) {
    return '/spa/categories/hotdog.png';
  }
  if (s.includes('side') || n.includes('side') || n.includes('kentang') || n.includes('fries') || n.includes('snack')) {
    return '/spa/categories/side-dish.png';
  }
  if (s.includes('drink') || n.includes('drink') || n.includes('minum') || n.includes('tea') || n.includes('soda') || n.includes('kopi')) {
    return '/spa/categories/drink.png';
  }
  if (s.includes('combo') || n.includes('combo') || n.includes('paket')) {
    return '/spa/categories/combo.png';
  }
  return null;
}

export function ProductGrid({
  categories,
  products,
  selectedCategoryId,
  onSelectCategory,
  searchQuery,
  onSearchChange,
  cartQtyByProduct,
  onProductTap,
  onQuickPlus,
  onQuickMinus,
  mode = 'pos',
  allowOutOfStock = false,
  hasCartItems = false,
  headerSlot,
}: {
  categories: Category[];
  products: Product[];
  selectedCategoryId: number | 'all';
  onSelectCategory: (id: number | 'all') => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  cartQtyByProduct: Record<number, number>;
  onProductTap: (product: Product) => void;
  onQuickPlus: (product: Product) => void;
  onQuickMinus: (product: Product) => void;
  mode?: 'pos' | 'import';
  allowOutOfStock?: boolean;
  hasCartItems?: boolean;
  headerSlot?: ReactNode;
}) {
  const isImport = mode === 'import';
  const countByCategory = useMemo(() => {
    const map: Record<number, number> = {};
    for (const p of products) {
      map[p.category_id] = (map[p.category_id] ?? 0) + 1;
    }
    return map;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategoryId !== 'all' && p.category_id !== selectedCategoryId) return false;
      if (q && !p.name.toLowerCase().includes(q) && !(p.sku ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [products, selectedCategoryId, searchQuery]);

  return (
    <div className={cn('flex h-full min-h-0 flex-col', isImport ? 'bg-[#FFFDF7]' : 'bg-[#F4F6FA]')}>
      {/* Import Mode Safety Banner */}
      {isImport && (
        <div className="shrink-0 flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-800 sm:px-5">
          <History className="h-4 w-4 shrink-0 text-amber-600" />
          <span className="truncate">
            MODE IMPORT DATA — Transaksi dicatat ke tanggal mundur &amp; tidak masuk ke Layar Dapur atau Kas Shift.
          </span>
        </div>
      )}

      {/* Clean Search + Mode Switch + Category Tiles Bar */}
      <div className="shrink-0 space-y-3 px-4 pt-3.5 pb-2 sm:px-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full min-w-0 sm:min-w-[200px] sm:flex-1">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Cari nama menu atau SKU..."
              className={cn(
                'min-h-[44px] w-full rounded-full border border-[#E2E8F0] bg-white pl-10 pr-4 text-base font-medium text-[#0F172A] shadow-sm placeholder:text-[#94A3B8] transition-colors focus:outline-none focus:ring-2 sm:text-sm',
                isImport
                  ? 'focus:border-amber-500 focus:ring-amber-500/15'
                  : 'focus:border-[#0A56C8] focus:ring-[#0A56C8]/15'
              )}
            />
          </div>
          {headerSlot}
        </div>

        {/* Square 3D Illustration Category Cards */}
        <div className="no-scrollbar flex items-stretch gap-2.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => onSelectCategory('all')}
            className={cn(
              'flex min-w-[92px] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border px-3 py-2 transition-all duration-150',
              selectedCategoryId === 'all'
                ? isImport
                  ? 'border-amber-500 bg-amber-50 shadow-sm ring-1 ring-amber-500/15'
                  : 'border-[#0A56C8] bg-[#EFF6FF] shadow-sm ring-1 ring-[#0A56C8]/15'
                : 'border-[#E2E8F0] bg-white hover:border-[#CBD5E1]'
            )}
          >
            <img
              src="/spa/categories/all.png"
              alt="Semua Menu"
              className="h-11 w-11 object-contain select-none pointer-events-none"
              draggable={false}
            />
            <span
              className={cn(
                'text-[11px] font-semibold leading-tight',
                selectedCategoryId === 'all'
                  ? isImport
                    ? 'text-amber-700'
                    : 'text-[#0A56C8]'
                  : 'text-[#334155]'
              )}
            >
              Semua Menu
            </span>
            <span className="text-[10px] font-medium text-[#94A3B8] tabular-nums">
              {products.length} item
            </span>
          </button>

          {categories.map((cat) => {
            const active = selectedCategoryId === cat.id;
            const imgSrc = getCategoryImage(cat.name, cat.slug);
            const count = countByCategory[cat.id] ?? 0;

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onSelectCategory(cat.id)}
                className={cn(
                  'flex min-w-[92px] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border px-3 py-2 transition-all duration-150',
                  active
                    ? isImport
                      ? 'border-amber-500 bg-amber-50 shadow-sm ring-1 ring-amber-500/15'
                      : 'border-[#0A56C8] bg-[#EFF6FF] shadow-sm ring-1 ring-[#0A56C8]/15'
                    : 'border-[#E2E8F0] bg-white hover:border-[#CBD5E1]'
                )}
              >
                {imgSrc ? (
                  <img
                    src={imgSrc}
                    alt={cat.name}
                    className="h-11 w-11 object-contain select-none pointer-events-none"
                    draggable={false}
                  />
                ) : (
                  <div
                    className={cn(
                      'flex h-11 w-11 items-center justify-center rounded-xl',
                      active
                        ? isImport
                          ? 'bg-amber-600 text-white'
                          : 'bg-[#0A56C8] text-white'
                        : 'bg-[#F1F5F9] text-[#475569]'
                    )}
                  >
                    <Utensils className="h-5 w-5" strokeWidth={2} />
                  </div>
                )}
                <span
                  className={cn(
                    'max-w-[84px] truncate text-[11px] font-semibold leading-tight',
                    active ? (isImport ? 'text-amber-700' : 'text-[#0A56C8]') : 'text-[#334155]'
                  )}
                >
                  {cat.name}
                </span>
                <span className="text-[10px] font-medium text-[#94A3B8] tabular-nums">
                  {count} item
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Clean Product Grid */}
      <div
        className={cn(
          'flex-1 overflow-y-auto overscroll-contain px-4 pt-2 sm:px-5 scrollbar-thin',
          hasCartItems ? 'pb-24 lg:pb-5' : 'pb-5'
        )}
      >
        {filteredProducts.length === 0 ? (
          <div className="flex h-60 flex-col items-center justify-center rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-6 text-center">
            <Search className="mb-2 h-7 w-7 text-[#94A3B8]" />
            <p className="text-sm font-semibold text-[#0F172A]">Menu tidak ditemukan</p>
            <p className="mt-0.5 text-xs text-[#64748B]">Coba ubah kata kunci atau kategori.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-3.5 xl:grid-cols-4">
            {filteredProducts.map((product) => {
              const stockState = normalizeStockStatus(
                product.stock_status,
                product.is_recipe_based ? product.calculated_stock : product.stock
              );
              const isZeroStock =
                stockState === 'out_of_stock' ||
                (product.is_recipe_based ? product.calculated_stock <= 0 : product.stock <= 0);
              const outOfStock = isZeroStock && !allowOutOfStock;
              const lowStock = !isZeroStock && stockState === 'low_stock';
              const inCartQty = cartQtyByProduct[product.id] ?? 0;
              const hasOptions =
                (product.variation_groups?.length ?? 0) > 0 || (product.addons?.length ?? 0) > 0;

              return (
                <div
                  key={product.id}
                  onClick={() => {
                    if (!outOfStock) onProductTap(product);
                  }}
                  className={cn(
                    'group flex flex-col overflow-hidden rounded-2xl border bg-white p-2.5 transition-all duration-150 select-none',
                    outOfStock
                      ? 'cursor-not-allowed border-[#E2E8F0] opacity-60'
                      : inCartQty > 0
                      ? isImport
                        ? 'cursor-pointer border-amber-500 shadow-sm ring-2 ring-amber-500/15'
                        : 'cursor-pointer border-[#0A56C8] shadow-sm ring-2 ring-[#0A56C8]/12'
                      : isImport
                      ? 'cursor-pointer border-[#E2E8F0] shadow-sm hover:border-amber-300'
                      : 'cursor-pointer border-[#E2E8F0] shadow-sm hover:border-[#93C5FD]'
                  )}
                >
                  {/* 4:3 Rounded Photo */}
                  <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-[#F1F5F9]">
                    {product.image_url ? (
                      <img
                        src={product.image_url}
                        alt={product.name}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[#94A3B8]">
                        <ImageOff className="h-7 w-7" />
                      </div>
                    )}

                    {(outOfStock || lowStock || (isZeroStock && allowOutOfStock)) && (
                      <span
                        className={cn(
                          'absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-bold shadow-sm',
                          outOfStock ? 'bg-[#EF4444] text-white' : 'bg-[#F59E0B] text-white'
                        )}
                      >
                        {outOfStock ? 'Habis' : isZeroStock ? 'Stok 0' : 'Menipis'}
                      </span>
                    )}

                    {inCartQty > 0 && (
                      <span
                        className={cn(
                          'absolute right-2 top-2 flex h-6 min-w-[24px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold text-white tabular-nums shadow',
                          isImport ? 'bg-amber-600' : 'bg-[#0A56C8]'
                        )}
                      >
                        {inCartQty}
                      </span>
                    )}
                  </div>

                  {/* Full-width Product Name (clean hierarchy, no category line) */}
                  <h3 className="mt-2.5 line-clamp-2 text-[13px] font-semibold leading-snug text-[#0F172A]">
                    {product.name}
                  </h3>

                  {/* Bottom Row: Price left + Circular (- qty +) right */}
                  <div
                    className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span
                      className={cn(
                        'text-sm font-bold tabular-nums',
                        isImport ? 'text-amber-700' : 'text-[#0A56C8]'
                      )}
                    >
                      {formatRupiah(product.selling_price)}
                    </span>

                    <div className="ml-auto flex items-center gap-1">
                      {inCartQty > 0 && !hasOptions && (
                        <>
                          <button
                            type="button"
                            onClick={() => onQuickMinus(product)}
                            className="flex h-10 w-10 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] transition-colors hover:bg-[#E2E8F0] sm:h-11 sm:w-11"
                            aria-label={`Kurangi ${product.name}`}
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="min-w-[20px] text-center text-xs font-bold text-[#0F172A] tabular-nums">
                            {inCartQty}
                          </span>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={outOfStock}
                        onClick={() => (hasOptions ? onProductTap(product) : onQuickPlus(product))}
                        className={cn(
                          'flex h-11 w-11 items-center justify-center rounded-full text-white shadow-sm transition-colors disabled:bg-[#E2E8F0] disabled:text-[#94A3B8]',
                          inCartQty > 0 && !hasOptions && 'h-10 w-10 sm:h-11 sm:w-11',
                          isImport
                            ? 'bg-amber-600 hover:bg-amber-700'
                            : 'bg-[#0A56C8] hover:bg-[#0844A0]'
                        )}
                        aria-label={`Tambah ${product.name}`}
                      >
                        <Plus className="h-4 w-4" strokeWidth={2.4} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
