import { useMemo, type ReactNode } from 'react';
import {
  History,
  ImageOff,
  Info,
  Minus,
  Plus,
  Search,
  Utensils,
} from 'lucide-react';
import type { Category, Product } from '@/types/api';
import type { ProductStockSnapshot } from './stockEngine';
import { cn, formatNumber, formatRupiah } from '@/lib/format';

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

function buildStockTooltip(snapshot: ProductStockSnapshot): string {
  if (snapshot.hasMissingRecipe) {
    return 'Resep bahan baku belum diatur. Klik untuk detail.';
  }
  if (snapshot.isLimitReachedByCart) {
    const names = snapshot.problemIngredients
      .slice(0, 3)
      .map((i) => `${i.name} (sisa ${formatNumber(i.remainingStock)} ${i.unit})`)
      .join(', ');
    return names
      ? `Stok terpakai penuh di keranjang: ${names}. Klik untuk detail.`
      : 'Seluruh stok sudah terpakai di keranjang aktif. Klik untuk detail.';
  }
  const problems = snapshot.problemIngredients.slice(0, 3);
  if (problems.length === 0) {
    return `Sisa stok ${snapshot.remainingStock} porsi. Klik untuk rincian bahan.`;
  }
  const summary = problems
    .map(
      (i) =>
        `${i.name}: ${formatNumber(i.remainingStock)} ${i.unit} (${i.status === 'out_of_stock' ? 'Habis' : `cukup ${i.maxPortionsFromThis} porsi`})`
    )
    .join(' • ');
  return `${summary} — klik untuk detail`;
}

export function ProductGrid({
  categories,
  products,
  selectedCategoryId,
  onSelectCategory,
  searchQuery,
  onSearchChange,
  cartQtyByProduct,
  stockSnapshots,
  onProductTap,
  onQuickPlus,
  onQuickMinus,
  onOpenStockInfo,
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
  stockSnapshots: Record<number, ProductStockSnapshot>;
  onProductTap: (product: Product) => void;
  onQuickPlus: (product: Product) => void;
  onQuickMinus: (product: Product) => void;
  onOpenStockInfo: (product: Product) => void;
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
              const snapshot = stockSnapshots[product.id];
              const remaining = snapshot
                ? snapshot.remainingStock
                : product.is_recipe_based
                ? product.calculated_stock
                : product.stock;
              const isZeroRemaining = remaining <= 0;
              const isTrulyOut = isZeroRemaining && !(snapshot?.isLimitReachedByCart);
              const outOfStock = isZeroRemaining && !allowOutOfStock;
              const lowStock = !isZeroRemaining && remaining <= 10;
              const inCartQty = cartQtyByProduct[product.id] ?? 0;
              const hasOptions =
                (product.variation_groups?.length ?? 0) > 0 || (product.addons?.length ?? 0) > 0;
              const tooltip = snapshot ? buildStockTooltip(snapshot) : 'Klik untuk detail stok';

              const showStockBadge = outOfStock || lowStock || (isZeroRemaining && allowOutOfStock);
              const badgeText = outOfStock
                ? snapshot?.isLimitReachedByCart
                  ? 'Maks'
                  : 'Habis'
                : isZeroRemaining
                ? 'Stok 0'
                : `Sisa ${remaining}`;

              return (
                <div
                  key={product.id}
                  onClick={() => {
                    if (outOfStock) {
                      onOpenStockInfo(product);
                      return;
                    }
                    onProductTap(product);
                  }}
                  className={cn(
                    'group flex cursor-pointer flex-col overflow-hidden rounded-2xl border p-2.5 transition-all duration-150 select-none',
                    outOfStock
                      ? isTrulyOut
                        ? 'border-red-200/80 bg-slate-50/80 hover:border-red-300'
                        : 'border-amber-200 bg-amber-50/25 hover:border-amber-300'
                      : inCartQty > 0
                      ? isImport
                        ? 'border-amber-500 bg-white shadow-sm ring-2 ring-amber-500/15'
                        : 'border-[#0A56C8] bg-white shadow-sm ring-2 ring-[#0A56C8]/12'
                      : isImport
                      ? 'border-[#E2E8F0] bg-white shadow-sm hover:border-amber-300'
                      : 'border-[#E2E8F0] bg-white shadow-sm hover:border-[#93C5FD]'
                  )}
                >
                  {/* 4:3 Rounded Photo */}
                  <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-[#F1F5F9]">
                    {product.image_url ? (
                      <img
                        src={product.image_url}
                        alt={product.name}
                        loading="lazy"
                        className={cn(
                          'h-full w-full object-cover transition-transform duration-150',
                          outOfStock
                            ? isTrulyOut
                              ? 'grayscale-[65%] opacity-65'
                              : 'opacity-80'
                            : 'group-hover:scale-[1.03]'
                        )}
                      />
                    ) : (
                      <div
                        className={cn(
                          'flex h-full w-full items-center justify-center text-[#94A3B8]',
                          outOfStock && 'opacity-60'
                        )}
                      >
                        <ImageOff className="h-7 w-7" />
                      </div>
                    )}

                    {/* Subtle overlay on truly out-of-stock card */}
                    {outOfStock && isTrulyOut && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-900/25">
                        <span className="rounded-full bg-[#EF4444]/95 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white shadow">
                          Habis
                        </span>
                      </div>
                    )}

                    {/* Clickable Stock Quantity / Info Badge */}
                    {showStockBadge && !(outOfStock && isTrulyOut) && (
                      <button
                        type="button"
                        title={tooltip}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenStockInfo(product);
                        }}
                        className={cn(
                          'absolute left-2 top-2 inline-flex min-h-[24px] items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums text-white shadow-sm transition-transform active:scale-95',
                          outOfStock
                            ? 'bg-slate-700 hover:bg-slate-800'
                            : 'bg-[#F59E0B] hover:bg-amber-600'
                        )}
                      >
                        <Info className="h-3 w-3 shrink-0" />
                        {badgeText}
                      </button>
                    )}

                    {/* Info button on truly out-of-stock photo corner */}
                    {outOfStock && isTrulyOut && (
                      <button
                        type="button"
                        title={tooltip}
                        aria-label={`Detail bahan habis ${product.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenStockInfo(product);
                        }}
                        className="absolute left-2 top-2 inline-flex min-h-[26px] items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-bold text-[#EF4444] shadow-sm hover:bg-white"
                      >
                        <Info className="h-3 w-3 shrink-0" />
                        Cek Bahan
                      </button>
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
                  <h3
                    className={cn(
                      'mt-2.5 line-clamp-2 text-[13px] font-semibold leading-snug',
                      outOfStock && isTrulyOut ? 'text-[#64748B]' : 'text-[#0F172A]'
                    )}
                  >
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
                        outOfStock && isTrulyOut
                          ? 'text-[#94A3B8]'
                          : isImport
                          ? 'text-amber-700'
                          : 'text-[#0A56C8]'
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
                        title={outOfStock ? tooltip : `Tambah ${product.name}`}
                        onClick={() => (hasOptions ? onProductTap(product) : onQuickPlus(product))}
                        className={cn(
                          'flex h-11 w-11 items-center justify-center rounded-full text-white shadow-sm transition-colors disabled:cursor-not-allowed disabled:bg-[#E2E8F0] disabled:text-[#94A3B8]',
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
