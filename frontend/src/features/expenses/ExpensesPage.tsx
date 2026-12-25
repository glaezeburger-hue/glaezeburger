import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FileImage,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  X,
} from 'lucide-react';
import { catalogApi, financeApi } from '@/api/endpoints';
import type { Expense, ExpenseCategory, Wastage } from '@/types/api';
import { cn, formatNumber, formatRupiah } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState, PageLoader, Pagination } from '@/components/ui/Misc';

type Tab = 'expenses' | 'wastages';

interface RestockRow {
  raw_material_id: string;
  quantity: string;
  unit_cost: string;
}

const WASTAGE_REASONS: Array<{ value: 'expired' | 'damaged' | 'spillage' | 'other'; label: string }> = [
  { value: 'expired', label: 'Kedaluwarsa' },
  { value: 'damaged', label: 'Rusak / Cacat' },
  { value: 'spillage', label: 'Tumpah / Terbuang' },
  { value: 'other', label: 'Lainnya' },
];

export function ExpensesPage() {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const numericBranchId = typeof activeBranchId === 'number' ? activeBranchId : null;
  const toast = useUiStore((s) => s.toast);

  const [tab, setTab] = useState<Tab>('expenses');
  const [page, setPage] = useState(1);
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('');
  const [dateFrom, setDateFrom] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().slice(0, 10));

  // Expense CRUD state
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [editingExp, setEditingExp] = useState<Expense | null>(null);
  const [expCatId, setExpCatId] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expMethod, setExpMethod] = useState<'Cash' | 'Transfer' | 'QRIS'>('Cash');
  const [expNotes, setExpNotes] = useState('');
  const [expReceiptFile, setExpReceiptFile] = useState<File | null>(null);
  const [restockRows, setRestockRows] = useState<RestockRow[]>([]);
  const [expSaving, setExpSaving] = useState(false);
  const [deleteExp, setDeleteExp] = useState<Expense | null>(null);
  const [receiptPreviewUrl, setReceiptPreviewUrl] = useState<string | null>(null);

  // Expense Category modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [catIsRestock, setCatIsRestock] = useState(false);
  const [catSaving, setCatSaving] = useState(false);

  // Wastage CRUD state
  const [wasteModalOpen, setWasteModalOpen] = useState(false);
  const [wasteMatId, setWasteMatId] = useState('');
  const [wasteQty, setWasteQty] = useState('1');
  const [wasteReason, setWasteReason] = useState<'expired' | 'damaged' | 'spillage' | 'other'>('expired');
  const [wasteDate, setWasteDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [wasteDesc, setWasteDesc] = useState('');
  const [wasteSaving, setWasteSaving] = useState(false);
  const [deleteWaste, setDeleteWaste] = useState<Wastage | null>(null);

  const allMaterialsQuery = useQuery({
    queryKey: ['raw-materials-all', activeBranchId],
    enabled: expModalOpen || wasteModalOpen,
    queryFn: () => catalogApi.rawMaterials({ page: 1, per_page: 100 }),
  });

  const expenseCatsQuery = useQuery({
    queryKey: ['expense-categories'],
    queryFn: async () => (await financeApi.expenseCategories()).data,
  });

  const expensesQuery = useQuery({
    queryKey: ['expenses', activeBranchId, page, expenseCategoryFilter, dateFrom, dateTo],
    queryFn: () =>
      financeApi.expenses({
        page,
        per_page: 20,
        category_id: expenseCategoryFilter || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      }),
  });

  const wastagesQuery = useQuery({
    queryKey: ['wastages', activeBranchId, page, dateFrom, dateTo],
    queryFn: () =>
      financeApi.wastages({
        page,
        per_page: 20,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      }),
  });

  const categories: ExpenseCategory[] = expenseCatsQuery.data ?? [];
  const allMaterials = allMaterialsQuery.data?.data ?? [];

  const selectedExpCategory = useMemo(
    () => categories.find((c) => String(c.id) === expCatId) ?? null,
    [categories, expCatId]
  );

  const restockTotal = useMemo(
    () =>
      restockRows.reduce((sum, r) => {
        const q = Number(r.quantity || 0);
        const c = Number(r.unit_cost || 0);
        return sum + (Number.isFinite(q) && Number.isFinite(c) ? q * c : 0);
      }, 0),
    [restockRows]
  );

  // Page summary totals for immediate financial visibility
  const pageMetrics = useMemo(() => {
    const expItems = expensesQuery.data?.data ?? [];
    let totalExp = 0;
    let totalRestock = 0;
    let totalOps = 0;
    for (const e of expItems) {
      totalExp += e.amount;
      if (e.category?.is_restock) totalRestock += e.amount;
      else totalOps += e.amount;
    }
    const wasteLoss = (wastagesQuery.data?.data ?? []).reduce((s, w) => s + w.total_loss, 0);
    return { totalExp, totalRestock, totalOps, wasteLoss };
  }, [expensesQuery.data?.data, wastagesQuery.data?.data]);

  const requireBranch = () => {
    if (numericBranchId === null) {
      toast({
        type: 'warning',
        title: 'Pilih cabang spesifik',
        message: 'Pilih cabang terlebih dahulu di bilah atas sebelum mencatat pengeluaran atau wastage.',
      });
      return false;
    }
    return true;
  };

  // --- Expense Handlers ---
  const openCreateExp = () => {
    if (!requireBranch()) return;
    setEditingExp(null);
    setExpCatId(categories[0] ? String(categories[0].id) : '');
    setExpDesc('');
    setExpAmount('');
    setExpDate(new Date().toISOString().slice(0, 10));
    setExpMethod('Cash');
    setExpNotes('');
    setExpReceiptFile(null);
    setRestockRows([]);
    setExpModalOpen(true);
  };

  const openEditExp = (e: Expense) => {
    if (!requireBranch()) return;
    setEditingExp(e);
    setExpCatId(String(e.expense_category_id));
    setExpDesc(e.description);
    setExpAmount(String(e.amount));
    setExpDate(e.expense_date);
    setExpMethod((e.payment_method as 'Cash' | 'Transfer' | 'QRIS') || 'Cash');
    setExpNotes(e.notes || '');
    setExpReceiptFile(null);
    setRestockRows(
      (e.restock_items ?? []).map((r) => ({
        raw_material_id: String(r.raw_material_id),
        quantity: String(r.quantity),
        unit_cost: String(r.unit_cost),
      }))
    );
    setExpModalOpen(true);
  };

  const handleSaveExp = async () => {
    if (!expCatId || !expDesc.trim()) {
      toast({ type: 'error', title: 'Lengkapi data', message: 'Kategori dan deskripsi wajib diisi.' });
      return;
    }

    const validRestock = selectedExpCategory?.is_restock
      ? restockRows.filter((r) => r.raw_material_id && Number(r.quantity) > 0)
      : [];

    const amountValue =
      selectedExpCategory?.is_restock && validRestock.length > 0
        ? restockTotal
        : Number(expAmount || 0);

    setExpSaving(true);
    try {
      const fd = new FormData();
      fd.append('expense_category_id', expCatId);
      fd.append('description', expDesc.trim());
      fd.append('amount', String(amountValue));
      fd.append('expense_date', expDate);
      fd.append('payment_method', expMethod);
      if (expNotes.trim()) fd.append('notes', expNotes.trim());
      if (expReceiptFile) fd.append('receipt', expReceiptFile);
      validRestock.forEach((r, idx) => {
        fd.append(`restock_items[${idx}][raw_material_id]`, r.raw_material_id);
        fd.append(`restock_items[${idx}][quantity]`, r.quantity);
        fd.append(`restock_items[${idx}][unit_cost]`, r.unit_cost || '0');
      });

      if (editingExp) {
        await financeApi.updateExpense(editingExp.id, fd);
        toast({ type: 'success', title: 'Pengeluaran diperbarui' });
      } else {
        await financeApi.storeExpense(fd);
        toast({
          type: 'success',
          title: 'Pengeluaran dicatat',
          message: validRestock.length > 0 ? 'Stok & HPP rata-rata tertimbang diperbarui.' : undefined,
        });
      }

      setExpModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['raw-materials'] });
      queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
      queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menyimpan pengeluaran',
        message: err instanceof Error ? err.message : 'Periksa kembali input.',
      });
    } finally {
      setExpSaving(false);
    }
  };

  const handleDeleteExp = async () => {
    if (!deleteExp) return;
    setExpSaving(true);
    try {
      await financeApi.deleteExpense(deleteExp.id);
      toast({ type: 'success', title: 'Pengeluaran dihapus' });
      setDeleteExp(null);
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['raw-materials'] });
      queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menghapus pengeluaran',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setExpSaving(false);
    }
  };

  const handleSaveCategory = async () => {
    if (!catName.trim()) {
      toast({ type: 'error', title: 'Nama kategori wajib diisi' });
      return;
    }
    setCatSaving(true);
    try {
      const res = await financeApi.storeExpenseCategory({
        name: catName.trim(),
        is_restock: catIsRestock,
      });
      toast({ type: 'success', title: 'Kategori ditambahkan' });
      setCatModalOpen(false);
      setCatName('');
      setCatIsRestock(false);
      await queryClient.invalidateQueries({ queryKey: ['expense-categories'] });
      if (expModalOpen && res.data?.id) {
        setExpCatId(String(res.data.id));
      }
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menambah kategori',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setCatSaving(false);
    }
  };

  // --- Wastage Handlers ---
  const openCreateWaste = () => {
    if (!requireBranch()) return;
    setWasteMatId('');
    setWasteQty('1');
    setWasteReason('expired');
    setWasteDate(new Date().toISOString().slice(0, 10));
    setWasteDesc('');
    setWasteModalOpen(true);
  };

  const handleSaveWaste = async () => {
    if (!wasteMatId || Number(wasteQty) <= 0) {
      toast({ type: 'error', title: 'Lengkapi data', message: 'Pilih bahan baku dan isi jumlah valid.' });
      return;
    }
    setWasteSaving(true);
    try {
      await financeApi.storeWastage({
        raw_material_id: Number(wasteMatId),
        quantity: Number(wasteQty),
        reason: wasteReason,
        description: wasteDesc.trim() || undefined,
        wastage_date: wasteDate,
      });
      toast({ type: 'success', title: 'Wastage berhasil dicatat', message: 'Stok bahan baku telah dipotong.' });
      setWasteModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['wastages'] });
      queryClient.invalidateQueries({ queryKey: ['raw-materials'] });
      queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal mencatat wastage',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setWasteSaving(false);
    }
  };

  const handleDeleteWaste = async () => {
    if (!deleteWaste) return;
    setWasteSaving(true);
    try {
      await financeApi.deleteWastage(deleteWaste.id);
      toast({ type: 'success', title: 'Wastage dihapus', message: 'Stok bahan baku dikembalikan.' });
      setDeleteWaste(null);
      queryClient.invalidateQueries({ queryKey: ['wastages'] });
      queryClient.invalidateQueries({ queryKey: ['raw-materials'] });
      queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menghapus wastage',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setWasteSaving(false);
    }
  };

  const translateReason = (reason: string) =>
    WASTAGE_REASONS.find((r) => r.value === reason)?.label || reason;

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-6xl space-y-4">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">
              Pengeluaran &amp; Wastage
            </h1>
            <p className="text-xs text-[#64748B]">
              Catat biaya operasional, pembelian restock bahan baku, dan kerugian bahan terbuang yang berdampak ke Rekap Laba Bersih.
            </p>
          </div>

          {tab === 'expenses' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => setCatModalOpen(true)}>
                <Plus className="h-4 w-4" />
                Kategori
              </Button>
              <Button onClick={openCreateExp}>
                <Plus className="h-4 w-4" />
                Catat Pengeluaran
              </Button>
            </div>
          ) : (
            <Button onClick={openCreateWaste}>
              <Plus className="h-4 w-4" />
              Catat Wastage
            </Button>
          )}
        </div>

        {/* Summary KPI Cards */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: 'Total Pengeluaran', value: formatRupiah(pageMetrics.totalExp), color: 'text-[#0F172A]' },
            { label: 'Restock Bahan Baku', value: formatRupiah(pageMetrics.totalRestock), color: 'text-[#0A56C8]' },
            { label: 'Biaya Operasional', value: formatRupiah(pageMetrics.totalOps), color: 'text-[#0F172A]' },
            { label: 'Kerugian Wastage', value: formatRupiah(pageMetrics.wasteLoss), color: 'text-[#EF4444]' },
          ].map((stat) => (
            <div key={stat.label} className="min-w-0 rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm sm:p-4">
              <p className="text-[11px] font-medium text-[#64748B]">{stat.label}</p>
              <p className={cn('mt-1 truncate text-base font-bold tabular-nums sm:text-lg', stat.color)}>{stat.value}</p>
            </div>
          ))}
        </div>

        {/* Tabs + Filters */}
        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-3.5 lg:grid-cols-12 lg:items-center">
          <div className="flex gap-1.5 rounded-xl bg-[#F1F5F9] p-1 lg:col-span-4">
            {[
              { id: 'expenses', label: 'Pengeluaran' },
              { id: 'wastages', label: 'Wastage' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id as Tab);
                  setPage(1);
                }}
                className={cn(
                  'min-h-[38px] flex-1 rounded-lg px-3.5 text-xs font-semibold transition-colors',
                  tab === t.id ? 'bg-[#0A56C8] text-white shadow-sm' : 'text-[#64748B] hover:text-[#0F172A]'
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="min-w-0 lg:col-span-3">
            {tab === 'expenses' ? (
              <select
                value={expenseCategoryFilter}
                onChange={(e) => {
                  setExpenseCategoryFilter(e.target.value);
                  setPage(1);
                }}
                className="min-h-[42px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-base font-medium text-[#0F172A] focus:border-[#0A56C8] focus:bg-white focus:outline-none sm:text-xs"
              >
                <option value="">Semua Kategori</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.is_restock ? '(Restock)' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <p className="px-2 text-xs text-[#64748B]">Filter rentang tanggal wastage:</p>
            )}
          </div>

          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:col-span-5">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="block h-[42px] w-full min-w-0 max-w-full appearance-none overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-base leading-none focus:border-[#0A56C8] focus:bg-white focus:outline-none sm:text-xs"
              title="Dari tanggal"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="block h-[42px] w-full min-w-0 max-w-full appearance-none overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-base leading-none focus:border-[#0A56C8] focus:bg-white focus:outline-none sm:text-xs"
              title="Sampai tanggal"
            />
          </div>
        </div>

        {/* Expenses Table */}
        {tab === 'expenses' && (
          expensesQuery.isLoading ? (
            <PageLoader label="Memuat data pengeluaran..." />
          ) : !(expensesQuery.data?.data.length) ? (
            <EmptyState
              icon={<Receipt className="h-6 w-6" />}
              title="Belum ada pengeluaran pada periode ini"
              description="Ubah rentang tanggal atau klik Catat Pengeluaran."
            />
          ) : (
            <>
              {/* Mobile Card View - Expenses */}
              <div className="space-y-2.5 md:hidden">
                {expensesQuery.data.data.map((e) => (
                  <div
                    key={e.id}
                    className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm tabular-nums"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#0F172A]">{e.description}</p>
                        <p className="mt-0.5 text-[11px] text-[#64748B]">
                          {e.expense_date} • {e.payment_method}
                        </p>
                      </div>
                      <Badge variant={e.category?.is_restock ? 'primary' : 'default'}>
                        {e.category?.name || 'Lain-lain'}
                      </Badge>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between border-t border-[#E2E8F0] pt-2.5 text-xs">
                      <span className="text-[#64748B]">
                        {e.restock_items && e.restock_items.length > 0
                          ? `${e.restock_items.length} item restock`
                          : 'Nominal'}
                      </span>
                      <span className="text-sm font-bold text-[#0F172A]">
                        {formatRupiah(e.amount)}
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {e.receipt_url && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1"
                          onClick={() => setReceiptPreviewUrl(e.receipt_url)}
                        >
                          <FileImage className="h-3.5 w-3.5" />
                          Nota
                        </Button>
                      )}
                      <Button variant="outline" size="sm" className="flex-1" onClick={() => openEditExp(e)}>
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="flex-1 border border-red-200 text-[#EF4444] hover:bg-red-50"
                        onClick={() => setDeleteExp(e)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm md:block">
                <table className="w-full min-w-[780px] text-left text-xs">
                  <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Tanggal</th>
                      <th className="px-4 py-3 font-semibold">Kategori</th>
                      <th className="px-4 py-3 font-semibold">Deskripsi</th>
                      <th className="px-4 py-3 font-semibold">Metode</th>
                      <th className="px-4 py-3 font-semibold text-right">Nominal</th>
                      <th className="px-4 py-3 font-semibold text-right">Aksi</th>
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
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#0F172A]">{e.description}</p>
                          {e.restock_items && e.restock_items.length > 0 && (
                            <p className="mt-0.5 text-[11px] text-[#64748B]">
                              {e.restock_items.length} item restock
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[#475569]">{e.payment_method}</td>
                        <td className="px-4 py-3 text-right font-bold text-[#0F172A]">
                          {formatRupiah(e.amount)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1.5">
                            {e.receipt_url && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => setReceiptPreviewUrl(e.receipt_url)}
                              >
                                <FileImage className="h-3.5 w-3.5" />
                                Nota
                              </Button>
                            )}
                            <Button variant="outline" size="sm" onClick={() => openEditExp(e)}>
                              <Pencil className="h-3.5 w-3.5" />
                              Edit
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-[#EF4444] hover:bg-red-50"
                              onClick={() => setDeleteExp(e)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Hapus
                            </Button>
                          </div>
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

        {/* Wastages Table */}
        {tab === 'wastages' && (
          wastagesQuery.isLoading ? (
            <PageLoader label="Memuat data wastage..." />
          ) : !(wastagesQuery.data?.data.length) ? (
            <EmptyState
              icon={<Receipt className="h-6 w-6" />}
              title="Belum ada catatan wastage pada periode ini"
              description="Bagus! Tidak ada bahan baku terbuang pada rentang tanggal ini."
            />
          ) : (
            <>
              {/* Mobile Card View - Wastages */}
              <div className="space-y-2.5 md:hidden">
                {wastagesQuery.data.data.map((w) => (
                  <div
                    key={w.id}
                    className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm tabular-nums"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#0F172A]">{w.raw_material_name}</p>
                        <p className="text-[11px] text-[#64748B]">
                          {w.wastage_date} • {translateReason(w.reason)}
                        </p>
                        {w.description && (
                          <p className="mt-1 text-xs text-[#475569]">{w.description}</p>
                        )}
                      </div>
                      <p className="shrink-0 text-sm font-bold text-[#EF4444]">
                        {formatRupiah(w.total_loss)}
                      </p>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between border-t border-[#E2E8F0] pt-2.5 text-xs">
                      <span className="text-[#64748B]">Qty terbuang: <strong className="text-[#0F172A]">{formatNumber(w.quantity)}</strong></span>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="border border-red-200 text-[#EF4444] hover:bg-red-50"
                        onClick={() => setDeleteWaste(w)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm md:block">
                <table className="w-full min-w-[700px] text-left text-xs">
                  <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Tanggal</th>
                      <th className="px-4 py-3 font-semibold">Bahan Baku</th>
                      <th className="px-4 py-3 font-semibold">Alasan</th>
                      <th className="px-4 py-3 font-semibold text-right">Qty</th>
                      <th className="px-4 py-3 font-semibold text-right">Total Rugi</th>
                      <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] tabular-nums">
                    {wastagesQuery.data.data.map((w) => (
                      <tr key={w.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3 text-[#64748B]">{w.wastage_date}</td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#0F172A]">{w.raw_material_name}</p>
                          {w.description && <p className="text-[11px] text-[#64748B]">{w.description}</p>}
                        </td>
                        <td className="px-4 py-3 text-[#475569]">{translateReason(w.reason)}</td>
                        <td className="px-4 py-3 text-right">{formatNumber(w.quantity)}</td>
                        <td className="px-4 py-3 text-right font-bold text-[#EF4444]">
                          {formatRupiah(w.total_loss)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-[#EF4444] hover:bg-red-50"
                            onClick={() => setDeleteWaste(w)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </Button>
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

      {/* Modal Expense */}
      <Modal
        open={expModalOpen}
        onClose={() => setExpModalOpen(false)}
        title={editingExp ? 'Edit Pengeluaran' : 'Catat Pengeluaran'}
        size={selectedExpCategory?.is_restock ? 'lg' : 'sm'}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setExpModalOpen(false)}>Batal</Button>
            <Button loading={expSaving} onClick={handleSaveExp}>Simpan</Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-[#334155]">Kategori</label>
              <button
                type="button"
                onClick={() => setCatModalOpen(true)}
                className="text-[11px] font-semibold text-[#0A56C8] hover:underline"
              >
                + Kategori Baru
              </button>
            </div>
            <select
              value={expCatId}
              onChange={(e) => setExpCatId(e.target.value)}
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-base focus:border-[#0A56C8] focus:bg-white focus:outline-none sm:text-sm"
            >
              <option value="">Pilih kategori...</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.is_restock ? '(Restock Bahan Baku)' : ''}
                </option>
              ))}
            </select>
          </div>

          <Input label="Deskripsi" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} placeholder="Contoh: Beli daging sapi 5kg" />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input type="date" label="Tanggal" value={expDate} onChange={(e) => setExpDate(e.target.value)} />
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-semibold text-[#334155]">Metode Bayar</label>
              <select
                value={expMethod}
                onChange={(e) => setExpMethod(e.target.value as 'Cash' | 'Transfer' | 'QRIS')}
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-base focus:border-[#0A56C8] focus:bg-white focus:outline-none sm:text-sm"
              >
                <option value="Cash">Tunai (Cash)</option>
                <option value="Transfer">Transfer Bank</option>
                <option value="QRIS">QRIS</option>
              </select>
            </div>
          </div>

          {selectedExpCategory?.is_restock ? (
            <div className="space-y-2.5 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-[#0F172A]">Item Restock Bahan Baku</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setRestockRows((prev) => [...prev, { raw_material_id: '', quantity: '1', unit_cost: '0' }])
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Item
                </Button>
              </div>
              {restockRows.length === 0 ? (
                <p className="text-xs text-[#64748B]">Tambahkan bahan baku yang dibeli untuk update stok &amp; HPP otomatis.</p>
              ) : (
                restockRows.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-1 gap-2 rounded-xl bg-white p-2.5 sm:grid-cols-12 sm:items-end sm:bg-transparent sm:p-0">
                    <div className="min-w-0 sm:col-span-5">
                      {idx === 0 && <label className="mb-1 block text-[11px] font-medium text-[#64748B]">Bahan</label>}
                      <select
                        value={row.raw_material_id}
                        onChange={(e) => {
                          const id = e.target.value;
                          const mat = allMaterials.find((m) => String(m.id) === id);
                          setRestockRows((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, raw_material_id: id, unit_cost: mat ? String(mat.cost_per_unit) : r.unit_cost }
                                : r
                            )
                          );
                        }}
                        className="min-h-[40px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs"
                      >
                        <option value="">Pilih bahan...</option>
                        {allMaterials.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name} ({m.unit})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-0 sm:col-span-3">
                      <label className={idx === 0 ? 'mb-1 block text-[11px] font-medium text-[#64748B]' : 'mb-1 block text-[11px] font-medium text-[#64748B] sm:hidden'}>Qty</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={row.quantity}
                        onChange={(e) =>
                          setRestockRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r))
                          )
                        }
                        className="min-h-[40px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs tabular-nums"
                      />
                    </div>
                    <div className="min-w-0 sm:col-span-3">
                      <label className={idx === 0 ? 'mb-1 block text-[11px] font-medium text-[#64748B]' : 'mb-1 block text-[11px] font-medium text-[#64748B] sm:hidden'}>Harga / Unit</label>
                      <input
                        type="number"
                        min={0}
                        value={row.unit_cost}
                        onChange={(e) =>
                          setRestockRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, unit_cost: e.target.value } : r))
                          )
                        }
                        className="min-h-[40px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs tabular-nums"
                      />
                    </div>
                    <div className="flex justify-end sm:col-span-1">
                      <button
                        type="button"
                        onClick={() => setRestockRows((prev) => prev.filter((_, i) => i !== idx))}
                        className="flex h-[40px] w-[36px] items-center justify-center rounded-xl text-[#EF4444] hover:bg-red-50"
                        aria-label="Hapus baris"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
              {restockRows.length > 0 && (
                <div className="flex justify-between border-t border-[#E2E8F0] pt-2 text-xs font-bold tabular-nums">
                  <span>Total Restock</span>
                  <span className="text-[#0A56C8]">{formatRupiah(restockTotal)}</span>
                </div>
              )}
            </div>
          ) : (
            <Input type="number" min={0} label="Nominal (Rp)" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} placeholder="0" />
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#334155]">Catatan (Opsional)</label>
            <textarea
              rows={2}
              value={expNotes}
              onChange={(e) => setExpNotes(e.target.value)}
              className="w-full rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] p-3 text-xs focus:border-[#0A56C8] focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#334155]">Foto Nota / Struk (Opsional)</label>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => setExpReceiptFile(e.target.files?.[0] ?? null)}
              className="block w-full text-xs text-[#64748B] file:mr-3 file:rounded-lg file:border-0 file:bg-[#EFF6FF] file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#0A56C8]"
            />
          </div>
        </div>
      </Modal>

      {/* Modal Add Expense Category */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title="Tambah Kategori Pengeluaran"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCatModalOpen(false)}>Batal</Button>
            <Button loading={catSaving} onClick={handleSaveCategory}>Simpan</Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <Input label="Nama Kategori" value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="Contoh: Listrik & Air" />
          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs font-medium text-[#334155]">
            <input
              type="checkbox"
              checked={catIsRestock}
              onChange={(e) => setCatIsRestock(e.target.checked)}
              className="h-4 w-4 rounded text-[#0A56C8]"
            />
            <span>Kategori ini adalah <strong>Restock Bahan Baku</strong> (tidak mengurangi laba operasi langsung)</span>
          </label>
        </div>
      </Modal>

      {/* Modal Wastage */}
      <Modal
        open={wasteModalOpen}
        onClose={() => setWasteModalOpen(false)}
        title="Catat Wastage Bahan Baku"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setWasteModalOpen(false)}>Batal</Button>
            <Button variant="danger" loading={wasteSaving} onClick={handleSaveWaste}>Simpan Wastage</Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#334155]">Bahan Baku</label>
            <select
              value={wasteMatId}
              onChange={(e) => setWasteMatId(e.target.value)}
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-base sm:text-sm"
            >
              <option value="">Pilih bahan baku...</option>
              {allMaterials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} (Stok: {formatNumber(m.stock)} {m.unit})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input type="number" min={0.01} step="0.01" label="Jumlah Terbuang" value={wasteQty} onChange={(e) => setWasteQty(e.target.value)} />
            <Input type="date" label="Tanggal" value={wasteDate} onChange={(e) => setWasteDate(e.target.value)} />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#334155]">Alasan</label>
            <select
              value={wasteReason}
              onChange={(e) => setWasteReason(e.target.value as 'expired' | 'damaged' | 'spillage' | 'other')}
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-base sm:text-sm"
            >
              {WASTAGE_REASONS.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          </div>
          <Input label="Keterangan (Opsional)" value={wasteDesc} onChange={(e) => setWasteDesc(e.target.value)} placeholder="Contoh: Roti berjamur" />
        </div>
      </Modal>

      {/* Receipt Image Preview Modal */}
      <Modal
        open={Boolean(receiptPreviewUrl)}
        onClose={() => setReceiptPreviewUrl(null)}
        title="Bukti Nota / Struk"
      >
        {receiptPreviewUrl && (
          <img
            src={receiptPreviewUrl}
            alt="Nota pengeluaran"
            className="mx-auto max-h-[65dvh] rounded-xl object-contain"
          />
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteExp)}
        onClose={() => setDeleteExp(null)}
        onConfirm={handleDeleteExp}
        title="Hapus Catatan Pengeluaran?"
        description="Jika ini adalah pengeluaran restock atau tunai, stok dan mutasi kas shift terkait akan disesuaikan."
        confirmLabel="Ya, Hapus"
        loading={expSaving}
      />

      <ConfirmModal
        open={Boolean(deleteWaste)}
        onClose={() => setDeleteWaste(null)}
        onConfirm={handleDeleteWaste}
        title="Hapus Catatan Wastage?"
        description="Stok bahan baku akan dikembalikan otomatis ke inventori cabang."
        confirmLabel="Ya, Hapus"
        loading={wasteSaving}
      />
    </div>
  );
}
