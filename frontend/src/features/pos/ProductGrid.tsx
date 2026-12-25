import { useMemo } from 'react';
import {
  Coffee,
  CupSoda,
  Flame,
  ImageOff,
  LayoutGrid,
  Minus,
  Plus,
  Search,
  Sparkles,
  Utensils,
} from 'lucide-react';
import type { Category, Product } from '@/types/api';
import { cn, formatRupiah } from '@/lib/format';

function getCategoryStyle(name: string) {
  const lower = name.toLowerCase();
  if (lower.includes('burger') || lower.includes('smash')) {
    return { Icon: Flame, bg: 'bg-orange-50', color: 'text-orange-600' };
  }
  if (lower.includes('combo') || lower.includes('paket')) {
    return { Icon: Sparkles, bg: 'bg-indigo-50', color: 'text-indigo-600' };
  }
  if (lower.includes('drink') || lower.includes('minum') || lower.includes('tea') || lower.includes('soda')) {
    return { Icon: CupSoda, bg: 'bg-sky-50', color: 'text-sky-600' };
  }
  if (lower.includes('kopi') || lower.includes('coffee')) {
    return { Icon: Coffee, bg: 'bg-amber-50', color: 'text-amber-700' };
  }
  return { Icon: Utensils, bg: 'bg-emerald-50', color: 'text-emerald-600' };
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
}) {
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
    <div className="flex h-full min-h-0 flex-col bg-[#F4F6FA]">
      {/* Clean Search + Category Tiles Bar (no duplicate clock/date/user) */}
      <div className="shrink-0 space-y-3 px-4 pt-3.5 pb-2 sm:px-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Cari nama menu atau SKU..."
            className="min-h-[42px] w-full rounded-full border border-[#E2E8F0] bg-white pl-10 pr-4 text-sm font-medium text-[#0F172A] shadow-sm placeholder:text-[#94A3B8] transition-colors focus:border-[#0A56C8] focus:outline-none focus:ring-2 focus:ring-[#0A56C8]/15"
          />
        </div>

        {/* Square Icon Category Cards */}
        <div className="no-scrollbar flex items-stretch gap-2.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => onSelectCategory('all')}
            className={cn(
              'flex min-w-[88px] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border px-3 py-2 transition-all duration-150',
              selectedCategoryId === 'all'
                ? 'border-[#0A56C8] bg-[#EFF6FF] shadow-sm ring-1 ring-[#0A56C8]/15'
                : 'border-[#E2E8F0] bg-white hover:border-[#CBD5E1]'
            )}
          >
            <div
              className={cn(
                'flex h-8 w-8 items-center justify-center rounded-xl',
                selectedCategoryId === 'all'
                  ? 'bg-[#0A56C8] text-white'
                  : 'bg-[#F1F5F9] text-[#475569]'
              )}
            >
              <LayoutGrid className="h-4 w-4" strokeWidth={2} />
            </div>
            <span
              className={cn(
                'text-[11px] font-semibold leading-tight',
                selectedCategoryId === 'all' ? 'text-[#0A56C8]' : 'text-[#334155]'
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
            const { Icon, bg, color } = getCategoryStyle(cat.name);
            const count = countByCategory[cat.id] ?? 0;

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onSelectCategory(cat.id)}
                className={cn(
                  'flex min-w-[88px] shrink-0 flex-col items-center justify-center gap-1 rounded-2xl border px-3 py-2 transition-all duration-150',
                  active
                    ? 'border-[#0A56C8] bg-[#EFF6FF] shadow-sm ring-1 ring-[#0A56C8]/15'
                    : 'border-[#E2E8F0] bg-white hover:border-[#CBD5E1]'
                )}
              >
                <div
                  className={cn(
                    'flex h-8 w-8 items-center justify-center rounded-xl',
                    active ? 'bg-[#0A56C8] text-white' : cn(bg, color)
                  )}
                >
                  <Icon className="h-4 w-4" strokeWidth={2} />
                </div>
                <span
                  className={cn(
                    'max-w-[84px] truncate text-[11px] font-semibold leading-tight',
                    active ? 'text-[#0A56C8]' : 'text-[#334155]'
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
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-5 pt-2 sm:px-5 scrollbar-thin">
        {filteredProducts.length === 0 ? (
          <div className="flex h-60 flex-col items-center justify-center rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-6 text-center">
            <Search className="mb-2 h-7 w-7 text-[#94A3B8]" />
            <p className="text-sm font-semibold text-[#0F172A]">Menu tidak ditemukan</p>
            <p className="mt-0.5 text-xs text-[#64748B]">Coba ubah kata kunci atau kategori.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-3.5 xl:grid-cols-4">
            {filteredProducts.map((product) => {
              const outOfStock =
                product.stock_status === 'out_of_stock' ||
                (product.is_recipe_based ? product.calculated_stock <= 0 : product.stock <= 0);
              const lowStock = !outOfStock && product.stock_status === 'low_stock';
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
                      ? 'cursor-pointer border-[#0A56C8] shadow-sm ring-2 ring-[#0A56C8]/12'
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

                    {(outOfStock || lowStock) && (
                      <span
                        className={cn(
                          'absolute left-2 top-2 rounded-full px-2 py-0.5 text-[10px] font-bold shadow-sm',
                          outOfStock ? 'bg-[#EF4444] text-white' : 'bg-[#F59E0B] text-white'
                        )}
                      >
                        {outOfStock ? 'Habis' : 'Menipis'}
                      </span>
                    )}

                    {inCartQty > 0 && (
                      <span className="absolute right-2 top-2 flex h-6 min-w-[24px] items-center justify-center rounded-full bg-[#0A56C8] px-1.5 text-[11px] font-bold text-white tabular-nums shadow">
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
                    className="mt-auto flex items-center justify-between gap-2 pt-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="text-sm font-bold text-[#0A56C8] tabular-nums">
                      {formatRupiah(product.selling_price)}
                    </span>

                    <div className="flex items-center gap-1">
                      {inCartQty > 0 && !hasOptions && (
                        <>
                          <button
                            type="button"
                            onClick={() => onQuickMinus(product)}
                            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] transition-colors hover:bg-[#E2E8F0]"
                            aria-label={`Kurangi ${product.name}`}
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-[18px] text-center text-xs font-bold text-[#0F172A] tabular-nums">
                            {inCartQty}
                          </span>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={outOfStock}
                        onClick={() => (hasOptions ? onProductTap(product) : onQuickPlus(product))}
                        className="flex h-10 w-10 items-center justify-center rounded-full bg-[#0A56C8] text-white shadow-sm transition-colors hover:bg-[#0844A0] disabled:bg-[#E2E8F0] disabled:text-[#94A3B8]"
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
