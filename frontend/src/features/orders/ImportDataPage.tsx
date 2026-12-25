import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Upload, X } from 'lucide-react';
import { catalogApi, transactionsApi } from '@/api/endpoints';
import { formatRupiah } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

interface ImportRow {
  productId: string;
  quantity: string;
  customPrice: string;
  notes: string;
}

export function ImportDataPage() {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const numericBranchId = typeof activeBranchId === 'number' ? activeBranchId : null;
  const toast = useUiStore((s) => s.toast);

  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'QRIS'>('Cash');
  const [orderChannel, setOrderChannel] = useState('pos');
  const [commission, setCommission] = useState('0');
  const [discountType, setDiscountType] = useState<'' | 'percentage' | 'nominal'>('');
  const [discountValue, setDiscountValue] = useState('0');
  const [rows, setRows] = useState<ImportRow[]>([{ productId: '', quantity: '1', customPrice: '0', notes: '' }]);
  const [saving, setSaving] = useState(false);

  const productsQuery = useQuery({
    queryKey: ['import-products', numericBranchId],
    enabled: numericBranchId !== null,
    queryFn: () => catalogApi.products({ page: 1, per_page: 100 }),
  });

  const products = productsQuery.data?.data ?? [];

  const subtotal = useMemo(
    () => rows.reduce((sum, r) => sum + Number(r.quantity || 0) * Number(r.customPrice || 0), 0),
    [rows]
  );

  const discountAmount = useMemo(() => {
    const v = Number(discountValue || 0);
    if (!discountType || v <= 0) return 0;
    if (discountType === 'percentage') return Math.round((subtotal * Math.min(100, v)) / 100);
    return Math.min(subtotal, v);
  }, [subtotal, discountType, discountValue]);

  const total = Math.max(0, subtotal - discountAmount);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (numericBranchId === null) {
      toast({ type: 'warning', title: 'Pilih cabang spesifik', message: 'Pilih cabang di bilah atas terlebih dahulu.' });
      return;
    }

    const cart = rows
      .filter((r) => r.productId && Number(r.quantity) > 0)
      .map((r) => ({
        id: Number(r.productId),
        quantity: Math.round(Number(r.quantity)),
        custom_price: Number(r.customPrice || 0),
        notes: r.notes.trim() || null,
      }));

    if (cart.length === 0) {
      toast({ type: 'error', title: 'Tambahkan minimal 1 item menu' });
      return;
    }

    setSaving(true);
    try {
      const res = await transactionsApi.importHistorical({
        transaction_date: txDate,
        payment_method: paymentMethod,
        order_channel: orderChannel,
        platform_commission_amount: Number(commission || 0),
        apply_tax: false,
        discount_type: discountType || null,
        discount_value: discountType ? Number(discountValue || 0) : null,
        cart,
      });
      toast({
        type: 'success',
        title: `Transaksi ${res.data.invoice_number} berhasil diimpor`,
        message: 'Tercatat ke riwayat pesanan & laporan keuangan.',
      });
      setRows([{ productId: '', quantity: '1', customPrice: '0', notes: '' }]);
      setDiscountType('');
      setDiscountValue('0');
      setCommission('0');
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal mengimpor data',
        message: err instanceof Error ? err.message : 'Periksa kembali input.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-4xl space-y-5">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">Import Data Transaksi</h1>
          <p className="text-xs text-[#64748B]">
            Masukkan catatan penjualan historis (tanggal mundur) agar masuk ke laporan omzet dan laba rugi cabang.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <Input
              type="date"
              label="Tanggal Transaksi"
              max={new Date().toISOString().slice(0, 10)}
              value={txDate}
              onChange={(e) => setTxDate(e.target.value)}
            />
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#334155]">Metode Bayar</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as 'Cash' | 'QRIS')}
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-base sm:text-sm"
              >
                <option value="Cash">Tunai (Cash)</option>
                <option value="QRIS">QRIS</option>
              </select>
            </div>
            <div className="min-w-0">
              <label className="mb-1.5 block text-xs font-semibold text-[#334155]">Channel Pesanan</label>
              <select
                value={orderChannel}
                onChange={(e) => setOrderChannel(e.target.value)}
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-base sm:text-sm"
              >
                <option value="pos">POS</option>
                <option value="takeaway">Takeaway</option>
                <option value="dine_in">Dine-in</option>
                <option value="gofood">GoFood</option>
                <option value="grabfood">GrabFood</option>
                <option value="shopeefood">ShopeeFood</option>
              </select>
            </div>
            <Input
              type="number"
              min={0}
              label="Komisi Platform (Rp)"
              value={commission}
              onChange={(e) => setCommission(e.target.value)}
            />
          </div>

          <div className="space-y-2.5 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[#0F172A]">Daftar Item Pesanan</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRows((prev) => [...prev, { productId: '', quantity: '1', customPrice: '0', notes: '' }])}
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Item
              </Button>
            </div>

            {rows.map((row, idx) => (
              <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12 items-end">
                <div className="sm:col-span-5">
                  {idx === 0 && <label className="mb-1 block text-[11px] font-medium text-[#64748B]">Produk</label>}
                  <select
                    value={row.productId}
                    onChange={(e) => {
                      const id = e.target.value;
                      const prod = products.find((p) => String(p.id) === id);
                      setRows((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? { ...r, productId: id, customPrice: prod ? String(prod.selling_price) : r.customPrice }
                            : r
                        )
                      );
                    }}
                    className="min-h-[42px] w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs"
                  >
                    <option value="">Pilih produk...</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({formatRupiah(p.selling_price)})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  {idx === 0 && <label className="mb-1 block text-[11px] font-medium text-[#64748B]">Qty</label>}
                  <input
                    type="number"
                    min={1}
                    value={row.quantity}
                    onChange={(e) =>
                      setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))
                    }
                    className="min-h-[42px] w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  {idx === 0 && <label className="mb-1 block text-[11px] font-medium text-[#64748B]">Harga Satuan</label>}
                  <input
                    type="number"
                    min={0}
                    value={row.customPrice}
                    onChange={(e) =>
                      setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, customPrice: e.target.value } : r)))
                    }
                    className="min-h-[42px] w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  {idx === 0 && <label className="mb-1 block text-[11px] font-medium text-[#64748B]">Catatan</label>}
                  <input
                    type="text"
                    value={row.notes}
                    onChange={(e) =>
                      setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, notes: e.target.value } : r)))
                    }
                    placeholder="Opsional"
                    className="min-h-[42px] w-full rounded-xl border border-[#E2E8F0] bg-white px-2.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    disabled={rows.length <= 1}
                    onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                    className="flex h-[42px] w-[38px] items-center justify-center rounded-xl text-[#EF4444] hover:bg-red-50 disabled:opacity-30"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="mb-1.5 block text-xs font-semibold text-[#334155]">Diskon (Opsional)</label>
                <select
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value as '' | 'percentage' | 'nominal')}
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-base sm:text-xs"
                >
                  <option value="">Tanpa Diskon</option>
                  <option value="nominal">Nominal (Rp)</option>
                  <option value="percentage">Persentase (%)</option>
                </select>
              </div>
              {discountType && (
                <Input
                  type="number"
                  min={0}
                  label={discountType === 'percentage' ? 'Nilai (%)' : 'Nilai (Rp)'}
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                />
              )}
            </div>

            <div className="rounded-xl bg-[#F8FAFC] p-3.5 text-xs space-y-1 tabular-nums">
              <div className="flex justify-between text-[#64748B]">
                <span>Subtotal</span>
                <span>{formatRupiah(subtotal)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-[#EF4444]">
                  <span>Diskon</span>
                  <span>-{formatRupiah(discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-[#E2E8F0] pt-1.5 text-sm font-bold text-[#0F172A]">
                <span>Total Import</span>
                <span className="text-[#0A56C8]">{formatRupiah(total)}</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" size="lg" loading={saving}>
              <Upload className="h-4 w-4" />
              Import Transaksi
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
