import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, PlusCircle, RefreshCw, Search, Trash2, X } from 'lucide-react';
import { catalogApi } from '@/api/endpoints';
import type { Addon } from '@/types/api';
import { formatRupiah } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState, PageLoader } from '@/components/ui/Misc';

interface IngredientRow {
  id: string;
  quantity: string;
}

export function AddonsPage({
  embedded = false,
  createSignal = 0,
  syncSignal = 0,
}: {
  embedded?: boolean;
  createSignal?: number;
  syncSignal?: number;
} = {}) {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const toast = useUiStore((s) => s.toast);

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Addon | null>(null);
  const [name, setName] = useState('');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [isActive, setIsActive] = useState(true);
  const [ingredients, setIngredients] = useState<IngredientRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Addon | null>(null);
  const lastCreateRef = useRef(createSignal);
  const lastSyncRef = useRef(syncSignal);

  useEffect(() => {
    if (createSignal > 0 && createSignal !== lastCreateRef.current) {
      lastCreateRef.current = createSignal;
      openCreate();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createSignal]);

  useEffect(() => {
    if (syncSignal > 0 && syncSignal !== lastSyncRef.current) {
      lastSyncRef.current = syncSignal;
      void handleSyncCosts();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncSignal]);

  const addonsQuery = useQuery({
    queryKey: ['admin-addons', search],
    queryFn: async () => (await catalogApi.addons({ search: search.trim() || undefined })).data,
  });

  const materialsQuery = useQuery({
    queryKey: ['raw-materials-all', activeBranchId],
    enabled: modalOpen,
    queryFn: () => catalogApi.rawMaterials({ page: 1, per_page: 100 }),
  });

  const rawMaterials = materialsQuery.data?.data ?? [];

  const estimatedCost = useMemo(
    () =>
      ingredients.reduce((sum, row) => {
        const mat = rawMaterials.find((m) => String(m.id) === row.id);
        return sum + (mat ? mat.cost_per_unit * Number(row.quantity || 0) : 0);
      }, 0),
    [ingredients, rawMaterials]
  );

  const openCreate = () => {
    setEditing(null);
    setName('');
    setSellingPrice('0');
    setIsActive(true);
    setIngredients([]);
    setModalOpen(true);
  };

  const openEdit = (a: Addon) => {
    setEditing(a);
    setName(a.name);
    setSellingPrice(String(a.selling_price));
    setIsActive(a.is_active);
    setIngredients(
      (a.raw_materials ?? []).map((rm) => ({
        id: String(rm.id),
        quantity: String(rm.quantity),
      }))
    );
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim()) {
      toast({ type: 'error', title: 'Nama add-on wajib diisi' });
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        selling_price: Number(sellingPrice || 0),
        is_active: isActive,
        ingredients: ingredients
          .filter((r) => r.id && Number(r.quantity) > 0)
          .map((r) => ({ id: Number(r.id), quantity: Number(r.quantity) })),
      };
      if (editing) {
        await catalogApi.updateAddon(editing.id, payload);
        toast({ type: 'success', title: 'Add-on diperbarui' });
      } else {
        await catalogApi.storeAddon(payload);
        toast({ type: 'success', title: 'Add-on ditambahkan' });
      }
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['admin-addons'] });
      queryClient.invalidateQueries({ queryKey: ['addons-all'] });
      queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
    } catch (err) {
      toast({ type: 'error', title: 'Gagal menyimpan add-on', message: err instanceof Error ? err.message : '' });
    } finally {
      setSaving(false);
    }
  };

  const handleSyncCosts = async () => {
    setSyncing(true);
    try {
      await catalogApi.syncAddonCosts();
      toast({ type: 'success', title: 'HPP seluruh add-on berhasil disinkronkan' });
      queryClient.invalidateQueries({ queryKey: ['admin-addons'] });
    } catch (err) {
      toast({ type: 'error', title: 'Gagal sinkron HPP', message: err instanceof Error ? err.message : '' });
    } finally {
      setSyncing(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await catalogApi.deleteAddon(deleteTarget.id);
      toast({ type: 'success', title: 'Add-on dihapus' });
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ['admin-addons'] });
      queryClient.invalidateQueries({ queryKey: ['addons-all'] });
      queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
    } catch (err) {
      toast({ type: 'error', title: 'Gagal menghapus add-on', message: err instanceof Error ? err.message : '' });
    } finally {
      setSaving(false);
    }
  };

  const content = (
    <div className="space-y-4">
      {!embedded && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">Add-ons</h1>
            <p className="text-xs text-[#64748B]">
              Kelola tambahan seperti Extra Patty, Extra Cheese, beserta resep &amp; sinkronisasi HPP.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" loading={syncing} onClick={handleSyncCosts}>
              <RefreshCw className="h-4 w-4" />
              Sinkron HPP
            </Button>
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Tambah Add-on
            </Button>
          </div>
        </div>
      )}

      <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama add-on..."
            className="min-h-[42px] w-full rounded-xl border border-[#E2E8F0] bg-white pl-9 pr-3 text-base focus:border-[#0A56C8] focus:outline-none sm:text-xs"
          />
        </div>

        {addonsQuery.isLoading ? (
          <PageLoader />
        ) : !(addonsQuery.data?.length) ? (
          <EmptyState icon={<PlusCircle className="h-6 w-6" />} title="Belum ada add-on" />
        ) : (
          <>
            {/* Mobile Card View */}
            <div className="space-y-2.5 md:hidden">
              {addonsQuery.data.map((a) => (
                <div
                  key={a.id}
                  className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm tabular-nums"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#0F172A]">{a.name}</p>
                      {(a.raw_materials?.length ?? 0) > 0 && (
                        <p className="mt-0.5 text-[11px] text-[#64748B]">
                          {a.raw_materials?.map((r) => `${r.quantity} ${r.unit} ${r.name}`).join(', ')}
                        </p>
                      )}
                    </div>
                    <Badge variant={a.is_active ? 'success' : 'default'}>
                      {a.is_active ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-[#E2E8F0] pt-2.5 text-xs">
                    <div>
                      <p className="text-[10px] text-[#64748B]">HPP</p>
                      <p className="font-semibold text-[#475569]">{formatRupiah(a.cost_price ?? 0)}</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[#64748B]">Harga Jual</p>
                      <p className="font-bold text-[#0F172A]">{formatRupiah(a.selling_price)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] text-[#64748B]">Margin</p>
                      <p className="font-semibold text-emerald-700">
                        {a.gross_margin !== null && a.gross_margin !== undefined ? `${a.gross_margin}%` : '-'}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex gap-2">
                    <Button variant="outline" size="sm" className="flex-1" onClick={() => openEdit(a)}>
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="border border-red-200 text-[#EF4444] hover:bg-red-50"
                      onClick={() => setDeleteTarget(a)}
                      aria-label="Hapus add-on"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm md:block">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Nama Add-on</th>
                    <th className="px-4 py-3 font-semibold text-right">HPP</th>
                    <th className="px-4 py-3 font-semibold text-right">Harga Jual</th>
                    <th className="px-4 py-3 font-semibold text-right">Margin</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] tabular-nums">
                  {addonsQuery.data.map((a) => (
                    <tr key={a.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0F172A]">{a.name}</p>
                        {(a.raw_materials?.length ?? 0) > 0 && (
                          <p className="text-[11px] text-[#64748B]">
                            {a.raw_materials?.map((r) => `${r.quantity} ${r.unit} ${r.name}`).join(', ')}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right text-[#64748B]">{formatRupiah(a.cost_price ?? 0)}</td>
                      <td className="px-4 py-3 text-right font-bold text-[#0F172A]">
                        {formatRupiah(a.selling_price)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                        {a.gross_margin !== null && a.gross_margin !== undefined ? `${a.gross_margin}%` : '-'}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={a.is_active ? 'success' : 'default'}>
                          {a.is_active ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1.5">
                          <Button variant="outline" size="sm" onClick={() => openEdit(a)}>
                            <Pencil className="h-3.5 w-3.5" />
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-[#EF4444] hover:bg-red-50"
                            onClick={() => setDeleteTarget(a)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Add-on' : 'Tambah Add-on'}
        subtitle={`Estimasi HPP otomatis: ${formatRupiah(estimatedCost)}`}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Batal</Button>
            <Button loading={saving} onClick={handleSave}>Simpan</Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <Input label="Nama Add-on" value={name} onChange={(e) => setName(e.target.value)} placeholder="Contoh: Extra Cheese Slice" />
          <Input type="number" min={0} label="Harga Jual (Rp)" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} />
          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-semibold text-[#334155]">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 rounded text-[#0A56C8]"
            />
            Aktif &amp; dapat dipilih di POS
          </label>

          <div className="space-y-2 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[#0F172A]">Resep Bahan Baku</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIngredients((prev) => [...prev, { id: '', quantity: '1' }])}
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah
              </Button>
            </div>
            {ingredients.length === 0 ? (
              <p className="text-xs text-[#64748B]">Opsional — kosongkan bila tidak memotong bahan baku.</p>
            ) : (
              ingredients.map((row, idx) => (
                <div key={idx} className="grid grid-cols-12 items-center gap-2">
                  <select
                    value={row.id}
                    onChange={(e) =>
                      setIngredients((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, id: e.target.value } : r))
                      )
                    }
                    className="col-span-7 min-h-[38px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-white px-2 text-xs"
                  >
                    <option value="">Pilih bahan...</option>
                    {rawMaterials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.unit})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={row.quantity}
                    onChange={(e) =>
                      setIngredients((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r))
                      )
                    }
                    className="col-span-3 min-h-[38px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-white px-2 text-xs tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setIngredients((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-2 flex h-[38px] w-full items-center justify-center rounded-xl text-[#EF4444] hover:bg-red-50"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Hapus Add-on "${deleteTarget?.name ?? ''}"?`}
        description="Add-on akan dihapus (soft-delete) dan tidak lagi muncul di produk POS."
        confirmLabel="Ya, Hapus"
        loading={saving}
      />
    </div>
  );

  if (embedded) return content;

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-6xl">{content}</div>
    </div>
  );
}
