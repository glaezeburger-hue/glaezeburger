import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Pencil, Plus, RefreshCw, Search, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { catalogApi } from '@/api/endpoints';
import type { VariationGroup } from '@/types/api';
import { cn, formatRupiah } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState, PageLoader } from '@/components/ui/Misc';
import { AddonsPage } from './AddonsPage';

type VarTab = 'variations' | 'addons';

interface OptionDraft {
  id?: number;
  name: string;
  short_name: string;
  price_modifier: string;
  cost_modifier: string;
  is_default: boolean;
  excluded_ingredients: number[];
}

export function VariationsPage() {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const toast = useUiStore((s) => s.toast);

  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: VarTab = searchParams.get('tab') === 'addons' ? 'addons' : 'variations';
  const setActiveTab = (next: VarTab) => {
    setSearchParams(next === 'variations' ? {} : { tab: next }, { replace: true });
  };
  const [addonCreateSignal, setAddonCreateSignal] = useState(0);
  const [addonSyncSignal, setAddonSyncSignal] = useState(0);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<VariationGroup | null>(null);
  const [groupName, setGroupName] = useState('');
  const [groupType, setGroupType] = useState<'single' | 'multiple'>('single');
  const [isRequired, setIsRequired] = useState(false);
  const [options, setOptions] = useState<OptionDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<VariationGroup | null>(null);

  const variationsQuery = useQuery({
    queryKey: ['admin-variations', search, typeFilter],
    queryFn: async () =>
      (await catalogApi.variations({ search: search.trim() || undefined, type: typeFilter || undefined })).data,
  });

  const materialsQuery = useQuery({
    queryKey: ['raw-materials-all', activeBranchId],
    enabled: modalOpen,
    queryFn: () => catalogApi.rawMaterials({ page: 1, per_page: 100 }),
  });

  const rawMaterials = materialsQuery.data?.data ?? [];

  const openCreate = () => {
    setEditing(null);
    setGroupName('');
    setGroupType('single');
    setIsRequired(false);
    setOptions([
      {
        name: '',
        short_name: '',
        price_modifier: '0',
        cost_modifier: '0',
        is_default: false,
        excluded_ingredients: [],
      },
    ]);
    setModalOpen(true);
  };

  const openEdit = (g: VariationGroup) => {
    setEditing(g);
    setGroupName(g.name);
    setGroupType(g.type);
    setIsRequired(g.is_required);
    setOptions(
      g.options.map((o) => ({
        id: o.id,
        name: o.name,
        short_name: o.short_name || '',
        price_modifier: String(o.price_modifier ?? 0),
        cost_modifier: String(o.cost_modifier ?? 0),
        is_default: o.is_default,
        excluded_ingredients: o.excluded_ingredients ?? [],
      }))
    );
    setModalOpen(true);
  };

  const handleSave = async () => {
    const validOptions = options.filter((o) => o.name.trim());
    if (!groupName.trim() || validOptions.length === 0) {
      toast({ type: 'error', title: 'Lengkapi data', message: 'Nama grup dan minimal 1 opsi wajib diisi.' });
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: groupName.trim(),
        type: groupType,
        is_required: isRequired,
        options: validOptions.map((o) => ({
          ...(o.id ? { id: o.id } : {}),
          name: o.name.trim(),
          short_name: o.short_name.trim() || undefined,
          price_modifier: Number(o.price_modifier || 0),
          cost_modifier: Number(o.cost_modifier || 0),
          is_default: o.is_default,
          excluded_ingredients: o.excluded_ingredients,
        })),
      };
      if (editing) {
        await catalogApi.updateVariation(editing.id, payload);
        toast({ type: 'success', title: 'Grup variasi diperbarui' });
      } else {
        await catalogApi.storeVariation(payload);
        toast({ type: 'success', title: 'Grup variasi ditambahkan' });
      }
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['admin-variations'] });
      queryClient.invalidateQueries({ queryKey: ['variations-all'] });
      queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menyimpan variasi',
        message: err instanceof Error ? err.message : 'Periksa kembali input.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await catalogApi.deleteVariation(deleteTarget.id);
      toast({ type: 'success', title: 'Grup variasi dihapus' });
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ['admin-variations'] });
      queryClient.invalidateQueries({ queryKey: ['variations-all'] });
      queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
    } catch (err) {
      toast({ type: 'error', title: 'Gagal menghapus', message: err instanceof Error ? err.message : '' });
    } finally {
      setSaving(false);
    }
  };

  const toggleExcluded = (optIdx: number, matId: number) => {
    setOptions((prev) =>
      prev.map((o, i) => {
        if (i !== optIdx) return o;
        const exists = o.excluded_ingredients.includes(matId);
        return {
          ...o,
          excluded_ingredients: exists
            ? o.excluded_ingredients.filter((id) => id !== matId)
            : [...o.excluded_ingredients, matId],
        };
      })
    );
  };

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">
              Variasi &amp; Add-ons
            </h1>
            <p className="text-xs text-[#64748B]">
              Atur opsi modifikasi menu, pengecualian bahan baku, serta tambahan berbayar dan sinkronisasi HPP.
            </p>
          </div>
          {activeTab === 'variations' ? (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Tambah Variasi
            </Button>
          ) : (
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => setAddonSyncSignal((n) => n + 1)}>
                <RefreshCw className="h-4 w-4" />
                Sinkron HPP
              </Button>
              <Button onClick={() => setAddonCreateSignal((n) => n + 1)}>
                <Plus className="h-4 w-4" />
                Tambah Add-on
              </Button>
            </div>
          )}
        </div>

        {/* Ordered Tabs + Right-aligned Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="no-scrollbar flex w-fit max-w-full gap-1.5 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white p-1">
            {(
              [
                { id: 'variations', label: 'Variasi' },
                { id: 'addons', label: 'Add-ons' },
              ] as Array<{ id: VarTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={cn(
                  'min-h-[38px] shrink-0 rounded-lg px-4 text-xs font-semibold transition-colors',
                  activeTab === t.id
                    ? 'bg-[#0A56C8] text-white shadow-sm'
                    : 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {activeTab === 'variations' && (
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="min-h-[46px] rounded-xl border border-[#E2E8F0] bg-white px-3.5 text-base font-medium text-[#0F172A] focus:border-[#0A56C8] focus:outline-none sm:text-xs"
            >
              <option value="">Semua Tipe</option>
              <option value="single">Pilihan Tunggal</option>
              <option value="multiple">Pilihan Ganda</option>
            </select>
          )}
        </div>

        {activeTab === 'addons' ? (
          <AddonsPage
            embedded
            createSignal={addonCreateSignal}
            syncSignal={addonSyncSignal}
          />
        ) : (
          <>
            <div className="relative max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama grup variasi..."
                className="min-h-[42px] w-full rounded-xl border border-[#E2E8F0] bg-white pl-9 pr-3 text-base focus:border-[#0A56C8] focus:outline-none sm:text-xs"
              />
            </div>

            {variationsQuery.isLoading ? (
          <PageLoader />
        ) : !(variationsQuery.data?.length) ? (
          <EmptyState icon={<SlidersHorizontal className="h-6 w-6" />} title="Belum ada grup variasi" />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {variationsQuery.data.map((group) => (
              <div key={group.id} className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-bold text-[#0F172A]">{group.name}</h2>
                      <Badge variant={group.is_required ? 'primary' : 'default'}>
                        {group.is_required ? 'Wajib' : 'Opsional'}
                      </Badge>
                      <Badge variant="default">
                        {group.type === 'single' ? 'Tunggal' : 'Ganda'}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#64748B]">
                      {group.options.length} opsi tersedia
                    </p>
                  </div>
                  <div className="flex gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => openEdit(group)}>
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-[#EF4444] hover:bg-red-50"
                      onClick={() => setDeleteTarget(group)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {group.options.map((opt) => (
                    <div
                      key={opt.id}
                      className={cn(
                        'rounded-xl border px-2.5 py-1.5 text-xs tabular-nums',
                        opt.is_default
                          ? 'border-[#0A56C8]/40 bg-[#EFF6FF] text-[#0A56C8]'
                          : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#334155]'
                      )}
                    >
                      <span className="font-semibold">{opt.name}</span>
                      {opt.price_modifier !== 0 && (
                        <span className={cn('ml-1.5 text-[11px]', opt.price_modifier < 0 ? 'text-red-600' : 'text-[#64748B]')}>
                          {opt.price_modifier > 0 ? '+' : ''}
                          {formatRupiah(opt.price_modifier)}
                        </span>
                      )}
                      {opt.excluded_ingredients && opt.excluded_ingredients.length > 0 && (
                        <span className="ml-1.5 text-[10px] font-medium text-amber-700">
                          • Kecuali {opt.excluded_ingredients.length} bahan
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
          </>
        )}
      </div>

      {/* Create / Edit Modal (lg because it edits multiple options + excluded ingredients) */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Grup Variasi' : 'Tambah Grup Variasi'}
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>Batal</Button>
            <Button loading={saving} onClick={handleSave}>Simpan Variasi</Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Input label="Nama Grup Variasi" value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Contoh: Spicy Level" />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#334155]">Tipe Pilihan</label>
              <select
                value={groupType}
                onChange={(e) => setGroupType(e.target.value as 'single' | 'multiple')}
                className="min-h-[44px] w-full rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-sm"
              >
                <option value="single">Tunggal (Radio)</option>
                <option value="multiple">Ganda (Checkbox)</option>
              </select>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-semibold text-[#334155]">
            <input
              type="checkbox"
              checked={isRequired}
              onChange={(e) => setIsRequired(e.target.checked)}
              className="h-4 w-4 rounded text-[#0A56C8]"
            />
            Wajib dipilih kasir sebelum masuk keranjang
          </label>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[#0F172A]">Daftar Opsi</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setOptions((prev) => [
                    ...prev,
                    {
                      name: '',
                      short_name: '',
                      price_modifier: '0',
                      cost_modifier: '0',
                      is_default: false,
                      excluded_ingredients: [],
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Opsi
              </Button>
            </div>

            {options.map((opt, idx) => (
              <div key={idx} className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-end">
                  <div className="sm:col-span-4">
                    <Input
                      label="Nama Opsi"
                      value={opt.name}
                      onChange={(e) =>
                        setOptions((prev) =>
                          prev.map((o, i) => (i === idx ? { ...o, name: e.target.value } : o))
                        )
                      }
                      placeholder="No Cheese"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      label="Singkatan"
                      value={opt.short_name}
                      onChange={(e) =>
                        setOptions((prev) =>
                          prev.map((o, i) => (i === idx ? { ...o, short_name: e.target.value } : o))
                        )
                      }
                      placeholder="No Chz"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <Input
                      type="number"
                      label="Selisih Harga (Rp)"
                      value={opt.price_modifier}
                      onChange={(e) =>
                        setOptions((prev) =>
                          prev.map((o, i) => (i === idx ? { ...o, price_modifier: e.target.value } : o))
                        )
                      }
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      type="number"
                      label="Selisih HPP"
                      value={opt.cost_modifier}
                      onChange={(e) =>
                        setOptions((prev) =>
                          prev.map((o, i) => (i === idx ? { ...o, cost_modifier: e.target.value } : o))
                        )
                      }
                    />
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      disabled={options.length <= 1}
                      onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                      className="flex h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-red-200 text-[#EF4444] hover:bg-red-50 disabled:opacity-30 sm:w-[38px] sm:border-transparent"
                      aria-label="Hapus opsi"
                    >
                      <X className="h-4 w-4" />
                      <span className="text-xs font-semibold sm:hidden">Hapus Opsi</span>
                    </button>
                  </div>
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#334155]">
                  <input
                    type="checkbox"
                    checked={opt.is_default}
                    onChange={(e) =>
                      setOptions((prev) =>
                        prev.map((o, i) => (i === idx ? { ...o, is_default: e.target.checked } : o))
                      )
                    }
                    className="h-4 w-4 rounded text-[#0A56C8]"
                  />
                  Jadikan pilihan default
                </label>

                {rawMaterials.length > 0 && (
                  <div className="pt-1">
                    <p className="mb-1.5 text-[11px] font-medium text-[#64748B]">
                      Kecualikan bahan baku (HPP otomatis negatif saat dipilih, mis. No Cheese):
                    </p>
                    <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto scrollbar-thin">
                      {rawMaterials.map((rm) => {
                        const checked = opt.excluded_ingredients.includes(rm.id);
                        return (
                          <button
                            key={rm.id}
                            type="button"
                            onClick={() => toggleExcluded(idx, rm.id)}
                            className={cn(
                              'rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors',
                              checked
                                ? 'border-amber-400 bg-amber-50 text-amber-800'
                                : 'border-[#E2E8F0] bg-white text-[#64748B] hover:text-[#0F172A]'
                            )}
                          >
                            {rm.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Hapus Grup Variasi "${deleteTarget?.name ?? ''}"?`}
        description="Seluruh opsi di dalam grup variasi ini ikut terhapus dari menu terkait."
        confirmLabel="Ya, Hapus"
        loading={saving}
      />
    </div>
  );
}
