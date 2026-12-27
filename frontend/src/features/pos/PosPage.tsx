import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, History, RefreshCw, ShoppingBag, Store, Wallet } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { posApi, shiftApi, transactionsApi } from '@/api/endpoints';
import { ApiError } from '@/api/client';
import { db, type OfflineOrderRecord } from '@/db/schema';
import { cacheBootstrapData, enqueueOfflineOrder, scheduleNextBackoffSync } from '@/db/sync';
import { reportNetworkFailure } from '@/lib/network';
import { printerService } from '@/services/printer/bluetoothPrinter';
import type { AppSettings, Category, CheckoutPayload, Product, QrisCharge, RawMaterial, ReceiptPayload, Transaction } from '@/types/api';
import { cn, formatRupiah } from '@/lib/format';
import { isOwnerRole, useAuthStore } from '@/stores/authStore';
import { useCartStore } from '@/stores/cartStore';
import { useImportCartStore } from '@/stores/importCartStore';
import { useUiStore } from '@/stores/uiStore';
import { PageLoader } from '@/components/ui/Misc';
import { Button } from '@/components/ui/Button';
import { ProductGrid } from './ProductGrid';
import { CartPanel } from './CartPanel';
import { ImportCartPanel } from './ImportCartPanel';
import { VariationModal } from './VariationModal';
import { PaymentModal } from './PaymentModal';
import { QrisModal } from './QrisModal';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';
import { StockInfoModal } from './StockInfoModal';
import { buildLocalReceiptPayload, generateLocalOfflineInvoice } from './localReceipt';
import {
  buildStockReservationPool,
  getProductStockSnapshot,
  offlineOrdersToCartItems,
  type ProductStockSnapshot,
} from './stockEngine';

