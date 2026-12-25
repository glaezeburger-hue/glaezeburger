import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Eye, Printer, ReceiptText, Search, XCircle } from 'lucide-react';
import { transactionsApi } from '@/api/endpoints';
import type { ReceiptPayload, Transaction } from '@/types/api';
import {
  formatDateTime,
  formatRupiah,
  translateChannel,
  translatePaymentStatus,
} from '@/lib/format';
import { isOwnerRole, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { EmptyState, PageLoader, Pagination } from '@/components/ui/Misc';
import { ReceiptPreviewModal } from '@/features/pos/ReceiptPreviewModal';

export function OrdersPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const toast = useUiStore((s) => s.toast);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [paymentStatus, setPaymentStatus] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);
  const [receipt, setReceipt] = useState<ReceiptPayload | null>(null);
  const [voidTarget, setVoidTarget] = useState<Transaction | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const canVoid = isOwnerRole(user);

  const txQuery = useQuery({
    queryKey: ['transactions', activeBranchId, page, search, paymentStatus, paymentMethod, dateFrom, dateTo],
    queryFn: () =>
      transactionsApi.list({
        page,
        per_page: 15,
        search: search.trim() || undefined,
        payment_status: paymentStatus || undefined,
        payment_method: paymentMethod || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      }),
  });

  const handleOpenReceipt = async (id: number) => {
    try {
      const res = await transactionsApi.receiptData(id);
      setReceipt(res.data);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal memuat struk',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    }
  };

  const handleConfirmPayment = async (tx: Transaction) => {
    setActionLoading(true);
    try {
      const res = await transactionsApi.confirmPayment(tx.id);
      setSelectedTx(res.data);
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['kds-orders'] });
      toast({ type: 'success', title: `Pembayaran ${tx.invoice_number} lunas` });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal konfirmasi pembayaran',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleVoid = async (reason?: string) => {
    if (!voidTarget || !reason) return;
    setActionLoading(true);
    try {
      await transactionsApi.void(voidTarget.id, reason);
      const inv = voidTarget.invoice_number;
      setVoidTarget(null);
      setSelectedTx(null);
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['kds-orders'] });
      toast({
        type: 'info',
        title: `Transaksi ${inv} di-void`,
        message: 'Stok & kuota voucher telah dikembalikan.',
      });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal void transaksi',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-6xl space-y-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">Riwayat Pesanan</h1>
          <p className="text-xs text-[#64748B]">Cari transaksi, cetak ulang struk, konfirmasi QRIS, atau void pesanan.</p>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-[#E2E8F0] bg-white p-3.5 sm:grid-cols-2 lg:grid-cols-12">
          <div className="relative min-w-0 sm:col-span-2 lg:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="No. invoice atau nama pelanggan..."
              className="min-h-[42px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] pl-9 pr-3 text-base focus:border-[#0A56C8] focus:bg-white focus:outline-none sm:text-xs"
            />
          </div>

          <select
            value={paymentMethod}
            onChange={(e) => {
              setPaymentMethod(e.target.value);
              setPage(1);
            }}
            className="min-h-[42px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-base font-medium text-[#0F172A] sm:text-xs lg:col-span-2"
          >
            <option value="">Semua Metode</option>
            <option value="Cash">Cash</option>
            <option value="QRIS">QRIS</option>
          </select>

          <select
            value={paymentStatus}
            onChange={(e) => {
              setPaymentStatus(e.target.value);
              setPage(1);
            }}
            className="min-h-[42px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-base font-medium text-[#0F172A] sm:text-xs lg:col-span-2"
          >
            <option value="">Semua Status</option>
            <option value="Paid">Lunas</option>
            <option value="Pending">Menunggu Bayar</option>
            <option value="Voided">Dibatalkan (Void)</option>
            <option value="Expired">Kedaluwarsa (QRIS)</option>
          </select>

          <div className="grid min-w-0 grid-cols-1 gap-2 sm:col-span-2 sm:grid-cols-2 lg:col-span-4">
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

        {/* List */}
        {txQuery.isLoading ? (
          <PageLoader label="Memuat riwayat pesanan..." />
        ) : !(txQuery.data?.data.length) ? (
          <EmptyState
            icon={<ReceiptText className="h-6 w-6" />}
            title="Tidak ada transaksi ditemukan"
            description="Ubah filter tanggal atau kata kunci pencarian."
          />
        ) : (
          <>
            {/* Mobile Card View */}
            <div className="space-y-2.5 md:hidden">
              {txQuery.data.data.map((tx) => {
                const isVoided = tx.payment_status === 'Voided';
                return (
                  <div
                    key={tx.id}
                    className={`rounded-2xl border p-3.5 shadow-sm tabular-nums ${
                      isVoided
                        ? 'border-red-200 bg-red-50/40'
                        : 'border-[#E2E8F0] bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-bold text-[#0F172A]">
                            {tx.invoice_number}
                          </span>
                          {tx.is_imported && (
                            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                              Import
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#64748B]">
                          {formatDateTime(tx.created_at)}
                        </p>
                      </div>
                      <Badge
                        variant={
                          tx.payment_status === 'Paid'
                            ? 'success'
                            : tx.payment_status === 'Pending'
                            ? 'warning'
                            : 'danger'
                        }
                      >
                        {translatePaymentStatus(tx.payment_status)}
                      </Badge>
                    </div>

                    <div className="mt-2.5 flex items-end justify-between gap-2 border-t border-[#E2E8F0] pt-2.5">
                      <div className="min-w-0 text-xs">
                        <p className="truncate font-semibold text-[#0F172A]">
                          {tx.customer_name || '-'}
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          {translateChannel(tx.order_channel)} • {tx.payment_method}
                        </p>
                      </div>
                      <p
                        className={`shrink-0 text-sm font-bold ${
                          isVoided ? 'text-[#94A3B8] line-through' : 'text-[#0F172A]'
                        }`}
                      >
                        {formatRupiah(tx.total_amount)}
                      </p>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <Button variant="outline" size="sm" className="w-full" onClick={() => setSelectedTx(tx)}>
                        <Eye className="h-3.5 w-3.5" />
                        Detail
                      </Button>
                      <Button variant="secondary" size="sm" className="w-full" onClick={() => handleOpenReceipt(tx.id)}>
                        <Printer className="h-3.5 w-3.5" />
                        Struk
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm md:block">
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Invoice</th>
                    <th className="px-4 py-3 font-semibold">Waktu</th>
                    <th className="px-4 py-3 font-semibold">Pelanggan</th>
                    <th className="px-4 py-3 font-semibold">Metode</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Total</th>
                    <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] tabular-nums">
                  {txQuery.data.data.map((tx) => {
                    const isVoided = tx.payment_status === 'Voided';
                    return (
                      <tr
                        key={tx.id}
                        className={isVoided ? 'bg-red-50/35 hover:bg-red-50/60' : 'hover:bg-[#F8FAFC]'}
                      >
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-[#0F172A]">{tx.invoice_number}</span>
                            {tx.is_imported && (
                              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                Import
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[#64748B]">{formatDateTime(tx.created_at)}</td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#0F172A]">{tx.customer_name || '-'}</p>
                          <p className="text-[11px] text-[#64748B]">{translateChannel(tx.order_channel)}</p>
                        </td>
                        <td className="px-4 py-3 font-medium text-[#334155]">{tx.payment_method}</td>
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              tx.payment_status === 'Paid'
                                ? 'success'
                                : tx.payment_status === 'Pending'
                                ? 'warning'
                                : 'danger'
                            }
                          >
                            {translatePaymentStatus(tx.payment_status)}
                          </Badge>
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-bold ${
                            isVoided ? 'text-[#94A3B8] line-through' : 'text-[#0F172A]'
                          }`}
                        >
                          {formatRupiah(tx.total_amount)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button variant="outline" size="sm" onClick={() => setSelectedTx(tx)}>
                              <Eye className="h-3.5 w-3.5" />
                              Detail
                            </Button>
                            <Button variant="secondary" size="sm" onClick={() => handleOpenReceipt(tx.id)}>
                              <Printer className="h-3.5 w-3.5" />
                              Struk
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <Pagination meta={txQuery.data.meta} onPageChange={setPage} />
          </>
        )}
      </div>

      {/* Transaction Detail Modal */}
      <Modal
        open={Boolean(selectedTx)}
        onClose={() => setSelectedTx(null)}
        title={selectedTx?.invoice_number ?? ''}
        subtitle={selectedTx ? `${formatDateTime(selectedTx.created_at)} • ${selectedTx.cashier?.name || 'Kasir'}` : ''}
        size="sm"
        footer={
          selectedTx && (
            <div className="flex flex-col gap-2.5">
              {selectedTx.payment_status === 'Pending' && (
                <Button
                  size="lg"
                  variant="primary"
                  className="w-full"
                  loading={actionLoading}
                  onClick={() => handleConfirmPayment(selectedTx)}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Konfirmasi Lunas
                </Button>
              )}
              <div
                className={
                  canVoid && selectedTx.payment_status !== 'Voided'
                    ? 'grid grid-cols-2 gap-2.5'
                    : 'flex'
                }
              >
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => handleOpenReceipt(selectedTx.id)}
                >
                  <Printer className="h-4 w-4" />
                  Cetak Struk
                </Button>
                {canVoid && selectedTx.payment_status !== 'Voided' && (
                  <Button
                    variant="danger"
                    className="w-full"
                    disabled={actionLoading}
                    onClick={() => setVoidTarget(selectedTx)}
                  >
                    <XCircle className="h-4 w-4" />
                    Void
                  </Button>
                )}
              </div>
            </div>
          )
        }
      >
        {selectedTx && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F8FAFC] p-3">
              <Badge
                variant={
                  selectedTx.payment_status === 'Paid'
                    ? 'success'
                    : selectedTx.payment_status === 'Pending'
                    ? 'warning'
                    : 'danger'
                }
              >
                {translatePaymentStatus(selectedTx.payment_status)}
              </Badge>
                <span className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-[#64748B]">
                  {selectedTx.payment_method} • {translateChannel(selectedTx.order_channel)}
                  {selectedTx.is_imported && (
                    <Badge variant="warning">Import</Badge>
                  )}
                </span>
            </div>

            {(selectedTx.payment_status === 'Voided' || selectedTx.void_reason) && (
              <div className="space-y-1 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                <p>
                  <span className="font-semibold">Alasan Void:</span>{' '}
                  {selectedTx.void_reason || '-'}
                </p>
                {(selectedTx.voided_by_name || selectedTx.voided_at) && (
                  <p className="text-[11px] text-red-600 tabular-nums">
                    {selectedTx.voided_by_name ? `Dibatalkan oleh ${selectedTx.voided_by_name}` : 'Dibatalkan'}
                    {selectedTx.voided_at ? ` • ${formatDateTime(selectedTx.voided_at)}` : ''}
                  </p>
                )}
              </div>
            )}

            <div className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0]">
              {(selectedTx.items ?? []).map((item) => (
                <div key={item.id} className="px-3.5 py-2.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold text-[#0F172A]">
                      {item.quantity}x {item.product_name}
                    </span>
                    <span className="font-bold tabular-nums">{formatRupiah(item.subtotal)}</span>
                  </div>
                  {item.variations.length > 0 && (
                    <p className="mt-0.5 text-[#64748B]">
                      {item.variations.map((v) => v.option).join(', ')}
                    </p>
                  )}
                  {item.addons.length > 0 && (
                    <p className="mt-0.5 text-[#0A56C8]">
                      + {item.addons.map((a) => `${a.quantity}x ${a.name}`).join(', ')}
                    </p>
                  )}
                </div>
              ))}
            </div>

            <div className="space-y-1 text-xs tabular-nums">
              <div className="flex justify-between text-[#64748B]">
                <span>Subtotal</span>
                <span>{formatRupiah(selectedTx.subtotal)}</span>
              </div>
              {selectedTx.discount_amount > 0 && (
                <div className="flex justify-between text-[#EF4444]">
                  <span>Diskon</span>
                  <span>-{formatRupiah(selectedTx.discount_amount)}</span>
                </div>
              )}
              {selectedTx.voucher_discount_amount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Voucher</span>
                  <span>-{formatRupiah(selectedTx.voucher_discount_amount)}</span>
                </div>
              )}
              {selectedTx.tax_amount > 0 && (
                <div className="flex justify-between text-[#64748B]">
                  <span>PB1 ({selectedTx.tax_rate}%)</span>
                  <span>{formatRupiah(selectedTx.tax_amount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-[#E2E8F0] pt-2 text-sm font-bold text-[#0F172A]">
                <span>Total</span>
                <span>{formatRupiah(selectedTx.total_amount)}</span>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ReceiptPreviewModal
        open={Boolean(receipt)}
        receipt={receipt}
        onClose={() => setReceipt(null)}
      />

      <ConfirmModal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        onConfirm={handleVoid}
        title={`Void Transaksi ${voidTarget?.invoice_number ?? ''}?`}
        description="Tindakan ini akan membatalkan pesanan, mengembalikan stok bahan baku ke buku mutasi stok, mengembalikan kuota voucher, dan mencatatnya ke Audit Log."
        confirmLabel="Ya, Void Pesanan"
        loading={actionLoading}
        requireReason
        reasonLabel="Alasan Void"
      />
    </div>
  );
}
