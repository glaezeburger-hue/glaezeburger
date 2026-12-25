import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  Copy,
  ImageIcon,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { catalogApi } from '@/api/endpoints';
import type { Product } from '@/types/api';
import { cn, formatRupiah } from '@/lib/format';
import { isSuperOwnerRole, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState, PageLoader, Pagination } from '@/components/ui/Misc';
import { InventoryPage } from '@/features/inventory/InventoryPage';

type CatalogTab = 'products' | 'materials' | 'movements';

interface IngredientRow {
  id: string;
  quantity: string;
}

export function ProductsPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const availableBranches = useAuthStore((s) => s.availableBranches);
  const canDuplicate = isSuperOwnerRole(user) && availableBranches.length > 1;
  const numericBranchId = typeof activeBranchId === 'number' ? activeBranchId : null;
  const toast = useUiStore((s) => s.toast);

  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeTab: CatalogTab =
    rawTab === 'materials' || rawTab === 'movements' ? rawTab : 'products';
  const [materialCreateSignal, setMaterialCreateSignal] = useState(0);
  const [movementType, setMovementType] = useState('');

  const setActiveTab = (next: CatalogTab) => {
    setSearchParams(next === 'products' ? {} : { tab: next }, { replace: true });
  };

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [page, setPage] = useState(1);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [costPrice, setCostPrice] = useState('0');
  const [stock, setStock] = useState('0');
  const [isActive, setIsActive] = useState(true);
  const [isRecipeBased, setIsRecipeBased] = useState(true);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [ingredients, setIngredients] = useState<IngredientRow[]>([]);
  const [selectedVariations, setSelectedVariations] = useState<number[]>([]);
  const [selectedAddons, setSelectedAddons] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [dupTarget, setDupTarget] = useState<Product | null>(null);
  const [dupBranchId, setDupBranchId] = useState('');

  const productsQuery = useQuery({
    queryKey: ['admin-products', activeBranchId, page, search, categoryFilter],
    queryFn: () =>
      catalogApi.products({
        page,
        per_page: 12,
        search: search.trim() || undefined,
        category_id: categoryFilter || undefined,
      }),
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: async () => (await catalogApi.categories()).data,
  });

  const materialsQuery = useQuery({
    queryKey: ['raw-materials-all', activeBranchId],
    enabled: modalOpen,
    queryFn: () => catalogApi.rawMaterials({ page: 1, per_page: 100 }),
  });

  const variationsQuery = useQuery({
    queryKey: ['variations-all'],
    enabled: modalOpen,
    queryFn: async () => (await catalogApi.variations()).data,
  });

  const addonsQuery = useQuery({
    queryKey: ['addons-all'],
    enabled: modalOpen,
    queryFn: async () => (await catalogApi.addons()).data,
  });

  const categories = categoriesQuery.data ?? [];
  const rawMaterials = materialsQuery.data?.data ?? [];
  const variationGroups = variationsQuery.data ?? [];
  const addonsList = addonsQuery.data ?? [];

  const calculatedHpp = useMemo(() => {
    if (!isRecipeBased) return Number(costPrice || 0);
    return ingredients.reduce((sum, row) => {
      const mat = rawMaterials.find((m) => String(m.id) === row.id);
      const qty = Number(row.quantity || 0);
      return sum + (mat ? mat.cost_per_unit * qty : 0);
    }, 0);
  }, [isRecipeBased, costPrice, ingredients, rawMaterials]);

  const marginPercent = useMemo(() => {
    const sell = Number(sellingPrice || 0);
    if (sell <= 0) return null;
    return Math.round(((sell - calculatedHpp) / sell) * 100);
  }, [sellingPrice, calculatedHpp]);

  const openCreate = () => {
    if (numericBranchId === null) {
      toast({ type: 'warning', title: 'Pilih cabang spesifik', message: 'Pilih cabang di bilah atas terlebih dahulu.' });
      return;
    }
    setEditing(null);
    setName('');
    setSku('');
    setCategoryId(categories[0] ? String(categories[0].id) : '');
    setDescription('');
    setSellingPrice('0');
    setCostPrice('0');
    setStock('0');
    setIsActive(true);
    setIsRecipeBased(true);
    setImageFile(null);
    setImagePreview(null);
    setIngredients([]);
    setSelectedVariations([]);
    setSelectedAddons([]);
    setModalOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setName(p.name);
    setSku(p.sku || '');
    setCategoryId(String(p.category_id));
    setDescription(p.description || '');
    setSellingPrice(String(p.selling_price));
    setCostPrice(String(p.cost_price));
    setStock(String(p.stock));
    setIsActive(p.is_active);
    setIsRecipeBased(p.is_recipe_based);
    setImageFile(null);
    setImagePreview(p.image_url);
    setIngredients(
      (p.raw_materials ?? []).map((rm) => ({
        id: String(rm.id),
        quantity: String(rm.quantity),
      }))
    );
    setSelectedVariations((p.variation_groups ?? []).map((g) => g.id));
    setSelectedAddons((p.addons ?? []).map((a) => a.id));
    setModalOpen(true);
  };

  const handleImagePick = (file: File | null) => {
    setImageFile(file);
    if (file) {
      setImagePreview(URL.createObjectURL(file));
    } else if (editing) {
      setImagePreview(editing.image_url);
    } else {
      setImagePreview(null);
    }
  };

  const handleSave = async () => {
    if (!name.trim() || !sku.trim() || !categoryId) {
      toast({ type: 'error', title: 'Lengkapi data', message: 'Nama, SKU, dan kategori wajib diisi.' });
      return;
    }

    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('category_id', categoryId);
      fd.append('name', name.trim());
      fd.append('sku', sku.trim());
      fd.append('description', description.trim());
      fd.append('selling_price', String(Number(sellingPrice || 0)));
      fd.append('cost_price', String(isRecipeBased ? calculatedHpp : Number(costPrice || 0)));
      fd.append('stock', String(isRecipeBased ? 0 : Number(stock || 0)));
      fd.append('is_active', isActive ? '1' : '0');
      fd.append('is_recipe_based', isRecipeBased ? '1' : '0');
      fd.append('sync_relations', '1');
      if (imageFile) {
        fd.append('image', imageFile);
      }

      if (isRecipeBased) {
        ingredients
          .filter((r) => r.id && Number(r.quantity) > 0)
          .forEach((r, idx) => {
            fd.append(`ingredients[${idx}][id]`, r.id);
            fd.append(`ingredients[${idx}][quantity]`, r.quantity);
          });
      }

      selectedVariations.forEach((id, idx) => {
        fd.append(`variation_groups[${idx}]`, String(id));
      });

      selectedAddons.forEach((id, idx) => {
        fd.append(`addons[${idx}]`, String(id));
      });

      if (editing) {
        await catalogApi.updateProduct(editing.id, fd);
        toast({ type: 'success', title: 'Produk berhasil diperbarui' });
      } else {
        await catalogApi.storeProduct(fd);
        toast({ type: 'success', title: 'Produk berhasil ditambahkan' });
      }
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['admin-products'] });
      queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menyimpan produk',
        message: err instanceof Error ? err.message : 'Periksa kembali input.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (p: Product) => {
    try {
      await catalogApi.toggleProductActive(p.id);
      toast({
        type: 'success',
        title: p.is_active ? 'Produk dinonaktifkan' : 'Produk diaktifkan',
      });
      queryClient.invalidateQueries({ queryKey: ['admin-products'] });
      queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
    } catch (err) {
      toast({ type: 'error', title: 'Gagal mengubah status', message: err instanceof Error ? err.message : '' });
    }
  };

  const handleDuplicate = async () => {
    if (!dupTarget || !dupBranchId) return;
    setSaving(true);
    try {
      await catalogApi.duplicateProduct(dupTarget.id, Number(dupBranchId));
      toast({ type: 'success', title: 'Produk berhasil diduplikasi ke cabang tujuan' });
      setDupTarget(null);
      setDupBranchId('');
      queryClient.invalidateQueries({ queryKey: ['admin-products'] });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menduplikasi produk',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await catalogApi.deleteProduct(deleteTarget.id);
      toast({ type: 'success', title: 'Produk berhasil dihapus' });
      setDeleteTarget(null);
      queryClient.invalidateQueries({ queryKey: ['admin-products'] });
      queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
    } catch (err) {
      toast({ type: 'error', title: 'Gagal menghapus produk', message: err instanceof Error ? err.message : '' });
    } finally {
      setSaving(false);
    }
  };

  const targetBranches = availableBranches.filter((b) => dupTarget && b.id !== dupTarget.branch_id);

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">
              Produk &amp; Stok
            </h1>
            <p className="text-xs text-[#64748B]">
              Kelola menu jual, stok bahan baku cabang, dan riwayat mutasi stok permanen dalam satu tempat.
            </p>
          </div>
          {activeTab === 'products' && (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Tambah Produk
            </Button>
          )}
          {activeTab === 'materials' && (
            <Button onClick={() => setMaterialCreateSignal((n) => n + 1)}>
              <Plus className="h-4 w-4" />
              Tambah Bahan Baku
            </Button>
          )}
        </div>

        {/* Ordered Tabs: 1. Produk, 2. Bahan Baku, 3. Mutasi (+ right-aligned filter on Mutasi) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="no-scrollbar flex w-fit max-w-full gap-1.5 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white p-1">
            {(
              [
                { id: 'products', label: 'Produk' },
                { id: 'materials', label: 'Bahan Baku' },
                { id: 'movements', label: 'Mutasi' },
              ] as Array<{ id: CatalogTab; label: string }>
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

          {activeTab === 'movements' && (
            <select
              value={movementType}
              onChange={(e) => setMovementType(e.target.value)}
              className="min-h-[46px] rounded-xl border border-[#E2E8F0] bg-white px-3.5 text-base font-medium text-[#0F172A] focus:border-[#0A56C8] focus:outline-none sm:text-xs"
            >
              <option value="">Semua Tipe Mutasi</option>
              <option value="sale">Penjualan (Sale)</option>
              <option value="void_restore">Pengembalian Void</option>
              <option value="restock">Restock</option>
              <option value="wastage">Wastage</option>
              <option value="adjustment">Penyesuaian</option>
            </select>
          )}
        </div>

        {activeTab === 'materials' || activeTab === 'movements' ? (
          <InventoryPage
            embeddedTab={activeTab}
            createSignal={materialCreateSignal}
            movementTypeFilter={activeTab === 'movements' ? movementType : undefined}
          />
        ) : (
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
              placeholder="Cari nama produk atau SKU..."
              className="min-h-[42px] w-full rounded-xl border border-[#E2E8F0] bg-white pl-9 pr-3 text-base focus:border-[#0A56C8] focus:outline-none sm:text-xs"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="min-h-[42px] rounded-xl border border-[#E2E8F0] bg-white px-3 text-base font-medium text-[#0F172A] focus:border-[#0A56C8] focus:outline-none sm:text-xs"
          >
            <option value="">Semua Kategori</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>

        {productsQuery.isLoading ? (
          <PageLoader label="Memuat daftar produk..." />
        ) : !(productsQuery.data?.data.length) ? (
          <EmptyState icon={<Layers className="h-6 w-6" />} title="Belum ada produk" />
        ) : (
          <>
            {/* Mobile Card View */}
            <div className="space-y-2.5 md:hidden">
              {productsQuery.data.data.map((p) => {
                const margin =
                  p.selling_price > 0
                    ? Math.round(((p.selling_price - p.cost_price) / p.selling_price) * 100)
                    : null;
                return (
                  <div
                    key={p.id}
                    className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm tabular-nums"
                  >
                    <div className="flex items-start gap-3">
                      {p.image_url ? (
                        <img
                          src={p.image_url}
                          alt={p.name}
                          className="h-14 w-14 shrink-0 rounded-xl border border-[#E2E8F0] object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[#F1F5F9] text-[#94A3B8]">
                          <ImageIcon className="h-6 w-6" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-[#0F172A]">{p.name}</p>
                            <p className="text-[11px] text-[#64748B]">
                              {p.sku} • {p.category?.name || '-'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(p)}
                            className="shrink-0 cursor-pointer"
                            title="Klik untuk ubah status aktif"
                          >
                            <Badge variant={p.is_active ? 'success' : 'default'}>
                              {p.is_active ? 'Aktif' : 'Nonaktif'}
                            </Badge>
                          </button>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <span className="font-bold text-[#0F172A]">{formatRupiah(p.selling_price)}</span>
                            <span className="ml-1.5 text-[11px] text-[#64748B]">HPP {formatRupiah(p.cost_price)}</span>
                            {margin !== null && (
                              <span className="ml-1.5 text-[10px] font-semibold text-emerald-700">
                                {margin}%
                              </span>
                            )}
                          </div>
                          <span className="rounded-lg bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-semibold text-[#334155]">
                            Stok: {p.is_recipe_based ? p.calculated_stock : p.stock}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2 border-t border-[#E2E8F0] pt-2.5">
                      <Button variant="outline" size="sm" className="flex-1" onClick={() => openEdit(p)}>
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                      {canDuplicate && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1"
                          onClick={() => {
                            setDupTarget(p);
                            const first = availableBranches.find((b) => b.id !== p.branch_id);
                            setDupBranchId(first ? String(first.id) : '');
                          }}
                        >
                          <Copy className="h-3.5 w-3.5" />
                          Duplikat
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        className="border border-red-200 text-[#EF4444] hover:bg-red-50"
                        onClick={() => setDeleteTarget(p)}
                        aria-label="Hapus produk"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm md:block">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Produk</th>
                    <th className="px-4 py-3 font-semibold">Kategori</th>
                    <th className="px-4 py-3 font-semibold text-right">HPP</th>
                    <th className="px-4 py-3 font-semibold text-right">Harga Jual</th>
                    <th className="px-4 py-3 font-semibold text-right">Stok</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] tabular-nums">
                  {productsQuery.data.data.map((p) => {
                    const margin =
                      p.selling_price > 0
                        ? Math.round(((p.selling_price - p.cost_price) / p.selling_price) * 100)
                        : null;
                    return (
                      <tr key={p.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            {p.image_url ? (
                              <img
                                src={p.image_url}
                                alt={p.name}
                                className="h-11 w-11 shrink-0 rounded-xl object-cover border border-[#E2E8F0]"
                              />
                            ) : (
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F1F5F9] text-[#94A3B8]">
                                <ImageIcon className="h-5 w-5" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-[#0F172A]">{p.name}</p>
                              <p className="text-[11px] text-[#64748B]">
                                {p.sku} • {p.is_recipe_based ? 'Resep' : 'Stok Langsung'}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#475569]">{p.category?.name || '-'}</td>
                        <td className="px-4 py-3 text-right text-[#64748B]">{formatRupiah(p.cost_price)}</td>
                        <td className="px-4 py-3 text-right">
                          <p className="font-bold text-[#0F172A]">{formatRupiah(p.selling_price)}</p>
                          {margin !== null && (
                            <p className="text-[10px] font-medium text-emerald-700">Margin {margin}%</p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold">
                          {p.is_recipe_based ? p.calculated_stock : p.stock}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => handleToggleActive(p)}
                            className="cursor-pointer"
                            title="Klik untuk ubah status aktif"
                          >
                            <Badge variant={p.is_active ? 'success' : 'default'}>
                              {p.is_active ? 'Aktif' : 'Nonaktif'}
                            </Badge>
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1.5">
                            <Button variant="outline" size="sm" onClick={() => openEdit(p)}>
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                            {canDuplicate && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setDupTarget(p);
                                  const first = availableBranches.find((b) => b.id !== p.branch_id);
                                  setDupBranchId(first ? String(first.id) : '');
                                }}
                              >
                                <Copy className="h-3.5 w-3.5" />
                                Duplikat
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-[#EF4444] hover:bg-red-50"
                              onClick={() => setDeleteTarget(p)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination meta={productsQuery.data.meta} onPageChange={setPage} />
          </>
        )}
          </>
        )}
      </div>

      {/* Create / Edit Product Modal (wide lg because it manages recipe + variations + addons + image) */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Produk' : 'Tambah Produk Baru'}
        size="lg"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs tabular-nums">
              <span className="text-[#64748B]">Estimasi HPP: </span>
              <span className="font-bold text-[#0F172A]">{formatRupiah(calculatedHpp)}</span>
              {marginPercent !== null && (
                <span className="ml-2 font-semibold text-emerald-700">({marginPercent}% margin)</span>
              )}
            </div>
            <div className="flex w-full gap-2 sm:w-auto">
              <Button variant="outline" className="flex-1 sm:flex-none" onClick={() => setModalOpen(false)}>Batal</Button>
              <Button loading={saving} className="flex-1 sm:flex-none" onClick={handleSave}>Simpan Produk</Button>
            </div>
          </div>
        }
      >
        <div className="space-y-5">
          {/* Image + Basic Info */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="sm:col-span-4 space-y-2">
              <div className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC]">
                {imagePreview ? (
                  <img src={imagePreview} alt="Preview" className="h-full w-full object-cover" />
                ) : (
                  <ImageIcon className="h-8 w-8 text-[#94A3B8]" />
                )}
              </div>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => handleImagePick(e.target.files?.[0] ?? null)}
                className="block w-full text-[11px] text-[#64748B] file:mr-2 file:rounded-lg file:border-0 file:bg-[#EFF6FF] file:px-2.5 file:py-1.5 file:text-[11px] file:font-semibold file:text-[#0A56C8]"
              />
            </div>

            <div className="sm:col-span-8 space-y-3">
              <Input label="Nama Produk" value={name} onChange={(e) => setName(e.target.value)} placeholder="Contoh: The Original GLÆZE" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input label="SKU" value={sku} onChange={(e) => setSku(e.target.value)} placeholder="BRG-ORG-01" />
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#334155]">Kategori</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-sm"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input type="number" min={0} label="Harga Jual (Rp)" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} />
                {isRecipeBased ? (
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#334155]">HPP Otomatis (Resep)</label>
                    <div className="flex min-h-[44px] items-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm font-bold text-[#0A56C8] tabular-nums">
                      {formatRupiah(calculatedHpp)}
                    </div>
                  </div>
                ) : (
                  <Input type="number" min={0} label="HPP Manual (Rp)" value={costPrice} onChange={(e) => setCostPrice(e.target.value)} />
                )}
              </div>
            </div>
          </div>

          <Input label="Deskripsi Singkat (Opsional)" value={description} onChange={(e) => setDescription(e.target.value)} />

          <div className="flex flex-wrap gap-3">
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-semibold text-[#334155]">
              <input
                type="checkbox"
                checked={isRecipeBased}
                onChange={(e) => setIsRecipeBased(e.target.checked)}
                className="h-4 w-4 rounded text-[#0A56C8]"
              />
              Berbasis Resep Bahan Baku
            </label>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-semibold text-[#334155]">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded text-[#0A56C8]"
              />
              Aktif di POS
            </label>
            {!isRecipeBased && (
              <div className="w-40">
                <Input type="number" min={0} label="Stok Produk" value={stock} onChange={(e) => setStock(e.target.value)} />
              </div>
            )}
          </div>

          {/* Recipe Builder */}
          {isRecipeBased && (
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-[#0F172A]">Resep Bahan Baku</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIngredients((prev) => [...prev, { id: '', quantity: '1' }])}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Bahan
                </Button>
              </div>
              {ingredients.length === 0 ? (
                <p className="text-xs text-[#64748B]">Belum ada bahan baku dipilih untuk resep produk ini.</p>
              ) : (
                ingredients.map((row, idx) => {
                  const mat = rawMaterials.find((m) => String(m.id) === row.id);
                  return (
                    <div key={idx} className="grid grid-cols-1 gap-2 rounded-xl bg-white p-2.5 sm:grid-cols-12 sm:items-center sm:bg-transparent sm:p-0">
                      <select
                        value={row.id}
                        onChange={(e) =>
                          setIngredients((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, id: e.target.value } : r))
                          )
                        }
                        className="min-h-[40px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs sm:col-span-6"
                      >
                        <option value="">Pilih bahan baku...</option>
                        {rawMaterials.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.unit}) — {formatRupiah(m.cost_per_unit)}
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
                        placeholder="Qty"
                        className="min-h-[40px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs tabular-nums sm:col-span-3"
                      />
                      <div className="flex items-center justify-between gap-2 sm:col-span-3 sm:justify-end">
                        <span className="truncate text-[11px] font-semibold text-[#475569] tabular-nums">
                          {mat ? formatRupiah(mat.cost_per_unit * Number(row.quantity || 0)) : '-'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setIngredients((prev) => prev.filter((_, i) => i !== idx))}
                          className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-xl text-[#EF4444] hover:bg-red-50"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* Attach Variation Groups */}
          {variationGroups.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-[#0F172A]">Grup Variasi</p>
              <div className="flex flex-wrap gap-2">
                {variationGroups.map((vg) => {
                  const checked = selectedVariations.includes(vg.id);
                  return (
                    <button
                      key={vg.id}
                      type="button"
                      onClick={() =>
                        setSelectedVariations((prev) =>
                          prev.includes(vg.id) ? prev.filter((id) => id !== vg.id) : [...prev, vg.id]
                        )
                      }
                      className={cn(
                        'min-h-[38px] rounded-xl border px-3 text-xs font-semibold transition-colors',
                        checked
                          ? 'border-[#0A56C8] bg-[#EFF6FF] text-[#0A56C8]'
                          : 'border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                      )}
                    >
                      {vg.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Attach Addons */}
          {addonsList.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-[#0F172A]">Tambahan / Add-on</p>
              <div className="flex flex-wrap gap-2">
                {addonsList.map((a) => {
                  const checked = selectedAddons.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() =>
                        setSelectedAddons((prev) =>
                          prev.includes(a.id) ? prev.filter((id) => id !== a.id) : [...prev, a.id]
                        )
                      }
                      className={cn(
                        'min-h-[38px] rounded-xl border px-3 text-xs font-semibold transition-colors tabular-nums',
                        checked
                          ? 'border-[#0A56C8] bg-[#EFF6FF] text-[#0A56C8]'
                          : 'border-[#E2E8F0] bg-white text-[#475569] hover:bg-[#F8FAFC]'
                      )}
                    >
                      {a.name} (+{formatRupiah(a.selling_price)})
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* Duplicate Product Modal */}
      <Modal
        open={Boolean(dupTarget)}
        onClose={() => setDupTarget(null)}
        title="Duplikasi ke Cabang Lain"
        subtitle={dupTarget?.name}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDupTarget(null)}>Batal</Button>
            <Button loading={saving} disabled={!dupBranchId} onClick={handleDuplicate}>Duplikasi</Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-[#64748B]">
            Gambar, resep bahan baku (dicocokkan via SKU), grup variasi, dan add-on akan disalin ke cabang tujuan.
          </p>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#334155]">Cabang Tujuan</label>
            <select
              value={dupBranchId}
              onChange={(e) => setDupBranchId(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-sm"
            >
              {targetBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Hapus Produk "${deleteTarget?.name ?? ''}"?`}
        description="Produk akan dinonaktifkan/dihapus (soft-delete) dan tidak lagi muncul di layar Kasir."
        confirmLabel="Ya, Hapus"
        loading={saving}
      />
    </div>
  );
}