export function PosPage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const canImport = isOwnerRole(user);
  const isImportMode = canImport && searchParams.get('mode') === 'import';
  const setMode = (mode: 'pos' | 'import') => {
    setSearchParams(mode === 'import' ? { mode: 'import' } : {}, { replace: true });
    setMobileCartOpen(false);
  };

  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const activeBranch = useAuthStore((s) => s.activeBranch);
  const items = useCartStore((s) => s.items);
  const paymentMethod = useCartStore((s) => s.paymentMethod);
  const cashReceived = useCartStore((s) => s.cashReceived);
  const taxRate = useCartStore((s) => s.taxRate);
  const syncCartBranch = useCartStore((s) => s.syncBranchContext);
  const addItem = useCartStore((s) => s.addItem);
  const updateQty = useCartStore((s) => s.updateQty);
  const setTaxRate = useCartStore((s) => s.setTaxRate);
  const setPaymentMethod = useCartStore((s) => s.setPaymentMethod);
  const setCashReceived = useCartStore((s) => s.setCashReceived);
  const clearCart = useCartStore((s) => s.clearCart);
  const buildCheckoutPayload = useCartStore((s) => s.buildCheckoutPayload);
  const getTotals = useCartStore((s) => s.getTotals);

  // Isolated Import Cart State
  const importItems = useImportCartStore((s) => s.items);
  const importDeductStock = useImportCartStore((s) => s.deductStock);
  const setImportDeductStock = useImportCartStore((s) => s.setDeductStock);
  const syncImportBranch = useImportCartStore((s) => s.syncBranchContext);
  const setOrderChannel = useCartStore((s) => s.setOrderChannel);
  const addImportItem = useImportCartStore((s) => s.addItem);
  const updateImportQty = useImportCartStore((s) => s.updateQty);
  const resetAfterImport = useImportCartStore((s) => s.resetAfterImport);
  const buildImportPayload = useImportCartStore((s) => s.buildImportPayload);
  const getImportTotals = useImportCartStore((s) => s.getTotals);
  const settingsAppliedRef = useRef(false);

  const isOnline = useUiStore((s) => s.isOnline);
  const toast = useUiStore((s) => s.toast);

  const [selectedCategoryId, setSelectedCategoryId] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const [variationProduct, setVariationProduct] = useState<Product | null>(null);
  const [stockInfoProduct, setStockInfoProduct] = useState<Product | null>(null);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [qrisTx, setQrisTx] = useState<Transaction | null>(null);
  const [qrisCharge, setQrisCharge] = useState<QrisCharge | null>(null);
  const [confirmingQris, setConfirmingQris] = useState(false);
  const [voidingQris, setVoidingQris] = useState(false);

  const [receipt, setReceipt] = useState<ReceiptPayload | null>(null);

  const numericBranchId = typeof activeBranchId === 'number' ? activeBranchId : null;

  // Keep persisted cart drafts isolated per active branch
  useEffect(() => {
    syncCartBranch(numericBranchId);
    syncImportBranch(numericBranchId);
  }, [numericBranchId, syncCartBranch, syncImportBranch]);

  // Live un-synced offline orders for active branch (reserves stock immediately!)
  const activeOfflineOrders =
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

  // Optional locally cached static QRIS payload (only if owner saved it on device)
  const cachedStaticQris = useLiveQuery(
    async () => {
      if (numericBranchId === null) return null;
      const entry = await db.meta.get(`bootstrap_branch_${numericBranchId}`);
      const val = entry?.value as { settings?: Partial<AppSettings> } | undefined;
      return val?.settings?.qris_static_payload ?? null;
    },
    [numericBranchId]
  );

  // Live active shift check (shared queryKey with ShiftPage so opening/closing syncs immediately)
  const shiftQuery = useQuery({
    queryKey: ['shift-active', numericBranchId],
    enabled: numericBranchId !== null && isOnline,
    staleTime: 15_000,
    queryFn: async () => {
      const res = await shiftApi.active();
      return res.data;
    },
  });

  // Offline-first bootstrap query backed by ETag + Dexie cache
  const bootstrapQuery = useQuery({
    queryKey: ['pos-bootstrap', numericBranchId],
    enabled: numericBranchId !== null,
    staleTime: 60_000,
    queryFn: async () => {
      const metaEntry = await db.meta.get(`bootstrap_branch_${numericBranchId}`);
      const cachedMeta = metaEntry?.value as
        | { etag?: string | null; settings?: Partial<AppSettings> }
        | undefined;

      if (!navigator.onLine) {
        const products = await db.products.where('branch_id').equals(numericBranchId!).toArray();
        const categories = await db.categories.toArray();
        const rawMaterials = await db.rawMaterials.where('branch_id').equals(numericBranchId!).toArray();
        return {
          products,
          categories,
          rawMaterials,
          pb1TaxRate: cachedMeta?.settings?.pb1_tax_rate ?? 10,
          settings: cachedMeta?.settings ?? null,
          fromCache: true,
        };
      }

      const result = await posApi.bootstrap(cachedMeta?.etag ?? null);
      if (result.notModified || !result.response) {
        const products = await db.products.where('branch_id').equals(numericBranchId!).toArray();
        const categories = await db.categories.toArray();
        const rawMaterials = await db.rawMaterials.where('branch_id').equals(numericBranchId!).toArray();
        if (products.length > 0) {
          return {
            products,
            categories,
            rawMaterials,
            pb1TaxRate: cachedMeta?.settings?.pb1_tax_rate ?? 10,
            settings: cachedMeta?.settings ?? null,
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
            rawMaterials: (fresh.response.data.raw_materials ?? []) as RawMaterial[],
            pb1TaxRate: fresh.response.data.settings.pb1_tax_rate ?? 10,
            settings: fresh.response.data.settings as AppSettings,
            fromCache: false,
          };
        }
        return {
          products,
          categories,
          rawMaterials,
          pb1TaxRate: cachedMeta?.settings?.pb1_tax_rate ?? 10,
          settings: cachedMeta?.settings ?? null,
          fromCache: true,
        };
      }

      const payload = result.response.data;
      await cacheBootstrapData(numericBranchId!, payload, result.etag);
      return {
        products: payload.products as Product[],
        categories: payload.categories as Category[],
        rawMaterials: (payload.raw_materials ?? []) as RawMaterial[],
        pb1TaxRate: payload.settings.pb1_tax_rate ?? 10,
        settings: payload.settings as AppSettings,
        fromCache: false,
      };
    },
  });

  const posSettings = bootstrapQuery.data?.settings ?? null;
  const shiftRequired = posSettings?.shift_required ?? true;

  useEffect(() => {
    if (bootstrapQuery.data?.pb1TaxRate !== undefined) {
      setTaxRate(bootstrapQuery.data.pb1TaxRate);
    }
  }, [bootstrapQuery.data?.pb1TaxRate, setTaxRate]);

  useEffect(() => {
    if (!posSettings || settingsAppliedRef.current) return;
    if (items.length === 0 && (posSettings.default_order_channel === 'takeaway' || posSettings.default_order_channel === 'dine_in')) {
      setOrderChannel(posSettings.default_order_channel);
    }
    if (importItems.length === 0 && posSettings.import_default_deduct_stock !== undefined) {
      setImportDeductStock(Boolean(posSettings.import_default_deduct_stock));
    }
    settingsAppliedRef.current = true;
  }, [posSettings, items.length, importItems.length, setOrderChannel, setImportDeductStock]);

  const products = bootstrapQuery.data?.products ?? [];
  const categories = bootstrapQuery.data?.categories ?? [];
  const rawMaterials = bootstrapQuery.data?.rawMaterials ?? [];

  const cartQtyByProduct = useMemo(() => {
    const map: Record<number, number> = {};
    const activeList = isImportMode ? importItems : items;
    for (const item of activeList) {
      map[item.productId] = (map[item.productId] ?? 0) + item.quantity;
    }
    return map;
  }, [isImportMode, importItems, items]);

  const stockTrackingEnabled = !isImportMode || importDeductStock;

  const offlineReservedItems = useMemo(
    () =>
      stockTrackingEnabled
        ? offlineOrdersToCartItems(activeOfflineOrders, numericBranchId, products)
        : [],
    [stockTrackingEnabled, activeOfflineOrders, numericBranchId, products]
  );

  const stockPool = useMemo(
    () =>
      buildStockReservationPool(
        products,
        rawMaterials,
        [...(isImportMode ? importItems : items), ...offlineReservedItems],
        stockTrackingEnabled
      ),
    [products, rawMaterials, isImportMode, importItems, items, offlineReservedItems, stockTrackingEnabled]
  );

  const stockSnapshots = useMemo(() => {
    const map: Record<number, ProductStockSnapshot> = {};
    for (const p of products) {
      map[p.id] = getProductStockSnapshot(p, stockPool, cartQtyByProduct[p.id] ?? 0);
    }
    return map;
  }, [products, stockPool, cartQtyByProduct]);

  const totals = getTotals();
  const importTotals = getImportTotals();
  const activeTotals = isImportMode ? importTotals : totals;

  const handleProductTap = (product: Product) => {
    const snap = stockSnapshots[product.id];
    if (stockTrackingEnabled && snap && snap.remainingStock <= 0) {
      setStockInfoProduct(product);
      return;
    }
    const hasOptions = (product.variation_groups?.length ?? 0) > 0 || (product.addons?.length ?? 0) > 0;
    if (hasOptions) {
      setVariationProduct(product);
    } else if (isImportMode) {
      addImportItem({ product, quantity: 1 });
    } else {
      addItem({ product, quantity: 1 });
    }
  };

  const handleQuickPlus = (product: Product) => {
    const snap = stockSnapshots[product.id];
    if (stockTrackingEnabled && snap && snap.remainingStock <= 0) {
      toast({
        type: 'warning',
        title: snap.isLimitReachedByCart ? 'Batas stok di keranjang' : `Stok ${product.name} habis`,
        message: snap.limitingIngredient
          ? `${snap.limitingIngredient.name} tersisa ${snap.limitingIngredient.remainingStock} ${snap.limitingIngredient.unit}.`
          : 'Tidak dapat menambah item melebihi stok tersedia.',
      });
      setStockInfoProduct(product);
      return;
    }
    if (isImportMode) {
      addImportItem({ product, quantity: 1 });
    } else {
      addItem({ product, quantity: 1 });
    }
  };

  const handleQuickMinus = (product: Product) => {
    if (isImportMode) {
      const match = importItems.find((i) => i.productId === product.id);
      if (match) updateImportQty(match.signature, -1);
    } else {
      const match = items.find((i) => i.productId === product.id);
      if (match) updateQty(match.signature, -1);
    }
  };

  const handleSubmitImport = async () => {
    if (!numericBranchId || importItems.length === 0) return;
    if (!isOnline) {
      toast({
        type: 'warning',
        title: 'Import wajib Online',
        message: 'Sambungkan koneksi internet untuk menyimpan data transaksi historis.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const payload = buildImportPayload();
      const res = await transactionsApi.importHistorical(payload);
      toast({
        type: 'success',
        title: `Import ${res.data.invoice_number} tersimpan`,
        message: payload.deduct_stock
          ? 'Masuk ke riwayat & laporan; stok bahan baku telah dipotong.'
          : 'Masuk ke riwayat & laporan. Siap input nota berikutnya.',
      });
      resetAfterImport();
      setMobileCartOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
      if (payload.deduct_stock) {
        void queryClient.invalidateQueries({ queryKey: ['pos-bootstrap', numericBranchId] });
        void queryClient.invalidateQueries({ queryKey: ['raw-materials'] });
        void queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
      }
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menyimpan import',
        message: err instanceof Error ? err.message : 'Periksa kembali data transaksi.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const saveOrderOfflineWithReceipt = async (
    payload: CheckoutPayload,
    reasonTitle: string,
    reasonMessage: string
  ) => {
    if (!numericBranchId) return;
    const localInvoice = await generateLocalOfflineInvoice(activeBranch?.code);
    const snapshotItems = [...items];
    const snapshotTotals = { ...totals };

    const localReceipt = buildLocalReceiptPayload({
      localInvoice,
      payload,
      items: snapshotItems,
      totals: snapshotTotals,
      taxRate,
      cashierName: user?.name || 'Kasir',
      branch: activeBranch,
      settings: posSettings,
    });

    await enqueueOfflineOrder({
      branchId: numericBranchId,
      branchCode: activeBranch?.code ?? null,
      shiftId: shiftQuery.data?.id ?? null,
      localInvoice,
      payload,
      summaryTotal: snapshotTotals.total,
      summaryItems: snapshotTotals.itemCount,
      summaryPaymentMethod: payload.payment_method,
      customerName: payload.customer_name || 'Pelanggan',
      receiptSnapshot: localReceipt,
    });

    clearCart();
    setPaymentModalOpen(false);
    setMobileCartOpen(false);
    scheduleNextBackoffSync(undefined, 15_000);

    toast({
      type: 'warning',
      title: `${reasonTitle} (${localInvoice})`,
      message: reasonMessage,
    });

    if (posSettings?.receipt_auto_print && printerService.isConnected()) {
      const pr = await printerService.printReceipt(localReceipt);
      if (pr.success) {
        toast({ type: 'success', title: 'Struk sementara dicetak otomatis' });
      } else {
        toast({ type: 'warning', title: 'Auto-print gagal', message: pr.error });
        setReceipt(localReceipt);
      }
    } else {
      setReceipt(localReceipt);
    }
  };

  const handleCheckout = async () => {
    if (!numericBranchId || items.length === 0) return;

    const payload = buildCheckoutPayload();

    // Offline path: save cleanly to IndexedDB (Dexie) with local receipt OFF-...
    if (!isOnline || !navigator.onLine) {
      await saveOrderOfflineWithReceipt(
        payload,
        'Disimpan Offline',
        'Struk sementara siap dicetak & order otomatis disinkron saat sinyal pulih.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await posApi.checkout(payload, { branchId: numericBranchId, timeoutMs: 10_000 });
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
      if (posSettings?.receipt_auto_print && printerService.isConnected()) {
        const pr = await printerService.printReceipt(receiptRes.data);
        if (pr.success) {
          toast({ type: 'success', title: 'Struk dicetak otomatis' });
        } else {
          toast({ type: 'warning', title: 'Auto-print gagal', message: pr.error });
          setReceipt(receiptRes.data);
        }
      } else {
        setReceipt(receiptRes.data);
      }
    } catch (err) {
      if (!(err instanceof ApiError)) {
        // Network failure / timeout -> verify via heartbeat & queue safely offline with local receipt!
        reportNetworkFailure();
        await saveOrderOfflineWithReceipt(
          payload,
          'Sinyal Terputus — Offline',
          'Pesanan aman di perangkat & struk sementara siap dicetak.'
        );
      } else {
        if (/shift/i.test(err.message)) {
          void shiftQuery.refetch();
        }
        if (err.status === 422 && /stok/i.test(err.message)) {
          void queryClient.invalidateQueries({ queryKey: ['pos-bootstrap', numericBranchId] });
        }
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
      if (posSettings?.receipt_auto_print && printerService.isConnected()) {
        const pr = await printerService.printReceipt(receiptRes.data);
        if (pr.success) {
          toast({ type: 'success', title: 'Struk QRIS dicetak otomatis' });
        } else {
          toast({ type: 'warning', title: 'Auto-print gagal', message: pr.error });
          setReceipt(receiptRes.data);
        }
      } else {
        setReceipt(receiptRes.data);
      }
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

  if (bootstrapQuery.isLoading || (!isImportMode && isOnline && shiftQuery.isLoading)) {
    return <PageLoader label="Memuat katalog menu cabang..." />;
  }

  if (shiftRequired && !isImportMode && isOnline && shiftQuery.isSuccess && shiftQuery.data === null) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="w-full max-w-md rounded-[24px] border border-[#E2E8F0] bg-white p-7 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
            <Wallet className="h-7 w-7" />
          </div>
          <h2 className="text-lg font-bold tracking-tight text-[#0F172A]">Shift Belum Dibuka</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-[#64748B]">
            Buka shift kasir dengan memasukkan modal awal laci terlebih dahulu sebelum melayani pesanan di POS.
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <Link to="/shift" className="w-full">
              <Button size="lg" className="w-full">
                <Wallet className="h-4 w-4" />
                Buka Shift Kasir
              </Button>
            </Link>
            {canImport && (
              <Button variant="outline" className="w-full border-amber-300 text-amber-700 hover:bg-amber-50" onClick={() => setMode('import')}>
                <History className="h-4 w-4" />
                Atau Masuk Mode Import Data
              </Button>
            )}
            <Button
              variant="ghost"
              className="w-full"
              loading={shiftQuery.isFetching}
              onClick={() => shiftQuery.refetch()}
            >
              <RefreshCw className="h-4 w-4" />
              Cek Ulang Status Shift
            </Button>
          </div>
        </div>
      </div>
    );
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

  const modeSwitchSlot = canImport ? (
    <div className="flex w-full shrink-0 items-center rounded-full border border-[#E2E8F0] bg-white p-1 shadow-sm sm:w-auto">
      <button
        type="button"
        onClick={() => setMode('pos')}
        className={cn(
          'flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors sm:min-h-[34px] sm:flex-none',
          !isImportMode
            ? 'bg-[#0A56C8] text-white shadow-sm'
            : 'text-[#64748B] hover:text-[#0F172A]'
        )}
      >
        <ShoppingBag className="h-3.5 w-3.5" />
        Kasir
      </button>
      <button
        type="button"
        onClick={() => setMode('import')}
        className={cn(
          'flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors sm:min-h-[34px] sm:flex-none',
          isImportMode
            ? 'bg-amber-600 text-white shadow-sm'
            : 'text-[#64748B] hover:text-[#0F172A]'
        )}
      >
        <History className="h-3.5 w-3.5" />
        Import Data
      </button>
    </div>
  ) : undefined;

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
          stockSnapshots={stockSnapshots}
          onProductTap={handleProductTap}
          onQuickPlus={handleQuickPlus}
          onQuickMinus={handleQuickMinus}
          onOpenStockInfo={setStockInfoProduct}
          mode={isImportMode ? 'import' : 'pos'}
          allowOutOfStock={isImportMode && !importDeductStock}
          hasCartItems={activeTotals.itemCount > 0}
          headerSlot={modeSwitchSlot}
        />
      </div>

      {/* Right: Sticky Cart Panel (visible >= 1024px tablet landscape & desktop) */}
      <aside className="hidden lg:flex w-[364px] xl:w-[396px] shrink-0 flex-col border-l border-[#E2E8F0] bg-white">
        {isImportMode ? (
          <ImportCartPanel
            products={products}
            submitting={submitting}
            onSubmitImport={handleSubmitImport}
            stockPool={stockPool}
          />
        ) : (
          <CartPanel
            onProceedToPayment={() => setPaymentModalOpen(true)}
            stockPool={stockPool}
          />
        )}
      </aside>

      {/* Mobile / Portrait Floating Cart Bar */}
      {activeTotals.itemCount > 0 && (
        <div className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 lg:hidden md:bottom-4 md:left-[88px]">
          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className={cn(
              'flex min-h-[52px] w-full items-center justify-between rounded-2xl px-4 text-white shadow-lg transition-colors',
              isImportMode
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-[#0A56C8] hover:bg-[#0844A0]'
            )}
          >
            <div className="flex items-center gap-2.5 text-sm font-semibold tabular-nums">
              {isImportMode ? <History className="h-5 w-5" /> : <ShoppingBag className="h-5 w-5" />}
              <span>
                {activeTotals.itemCount} item{isImportMode ? ' (Import)' : ''}
              </span>
            </div>
            <span className="text-sm font-bold tabular-nums">
              Lihat • {formatRupiah(activeTotals.total)}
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
            className="flex h-full w-full min-w-0 flex-col overflow-x-hidden bg-white shadow-xl sm:max-w-[400px]"
            onClick={(e) => e.stopPropagation()}
          >
            {isImportMode ? (
              <ImportCartPanel
                products={products}
                submitting={submitting}
                onSubmitImport={handleSubmitImport}
                onCloseDrawer={() => setMobileCartOpen(false)}
                stockPool={stockPool}
              />
            ) : (
              <CartPanel
                onProceedToPayment={() => {
                  setMobileCartOpen(false);
                  setPaymentModalOpen(true);
                }}
                onCloseDrawer={() => setMobileCartOpen(false)}
                stockPool={stockPool}
              />
            )}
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
        staticQrisPayload={cachedStaticQris ?? posSettings?.qris_static_payload ?? null}
        onPaymentMethodChange={setPaymentMethod}
        onCashReceivedChange={setCashReceived}
        onConfirmPay={handleCheckout}
      />

      {/* Variation & Add-on Modal */}
      <VariationModal
        product={variationProduct}
        open={Boolean(variationProduct)}
        onClose={() => setVariationProduct(null)}
        stockPool={stockPool}
        onAdd={(params) => {
          if (isImportMode) {
            addImportItem(params);
            toast({
              type: 'success',
              title: `${params.product.name} ditambahkan`,
              message: `${params.quantity}x ke keranjang import`,
            });
          } else {
            addItem(params);
            toast({
              type: 'success',
              title: `${params.product.name} ditambahkan`,
              message: `${params.quantity}x ke keranjang`,
            });
          }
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

      {/* Real-time Ingredient Stock Breakdown & Restock Shortcut Modal */}
      <StockInfoModal
        open={Boolean(stockInfoProduct)}
        product={stockInfoProduct}
        snapshot={stockInfoProduct ? stockSnapshots[stockInfoProduct.id] ?? null : null}
        canManageStock={canImport}
        onClose={() => setStockInfoProduct(null)}
        onOpenVariations={(p) => setVariationProduct(p)}
      />
    </div>
  );
}
