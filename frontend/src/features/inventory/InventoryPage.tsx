import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Package, Search } from 'lucide-react';
import { catalogApi, financeApi } from '@/api/endpoints';
import { cn, formatDateTime, formatNumber, formatRupiah } from '@/lib/format';
import { isOwnerRole, useAuthStore } from '@/stores/authStore';
import { Badge } from '@/components/ui/Badge';
import { EmptyState, PageLoader, Pagination } from '@/components/ui/Misc';

type Tab = 'materials' | 'movements' | 'expenses' | 'wastages';

export function InventoryPage() {
  const user = useAuthStore((s) => s.user);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const canOwner = isOwnerRole(user);

  const [tab, setTab] = useState<Tab>('materials');
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [page, setPage] = useState(1);

  const materialsQuery = useQuery({
    queryKey: ['raw-materials', activeBranchId, page, search, lowStockOnly],
    enabled: tab === 'materials',
    queryFn: () =>
      catalogApi.rawMaterials({
        page,
        per_page: 20,
        search: search.trim() || undefined,
        low_stock_only: lowStockOnly || undefined,
      }),
  });

  const movementsQuery = useQuery({
    queryKey: ['stock-movements', activeBranchId, page],
    enabled: tab === 'movements' && canOwner,
    queryFn: () => catalogApi.stockMovements({ page, per_page: 20 }),
  });

  const expensesQuery = useQuery({
    queryKey: ['expenses', activeBranchId, page],
    enabled: tab === 'expenses' && canOwner,
    queryFn: () => financeApi.expenses({ page, per_page: 20 }),
  });

  const wastagesQuery = useQuery({
    queryKey: ['wastages', activeBranchId, page],
    enabled: tab === 'wastages' && canOwner,
    queryFn: () => financeApi.wastages({ page, per_page: 20 }),
  });

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-6xl space-y-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">
            Bahan Baku &amp; Pengeluaran
          </h1>
          <p className="text-xs text-[#64748B]">
            Pantau stok cabang, buku mutasi stok permanen, pengeluaran, dan wastage.
          </p>
        </div>

        <div className="no-scrollbar flex gap-1.5 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white p-1">
          {[
            { id: 'materials', label: 'Bahan Baku', show: true },
            { id: 'movements', label: 'Mutasi Stok', show: canOwner },
            { id: 'expenses', label: 'Pengeluaran', show: canOwner },
            { id: 'wastages', label: 'Wastage', show: canOwner },
          ]
            .filter((t) => t.show)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id as Tab);
                  setPage(1);
                }}
                className={cn(
                  'min-h-[38px] shrink-0 rounded-lg px-3.5 text-xs font-semibold transition-colors',
                  tab === t.id ? 'bg-[#0A56C8] text-white' : 'text-[#64748B] hover:bg-[#F1F5F9]'
                )}
              >
                {t.label}
              </button>
            ))}
        </div>

        {tab === 'materials' && (
          <>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Cari nama bahan baku atau SKU..."
                  className="min-h-[42px] w-full rounded-xl border border-[#E2E8F0] bg-white pl-9 pr-3 text-xs focus:border-[#0A56C8] focus:outline-none"
                />
              </div>
              <label className="flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#334155]">
                <input
                  type="checkbox"
                  checked={lowStockOnly}
                  onChange={(e) => {
                    setLowStockOnly(e.target.checked);
                    setPage(1);
                  }}
                  className="h-4 w-4 rounded border-[#CBD5E1] text-[#0A56C8]"
                />
                Hanya stok menipis
              </label>
            </div>

            {materialsQuery.isLoading ? (
              <PageLoader />
            ) : !(materialsQuery.data?.data.length) ? (
              <EmptyState icon={<Package className="h-6 w-6" />} title="Bahan baku tidak ditemukan" />
            ) : (
              <>
                <div className="overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Bahan Baku</th>
                        <th className="px-4 py-3 font-semibold">SKU</th>
                        <th className="px-4 py-3 font-semibold text-right">Stok</th>
                        <th className="px-4 py-3 font-semibold text-right">Batas Min</th>
                        <th className="px-4 py-3 font-semibold text-right">HPP / Unit</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] tabular-nums">
                      {materialsQuery.data.data.map((m) => (
                        <tr key={m.id} className="hover:bg-[#F8FAFC]">
                          <td className="px-4 py-3 font-semibold text-[#0F172A]">{m.name}</td>
                          <td className="px-4 py-3 text-[#64748B]">{m.sku || '-'}</td>
                          <td className="px-4 py-3 text-right font-bold">
                            {formatNumber(m.stock)} {m.unit}
                          </td>
                          <td className="px-4 py-3 text-right text-[#64748B]">
                            {formatNumber(m.low_stock_threshold)} {m.unit}
                          </td>
                          <td className="px-4 py-3 text-right">{formatRupiah(m.cost_per_unit)}</td>
                          <td className="px-4 py-3">
                            <Badge
                              variant={
                                m.stock_status === 'out_of_stock'
                                  ? 'danger'
                                  : m.stock_status === 'low_stock'
                                  ? 'warning'
                                  : 'success'
                              }
                            >
                              {m.stock_status === 'out_of_stock'
                                ? 'Habis'
                                : m.stock_status === 'low_stock'
                                ? 'Menipis'
                                : 'Aman'}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination meta={materialsQuery.data.meta} onPageChange={setPage} />
              </>
            )}
          </>
        )}

        {tab === 'movements' && (
          movementsQuery.isLoading ? (
            <PageLoader />
          ) : !(movementsQuery.data?.data.length) ? (
            <EmptyState icon={<Package className="h-6 w-6" />} title="Belum ada mutasi stok" />
          ) : (
            <>
              <div className="overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm">
                <table className="w-full min-w-[740px] text-left text-xs">
                  <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Waktu</th>
                      <th className="px-4 py-3 font-semibold">Item</th>
                      <th className="px-4 py-3 font-semibold">Tipe</th>
                      <th className="px-4 py-3 font-semibold text-right">Perubahan</th>
                      <th className="px-4 py-3 font-semibold text-right">Sebelum → Sesudah</th>
                      <th className="px-4 py-3 font-semibold">Oleh</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] tabular-nums">
                    {movementsQuery.data.data.map((sm) => (
                      <tr key={sm.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 text-[#64748B]">{formatDateTime(sm.created_at)}</td>
                        <td className="px-4 py-3 font-semibold text-[#0F172A]">
                          {sm.raw_material_name || sm.product_name || '-'}
                        </td>
                        <td className="px-4 py-3">
                          <Badge variant={sm.quantity_change >= 0 ? 'success' : 'warning'}>{sm.type}</Badge>
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-bold ${
                            sm.quantity_change >= 0 ? 'text-emerald-700' : 'text-[#EF4444]'
                          }`}
                        >
                          {sm.quantity_change > 0 ? '+' : ''}
                          {formatNumber(sm.quantity_change)}
                        </td>
                        <td className="px-4 py-3 text-right text-[#475569]">
                          {formatNumber(sm.balance_before)} → {formatNumber(sm.balance_after)}
                        </td>
                        <td className="px-4 py-3 text-[#64748B]">{sm.user_name || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination meta={movementsQuery.data.meta} onPageChange={setPage} />
            </>
          )
        )}

        {tab === 'expenses' && (
          expensesQuery.isLoading ? (
            <PageLoader />
          ) : !(expensesQuery.data?.data.length) ? (
            <EmptyState icon={<Package className="h-6 w-6" />} title="Belum ada pengeluaran" />
          ) : (
            <>
              <div className="overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Tanggal</th>
                      <th className="px-4 py-3 font-semibold">Kategori</th>
                      <th className="px-4 py-3 font-semibold">Deskripsi</th>
                      <th className="px-4 py-3 font-semibold">Metode</th>
                      <th className="px-4 py-3 font-semibold text-right">Nominal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] tabular-nums">
                    {expensesQuery.data.data.map((e) => (
                      <tr key={e.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 text-[#64748B]">{e.expense_date}</td>
                        <td className="px-4 py-3">
                          <Badge variant={e.category?.is_restock ? 'primary' : 'default'}>
                            {e.category?.name || 'Lain-lain'}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 font-medium text-[#0F172A]">{e.description}</td>
                        <td className="px-4 py-3 text-[#475569]">{e.payment_method}</td>
                        <td className="px-4 py-3 text-right font-bold text-[#0F172A]">
                          {formatRupiah(e.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination meta={expensesQuery.data.meta} onPageChange={setPage} />
            </>
          )
        )}

        {tab === 'wastages' && (
          wastagesQuery.isLoading ? (
            <PageLoader />
          ) : !(wastagesQuery.data?.data.length) ? (
            <EmptyState icon={<Package className="h-6 w-6" />} title="Belum ada catatan wastage" />
          ) : (
            <>
              <div className="overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Tanggal</th>
                      <th className="px-4 py-3 font-semibold">Bahan Baku</th>
                      <th className="px-4 py-3 font-semibold">Alasan</th>
                      <th className="px-4 py-3 font-semibold text-right">Qty</th>
                      <th className="px-4 py-3 font-semibold text-right">Total Rugi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] tabular-nums">
                    {wastagesQuery.data.data.map((w) => (
                      <tr key={w.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 text-[#64748B]">{w.wastage_date}</td>
                        <td className="px-4 py-3 font-semibold text-[#0F172A]">{w.raw_material_name}</td>
                        <td className="px-4 py-3 text-[#475569] capitalize">{w.reason}</td>
                        <td className="px-4 py-3 text-right">{formatNumber(w.quantity)}</td>
                        <td className="px-4 py-3 text-right font-bold text-[#EF4444]">
                          {formatRupiah(w.total_loss)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination meta={wastagesQuery.data.meta} onPageChange={setPage} />
            </>
          )
        )}
      </div>
    </div>
  );
}
