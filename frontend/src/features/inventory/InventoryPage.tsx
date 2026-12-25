import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Package, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { catalogApi } from '@/api/endpoints';
import type { RawMaterial } from '@/types/api';
import { cn, formatDateTime, formatNumber, formatRupiah, normalizeStockStatus } from '@/lib/format';
import { isOwnerRole, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState, PageLoader, Pagination } from '@/components/ui/Misc';

type Tab = 'materials' | 'movements';

export function InventoryPage({
  embeddedTab,
  createSignal = 0,
  movementTypeFilter,
}: {
  embeddedTab?: Tab;
  createSignal?: number;
  movementTypeFilter?: string;
} = {}) {
  const isEmbedded = Boolean(embeddedTab);
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const canOwner = isOwnerRole(user);
  const numericBranchId = typeof activeBranchId === 'number' ? activeBranchId : null;
  const toast = useUiStore((s) => s.toast);

  const [tab, setTab] = useState<Tab>(embeddedTab ?? 'materials');
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [localMovementType, setLocalMovementType] = useState('');
  const [page, setPage] = useState(1);
  const lastCreateSignalRef = useRef(createSignal);
  const effectiveMovementType = movementTypeFilter !== undefined ? movementTypeFilter : localMovementType;

  useEffect(() => {
    if (movementTypeFilter !== undefined) {
      setPage(1);
    }
  }, [movementTypeFilter]);

  useEffect(() => {
    if (embeddedTab && embeddedTab !== tab) {
      setTab(embeddedTab);
      setPage(1);
    }
  }, [embeddedTab, tab]);

  useEffect(() => {
    if (createSignal > 0 && createSignal !== lastCreateSignalRef.current) {
      lastCreateSignalRef.current = createSignal;
      openCreateMat();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal]);

  // Raw Material CRUD state
  const [matModalOpen, setMatModalOpen] = useState(false);
  const [editingMat, setEditingMat] = useState<RawMaterial | null>(null);
  const [matName, setMatName] = useState('');
  const [matSku, setMatSku] = useState('');
  const [matUnit, setMatUnit] = useState('pcs');
  const [matStock, setMatStock] = useState('0');
  const [matThreshold, setMatThreshold] = useState('10');
  const [matCost, setMatCost] = useState('0');
  const [matSaving, setMatSaving] = useState(false);
  const [deleteMat, setDeleteMat] = useState<RawMaterial | null>(null);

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
    queryKey: ['stock-movements', activeBranchId, page, effectiveMovementType],
    enabled: tab === 'movements' && canOwner,
    queryFn: () =>
      catalogApi.stockMovements({
        page,
        per_page: 20,
        type: effectiveMovementType || undefined,
      }),
  });

  const requireBranch = () => {
    if (numericBranchId === null) {
      toast({
        type: 'warning',
        title: 'Pilih cabang spesifik',
        message: 'Pilih cabang terlebih dahulu di bilah atas sebelum mengubah data.',
      });
      return false;
    }
    return true;
  };

  const openCreateMat = () => {
    if (!requireBranch()) return;
    setEditingMat(null);
    setMatName('');
    setMatSku('');
    setMatUnit('pcs');
    setMatStock('0');
    setMatThreshold('10');
    setMatCost('0');
    setMatModalOpen(true);
  };

  const openEditMat = (m: RawMaterial) => {
    if (!requireBranch()) return;
    setEditingMat(m);
    setMatName(m.name);
    setMatSku(m.sku || '');
    setMatUnit(m.unit);
    setMatStock(String(m.stock));
    setMatThreshold(String(m.low_stock_threshold));
    setMatCost(String(m.cost_per_unit));
    setMatModalOpen(true);
  };

  const handleSaveMat = async () => {
    if (!matName.trim() || !matSku.trim() || !matUnit.trim()) {
      toast({ type: 'error', title: 'Lengkapi data', message: 'Nama, SKU, dan satuan wajib diisi.' });
      return;
    }
    setMatSaving(true);
    try {
      const payload = {
        name: matName.trim(),
        sku: matSku.trim(),
        unit: matUnit.trim(),
        stock: Number(matStock || 0),
        low_stock_threshold: Number(matThreshold || 0),
        cost_per_unit: Number(matCost || 0),
      };
      if (editingMat) {
        await catalogApi.updateRawMaterial(editingMat.id, payload);
        toast({
          type: 'success',
          title: 'Bahan baku diperbarui',
          message: 'HPP produk & add-on terkait disinkronkan bila harga berubah.',
        });
      } else {
        await catalogApi.storeRawMaterial(payload);
        toast({ type: 'success', title: 'Bahan baku ditambahkan' });
      }
      setMatModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['raw-materials'] });
      queryClient.invalidateQueries({ queryKey: ['raw-materials-all'] });
      queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menyimpan bahan baku',
        message: err instanceof Error ? err.message : 'Periksa kembali input.',
      });
    } finally {
      setMatSaving(false);
    }
  };

  const handleDeleteMat = async () => {
    if (!deleteMat) return;
    setMatSaving(true);
    try {
      await catalogApi.deleteRawMaterial(deleteMat.id);
      toast({ type: 'success', title: 'Bahan baku dihapus' });
      setDeleteMat(null);
      queryClient.invalidateQueries({ queryKey: ['raw-materials'] });
      queryClient.invalidateQueries({ queryKey: ['raw-materials-all'] });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Tidak dapat menghapus bahan baku',
        message: err instanceof Error ? err.message : 'Bahan baku masih digunakan.',
      });
    } finally {
      setMatSaving(false);
    }
  };

  const content = (
    <div className="space-y-4">
      {!isEmbedded && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">Bahan Baku</h1>
              <p className="text-xs text-[#64748B]">
                Pantau stok fisik bahan baku cabang dan riwayat buku mutasi stok permanen.
              </p>
            </div>

            {canOwner && tab === 'materials' && (
              <Button onClick={openCreateMat}>
                <Plus className="h-4 w-4" />
                Tambah Bahan Baku
              </Button>
            )}
          </div>

          <div className="flex gap-1.5 rounded-xl border border-[#E2E8F0] bg-white p-1 w-fit">
            {[
              { id: 'materials', label: 'Stok Bahan Baku', show: true },
              { id: 'movements', label: 'Mutasi Stok', show: canOwner },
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
                    'min-h-[38px] shrink-0 rounded-lg px-4 text-xs font-semibold transition-colors',
                    tab === t.id ? 'bg-[#0A56C8] text-white' : 'text-[#64748B] hover:bg-[#F1F5F9]'
                  )}
                >
                  {t.label}
                </button>
              ))}
          </div>
        </>
      )}

        {tab === 'materials' && (
          <>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-full min-w-0 sm:min-w-[220px] sm:flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Cari nama bahan baku atau SKU..."
                  className="min-h-[42px] w-full rounded-xl border border-[#E2E8F0] bg-white pl-9 pr-3 text-base focus:border-[#0A56C8] focus:outline-none sm:text-xs"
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
                {/* Mobile Card View - Raw Materials */}
                <div className="space-y-2.5 md:hidden">
                  {materialsQuery.data.data.map((m) => {
                    const statusKey = normalizeStockStatus(
                      m.stock_status,
                      m.stock,
                      m.low_stock_threshold
                    );
                    return (
                      <div
                        key={m.id}
                        className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm tabular-nums"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#0F172A]">{m.name}</p>
                            <p className="text-[11px] text-[#64748B]">SKU: {m.sku || '-'}</p>
                          </div>
                          <Badge
                            variant={
                              statusKey === 'out_of_stock'
                                ? 'danger'
                                : statusKey === 'low_stock'
                                ? 'warning'
                                : 'success'
                            }
                          >
                            {statusKey === 'out_of_stock'
                              ? 'Habis'
                              : statusKey === 'low_stock'
                              ? 'Menipis'
                              : 'Aman'}
                          </Badge>
                        </div>
                        <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-[#E2E8F0] pt-2.5 text-xs">
                          <div>
                            <p className="text-[10px] text-[#64748B]">Stok</p>
                            <p
                              className={cn(
                                'font-bold',
                                statusKey === 'out_of_stock'
                                  ? 'text-[#EF4444]'
                                  : statusKey === 'low_stock'
                                  ? 'text-amber-700'
                                  : 'text-[#0F172A]'
                              )}
                            >
                              {formatNumber(m.stock)} {m.unit}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] text-[#64748B]">Batas Min</p>
                            <p className="font-semibold text-[#475569]">
                              {formatNumber(m.low_stock_threshold)} {m.unit}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-[10px] text-[#64748B]">HPP / Unit</p>
                            <p className="font-semibold text-[#0F172A]">{formatRupiah(m.cost_per_unit)}</p>
                          </div>
                        </div>
                        {canOwner && (
                          <div className="mt-3 grid grid-cols-2 gap-2">
                            <Button variant="outline" size="sm" className="w-full" onClick={() => openEditMat(m)}>
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="w-full border border-red-200 text-[#EF4444] hover:bg-red-50"
                              onClick={() => setDeleteMat(m)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Hapus
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="hidden overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm md:block">
                  <table className="w-full min-w-[720px] text-left text-xs">
                    <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Bahan Baku</th>
                        <th className="px-4 py-3 font-semibold">SKU</th>
                        <th className="px-4 py-3 font-semibold text-right">Stok</th>
                        <th className="px-4 py-3 font-semibold text-right">Batas Min</th>
                        <th className="px-4 py-3 font-semibold text-right">HPP / Unit</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        {canOwner && <th className="px-4 py-3 font-semibold text-right">Aksi</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0] tabular-nums">
                      {materialsQuery.data.data.map((m) => {
                        const statusKey = normalizeStockStatus(
                          m.stock_status,
                          m.stock,
                          m.low_stock_threshold
                        );
                        return (
                          <tr key={m.id} className="hover:bg-[#F8FAFC]">
                            <td className="px-4 py-3 font-semibold text-[#0F172A]">{m.name}</td>
                            <td className="px-4 py-3 text-[#64748B]">{m.sku || '-'}</td>
                            <td
                              className={cn(
                                'px-4 py-3 text-right font-bold',
                                statusKey === 'out_of_stock'
                                  ? 'text-[#EF4444]'
                                  : statusKey === 'low_stock'
                                  ? 'text-amber-700'
                                  : 'text-[#0F172A]'
                              )}
                            >
                              {formatNumber(m.stock)} {m.unit}
                            </td>
                            <td className="px-4 py-3 text-right text-[#64748B]">
                              {formatNumber(m.low_stock_threshold)} {m.unit}
                            </td>
                            <td className="px-4 py-3 text-right">{formatRupiah(m.cost_per_unit)}</td>
                            <td className="px-4 py-3">
                              <Badge
                                variant={
                                  statusKey === 'out_of_stock'
                                    ? 'danger'
                                    : statusKey === 'low_stock'
                                    ? 'warning'
                                    : 'success'
                                }
                              >
                                {statusKey === 'out_of_stock'
                                  ? 'Habis'
                                  : statusKey === 'low_stock'
                                  ? 'Menipis'
                                  : 'Aman'}
                              </Badge>
                            </td>
                            {canOwner && (
                              <td className="px-4 py-3">
                                <div className="flex justify-end gap-1.5">
                                  <Button variant="outline" size="sm" onClick={() => openEditMat(m)}>
                                    <Pencil className="h-3.5 w-3.5" />
                                    Edit
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="text-[#EF4444] hover:bg-red-50"
                                    onClick={() => setDeleteMat(m)}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                    Hapus
                                  </Button>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <Pagination meta={materialsQuery.data.meta} onPageChange={setPage} />
              </>
            )}
          </>
        )}

        {tab === 'movements' && (
          <>
            {!isEmbedded && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={localMovementType}
                  onChange={(e) => {
                    setLocalMovementType(e.target.value);
                    setPage(1);
                  }}
                  className="min-h-[42px] rounded-xl border border-[#E2E8F0] bg-white px-3 text-base font-medium text-[#0F172A] focus:border-[#0A56C8] focus:outline-none sm:text-xs"
                >
                  <option value="">Semua Tipe Mutasi</option>
                  <option value="sale">Penjualan (Sale)</option>
                  <option value="void_restore">Pengembalian Void</option>
                  <option value="restock">Restock</option>
                  <option value="wastage">Wastage</option>
                  <option value="adjustment">Penyesuaian</option>
                </select>
              </div>
            )}
            {movementsQuery.isLoading ? (
              <PageLoader />
            ) : !(movementsQuery.data?.data.length) ? (
              <EmptyState icon={<Package className="h-6 w-6" />} title="Belum ada mutasi stok" />
            ) : (
              <>
                {/* Mobile Card View - Stock Movements */}
                <div className="space-y-2.5 md:hidden">
                  {movementsQuery.data.data.map((sm) => (
                    <div
                      key={sm.id}
                      className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm tabular-nums"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#0F172A]">
                            {sm.raw_material_name || sm.product_name || '-'}
                          </p>
                          <p className="text-[11px] text-[#64748B]">
                            {formatDateTime(sm.created_at)}
                            {sm.user_name ? ` • ${sm.user_name}` : ''}
                          </p>
                        </div>
                        <Badge variant={sm.quantity_change >= 0 ? 'success' : 'warning'}>{sm.type}</Badge>
                      </div>
                      <div className="mt-2.5 flex items-center justify-between border-t border-[#E2E8F0] pt-2 text-xs">
                        <span className="text-[#475569]">
                          {formatNumber(sm.balance_before)} → {formatNumber(sm.balance_after)}
                        </span>
                        <span
                          className={`font-bold ${
                            sm.quantity_change >= 0 ? 'text-emerald-700' : 'text-[#EF4444]'
                          }`}
                        >
                          {sm.quantity_change > 0 ? '+' : ''}
                          {formatNumber(sm.quantity_change)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="hidden overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm md:block">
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
            )}
          </>
        )}

      {/* Modal Raw Material */}
      <Modal
        open={matModalOpen}
        onClose={() => setMatModalOpen(false)}
        title={editingMat ? 'Edit Bahan Baku' : 'Tambah Bahan Baku'}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setMatModalOpen(false)}>Batal</Button>
            <Button loading={matSaving} onClick={handleSaveMat}>Simpan</Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <Input label="Nama Bahan Baku" value={matName} onChange={(e) => setMatName(e.target.value)} placeholder="Contoh: Roti Bun Brioche" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input label="SKU" value={matSku} onChange={(e) => setMatSku(e.target.value)} placeholder="RM-BUN-01" />
            <Input label="Satuan" value={matUnit} onChange={(e) => setMatUnit(e.target.value)} placeholder="pcs / gram / ml" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input type="number" min={0} step="0.01" label="Stok Saat Ini" value={matStock} onChange={(e) => setMatStock(e.target.value)} />
            <Input type="number" min={0} step="0.01" label="Batas Stok Menipis" value={matThreshold} onChange={(e) => setMatThreshold(e.target.value)} />
          </div>
          <Input type="number" min={0} step="1" label="HPP per Satuan (Rp)" value={matCost} onChange={(e) => setMatCost(e.target.value)} />
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteMat)}
        onClose={() => setDeleteMat(null)}
        onConfirm={handleDeleteMat}
        title={`Hapus Bahan Baku "${deleteMat?.name ?? ''}"?`}
        description="Bahan baku yang masih dipakai di resep produk, add-on, atau variasi tidak akan diizinkan untuk dihapus."
        confirmLabel="Ya, Hapus"
        loading={matSaving}
      />
    </div>
  );

  if (isEmbedded) {
    return content;
  }

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-6xl">{content}</div>
    </div>
  );
}
