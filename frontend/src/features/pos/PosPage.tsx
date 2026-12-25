import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ShoppingBag, Store } from 'lucide-react';
import { Link } from 'react-router-dom';
import { posApi, transactionsApi } from '@/api/endpoints';
import { ApiError } from '@/api/client';
import { db } from '@/db/schema';
import { cacheBootstrapData, enqueueOfflineOrder } from '@/db/sync';
import type { Category, Product, QrisCharge, ReceiptPayload, Transaction } from '@/types/api';
import { formatRupiah } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';
import { useCartStore } from '@/stores/cartStore';
import { useUiStore } from '@/stores/uiStore';
import { PageLoader } from '@/components/ui/Misc';
import { Button } from '@/components/ui/Button';
import { ProductGrid } from './ProductGrid';
import { CartPanel } from './CartPanel';
import { VariationModal } from './VariationModal';
import { PaymentModal } from './PaymentModal';
import { QrisModal } from './QrisModal';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';

export function PosPage() {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const items = useCartStore((s) => s.items);
  const paymentMethod = useCartStore((s) => s.paymentMethod);
  const cashReceived = useCartStore((s) => s.cashReceived);
  const addItem = useCartStore((s) => s.addItem);
  const updateQty = useCartStore((s) => s.updateQty);
  const setTaxRate = useCartStore((s) => s.setTaxRate);
  const setPaymentMethod = useCartStore((s) => s.setPaymentMethod);
  const setCashReceived = useCartStore((s) => s.setCashReceived);
  const clearCart = useCartStore((s) => s.clearCart);
  const buildCheckoutPayload = useCartStore((s) => s.buildCheckoutPayload);
  const getTotals = useCartStore((s) => s.getTotals);

  const isOnline = useUiStore((s) => s.isOnline);
  const toast = useUiStore((s) => s.toast);

  const [selectedCategoryId, setSelectedCategoryId] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const [variationProduct, setVariationProduct] = useState<Product | null>(null);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [qrisTx, setQrisTx] = useState<Transaction | null>(null);
  const [qrisCharge, setQrisCharge] = useState<QrisCharge | null>(null);
  const [confirmingQris, setConfirmingQris] = useState(false);
  const [voidingQris, setVoidingQris] = useState(false);

  const [receipt, setReceipt] = useState<ReceiptPayload | null>(null);

  const numericBranchId = typeof activeBranchId === 'number' ? activeBranchId : null;

  // Offline-first bootstrap query backed by ETag + Dexie cache
  const bootstrapQuery = useQuery({
    queryKey: ['pos-bootstrap', numericBranchId],
    enabled: numericBranchId !== null,
    staleTime: 60_000,
    queryFn: async () => {
      const metaEntry = await db.meta.get(`bootstrap_branch_${numericBranchId}`);
      const cachedMeta = metaEntry?.value as
        | { etag?: string | null; settings?: { pb1_tax_rate?: number } }
        | undefined;

      if (!navigator.onLine) {
        const products = await db.products.where('branch_id').equals(numericBranchId!).toArray();
        const categories = await db.categories.toArray();
        return {
          products,
          categories,
          pb1TaxRate: cachedMeta?.settings?.pb1_tax_rate ?? 10,
          fromCache: true,
        };
      }

      const result = await posApi.bootstrap(cachedMeta?.etag ?? null);
      if (result.notModified || !result.response) {
        const products = await db.products.where('branch_id').equals(numericBranchId!).toArray();
        const categories = await db.categories.toArray();
        if (products.length > 0) {
          return {
            products,
            categories,
            pb1TaxRate: cachedMeta?.settings?.pb1_tax_rate ?? 10,
            fromCache: true,
          };
        }
        // Cache was unexpectedly cleared locally: force full re-fetch without ETag
        const fresh = await posApi.bootstrap(null);
        if (fresh.response) {
          await cacheBootstrapData(numericBranchId!, fresh.response.data, fresh.etag);
          return {
            products: fresh.response.data.products as Product[],
            categories: fresh.response.data.categories as Category[],
            pb1TaxRate: fresh.response.data.settings.pb1_tax_rate ?? 10,
            fromCache: false,
          };
        }
        return {
          products,
          categories,
          pb1TaxRate: cachedMeta?.settings?.pb1_tax_rate ?? 10,
          fromCache: true,
        };
      }

      const payload = result.response.data;
      await cacheBootstrapData(numericBranchId!, payload, result.etag);
      return {
        products: payload.products as Product[],
        categories: payload.categories as Category[],
        pb1TaxRate: payload.settings.pb1_tax_rate ?? 10,
        fromCache: false,
      };
    },
  });

  useEffect(() => {
    if (bootstrapQuery.data?.pb1TaxRate !== undefined) {
      setTaxRate(bootstrapQuery.data.pb1TaxRate);
    }
  }, [bootstrapQuery.data?.pb1TaxRate, setTaxRate]);

  const products = bootstrapQuery.data?.products ?? [];
  const categories = bootstrapQuery.data?.categories ?? [];

  const cartQtyByProduct = useMemo(() => {
    const map: Record<number, number> = {};
    for (const item of items) {
      map[item.productId] = (map[item.productId] ?? 0) + item.quantity;
    }
    return map;
  }, [items]);

  const totals = getTotals();

  const handleProductTap = (product: Product) => {
    const hasOptions = (product.variation_groups?.length ?? 0) > 0 || (product.addons?.length ?? 0) > 0;
    if (hasOptions) {
      setVariationProduct(product);
    } else {
      addItem({ product, quantity: 1 });
    }
  };

  const handleQuickPlus = (product: Product) => {
    addItem({ product, quantity: 1 });
  };

  const handleQuickMinus = (product: Product) => {
    const match = items.find((i) => i.productId === product.id);
    if (match) updateQty(match.signature, -1);
  };

  const handleCheckout = async () => {
    if (!numericBranchId || items.length === 0) return;

    const payload = buildCheckoutPayload();

    // Offline path: save cleanly to IndexedDB (Dexie)
    if (!isOnline || !navigator.onLine) {
      await enqueueOfflineOrder({
        branchId: numericBranchId,
        payload,
        summaryTotal: totals.total,
        summaryItems: totals.itemCount,
        customerName: payload.customer_name || 'Pelanggan',
      });
      clearCart();
      setPaymentModalOpen(false);
      setMobileCartOpen(false);
      toast({
        type: 'warning',
        title: 'Disimpan ke Antrean Offline',
        message: 'Transaksi akan otomatis dikirim begitu sinyal kembali online.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await posApi.checkout(payload);
      const tx = res.data;
      clearCart();
      setPaymentModalOpen(false);
      setMobileCartOpen(false);
      queryClient.invalidateQueries({ queryKey: ['pos-bootstrap', numericBranchId] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['kds-orders'] });

      if (payload.payment_method === 'QRIS') {
        setQrisTx(tx);
        try {
          const qr = await posApi.generateQris(tx.id);
          setQrisCharge(qr.data);
        } catch (qrErr) {
          setQrisCharge(null);
          toast({
            type: 'warning',
            title: 'QRIS belum dapat dimuat',
            message: qrErr instanceof Error ? qrErr.message : 'Cek konfigurasi payload QRIS.',
          });
        }
        return;
      }

      toast({
        type: 'success',
        title: `Transaksi ${tx.invoice_number} berhasil`,
        message: `Total ${formatRupiah(tx.total_amount)}`,
      });

      const receiptRes = await transactionsApi.receiptData(tx.id);
      setReceipt(receiptRes.data);
    } catch (err) {
      if (!(err instanceof ApiError)) {
        // Network failure -> queue safely offline!
        await enqueueOfflineOrder({
          branchId: numericBranchId,
          payload,
          summaryTotal: totals.total,
          summaryItems: totals.itemCount,
          customerName: payload.customer_name || 'Pelanggan',
        });
        clearCart();
        setPaymentModalOpen(false);
        setMobileCartOpen(false);
        toast({
          type: 'warning',
          title: 'Sinyal terputus — disimpan Offline',
          message: 'Pesanan masuk ke antrean perangkat dan aman dari duplikasi.',
        });
      } else {
        toast({
          type: 'error',
          title: 'Checkout gagal',
          message: err.message,
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmQrisPaid = async () => {
    if (!qrisTx) return;
    setConfirmingQris(true);
    try {
      await transactionsApi.confirmPayment(qrisTx.id);
      const txId = qrisTx.id;
      const inv = qrisTx.invoice_number;
      setQrisTx(null);
      setQrisCharge(null);
      queryClient.invalidateQueries({ queryKey: ['kds-orders'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      toast({ type: 'success', title: `QRIS ${inv} lunas`, message: 'Pesanan dikirim ke layar dapur.' });
      const receiptRes = await transactionsApi.receiptData(txId);
      setReceipt(receiptRes.data);
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal konfirmasi QRIS',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setConfirmingQris(false);
    }
  };

  const handleVoidQris = async (reason: string) => {
    if (!qrisTx) return;
    setVoidingQris(true);
    try {
      await transactionsApi.void(qrisTx.id, reason);
      const inv = qrisTx.invoice_number;
      setQrisTx(null);
      setQrisCharge(null);
      queryClient.invalidateQueries({ queryKey: ['pos-bootstrap', numericBranchId] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      toast({
        type: 'info',
        title: `Pesanan ${inv} dibatalkan`,
        message: 'Stok bahan baku sudah dikembalikan.',
      });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal membatalkan pesanan',
        message: err instanceof Error ? err.message : 'Hanya owner yang dapat void atau cek status.',
      });
    } finally {
      setVoidingQris(false);
    }
  };

  if (numericBranchId === null) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-sm rounded-2xl border border-[#E2E8F0] bg-white p-6 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EFF6FF] text-[#0A56C8]">
            <Store className="h-6 w-6" />
          </div>
          <h2 className="text-base font-bold text-[#0F172A]">Pilih Cabang Spesifik</h2>
          <p className="mt-1 text-xs text-[#64748B]">
            Mode &ldquo;Semua Cabang&rdquo; hanya untuk laporan. Pilih cabang di bilah atas untuk mulai melayani transaksi kasir.
          </p>
        </div>
      </div>
    );
  }

  if (bootstrapQuery.isLoading) {
    return <PageLoader label="Memuat katalog menu cabang..." />;
  }

  if (bootstrapQuery.isError && products.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-sm rounded-2xl border border-red-200 bg-white p-6 text-center">
          <AlertCircle className="mx-auto mb-2 h-8 w-8 text-[#EF4444]" />
          <p className="text-sm font-semibold text-[#0F172A]">Gagal memuat katalog POS</p>
          <p className="mt-1 text-xs text-[#64748B]">
            {bootstrapQuery.error instanceof Error ? bootstrapQuery.error.message : 'Periksa koneksi.'}
          </p>
          <Button className="mt-4" onClick={() => bootstrapQuery.refetch()}>
            Coba Lagi
          </Button>
          <div className="mt-3">
            <Link to="/shift" className="text-xs font-semibold text-[#0A56C8] hover:underline">
              Atau cek Shift Kasir
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full overflow-hidden">
      {/* Left: Product Grid (~65% on tablet landscape) */}
      <div className="min-w-0 flex-1 overflow-hidden">
        <ProductGrid
          categories={categories}
          products={products}
          selectedCategoryId={selectedCategoryId}
          onSelectCategory={setSelectedCategoryId}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          cartQtyByProduct={cartQtyByProduct}
          onProductTap={handleProductTap}
          onQuickPlus={handleQuickPlus}
          onQuickMinus={handleQuickMinus}
        />
      </div>

      {/* Right: Sticky Cart Panel (visible >= 1024px tablet landscape & desktop) */}
      <aside className="hidden lg:flex w-[364px] xl:w-[396px] shrink-0 flex-col border-l border-[#E2E8F0] bg-white">
        <CartPanel
          onProceedToPayment={() => setPaymentModalOpen(true)}
        />
      </aside>

      {/* Mobile / Portrait Floating Cart Bar */}
      {totals.itemCount > 0 && (
        <div className="fixed inset-x-3 bottom-[76px] z-20 lg:hidden md:bottom-4 md:left-[88px]">
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="flex min-h-[52px] w-full items-center justify-between rounded-2xl bg-[#0A56C8] px-4 text-white shadow-lg transition-colors hover:bg-[#0844A0]"
          >
            <div className="flex items-center gap-2.5 text-sm font-semibold tabular-nums">
              <ShoppingBag className="h-5 w-5" />
              <span>{totals.itemCount} item</span>
            </div>
            <span className="text-sm font-bold tabular-nums">
              Lihat • {formatRupiah(totals.total)}
            </span>
          </button>
        </div>
      )}

      {/* Mobile / Portrait Slide-over Cart Drawer */}
      {mobileCartOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 lg:hidden"
          onClick={() => setMobileCartOpen(false)}
        >
          <div
            className="flex h-full w-full max-w-[400px] flex-col bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <CartPanel
              onProceedToPayment={() => {
                setMobileCartOpen(false);
                setPaymentModalOpen(true);
              }}
              onCloseDrawer={() => setMobileCartOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Payment Modal (Cash with smart nominals / QRIS) */}
      <PaymentModal
        open={paymentModalOpen}
        onClose={() => setPaymentModalOpen(false)}
        total={totals.total}
        itemCount={totals.itemCount}
        paymentMethod={paymentMethod}
        cashReceived={cashReceived}
        isOnline={isOnline}
        submitting={submitting}
        onPaymentMethodChange={setPaymentMethod}
        onCashReceivedChange={setCashReceived}
        onConfirmPay={handleCheckout}
      />

      {/* Variation & Add-on Modal */}
      <VariationModal
        product={variationProduct}
        open={Boolean(variationProduct)}
        onClose={() => setVariationProduct(null)}
        onAdd={(params) => {
          addItem(params);
          toast({
            type: 'success',
            title: `${params.product.name} ditambahkan`,
            message: `${params.quantity}x ke keranjang`,
          });
        }}
      />

      {/* Dynamic QRIS Modal */}
      <QrisModal
        open={Boolean(qrisTx)}
        transaction={qrisTx}
        charge={qrisCharge}
        loadingConfirm={confirmingQris}
        loadingVoid={voidingQris}
        onConfirmPaid={handleConfirmQrisPaid}
        onCancelOrder={handleVoidQris}
        onClose={() => {
          setQrisTx(null);
          setQrisCharge(null);
        }}
      />

      {/* Thermal Receipt 58mm Preview & Bluetooth Print Modal */}
      <ReceiptPreviewModal
        open={Boolean(receipt)}
        receipt={receipt}
        onClose={() => setReceipt(null)}
      />
    </div>
  );
}
