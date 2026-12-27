import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { ArrowDownCircle, ArrowUpCircle, Lock, Unlock, Wallet, WifiOff } from 'lucide-react';
import { authApi, shiftApi } from '@/api/endpoints';
import { db, type OfflineOrderRecord } from '@/db/schema';
import { formatDateTime, formatRupiah } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState, PageLoader, Pagination } from '@/components/ui/Misc';

const openSchema = z.object({
  opening_balance: z.number().min(0, 'Saldo awal tidak boleh negatif.'),
});

const movementSchema = z.object({
  type: z.enum(['in', 'out']),
  amount: z.number().positive('Nominal harus lebih dari 0.'),
  reason: z.string().trim().min(2, 'Alasan mutasi wajib diisi.'),
});

export function ShiftPage() {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const isOnline = useUiStore((s) => s.isOnline);
  const toast = useUiStore((s) => s.toast);

  const [historyPage, setHistoryPage] = useState(1);
  const [openModal, setOpenModal] = useState(false);
  const [openingBalance, setOpeningBalance] = useState('0');
  const [openingLoading, setOpeningLoading] = useState(false);

  const [movModal, setMovModal] = useState(false);
  const [movType, setMovType] = useState<'in' | 'out'>('in');
  const [movAmount, setMovAmount] = useState('');
  const [movReason, setMovReason] = useState('');
  const [movLoading, setMovLoading] = useState(false);

  const [closeModal, setCloseModal] = useState(false);
  const [closingBalance, setClosingBalance] = useState('');
  const [closingNotes, setClosingNotes] = useState('');
  const [closingLoading, setClosingLoading] = useState(false);
  const [confirmDiffClose, setConfirmDiffClose] = useState(false);

  const numericBranchId = typeof activeBranchId === 'number' ? activeBranchId : null;

  const activeQuery = useQuery({
    queryKey: ['shift-active', numericBranchId],
    enabled: numericBranchId !== null,
    queryFn: async () => {
      const res = await shiftApi.active();
      return res.data;
    },
  });

  const summaryQuery = useQuery({
    queryKey: ['shift-summary', numericBranchId],
    enabled: numericBranchId !== null && Boolean(activeQuery.data),
    queryFn: async () => {
      const res = await shiftApi.summary();
      return res.data;
    },
  });

  const historyQuery = useQuery({
    queryKey: ['shift-history', numericBranchId, historyPage],
    queryFn: () => shiftApi.history(historyPage, 10),
  });

  const settingsQuery = useQuery({
    queryKey: ['settings', numericBranchId],
    enabled: numericBranchId !== null && isOnline,
    staleTime: 30_000,
    queryFn: async () => (await authApi.getSettings()).data,
  });

  const diffTolerance = Math.max(0, Number(settingsQuery.data?.shift_diff_tolerance ?? 0));

  const activeShift = activeQuery.data ?? null;
  const summary = summaryQuery.data?.summary ?? null;

  const branchOfflineOrders =
    useLiveQuery<OfflineOrderRecord[]>(
      () =>
        numericBranchId === null
          ? Promise.resolve<OfflineOrderRecord[]>([])
          : db.offlineOrders
              .where('branchId')
              .equals(numericBranchId)
              .filter((o) => o.status !== 'synced')
              .toArray(),
      [numericBranchId]
    ) ?? [];

  const offlineCashTotal = branchOfflineOrders
    .filter((o) => (o.summaryPaymentMethod || o.payload.payment_method) === 'Cash')
    .reduce((sum, o) => sum + Number(o.summaryTotal || 0), 0);
  const offlineQrisTotal = branchOfflineOrders
    .filter((o) => (o.summaryPaymentMethod || o.payload.payment_method) === 'QRIS')
    .reduce((sum, o) => sum + Number(o.summaryTotal || 0), 0);

  const handleOpenShift = async () => {
    const parsed = openSchema.safeParse({ opening_balance: Number(openingBalance || 0) });
    if (!parsed.success) {
      toast({ type: 'error', title: 'Input tidak valid', message: parsed.error.issues[0].message });
      return;
    }
    setOpeningLoading(true);
    try {
      await shiftApi.open(parsed.data.opening_balance);
      setOpenModal(false);
      setOpeningBalance('0');
      queryClient.invalidateQueries({ queryKey: ['shift-active', numericBranchId] });
      queryClient.invalidateQueries({ queryKey: ['shift-summary', numericBranchId] });
      toast({ type: 'success', title: 'Shift berhasil dibuka' });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal membuka shift',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setOpeningLoading(false);
    }
  };

  const handleAddMovement = async () => {
    const parsed = movementSchema.safeParse({
      type: movType,
      amount: Number(movAmount || 0),
      reason: movReason,
    });
    if (!parsed.success) {
      toast({ type: 'error', title: 'Input tidak valid', message: parsed.error.issues[0].message });
      return;
    }
    setMovLoading(true);
    try {
      await shiftApi.addMovement(parsed.data);
      setMovModal(false);
      setMovAmount('');
      setMovReason('');
      queryClient.invalidateQueries({ queryKey: ['shift-summary', numericBranchId] });
      toast({ type: 'success', title: 'Mutasi kas tercatat' });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal mencatat mutasi kas',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setMovLoading(false);
    }
  };

  const expectedRounded = Math.round(summary?.expected_balance ?? 0);
  const closingRounded = Math.round(Number(closingBalance || 0));
  const diff = closingRounded - expectedRounded;

  const submitCloseShift = async () => {
    setClosingLoading(true);
    try {
      await shiftApi.close({
        closing_balance: closingRounded,
        notes: closingNotes.trim() || undefined,
      });
      setConfirmDiffClose(false);
      setCloseModal(false);
      setClosingBalance('');
      setClosingNotes('');
      queryClient.invalidateQueries({ queryKey: ['shift-active', numericBranchId] });
      queryClient.invalidateQueries({ queryKey: ['shift-summary', numericBranchId] });
      queryClient.invalidateQueries({ queryKey: ['shift-history'] });
      toast({ type: 'success', title: 'Shift berhasil ditutup' });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menutup shift',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setClosingLoading(false);
    }
  };

  const handleCloseClick = () => {
    if (Math.abs(diff) > diffTolerance) {
      if (!closingNotes.trim()) {
        toast({
          type: 'warning',
          title: 'Catatan wajib diisi',
          message:
            diffTolerance > 0
              ? `Selisih kas melebihi toleransi (${formatRupiah(diffTolerance)}). Jelaskan penyebabnya.`
              : 'Terdapat selisih kas. Jelaskan penyebabnya sebelum menutup shift.',
        });
        return;
      }
      setConfirmDiffClose(true);
      return;
    }
    if (diff !== 0) {
      setConfirmDiffClose(true);
      return;
    }
    submitCloseShift();
  };

  if (numericBranchId === null) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<Wallet className="h-6 w-6" />}
          title="Pilih cabang spesifik"
          description="Pilih cabang di bilah atas untuk mengelola buka/tutup shift kasir."
        />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-5xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">Shift Kasir</h1>
            <p className="text-xs text-[#64748B]">Kelola modal awal, kas masuk/keluar, dan penutupan shift cabang.</p>
          </div>
          {activeShift && (
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => setMovModal(true)}>
                <ArrowDownCircle className="h-4 w-4 text-[#10B981]" />
                Mutasi Kas
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setClosingBalance(String(expectedRounded));
                  setCloseModal(true);
                }}
              >
                <Lock className="h-4 w-4" />
                Tutup Shift
              </Button>
            </div>
          )}
        </div>

        {/* Active Shift Panel */}
        {activeQuery.isLoading ? (
          <PageLoader label="Memeriksa shift aktif..." />
        ) : activeShift && summary ? (
          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3.5">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-[#0F172A]">Shift #{activeShift.id}</h2>
                  <Badge variant="success">Aktif</Badge>
                </div>
                <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
                  Dibuka oleh {activeShift.opened_by || 'Kasir'} • {formatDateTime(activeShift.opened_at)}
                </p>
              </div>
              <div className="sm:text-right">
                <p className="text-[11px] font-medium text-[#64748B]">Estimasi Saldo Laci</p>
                <p className="text-2xl font-bold text-[#0A56C8] tabular-nums">
                  {formatRupiah(summary.expected_balance)}
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {[
                { label: 'Modal Awal', value: summary.opening_balance },
                { label: 'Penjualan Tunai', value: summary.total_cash_sales },
                { label: 'Penjualan QRIS', value: summary.total_qris_sales },
                { label: 'Kas Masuk', value: summary.total_cash_in },
                { label: 'Kas Keluar', value: summary.total_cash_out },
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl bg-[#F8FAFC] p-3">
                  <p className="text-[11px] font-medium text-[#64748B]">{stat.label}</p>
                  <p className="mt-1 text-sm font-bold text-[#0F172A] tabular-nums">
                    {formatRupiah(stat.value)}
                  </p>
                </div>
              ))}
            </div>

            {branchOfflineOrders.length > 0 && (
              <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 tabular-nums">
                <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <p className="leading-relaxed">
                  <strong>{branchOfflineOrders.length} transaksi di Antrean Offline</strong> belum
                  masuk ke server (
                  {offlineCashTotal > 0 ? `+${formatRupiah(offlineCashTotal)} Tunai` : ''}
                  {offlineCashTotal > 0 && offlineQrisTotal > 0 ? ', ' : ''}
                  {offlineQrisTotal > 0 ? `+${formatRupiah(offlineQrisTotal)} QRIS` : ''}
                  ). Hitung uang fisik sesuai penjualan tunai termasuk nota offline.
                </p>
              </div>
            )}
          </div>
        ) : (
          <EmptyState
            icon={<Wallet className="h-6 w-6" />}
            title="Belum ada shift aktif"
            description="Buka shift dengan memasukkan modal awal laci kasir sebelum memulai transaksi."
            action={
              <Button onClick={() => setOpenModal(true)}>
                <Unlock className="h-4 w-4" />
                Buka Shift Baru
              </Button>
            }
          />
        )}

        {/* Shift History */}
        <section>
          <h2 className="mb-3 text-sm font-semibold text-[#0F172A]">Riwayat Shift</h2>
          {historyQuery.isLoading ? (
            <PageLoader label="Memuat riwayat shift..." />
          ) : !(historyQuery.data?.data.length) ? (
            <EmptyState
              icon={<Wallet className="h-5 w-5" />}
              title="Belum ada riwayat shift ditutup"
            />
          ) : (
            <>
              {/* Mobile Card View */}
              <div className="space-y-2.5 md:hidden">
                {historyQuery.data.data.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-2xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm tabular-nums"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#0F172A]">Shift #{s.id}</p>
                        <p className="text-[11px] text-[#64748B]">
                          {s.opened_by || '-'} • {formatDateTime(s.closed_at)}
                        </p>
                      </div>
                      <Badge
                        variant={
                          (s.difference ?? 0) === 0
                            ? 'success'
                            : (s.difference ?? 0) < 0
                            ? 'danger'
                            : 'warning'
                        }
                      >
                        Selisih {formatRupiah(s.difference)}
                      </Badge>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#E2E8F0] pt-2.5 text-xs">
                      <div className="rounded-xl bg-[#F8FAFC] px-2.5 py-2">
                        <p className="text-[10px] font-medium text-[#64748B]">Tunai</p>
                        <p className="font-semibold text-[#0F172A]">{formatRupiah(s.total_cash_sales)}</p>
                      </div>
                      <div className="rounded-xl bg-[#F8FAFC] px-2.5 py-2">
                        <p className="text-[10px] font-medium text-[#64748B]">QRIS</p>
                        <p className="font-semibold text-[#0F172A]">{formatRupiah(s.total_qris_sales)}</p>
                      </div>
                      <div className="rounded-xl bg-[#F8FAFC] px-2.5 py-2">
                        <p className="text-[10px] font-medium text-[#64748B]">Seharusnya</p>
                        <p className="font-semibold text-[#0F172A]">{formatRupiah(s.expected_balance)}</p>
                      </div>
                      <div className="rounded-xl bg-[#EFF6FF] px-2.5 py-2">
                        <p className="text-[10px] font-medium text-[#0A56C8]">Aktual</p>
                        <p className="font-bold text-[#0F172A]">{formatRupiah(s.closing_balance)}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm md:block">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Shift</th>
                      <th className="px-4 py-3 font-semibold">Waktu Tutup</th>
                      <th className="px-4 py-3 font-semibold text-right">Tunai</th>
                      <th className="px-4 py-3 font-semibold text-right">QRIS</th>
                      <th className="px-4 py-3 font-semibold text-right">Seharusnya</th>
                      <th className="px-4 py-3 font-semibold text-right">Aktual</th>
                      <th className="px-4 py-3 font-semibold text-right">Selisih</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] tabular-nums">
                    {historyQuery.data.data.map((s) => (
                      <tr key={s.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#0F172A]">#{s.id}</p>
                          <p className="text-[11px] text-[#64748B]">{s.opened_by || '-'}</p>
                        </td>
                        <td className="px-4 py-3 text-[#475569]">{formatDateTime(s.closed_at)}</td>
                        <td className="px-4 py-3 text-right">{formatRupiah(s.total_cash_sales)}</td>
                        <td className="px-4 py-3 text-right">{formatRupiah(s.total_qris_sales)}</td>
                        <td className="px-4 py-3 text-right">{formatRupiah(s.expected_balance)}</td>
                        <td className="px-4 py-3 text-right font-semibold">
                          {formatRupiah(s.closing_balance)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Badge
                            variant={
                              (s.difference ?? 0) === 0
                                ? 'success'
                                : (s.difference ?? 0) < 0
                                ? 'danger'
                                : 'warning'
                            }
                          >
                            {formatRupiah(s.difference)}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination meta={historyQuery.data.meta} onPageChange={setHistoryPage} />
            </>
          )}
        </section>
      </div>

      {/* Modal Buka Shift */}
      <Modal
        open={openModal}
        onClose={() => setOpenModal(false)}
        title="Buka Shift Kasir"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpenModal(false)}>Batal</Button>
            <Button loading={openingLoading} onClick={handleOpenShift}>Buka Shift</Button>
          </div>
        }
      >
        <Input
          type="number"
          min={0}
          label="Modal Awal Laci Kasir (Rp)"
          value={openingBalance}
          onChange={(e) => setOpeningBalance(e.target.value)}
          placeholder="0"
        />
      </Modal>

      {/* Modal Mutasi Kas */}
      <Modal
        open={movModal}
        onClose={() => setMovModal(false)}
        title="Catat Mutasi Kas"
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setMovModal(false)}>Batal</Button>
            <Button loading={movLoading} onClick={handleAddMovement}>Simpan Mutasi</Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMovType('in')}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold ${
                movType === 'in'
                  ? 'border-emerald-400 bg-emerald-50 text-emerald-700'
                  : 'border-[#E2E8F0] bg-white text-[#64748B]'
              }`}
            >
              <ArrowDownCircle className="h-4 w-4" />
              Kas Masuk
            </button>
            <button
              type="button"
              onClick={() => setMovType('out')}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold ${
                movType === 'out'
                  ? 'border-red-400 bg-red-50 text-red-700'
                  : 'border-[#E2E8F0] bg-white text-[#64748B]'
              }`}
            >
              <ArrowUpCircle className="h-4 w-4" />
              Kas Keluar
            </button>
          </div>
          <Input
            type="number"
            min={0}
            label="Nominal (Rp)"
            value={movAmount}
            onChange={(e) => setMovAmount(e.target.value)}
            placeholder="Contoh: 50000"
          />
          <Input
            type="text"
            label="Alasan / Keterangan"
            value={movReason}
            onChange={(e) => setMovReason(e.target.value)}
            placeholder="Contoh: Tambah uang kembalian"
          />
        </div>
      </Modal>

      {/* Modal Tutup Shift */}
      <Modal
        open={closeModal}
        onClose={() => setCloseModal(false)}
        title="Tutup Shift Kasir"
        subtitle={`Estimasi saldo sistem: ${formatRupiah(expectedRounded)}`}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCloseModal(false)}>Batal</Button>
            <Button variant="danger" loading={closingLoading} onClick={handleCloseClick}>
              <Lock className="h-4 w-4" />
              Tutup Shift
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {branchOfflineOrders.length > 0 && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800 tabular-nums">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <p>
                Masih ada <strong>{branchOfflineOrders.length} order offline</strong> belum
                tersinkron
                {offlineCashTotal > 0 ? ` (${formatRupiah(offlineCashTotal)} tunai)` : ''}. Pastikan
                sinkronisasi selesai atau catat di keterangan penutupan.
              </p>
            </div>
          )}
          <Input
            type="number"
            min={0}
            label="Uang Fisik di Laci (Rp)"
            value={closingBalance}
            onChange={(e) => setClosingBalance(e.target.value)}
          />
          <div className="flex items-center justify-between rounded-xl bg-[#F8FAFC] px-3.5 py-2.5 text-xs tabular-nums">
            <span className="font-medium text-[#64748B]">Selisih Kas</span>
            <span
              className={`font-bold ${
                diff === 0 ? 'text-[#10B981]' : diff < 0 ? 'text-[#EF4444]' : 'text-[#F59E0B]'
              }`}
            >
              {formatRupiah(diff)}
            </span>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#334155]">
              Catatan Penutupan{' '}
              {Math.abs(diff) > diffTolerance && <span className="text-[#EF4444]">*</span>}
              {diffTolerance > 0 && (
                <span className="ml-1 font-normal text-[#64748B]">
                  (Toleransi: {formatRupiah(diffTolerance)})
                </span>
              )}
            </label>
            <textarea
              rows={3}
              value={closingNotes}
              onChange={(e) => setClosingNotes(e.target.value)}
              placeholder={
                Math.abs(diff) > diffTolerance
                  ? 'Wajib isi penyebab selisih kas...'
                  : 'Catatan tambahan (opsional)...'
              }
              className="w-full rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] p-3 text-sm focus:border-[#0A56C8] focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={confirmDiffClose}
        onClose={() => setConfirmDiffClose(false)}
        onConfirm={submitCloseShift}
        title="Tutup Shift dengan Selisih Kas?"
        description={`Terdapat selisih ${formatRupiah(diff)} antara uang fisik (${formatRupiah(closingRounded)}) dan sistem (${formatRupiah(expectedRounded)}). Catatan akan disimpan ke log audit.`}
        confirmLabel="Ya, Tutup Shift"
        loading={closingLoading}
      />
    </div>
  );
}
