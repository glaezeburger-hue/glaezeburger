import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configureApiClient } from '@/api/client';
import { db } from '@/db/schema';
import {
  clearBackoffTimer,
  pruneSyncedOfflineOrders,
  recoverStuckSyncingOrders,
  scheduleNextBackoffSync,
  syncOfflineQueue,
  type SyncQueueResult,
} from '@/db/sync';
import { checkConnectivityNow, startHeartbeatMonitor } from '@/lib/network';
import { printerService } from '@/services/printer/bluetoothPrinter';
import { isOwnerRole, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { ToastContainer } from '@/components/ui/ToastContainer';
import { PwaUpdateBanner } from '@/components/ui/PwaUpdateBanner';
import { AppShell } from './AppShell';
import { LoginPage } from '@/features/auth/LoginPage';
import { PosPage } from '@/features/pos/PosPage';
import { KdsPage } from '@/features/kds/KdsPage';
import { ShiftPage } from '@/features/shift/ShiftPage';
import { OrdersPage } from '@/features/orders/OrdersPage';
import { ReportsPage } from '@/features/reports/ReportsPage';
import { ExpensesPage } from '@/features/expenses/ExpensesPage';
import { VouchersPage } from '@/features/vouchers/VouchersPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { ProductsPage } from '@/features/catalog/ProductsPage';
import { VariationsPage } from '@/features/catalog/VariationsPage';
import { UsersPage } from '@/features/admin/UsersPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

configureApiClient(() => {
  const auth = useAuthStore.getState();
  return {
    token: auth.token,
    branchId: auth.activeBranchId,
    onUnauthorized: () => {
      auth.clearSession();
      useUiStore.getState().toast({
        type: 'warning',
        title: 'Sesi berakhir',
        message: 'Silakan masuk kembali untuk melanjutkan.',
      });
    },
  };
});

function RequireAuth({ children }: { children: React.ReactNode }) {
  const token = useAuthStore((s) => s.token);
  if (!token) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function RequireOwner({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  if (!isOwnerRole(user)) return <Navigate to="/pos" replace />;
  return <>{children}</>;
}

export function App() {
  const setNetworkState = useUiStore((s) => s.setNetworkState);
  const setStoragePersisted = useUiStore((s) => s.setStoragePersisted);
  const setPrinterStatus = useUiStore((s) => s.setPrinterStatus);
  const toast = useUiStore((s) => s.toast);

  useEffect(() => {
    setPrinterStatus(printerService.isConnected(), printerService.getConnectedPrinterName());

    const unsubPrinter = printerService.onStatusChange((connected, name) => {
      setPrinterStatus(connected, name);
    });

    const handleSyncProgress = (res: SyncQueueResult) => {
      if (res.authPaused) {
        toast({
          type: 'warning',
          title: 'Sesi habis — sinkronisasi dijeda',
          message: `Login kembali untuk melanjutkan sinkronisasi ${res.remainingPending} transaksi offline.`,
        });
        return;
      }
      if (res.synced > 0) {
        toast({
          type: 'success',
          title: `${res.synced} transaksi tersinkron`,
          message: 'Antrean offline berhasil masuk ke server.',
        });
        queryClient.invalidateQueries({ queryKey: ['transactions'] });
        queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
        queryClient.invalidateQueries({ queryKey: ['shift-summary'] });
      }
      if (res.failed > 0) {
        toast({
          type: 'warning',
          title: `${res.failed} antrean perlu ditinjau`,
          message: 'Buka Pengaturan → Offline untuk melihat detailnya.',
        });
      }
    };

    const triggerSync = async () => {
      const res = await syncOfflineQueue(handleSyncProgress);
      if (res.remainingPending > 0 && !res.authPaused && res.nextRetryMs) {
        scheduleNextBackoffSync(handleSyncProgress, res.nextRetryMs);
      }
    };

    // Request persistent IndexedDB storage (protects against iOS Safari 7-day eviction)
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      void navigator.storage
        .persist()
        .then((granted) => setStoragePersisted(granted))
        .catch(() => setStoragePersisted(null));
    }

    // Boot recovery: unstick orphaned 'syncing' orders, verify real connectivity & sync queue
    const bootOfflineEngine = async () => {
      await recoverStuckSyncingOrders().catch(() => 0);
      await pruneSyncedOfflineOrders(7).catch(() => 0);
      const state = await checkConnectivityNow();
      if (state !== 'offline') {
        const pendingCount = await db.offlineOrders.where('status').equals('pending').count().catch(() => 0);
        if (pendingCount > 0) {
          await triggerSync();
        }
      }
    };
    void bootOfflineEngine();

    // Start resource-frugal heartbeat monitor (only pings /up while tab visible & pending/degraded)
    const stopHeartbeat = startHeartbeatMonitor();

    const trySilentPrinterReconnect = async (notifyOnSuccess: boolean) => {
      if (
        printerService.isConnected() ||
        printerService.isManuallyDisconnected() ||
        !printerService.hasSavedPrinter() ||
        !printerService.supportsAutoConnect()
      ) {
        return;
      }
      const res = await printerService.autoConnect({ attempts: 2, silent: true });
      if (res.success && notifyOnSuccess) {
        toast({
          type: 'success',
          title: 'Printer terhubung otomatis',
          message: res.name || 'VSC MP-58A',
        });
      }
    };

    void trySilentPrinterReconnect(true);

    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'visible') {
        void trySilentPrinterReconnect(false);
        const pendingCount = await db.offlineOrders
          .where('status')
          .anyOf(['pending', 'syncing'])
          .count()
          .catch(() => 0);
        const net = useUiStore.getState().networkState;
        if (pendingCount > 0 || net !== 'online') {
          const checked = await checkConnectivityNow();
          if (checked !== 'offline' && pendingCount > 0) {
            await triggerSync();
          }
        }
      } else {
        clearBackoffTimer();
      }
    };

    const handleOnline = async () => {
      const checked = await checkConnectivityNow();
      if (checked === 'offline') {
        toast({
          type: 'warning',
          title: 'Jaringan terhubung tanpa internet',
          message: 'Server belum dapat dijangkau — mode offline tetap aktif.',
        });
        return;
      }
      toast({
        type: 'success',
        title: checked === 'degraded' ? 'Koneksi lambat' : 'Koneksi kembali Online',
        message: 'Memeriksa antrean transaksi...',
      });
      await triggerSync();
    };

    const handleOffline = () => {
      clearBackoffTimer();
      setNetworkState('offline', new Date().toISOString());
      toast({
        type: 'warning',
        title: 'Mode Offline aktif',
        message: 'Transaksi baru disimpan di perangkat & struk sementara tetap dapat dicetak.',
      });
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      unsubPrinter();
      stopHeartbeat();
      clearBackoffTimer();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [setNetworkState, setStoragePersisted, setPrinterStatus, toast]);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            element={
              <RequireAuth>
                <AppShell />
              </RequireAuth>
            }
          >
            <Route index element={<Navigate to="/pos" replace />} />
            <Route path="/pos" element={<PosPage />} />
            <Route path="/kds" element={<KdsPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/shift" element={<ShiftPage />} />
            <Route path="/inventory" element={<Navigate to="/products?tab=materials" replace />} />
            <Route
              path="/expenses"
              element={
                <RequireOwner>
                  <ExpensesPage />
                </RequireOwner>
              }
            />
            <Route
              path="/reports"
              element={
                <RequireOwner>
                  <ReportsPage />
                </RequireOwner>
              }
            />
            <Route path="/vouchers" element={<VouchersPage />} />
            <Route
              path="/products"
              element={
                <RequireOwner>
                  <ProductsPage />
                </RequireOwner>
              }
            />
            <Route
              path="/variations"
              element={
                <RequireOwner>
                  <VariationsPage />
                </RequireOwner>
              }
            />
            <Route path="/addons" element={<Navigate to="/variations?tab=addons" replace />} />
            <Route path="/import" element={<Navigate to="/pos?mode=import" replace />} />
            <Route
              path="/users"
              element={
                <RequireOwner>
                  <UsersPage />
                </RequireOwner>
              }
            />
            <Route path="/branches" element={<Navigate to="/users?tab=branches" replace />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/pos" replace />} />
        </Routes>
      </BrowserRouter>
      <ToastContainer />
      <PwaUpdateBanner />
    </QueryClientProvider>
  );
}
