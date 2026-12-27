import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  CheckCircle2,
  ChefHat,
  CreditCard,
  Database,
  Globe,
  ImageDown,
  KeyRound,
  Lock,
  Printer,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Volume2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { authApi, financeApi, posApi } from '@/api/endpoints';
import { db } from '@/db/schema';
import {
  cacheBootstrapData,
  cancelOfflineOrder,
  clearAllSyncedOfflineOrders,
  retryOfflineOrder,
  syncOfflineQueue,
  translateOfflineStatus,
} from '@/db/sync';
import type { ReceiptPayload } from '@/types/api';
import { ReceiptPreviewModal } from '@/features/pos/ReceiptPreviewModal';
import { printerService } from '@/services/printer/bluetoothPrinter';
import {
  getKdsSoundVolume,
  playKdsChime,
  setKdsSoundVolume,
} from '@/lib/devicePrefs';
import { cn, formatDateTime, formatRupiah } from '@/lib/format';
import { isOwnerRole, isSuperOwnerRole, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { PageLoader, Pagination } from '@/components/ui/Misc';

type SettingsTab = 'business' | 'receipt' | 'operations' | 'offline' | 'account';

function ToggleRow({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-3">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-[#0F172A]">{label}</p>
        {description && <p className="mt-0.5 text-[11px] leading-snug text-[#64748B]">{description}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-[#0A56C8]/30 disabled:cursor-not-allowed disabled:opacity-50',
          checked ? 'bg-[#0A56C8]' : 'bg-[#CBD5E1]'
        )}
      >
        <span
          className={cn(
            'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
            checked ? 'translate-x-5' : 'translate-x-0'
          )}
        />
      </button>
    </div>
  );
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const activeBranch = useAuthStore((s) => s.activeBranch);
  const canOwner = isOwnerRole(user);
  const canSuperOwner = isSuperOwnerRole(user);

  const printerConnected = useUiStore((s) => s.printerConnected);
  const printerName = useUiStore((s) => s.printerName);
  const isOnline = useUiStore((s) => s.isOnline);
  const storagePersisted = useUiStore((s) => s.storagePersisted);
  const syncAuthPaused = useUiStore((s) => s.syncAuthPaused);
  const toast = useUiStore((s) => s.toast);

  const [tab, setTab] = useState<SettingsTab>(canOwner ? 'business' : 'receipt');
  const [scope, setScope] = useState<'global' | 'branch'>(canSuperOwner ? 'global' : 'branch');

  // Business & Payment state
  const [brandName, setBrandName] = useState('GLÆZE Burger');
  const [logoUrl, setLogoUrl] = useState('/images/glaeze-logo.png');
  const [pb1Enabled, setPb1Enabled] = useState(true);
  const [pb1Rate, setPb1Rate] = useState('10');
  const [hppMethod, setHppMethod] = useState<'weighted_average' | 'latest'>('weighted_average');
  const [commGoFood, setCommGoFood] = useState('20');
  const [commGrabFood, setCommGrabFood] = useState('20');
  const [commShopeeFood, setCommShopeeFood] = useState('20');
  const [qrisPayload, setQrisPayload] = useState('');
  const [qrisExpiry, setQrisExpiry] = useState('15');
  const [qrisCheckResult, setQrisCheckResult] = useState<{
    valid: boolean;
    merchant?: string | null;
    city?: string | null;
    error?: string;
  } | null>(null);
  const [validatingQris, setValidatingQris] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Receipt & Printer state
  const [receiptShowLogo, setReceiptShowLogo] = useState(true);
  const [receiptShowNotes, setReceiptShowNotes] = useState(true);
  const [receiptShowSocial, setReceiptShowSocial] = useState(true);
  const [receiptShowCashier, setReceiptShowCashier] = useState(true);
  const [receiptPaperWidth, setReceiptPaperWidth] = useState<'58mm' | '80mm'>('58mm');
  const [receiptCopies, setReceiptCopies] = useState('1');
  const [receiptAutoPrint, setReceiptAutoPrint] = useState(false);
  const [branchAddress, setBranchAddress] = useState('');
  const [branchCity, setBranchCity] = useState('');
  const [branchPhone, setBranchPhone] = useState('');
  const [receiptHeader, setReceiptHeader] = useState('Street Smash Burger');
  const [receiptFooter, setReceiptFooter] = useState('Follow & Tag Us');
  const [receiptIg, setReceiptIg] = useState('@glaezeburger');
  const [receiptTiktok, setReceiptTiktok] = useState('@glaezeburger');
  const [printerBusy, setPrinterBusy] = useState(false);
  const [testPrinting, setTestPrinting] = useState(false);

  // POS & KDS state
  const [shiftRequired, setShiftRequired] = useState(true);
  const [shiftDiffTolerance, setShiftDiffTolerance] = useState('0');
  const [defaultOrderChannel, setDefaultOrderChannel] = useState<'takeaway' | 'dine_in'>('takeaway');
  const [maxCashierDiscount, setMaxCashierDiscount] = useState('100');
  const [importDefaultDeductStock, setImportDefaultDeductStock] = useState(false);
  const [kdsWarning, setKdsWarning] = useState('5');
  const [kdsOverdue, setKdsOverdue] = useState('10');
  const [kdsRefreshSeconds, setKdsRefreshSeconds] = useState('5');
  const [kdsSoundEnabled, setKdsSoundEnabled] = useState(true);
  const [kdsShowWaiting, setKdsShowWaiting] = useState(true);
  const [kdsVolume, setKdsVolume] = useState<number>(() => getKdsSoundVolume());

  // Saving flags
  const [saving, setSaving] = useState(false);
  const [savingReceiptBranch, setSavingReceiptBranch] = useState(false);

  // Offline state
  const [syncing, setSyncing] = useState(false);
  const [prefetchingImages, setPrefetchingImages] = useState(false);
  const [offlineReceipt, setOfflineReceipt] = useState<ReceiptPayload | null>(null);
  const [refreshingCache, setRefreshingCache] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [discardKey, setDiscardKey] = useState<string | null>(null);

  // Password & Audit state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [auditPage, setAuditPage] = useState(1);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditAction, setAuditAction] = useState('');
  const [auditFrom, setAuditFrom] = useState('');
  const [auditTo, setAuditTo] = useState('');

  const numericBranchId = typeof activeBranchId === 'number' ? activeBranchId : null;

  const offlineOrders =
    useLiveQuery(() => db.offlineOrders.orderBy('createdAt').reverse().toArray(), []) ?? [];
  const cachedProductsCount = useLiveQuery(() => db.products.count(), []) ?? 0;
  const cachedMaterialsCount = useLiveQuery(() => db.rawMaterials.count(), []) ?? 0;
  const lastSyncMeta = useLiveQuery(
    () => (numericBranchId !== null ? db.meta.get(`bootstrap_branch_${numericBranchId}`) : undefined),
    [numericBranchId]
  );

  const settingsQuery = useQuery({
    queryKey: ['settings', numericBranchId],
    enabled: isOnline,
    queryFn: async () => (await authApi.getSettings()).data,
  });

  useEffect(() => {
    const d = settingsQuery.data;
    if (!d) return;
    setBrandName(d.brand_name || 'GLÆZE Burger');
    setLogoUrl(d.logo_url || '/images/glaeze-logo.png');
    setPb1Enabled(Boolean(d.pb1_enabled ?? true));
    setPb1Rate(String(d.pb1_tax_rate ?? 10));
    setHppMethod(d.hpp_costing_method ?? 'weighted_average');
    setCommGoFood(String(d.commission_gofood_pct ?? 20));
    setCommGrabFood(String(d.commission_grabfood_pct ?? 20));
    setCommShopeeFood(String(d.commission_shopeefood_pct ?? 20));
    setQrisPayload(d.qris_static_payload ?? '');
    setQrisExpiry(String(d.qris_expiry_minutes ?? 15));

    setShiftRequired(Boolean(d.shift_required ?? true));
    setShiftDiffTolerance(String(d.shift_diff_tolerance ?? 0));
    setDefaultOrderChannel(d.default_order_channel === 'dine_in' ? 'dine_in' : 'takeaway');
    setMaxCashierDiscount(String(d.max_cashier_discount_percent ?? 100));
    setImportDefaultDeductStock(Boolean(d.import_default_deduct_stock ?? false));

    setKdsWarning(String(d.kds_warning_minutes ?? 5));
    setKdsOverdue(String(d.kds_overdue_minutes ?? 10));
    setKdsRefreshSeconds(String(d.kds_refresh_seconds ?? 5));
    setKdsSoundEnabled(Boolean(d.kds_sound_enabled ?? true));
    setKdsShowWaiting(Boolean(d.kds_show_waiting_payment ?? true));

    setReceiptShowLogo(Boolean(d.receipt_show_logo ?? true));
    setReceiptShowNotes(Boolean(d.receipt_show_notes ?? true));
    setReceiptShowSocial(Boolean(d.receipt_show_social ?? true));
    setReceiptShowCashier(Boolean(d.receipt_show_cashier ?? true));
    setReceiptPaperWidth(d.receipt_paper_width === '80mm' ? '80mm' : '58mm');
    setReceiptCopies(String(d.receipt_copies ?? 1));
    setReceiptAutoPrint(Boolean(d.receipt_auto_print ?? false));

    const br = d._meta?.branch_receipt;
    if (br) {
      setBranchAddress(br.address ?? '');
      setBranchCity(br.city ?? '');
      setBranchPhone(br.phone ?? '');
      setReceiptHeader(br.receipt_header ?? 'Street Smash Burger');
      setReceiptFooter(br.receipt_footer ?? 'Follow & Tag Us');
      setReceiptIg(br.receipt_instagram ?? '@glaezeburger');
      setReceiptTiktok(br.receipt_tiktok ?? '@glaezeburger');
    }
  }, [settingsQuery.data]);

  const auditQuery = useQuery({
    queryKey: ['audit-logs', numericBranchId, auditPage, auditSearch, auditAction, auditFrom, auditTo],
    enabled: tab === 'account' && canOwner && isOnline,
    queryFn: () =>
      financeApi.auditLogs({
        page: auditPage,
        per_page: 15,
        search: auditSearch.trim() || undefined,
        action: auditAction || undefined,
        date_from: auditFrom || undefined,
        date_to: auditTo || undefined,
      }),
  });

  const invalidateSettings = () => {
    void queryClient.invalidateQueries({ queryKey: ['settings'] });
    void queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
    void queryClient.invalidateQueries({ queryKey: ['kds-orders'] });
  };

  const handleSaveBusiness = async () => {
    setSaving(true);
    try {
      await authApi.updateSettings({
        scope: canSuperOwner ? scope : 'branch',
        brand_name: brandName.trim() || 'GLÆZE Burger',
        pb1_enabled: pb1Enabled,
        pb1_tax_rate: Number(pb1Rate || 0),
        hpp_costing_method: hppMethod,
        commission_gofood_pct: Number(commGoFood || 0),
        commission_grabfood_pct: Number(commGrabFood || 0),
        commission_shopeefood_pct: Number(commShopeeFood || 0),
        qris_static_payload: qrisPayload.trim(),
        qris_expiry_minutes: Number(qrisExpiry || 15),
      });
      invalidateSettings();
      toast({
        type: 'success',
        title: 'Pengaturan bisnis disimpan',
        message: scope === 'branch' ? 'Berlaku untuk cabang aktif.' : 'Berlaku global untuk semua cabang.',
      });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menyimpan pengaturan',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveOperations = async () => {
    const warn = Number(kdsWarning || 5);
    const overdue = Number(kdsOverdue || 10);
    if (warn >= overdue) {
      toast({
        type: 'warning',
        title: 'Ambang waktu tidak valid',
        message: 'Batas peringatan kuning KDS harus lebih kecil dari batas prioritas merah.',
      });
      return;
    }

    setSaving(true);
    try {
      await authApi.updateSettings({
        scope: canSuperOwner ? scope : 'branch',
        shift_required: shiftRequired,
        shift_diff_tolerance: Number(shiftDiffTolerance || 0),
        default_order_channel: defaultOrderChannel,
        max_cashier_discount_percent: Number(maxCashierDiscount || 100),
        import_default_deduct_stock: importDefaultDeductStock,
        kds_warning_minutes: warn,
        kds_overdue_minutes: overdue,
        kds_refresh_seconds: Number(kdsRefreshSeconds || 5),
        kds_sound_enabled: kdsSoundEnabled,
        kds_show_waiting_payment: kdsShowWaiting,
      });
      invalidateSettings();
      toast({ type: 'success', title: 'Pengaturan POS & Dapur disimpan' });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menyimpan pengaturan',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveReceiptAll = async () => {
    setSavingReceiptBranch(true);
    try {
      await authApi.updateSettings({
        scope: canSuperOwner ? scope : 'branch',
        receipt_show_logo: receiptShowLogo,
        receipt_show_notes: receiptShowNotes,
        receipt_show_social: receiptShowSocial,
        receipt_show_cashier: receiptShowCashier,
        receipt_paper_width: receiptPaperWidth,
        receipt_copies: Number(receiptCopies || 1),
        receipt_auto_print: receiptAutoPrint,
      });
      if (numericBranchId !== null) {
        await authApi.updateBranchReceipt({
          address: branchAddress.trim(),
          city: branchCity.trim(),
          phone: branchPhone.trim(),
          receipt_header: receiptHeader.trim(),
          receipt_footer: receiptFooter.trim(),
          receipt_instagram: receiptIg.trim(),
          receipt_tiktok: receiptTiktok.trim(),
        });
      }
      invalidateSettings();
      toast({ type: 'success', title: 'Pengaturan struk & printer disimpan' });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menyimpan struk',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setSavingReceiptBranch(false);
    }
  };

  const handleUploadLogo = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast({ type: 'warning', title: 'Ukuran file terlalu besar', message: 'Maksimal 2 MB.' });
      return;
    }
    setUploadingLogo(true);
    try {
      const res = await authApi.uploadLogo(file, canSuperOwner ? scope : 'branch');
      setLogoUrl(res.data.logo_url);
      invalidateSettings();
      toast({ type: 'success', title: 'Logo berhasil diperbarui' });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal mengunggah logo',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setUploadingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const handleValidateQris = async () => {
    if (!qrisPayload.trim()) {
      setQrisCheckResult({ valid: false, error: 'Masukkan payload QRIS statis terlebih dahulu.' });
      return;
    }
    setValidatingQris(true);
    try {
      const res = await authApi.validateQris(qrisPayload.trim());
      setQrisCheckResult({
        valid: true,
        merchant: res.data.merchant_name,
        city: res.data.merchant_city,
      });
      toast({ type: 'success', title: 'Payload QRIS valid', message: res.data.merchant_name ?? undefined });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Payload QRIS tidak valid.';
      setQrisCheckResult({ valid: false, error: msg });
      toast({ type: 'error', title: 'Validasi QRIS gagal', message: msg });
    } finally {
      setValidatingQris(false);
    }
  };

  const handleTestPrint = async () => {
    setTestPrinting(true);
    try {
      if (!printerService.isConnected()) {
        toast({ type: 'warning', title: 'Printer belum terhubung', message: 'Hubungkan VSC MP-58A terlebih dahulu.' });
        return;
      }
      const res = await printerService.printTestPage({
        brandName,
        branchName: activeBranch?.name || 'GLÆZE Burger',
        paperWidth: receiptPaperWidth,
      });
      toast({
        type: res.success ? 'success' : 'error',
        title: res.success ? 'Struk uji berhasil dicetak' : 'Gagal tes cetak',
        message: res.error,
      });
    } finally {
      setTestPrinting(false);
    }
  };

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await syncOfflineQueue(undefined, { force: true });
      if (res.authPaused) {
        toast({
          type: 'warning',
          title: 'Sesi login berakhir',
          message: `Masuk kembali untuk melanjutkan sinkronisasi ${res.remainingPending} transaksi offline.`,
        });
        return;
      }
      toast({
        type: res.failed > 0 ? 'warning' : 'success',
        title: 'Sinkronisasi selesai',
        message: `${res.synced} berhasil, ${res.failed} perlu ditinjau.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
      void queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
    } finally {
      setSyncing(false);
    }
  };

  const handleRefreshOfflineCatalog = async () => {
    if (!isOnline || numericBranchId === null) {
      toast({ type: 'warning', title: numericBranchId === null ? 'Pilih cabang spesifik terlebih dahulu' : 'Butuh koneksi internet' });
      return;
    }
    setRefreshingCache(true);
    try {
      const result = await posApi.bootstrap(null);
      if (result.response?.data) {
        await cacheBootstrapData(numericBranchId, result.response.data, result.etag);
        void queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
        toast({
          type: 'success',
          title: 'Cache katalog diperbarui',
          message: `${result.response.data.products.length} produk tersimpan di perangkat.`,
        });
      }
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal memuat ulang katalog',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setRefreshingCache(false);
    }
  };

  const handleCheckPwaUpdate = async () => {
    setCheckingUpdate(true);
    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update()));
        toast({
          type: 'success',
          title: 'Pengecekan pembaruan selesai',
          message: 'Jika ada versi baru, muat ulang halaman untuk menerapkannya.',
        });
      } else {
        toast({ type: 'info', title: 'Mode PWA tidak aktif di browser ini' });
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleDiscardOffline = async () => {
    if (!discardKey) return;
    const res = await cancelOfflineOrder(discardKey);
    setDiscardKey(null);
    if (res.success) {
      toast({
        type: 'info',
        title: 'Order offline dibatalkan',
        message: 'Reservasi stok lokal telah dikembalikan.',
      });
    } else {
      toast({ type: 'error', title: 'Gagal membatalkan', message: res.reason });
    }
  };

  const handleRetrySingleOffline = async (key: string) => {
    setSyncing(true);
    try {
      await retryOfflineOrder(key);
      const res = await syncOfflineQueue(undefined, { force: true });
      if (res.authPaused) {
        toast({
          type: 'warning',
          title: 'Sesi login berakhir',
          message: `Masuk kembali untuk melanjutkan sync ${res.remainingPending} transaksi.`,
        });
      } else if (res.synced > 0) {
        toast({ type: 'success', title: `${res.synced} transaksi tersinkron` });
        void queryClient.invalidateQueries({ queryKey: ['transactions'] });
        void queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
      } else if (res.failed > 0) {
        toast({ type: 'warning', title: 'Sinkronisasi gagal', message: 'Periksa pesan error di kartu pesanan.' });
      } else {
        toast({ type: 'info', title: 'Menunggu koneksi server' });
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleClearSyncedOffline = async () => {
    const count = await clearAllSyncedOfflineOrders();
    toast({
      type: 'info',
      title: count > 0 ? `${count} riwayat tersinkron dibersihkan` : 'Tidak ada riwayat tersinkron',
    });
  };

  const handlePrefetchImages = async () => {
    if (!isOnline || typeof caches === 'undefined') {
      toast({ type: 'warning', title: 'Butuh koneksi internet & dukungan Cache API' });
      return;
    }
    setPrefetchingImages(true);
    try {
      const products =
        numericBranchId !== null
          ? await db.products.where('branch_id').equals(numericBranchId).toArray()
          : await db.products.toArray();
      const urls = Array.from(
        new Set(products.map((p) => p.image_url).filter((u): u is string => Boolean(u)))
      );
      if (urls.length === 0) {
        toast({ type: 'info', title: 'Belum ada foto menu untuk disimpan' });
        return;
      }
      const cache = await caches.open('glaeze-product-images');
      let saved = 0;
      for (const url of urls) {
        try {
          const existing = await cache.match(url);
          if (existing) {
            saved++;
            continue;
          }
          const resp = await fetch(url, { mode: 'cors' });
          if (resp.ok) {
            await cache.put(url, resp);
            saved++;
          }
        } catch {
          // Skip failing image URL cleanly
        }
      }
      toast({
        type: 'success',
        title: `${saved}/${urls.length} foto menu tersimpan`,
        message: 'Gambar menu siap tampil saat mode offline.',
      });
    } finally {
      setPrefetchingImages(false);
    }
  };

  const handleChangePassword = async () => {
    if (!currentPassword || !newPassword || newPassword !== confirmPassword) {
      toast({
        type: 'warning',
        title: 'Periksa input password',
        message: newPassword !== confirmPassword ? 'Konfirmasi password tidak cocok.' : 'Isi semua kolom password.',
      });
      return;
    }
    setChangingPassword(true);
    try {
      await authApi.changePassword({
        current_password: currentPassword,
        password: newPassword,
        password_confirmation: confirmPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast({
        type: 'success',
        title: 'Password berhasil diperbarui',
        message: 'Sesi pada perangkat lain telah keluar otomatis.',
      });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal mengubah password',
        message: err instanceof Error ? err.message : 'Periksa password saat ini.',
      });
    } finally {
      setChangingPassword(false);
    }
  };

  const pendingOfflineCount = offlineOrders.filter((o) => o.status !== 'synced').length;
  const meta = settingsQuery.data?._meta;
  const branchOverrides = new Set(meta?.branch_override_keys ?? []);

  const tabs: Array<{ id: SettingsTab; label: string; icon: typeof Printer; show: boolean }> = [
    { id: 'business', label: 'Bisnis & Bayar', icon: CreditCard, show: canOwner },
    { id: 'receipt', label: 'Struk & Printer', icon: Printer, show: true },
    { id: 'operations', label: 'POS & Dapur', icon: ChefHat, show: canOwner },
    { id: 'offline', label: `Offline (${pendingOfflineCount})`, icon: Database, show: true },
    { id: 'account', label: 'Akun & Keamanan', icon: Lock, show: true },
  ];

  const showScopeBar = canSuperOwner && (tab === 'business' || tab === 'operations');

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-5xl space-y-5">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">Pengaturan</h1>
            <p className="text-xs text-[#64748B]">
              Konfigurasi bisnis, QRIS, struk thermal, operasional kasir/dapur, cache offline, dan keamanan akun.
            </p>
          </div>
          {showScopeBar && (
            <div className="inline-flex items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-sm self-start">
              <button
                type="button"
                onClick={() => setScope('global')}
                className={cn(
                  'inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-[11px] font-semibold transition-colors',
                  scope === 'global' ? 'bg-[#0F172A] text-white' : 'text-[#64748B] hover:text-[#0F172A]'
                )}
              >
                <Globe className="h-3.5 w-3.5" />
                Global
              </button>
              <button
                type="button"
                disabled={numericBranchId === null}
                onClick={() => setScope('branch')}
                className={cn(
                  'inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-[11px] font-semibold transition-colors disabled:opacity-40',
                  scope === 'branch' ? 'bg-[#0A56C8] text-white' : 'text-[#64748B] hover:text-[#0F172A]'
                )}
              >
                <Building2 className="h-3.5 w-3.5" />
                Cabang {activeBranch?.code ?? ''}
              </button>
            </div>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="no-scrollbar flex gap-1 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-sm">
          {tabs
            .filter((t) => t.show)
            .map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={cn(
                    'inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors',
                    tab === t.id
                      ? 'bg-[#0A56C8] text-white'
                      : 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
        </div>

        {/* ==================== TAB 1: BISNIS & PEMBAYARAN ==================== */}
        {tab === 'business' && canOwner && (
          <div className="space-y-4">
            {/* Brand & Logo */}
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[#0F172A]">Identitas Brand &amp; Logo</h2>
                  <p className="text-[11px] text-[#64748B]">
                    Logo tersimpan terpusat ({meta?.media_disk === 'r2' ? 'Cloudflare R2' : 'Storage Lokal'}) dan dipakai otomatis di struk thermal.
                  </p>
                </div>
                {branchOverrides.size > 0 && (
                  <Badge variant="primary">{branchOverrides.size} override cabang</Badge>
                )}
              </div>

              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="flex items-center gap-3">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC]">
                    <img
                      src={logoUrl || '/images/glaeze-logo.png'}
                      alt={brandName}
                      className="h-full w-full object-contain p-1"
                    />
                  </div>
                  <div>
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => void handleUploadLogo(e.target.files?.[0])}
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      loading={uploadingLogo}
                      onClick={() => logoInputRef.current?.click()}
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Ganti Logo
                    </Button>
                    <p className="mt-1 text-[10px] text-[#94A3B8]">PNG/JPG/WEBP maks. 2 MB</p>
                  </div>
                </div>

                <div className="min-w-0 flex-1">
                  <Input
                    label="Nama Brand"
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* Pajak PB1 & HPP */}
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm space-y-4">
              <h2 className="text-sm font-bold text-[#0F172A]">Pajak PB1 &amp; Metode HPP</h2>
              <ToggleRow
                label="Aktifkan Pajak Restoran (PB1)"
                description="Jika dimatikan, transaksi kasir maupun import tidak akan mengenakan PB1 (0%) meskipun opsi pajak dikirim."
                checked={pb1Enabled}
                onChange={setPb1Enabled}
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  type="number"
                  min={0}
                  max={50}
                  disabled={!pb1Enabled}
                  label="Tarif Pajak PB1 (%)"
                  value={pb1Rate}
                  onChange={(e) => setPb1Rate(e.target.value)}
                />
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#334155]">
                    Metode HPP Restock
                  </label>
                  <select
                    value={hppMethod}
                    onChange={(e) => setHppMethod(e.target.value as 'weighted_average' | 'latest')}
                    className="min-h-[44px] w-full rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-sm text-[#0F172A]"
                  >
                    <option value="weighted_average">Rata-Rata Tertimbang (Weighted Average)</option>
                    <option value="latest">Harga Beli Terakhir (Latest Cost)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Default Platform Commissions */}
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm space-y-3">
              <div>
                <h2 className="text-sm font-bold text-[#0F172A]">Komisi Default Channel Ojol (%)</h2>
                <p className="text-[11px] text-[#64748B]">
                  Digunakan otomatis untuk menghitung estimasi potongan komisi saat transaksi ojol / mode Import Data.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Input
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  label="GoFood (%)"
                  value={commGoFood}
                  onChange={(e) => setCommGoFood(e.target.value)}
                />
                <Input
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  label="GrabFood (%)"
                  value={commGrabFood}
                  onChange={(e) => setCommGrabFood(e.target.value)}
                />
                <Input
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  label="ShopeeFood (%)"
                  value={commShopeeFood}
                  onChange={(e) => setCommShopeeFood(e.target.value)}
                />
              </div>
            </div>

            {/* QRIS Static Payload */}
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <QrCode className="h-4 w-4 text-[#0A56C8]" />
                  <h2 className="text-sm font-bold text-[#0F172A]">QRIS Dinamis</h2>
                </div>
                {meta?.qris_using_env_fallback ? (
                  <Badge variant="warning">Fallback .env ({meta.qris_merchant_name || 'aktif'})</Badge>
                ) : meta?.qris_valid ? (
                  <Badge variant="success">
                    <CheckCircle2 className="h-3 w-3" />
                    {meta.qris_merchant_name || 'Valid'}
                  </Badge>
                ) : null}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#334155]">
                  Payload QRIS Statis (EMVCo)
                </label>
                <textarea
                  rows={3}
                  value={qrisPayload}
                  onChange={(e) => {
                    setQrisPayload(e.target.value);
                    setQrisCheckResult(null);
                  }}
                  placeholder="Kosongkan jika ingin memakai QRIS_STATIC_PAYLOAD dari environment server (.env)..."
                  className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 font-mono text-base text-[#0F172A] focus:border-[#0A56C8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A56C8]/15 sm:text-[11px]"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    loading={validatingQris}
                    onClick={handleValidateQris}
                  >
                    Validasi CRC16
                  </Button>
                  {qrisCheckResult && (
                    <span
                      className={cn(
                        'text-xs font-semibold',
                        qrisCheckResult.valid ? 'text-emerald-700' : 'text-[#EF4444]'
                      )}
                    >
                      {qrisCheckResult.valid
                        ? `Valid: ${qrisCheckResult.merchant || '-'} (${qrisCheckResult.city || '-'})`
                        : qrisCheckResult.error}
                    </span>
                  )}
                </div>
              </div>

              <div className="max-w-xs">
                <Input
                  type="number"
                  min={1}
                  max={120}
                  label="Masa Berlaku QRIS (menit)"
                  value={qrisExpiry}
                  onChange={(e) => setQrisExpiry(e.target.value)}
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button loading={saving} onClick={handleSaveBusiness}>
                Simpan Pengaturan Bisnis
              </Button>
            </div>
          </div>
        )}

        {/* ==================== TAB 2: STRUK & PRINTER ==================== */}
        {tab === 'receipt' && (
          <div className="space-y-4">
            {/* Printer Bluetooth Card */}
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#0A56C8]">
                    <Printer className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-[#0F172A]">
                      Printer Thermal Bluetooth (VSC MP-58A)
                    </h2>
                    <p className="text-xs text-[#64748B]">
                      {printerConnected
                        ? `Terhubung: ${printerName}`
                        : `Belum terhubung${printerService.getSavedPrinterName() ? ` • Terakhir: ${printerService.getSavedPrinterName()}` : ''}`}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {printerConnected ? (
                    <>
                      <Button variant="outline" loading={testPrinting} onClick={handleTestPrint}>
                        Tes Cetak
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => {
                          printerService.disconnect();
                          toast({ type: 'info', title: 'Printer diputuskan' });
                        }}
                      >
                        Putuskan
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        variant="outline"
                        loading={printerBusy}
                        onClick={async () => {
                          setPrinterBusy(true);
                          try {
                            const r = await printerService.autoConnect({ attempts: 3 });
                            toast({
                              type: r.success ? 'success' : 'warning',
                              title: r.success ? 'Tersambung ulang' : 'Auto-reconnect gagal',
                              message: r.success ? r.name : r.error,
                            });
                          } finally {
                            setPrinterBusy(false);
                          }
                        }}
                      >
                        Sambung Ulang
                      </Button>
                      <Button
                        disabled={printerBusy}
                        onClick={async () => {
                          setPrinterBusy(true);
                          try {
                            const r = await printerService.connect();
                            toast({
                              type: r.success ? 'success' : 'warning',
                              title: r.success ? 'Printer terhubung' : 'Gagal menghubungkan',
                              message: r.success ? r.name : r.error,
                            });
                          } finally {
                            setPrinterBusy(false);
                          }
                        }}
                      >
                        <Printer className="h-4 w-4" />
                        Pilih Printer
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </div>

            {canOwner && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                {/* Form column */}
                <div className="space-y-4 lg:col-span-7">
                  <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm space-y-3">
                    <h2 className="text-sm font-bold text-[#0F172A]">Opsi &amp; Elemen Cetak</h2>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="min-w-0">
                        <label className="mb-1.5 block text-xs font-semibold text-[#334155]">
                          Lebar Kertas
                        </label>
                        <select
                          value={receiptPaperWidth}
                          onChange={(e) => setReceiptPaperWidth(e.target.value as '58mm' | '80mm')}
                          className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-base sm:text-sm"
                        >
                          <option value="58mm">58mm (VSC MP-58A)</option>
                          <option value="80mm">80mm (Lebar)</option>
                        </select>
                      </div>
                      <div className="min-w-0">
                        <label className="mb-1.5 block text-xs font-semibold text-[#334155]">
                          Jumlah Rangkap
                        </label>
                        <select
                          value={receiptCopies}
                          onChange={(e) => setReceiptCopies(e.target.value)}
                          className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-base sm:text-sm"
                        >
                          <option value="1">1x (Pelanggan)</option>
                          <option value="2">2x (Pelanggan + Dapur)</option>
                          <option value="3">3x Rangkap</option>
                        </select>
                      </div>
                    </div>
                    <ToggleRow
                      label="Auto-print setelah lunas"
                      description="Mencetak otomatis begitu printer terhubung saat pembayaran selesai."
                      checked={receiptAutoPrint}
                      onChange={setReceiptAutoPrint}
                    />
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <ToggleRow label="Tampilkan Logo" checked={receiptShowLogo} onChange={setReceiptShowLogo} />
                      <ToggleRow label="Tampilkan Nama Kasir" checked={receiptShowCashier} onChange={setReceiptShowCashier} />
                      <ToggleRow label="Tampilkan Catatan Item" checked={receiptShowNotes} onChange={setReceiptShowNotes} />
                      <ToggleRow label="Tampilkan IG & TikTok" checked={receiptShowSocial} onChange={setReceiptShowSocial} />
                    </div>
                  </div>

                  {/* Branch Receipt Identity */}
                  <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm space-y-3">
                    <div>
                      <h2 className="text-sm font-bold text-[#0F172A]">
                        Identitas Struk Cabang ({activeBranch?.name ?? 'Aktif'})
                      </h2>
                      <p className="text-[11px] text-[#64748B]">
                        Perubahan di bawah langsung diterapkan pada struk cabang ini.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Input label="Tagline / Header" value={receiptHeader} onChange={(e) => setReceiptHeader(e.target.value)} />
                      <Input label="No. Telepon Cabang" value={branchPhone} onChange={(e) => setBranchPhone(e.target.value)} />
                      <Input label="Alamat" value={branchAddress} onChange={(e) => setBranchAddress(e.target.value)} />
                      <Input label="Kota" value={branchCity} onChange={(e) => setBranchCity(e.target.value)} />
                      <Input label="Instagram" value={receiptIg} onChange={(e) => setReceiptIg(e.target.value)} />
                      <Input label="TikTok" value={receiptTiktok} onChange={(e) => setReceiptTiktok(e.target.value)} />
                    </div>
                    <Input label="Pesan Footer" value={receiptFooter} onChange={(e) => setReceiptFooter(e.target.value)} />

                    <div className="flex justify-end pt-1">
                      <Button loading={savingReceiptBranch} onClick={handleSaveReceiptAll}>
                        Simpan Pengaturan Struk
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Live Receipt Preview */}
                <div className="lg:col-span-5">
                  <div className="sticky top-4 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                    <p className="mb-3 text-center text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                      Live Preview Struk ({receiptPaperWidth})
                    </p>
                    <div
                      className={cn(
                        'mx-auto rounded-xl border border-[#CBD5E1] bg-white p-4 font-mono text-[11px] leading-snug text-[#0F172A] shadow-sm',
                        receiptPaperWidth === '80mm' ? 'max-w-[330px]' : 'max-w-[260px]'
                      )}
                    >
                      <div className="text-center">
                        {receiptShowLogo && logoUrl && (
                          <img src={logoUrl} alt={brandName} className="mx-auto mb-1 h-10 w-10 object-contain grayscale" />
                        )}
                        <p className="text-sm font-bold">{brandName}</p>
                        <p className="text-[10px]">{receiptHeader || 'Street Smash Burger'}</p>
                        <p>{activeBranch?.name || 'Cabang Utama'}</p>
                        {branchAddress && <p className="text-[10px]">{branchAddress}</p>}
                        {branchCity && <p className="text-[10px]">{branchCity}</p>}
                        {branchPhone && <p className="text-[10px]">Tel: {branchPhone}</p>}
                      </div>
                      <div className="my-2 border-t border-dashed border-slate-400" />
                      <div className="space-y-0.5 text-[10px]">
                        <div className="flex justify-between"><span>No.</span><span>{activeBranch?.code || 'CNS'}-20261225-0001</span></div>
                        {receiptShowCashier && <div className="flex justify-between"><span>Kasir</span><span>{user?.name || 'Kasir'}</span></div>}
                        <div className="flex justify-between"><span>Bayar</span><span>Cash</span></div>
                      </div>
                      <div className="my-2 border-t border-dashed border-slate-400" />
                      <div>
                        <p className="font-bold">THE CHEESE VOLCANO</p>
                        <p className="pl-2 text-[10px]">+ Medium Spicy</p>
                        {receiptShowNotes && <p className="pl-2 text-[10px]">Catatan: Tanpa bawang</p>}
                        <div className="flex justify-between pl-2 tabular-nums"><span>1x 30.000</span><span>30.000</span></div>
                      </div>
                      <div className="my-2 border-y border-double border-slate-700 py-1 font-bold tabular-nums flex justify-between">
                        <span>TOTAL</span><span>Rp 30.000</span>
                      </div>
                      <div className="mt-2 border-t border-dotted border-slate-400 pt-2 text-center text-[10px]">
                        <p>{receiptFooter || 'Terima kasih!'}</p>
                        {receiptShowSocial && (
                          <p>
                            {receiptIg === receiptTiktok
                              ? `IG & TikTok: ${receiptIg || '@glaezeburger'}`
                              : `IG: ${receiptIg} • TT: ${receiptTiktok}`}
                          </p>
                        )}
                        {Number(receiptCopies) > 1 && (
                          <p className="mt-1 font-bold">[ Dicetak {receiptCopies}x rangkap ]</p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 3: POS & DAPUR ==================== */}
        {tab === 'operations' && canOwner && (
          <div className="space-y-4">
            {/* POS & Shift Rules */}
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm space-y-4">
              <h2 className="text-sm font-bold text-[#0F172A]">Operasional Kasir &amp; Shift</h2>
              <ToggleRow
                label="Wajib buka shift sebelum transaksi"
                description="Jika aktif, kasir tidak dapat membuat pesanan di POS sebelum membuka shift."
                checked={shiftRequired}
                onChange={setShiftRequired}
              />
              <ToggleRow
                label="Default 'Potong Stok' pada Mode Import Data"
                description="Mengatur apakah centang Potong Stok aktif otomatis setiap membuka mode Import Data."
                checked={importDefaultDeductStock}
                onChange={setImportDefaultDeductStock}
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#334155]">
                    Default Tipe Pesanan
                  </label>
                  <select
                    value={defaultOrderChannel}
                    onChange={(e) => setDefaultOrderChannel(e.target.value as 'takeaway' | 'dine_in')}
                    className="min-h-[44px] w-full rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-sm"
                  >
                    <option value="takeaway">Takeaway</option>
                    <option value="dine_in">Dine-in</option>
                  </select>
                </div>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  label="Maks. Diskon Kasir (%)"
                  value={maxCashierDiscount}
                  onChange={(e) => setMaxCashierDiscount(e.target.value)}
                />
                <Input
                  type="number"
                  min={0}
                  label="Toleransi Selisih Kas (Rp)"
                  value={shiftDiffTolerance}
                  onChange={(e) => setShiftDiffTolerance(e.target.value)}
                />
              </div>
            </div>

            {/* KDS Rules */}
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm space-y-4">
              <div className="flex items-center gap-2">
                <ChefHat className="h-4 w-4 text-[#0A56C8]" />
                <h2 className="text-sm font-bold text-[#0F172A]">Layar Dapur (KDS) &amp; Audio</h2>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Input
                  type="number"
                  min={1}
                  max={119}
                  label="Peringatan Kuning (menit)"
                  value={kdsWarning}
                  onChange={(e) => setKdsWarning(e.target.value)}
                />
                <Input
                  type="number"
                  min={2}
                  max={120}
                  label="Prioritas Merah (menit)"
                  value={kdsOverdue}
                  onChange={(e) => setKdsOverdue(e.target.value)}
                />
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#334155]">
                    Interval Refresh KDS
                  </label>
                  <select
                    value={kdsRefreshSeconds}
                    onChange={(e) => setKdsRefreshSeconds(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-sm"
                  >
                    <option value="3">Tiap 3 detik</option>
                    <option value="5">Tiap 5 detik (Default)</option>
                    <option value="10">Tiap 10 detik</option>
                    <option value="15">Tiap 15 detik</option>
                  </select>
                </div>
              </div>

              <ToggleRow
                label="Tampilkan pesanan Menunggu Bayar (QRIS)"
                description="Jika dimatikan, layar dapur hanya menampilkan pesanan yang sudah lunas."
                checked={kdsShowWaiting}
                onChange={setKdsShowWaiting}
              />
              <ToggleRow
                label="Suara Notifikasi Order Baru (Default)"
                description="Status awal tombol Suara Aktif saat membuka Layar Dapur."
                checked={kdsSoundEnabled}
                onChange={setKdsSoundEnabled}
              />

              {/* Per-device Volume */}
              <div className="flex flex-col gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
                    <span className="flex items-center gap-1.5">
                      <Volume2 className="h-3.5 w-3.5 text-[#0A56C8]" />
                      Volume Nada KDS (Perangkat Ini)
                    </span>
                    <span className="tabular-nums">{kdsVolume}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={kdsVolume}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setKdsVolume(val);
                      setKdsSoundVolume(val);
                    }}
                    className="mt-2 w-full accent-[#0A56C8]"
                  />
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => playKdsChime(kdsVolume)}
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  Tes Bunyi
                </Button>
              </div>
            </div>

            <div className="flex justify-end">
              <Button loading={saving} onClick={handleSaveOperations}>
                Simpan Pengaturan POS &amp; Dapur
              </Button>
            </div>
          </div>
        )}

        {/* ==================== TAB 4: OFFLINE & SISTEM ==================== */}
        {tab === 'offline' && (
          <div className="space-y-4">
            {/* Cache & System Info */}
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-[#0F172A]">Status Sistem &amp; Cache Offline</h2>
                <Badge variant={isOnline ? 'success' : 'warning'}>
                  {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
                  {isOnline ? 'Online' : 'Offline'}
                </Badge>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs tabular-nums">
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <p className="text-[#64748B]">Produk Tersimpan</p>
                  <p className="mt-1 text-lg font-bold text-[#0F172A]">{cachedProductsCount}</p>
                </div>
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <p className="text-[#64748B]">Bahan Baku Tersimpan</p>
                  <p className="mt-1 text-lg font-bold text-[#0F172A]">{cachedMaterialsCount}</p>
                </div>
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <p className="text-[#64748B]">Sinkronisasi Terakhir</p>
                  <p className="mt-1 text-xs font-bold text-[#0F172A]">
                    {lastSyncMeta?.updatedAt ? formatDateTime(lastSyncMeta.updatedAt) : 'Belum pernah'}
                  </p>
                </div>
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
                  <p className="text-[#64748B]">Proteksi Penyimpanan</p>
                  <p className="mt-1 text-xs font-bold text-[#0F172A]">
                    {storagePersisted === true
                      ? 'Persisten (Dilindungi)'
                      : storagePersisted === false
                      ? 'Standar Browser'
                      : 'Tidak Tersedia'}
                  </p>
                </div>
              </div>

              {syncAuthPaused && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-800">
                  Sesi login berakhir saat sinkronisasi berjalan. Data antrean tetap aman — silakan login kembali untuk melanjutkan pengiriman.
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" loading={refreshingCache} disabled={!isOnline} onClick={handleRefreshOfflineCatalog}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  Muat Ulang Cache Katalog
                </Button>
                <Button variant="outline" size="sm" loading={prefetchingImages} disabled={!isOnline} onClick={handlePrefetchImages}>
                  <ImageDown className="h-3.5 w-3.5" />
                  Simpan Foto Menu untuk Offline
                </Button>
                <Button variant="outline" size="sm" loading={checkingUpdate} onClick={handleCheckPwaUpdate}>
                  <Database className="h-3.5 w-3.5" />
                  Cek Pembaruan Aplikasi
                </Button>
              </div>
            </div>

            {/* Offline Orders Queue */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[#64748B]">
                  Transaksi yang dibuat saat offline tersimpan aman di IndexedDB perangkat ini.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {offlineOrders.some((o) => o.status === 'synced') && (
                    <Button variant="outline" size="sm" onClick={handleClearSyncedOffline}>
                      <Trash2 className="h-3.5 w-3.5" />
                      Bersihkan yang Tersinkron
                    </Button>
                  )}
                  <Button variant="primary" size="sm" loading={syncing} disabled={!isOnline} onClick={handleSyncNow}>
                    <RefreshCw className="h-3.5 w-3.5" />
                    Sinkron Sekarang
                  </Button>
                </div>
              </div>

              {offlineOrders.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center">
                  <WifiOff className="mx-auto mb-2 h-6 w-6 text-[#94A3B8]" />
                  <p className="text-sm font-semibold text-[#0F172A]">Tidak ada antrean offline</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {offlineOrders.map((order) => (
                    <div
                      key={order.idempotencyKey}
                      className="flex flex-col gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#0F172A] tabular-nums">
                            {order.serverInvoice || order.localInvoice || order.customerName}
                          </span>
                          {order.localInvoice && order.serverInvoice && (
                            <span className="rounded-md bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-semibold text-[#64748B] tabular-nums">
                              Ref: {order.localInvoice}
                            </span>
                          )}
                          <Badge
                            variant={
                              order.status === 'synced'
                                ? 'success'
                                : order.status === 'pending' || order.status === 'syncing'
                                ? 'warning'
                                : 'danger'
                            }
                          >
                            {translateOfflineStatus(order.status)}
                          </Badge>
                        </div>
                        <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
                          {order.customerName} • {order.summaryItems} item •{' '}
                          {order.summaryPaymentMethod || order.payload.payment_method} •{' '}
                          {formatRupiah(order.summaryTotal)} • {formatDateTime(order.clientCreatedAt)}
                          {order.shiftId ? ` • Shift #${order.shiftId}` : ''}
                        </p>
                        {(order.retryCount > 0 || order.lastAttemptAt) && (
                          <p className="mt-0.5 text-[11px] text-[#94A3B8] tabular-nums">
                            Percobaan sync: {order.retryCount}x
                            {order.lastAttemptAt ? ` • Terakhir ${formatDateTime(order.lastAttemptAt)}` : ''}
                          </p>
                        )}
                        {order.errorMessage && (
                          <p className="mt-1 text-xs font-medium text-[#EF4444]">
                            {order.errorMessage}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {order.receiptSnapshot && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => setOfflineReceipt(order.receiptSnapshot!)}
                          >
                            <Printer className="h-3.5 w-3.5" />
                            Struk
                          </Button>
                        )}
                        {isOnline && order.status !== 'synced' && order.status !== 'syncing' && (
                          <Button
                            variant="outline"
                            size="sm"
                            loading={syncing}
                            onClick={() => handleRetrySingleOffline(order.idempotencyKey)}
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Coba Lagi
                          </Button>
                        )}
                        {order.status !== 'synced' && order.status !== 'syncing' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="border border-red-200 text-[#EF4444] hover:bg-red-50"
                            onClick={() => setDiscardKey(order.idempotencyKey)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Batalkan
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== TAB 5: AKUN & KEAMANAN ==================== */}
        {tab === 'account' && (
          <div className="space-y-5">
            {/* Profile + Change Password */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm lg:col-span-5 space-y-3">
                <h2 className="text-sm font-bold text-[#0F172A]">Akun Aktif</h2>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between border-b border-[#F1F5F9] pb-2">
                    <span className="text-[#64748B]">Nama</span>
                    <span className="font-semibold text-[#0F172A]">{user?.name}</span>
                  </div>
                  <div className="flex justify-between border-b border-[#F1F5F9] pb-2">
                    <span className="text-[#64748B]">Email</span>
                    <span className="font-semibold text-[#0F172A]">{user?.email}</span>
                  </div>
                  <div className="flex justify-between border-b border-[#F1F5F9] pb-2">
                    <span className="text-[#64748B]">Role</span>
                    <Badge variant="primary">{user?.role?.replace('_', ' ')}</Badge>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#64748B]">Cabang Aktif</span>
                    <span className="font-semibold text-[#0F172A]">{activeBranch?.name || 'Semua Cabang'}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm lg:col-span-7 space-y-3">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-[#0A56C8]" />
                  <h2 className="text-sm font-bold text-[#0F172A]">Ganti Password Akun</h2>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  <Input
                    type="password"
                    label="Password Saat Ini"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                  <Input
                    type="password"
                    label="Password Baru"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                  <Input
                    type="password"
                    label="Konfirmasi Baru"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <p className="text-[11px] text-[#64748B]">
                    Minimal 8 karakter. Perangkat lain akan otomatis logout.
                  </p>
                  <Button loading={changingPassword} onClick={handleChangePassword}>
                    Ubah Password
                  </Button>
                </div>
              </div>
            </div>

            {/* Filterable Audit Log (Owner+) */}
            {canOwner && (
              <div className="space-y-3">
                <div className="flex flex-col gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm sm:flex-row sm:items-end">
                  <div className="min-w-0 flex-1">
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                      Cari Log
                    </label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
                      <input
                        type="text"
                        value={auditSearch}
                        onChange={(e) => {
                          setAuditSearch(e.target.value);
                          setAuditPage(1);
                        }}
                        placeholder="Aksi, user, atau objek..."
                        className="min-h-[38px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] pl-8 pr-3 text-base text-[#0F172A] focus:border-[#0A56C8] focus:bg-white focus:outline-none sm:text-xs"
                      />
                    </div>
                  </div>
                  <div className="w-full sm:w-40">
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                      Kategori Aksi
                    </label>
                    <select
                      value={auditAction}
                      onChange={(e) => {
                        setAuditAction(e.target.value);
                        setAuditPage(1);
                      }}
                      className="min-h-[38px] w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-base font-semibold text-[#0F172A] sm:text-xs"
                    >
                      <option value="">Semua Aksi</option>
                      <option value="settings">Pengaturan</option>
                      <option value="auth">Password / Akun</option>
                      <option value="shift">Shift Kasir</option>
                      <option value="void">Void Transaksi</option>
                      <option value="branch">Cabang / Struk</option>
                      <option value="stock">Stok</option>
                    </select>
                  </div>
                  <div className="w-full min-w-0 sm:w-36">
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                      Dari
                    </label>
                    <input
                      type="date"
                      value={auditFrom}
                      onChange={(e) => {
                        setAuditFrom(e.target.value);
                        setAuditPage(1);
                      }}
                      className="block h-[40px] w-full min-w-0 max-w-full appearance-none overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-base leading-none sm:text-xs"
                    />
                  </div>
                  <div className="w-full min-w-0 sm:w-36">
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                      Sampai
                    </label>
                    <input
                      type="date"
                      value={auditTo}
                      onChange={(e) => {
                        setAuditTo(e.target.value);
                        setAuditPage(1);
                      }}
                      className="block h-[40px] w-full min-w-0 max-w-full appearance-none overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-base leading-none sm:text-xs"
                    />
                  </div>
                </div>

                {auditQuery.isLoading ? (
                  <PageLoader />
                ) : (
                  <>
                    {/* Mobile Cards */}
                    <div className="space-y-2.5 md:hidden">
                      {(auditQuery.data?.data ?? []).length === 0 ? (
                        <div className="rounded-2xl border border-[#E2E8F0] bg-white px-4 py-8 text-center text-xs text-[#64748B]">
                          Tidak ada audit log yang cocok dengan filter.
                        </div>
                      ) : (
                        (auditQuery.data?.data ?? []).map((log) => (
                          <div
                            key={log.id}
                            className="space-y-2 rounded-2xl border border-[#E2E8F0] bg-white p-3.5 text-xs shadow-sm"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <Badge variant="primary">
                                <ShieldCheck className="h-3 w-3" />
                                {log.action}
                              </Badge>
                              <span className="text-[11px] text-[#64748B] tabular-nums">
                                {formatDateTime(log.created_at)}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[#475569]">
                              <span className="font-semibold text-[#0F172A]">
                                {log.user_name || `User #${log.user_id ?? '-'}`}
                              </span>
                              <span className="text-[11px] text-[#64748B]">
                                {log.auditable_type ? `${log.auditable_type.split('\\').pop()} #${log.auditable_id}` : '-'}
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    {/* Desktop / Tablet Table */}
                    <div className="hidden overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm md:block">
                      <table className="w-full min-w-[680px] text-left text-xs">
                        <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                          <tr>
                            <th className="px-4 py-3 font-semibold">Waktu</th>
                            <th className="px-4 py-3 font-semibold">Aksi</th>
                            <th className="px-4 py-3 font-semibold">Pengguna</th>
                            <th className="px-4 py-3 font-semibold">Objek</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8F0] tabular-nums">
                          {(auditQuery.data?.data ?? []).length === 0 ? (
                            <tr>
                              <td colSpan={4} className="px-4 py-8 text-center text-[#64748B]">
                                Tidak ada audit log yang cocok dengan filter.
                              </td>
                            </tr>
                          ) : (
                            (auditQuery.data?.data ?? []).map((log) => (
                              <tr key={log.id} className="hover:bg-[#F8FAFC]">
                                <td className="px-4 py-3 text-[#64748B]">{formatDateTime(log.created_at)}</td>
                                <td className="px-4 py-3">
                                  <Badge variant="primary">
                                    <ShieldCheck className="h-3 w-3" />
                                    {log.action}
                                  </Badge>
                                </td>
                                <td className="px-4 py-3 font-medium text-[#0F172A]">
                                  {log.user_name || `User #${log.user_id ?? '-'}`}
                                </td>
                                <td className="px-4 py-3 text-[#64748B]">
                                  {log.auditable_type ? `${log.auditable_type.split('\\').pop()} #${log.auditable_id}` : '-'}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                    <Pagination meta={auditQuery.data?.meta} onPageChange={setAuditPage} />
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <ReceiptPreviewModal
        open={Boolean(offlineReceipt)}
        receipt={offlineReceipt}
        onClose={() => setOfflineReceipt(null)}
      />

      <ConfirmModal
        open={Boolean(discardKey)}
        onClose={() => setDiscardKey(null)}
        onConfirm={handleDiscardOffline}
        title="Batalkan Order Offline?"
        description="Order yang belum terkirim ke server akan dihapus dari antrean perangkat dan reservasi stok lokalnya akan dikembalikan ke katalog POS."
        confirmLabel="Ya, Batalkan Order"
      />
    </div>
  );
}
