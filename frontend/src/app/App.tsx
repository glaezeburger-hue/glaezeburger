import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configureApiClient } from '@/api/client';
import { syncOfflineQueue } from '@/db/sync';
import { printerService } from '@/services/printer/bluetoothPrinter';
import { isOwnerRole, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { ToastContainer } from '@/components/ui/ToastContainer';
import { AppShell } from './AppShell';
import { LoginPage } from '@/features/auth/LoginPage';
import { PosPage } from '@/features/pos/PosPage';
import { KdsPage } from '@/features/kds/KdsPage';
import { ShiftPage } from '@/features/shift/ShiftPage';
import { OrdersPage } from '@/features/orders/OrdersPage';
import { ReportsPage } from '@/features/reports/ReportsPage';
import { InventoryPage } from '@/features/inventory/InventoryPage';
import { VouchersPage } from '@/features/vouchers/VouchersPage';
import { SettingsPage } from '@/features/settings/SettingsPage';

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
  const setOnline = useUiStore((s) => s.setOnline);
  const setPrinterStatus = useUiStore((s) => s.setPrinterStatus);
  const toast = useUiStore((s) => s.toast);

  useEffect(() => {
    const unsubPrinter = printerService.onStatusChange((connected, name) => {
      setPrinterStatus(connected, name);
    });

    const handleOnline = async () => {
      setOnline(true);
      toast({ type: 'success', title: 'Koneksi kembali Online', message: 'Memeriksa antrean transaksi...' });
      const res = await syncOfflineQueue((synced, failed) => {
        if (synced > 0) {
          toast({
            type: 'success',
            title: `${synced} transaksi tersinkron`,
            message: 'Antrean offline berhasil masuk ke server.',
          });
        }
        if (failed > 0) {
          toast({
            type: 'warning',
            title: `${failed} antrean perlu ditinjau`,
            message: 'Buka Pengaturan → Antrean Offline.',
          });
        }
      });
      if (res.synced > 0) {
        queryClient.invalidateQueries({ queryKey: ['transactions'] });
        queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
      }
    };

    const handleOffline = () => {
      setOnline(false);
      toast({
        type: 'warning',
        title: 'Mode Offline aktif',
        message: 'Transaksi baru akan disimpan di perangkat dan disinkron saat sinyal pulih.',
      });
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      unsubPrinter();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [setOnline, setPrinterStatus, toast]);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename="/app">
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
            <Route path="/inventory" element={<InventoryPage />} />
            <Route
              path="/reports"
              element={
                <RequireOwner>
                  <ReportsPage />
                </RequireOwner>
              }
            />
            <Route path="/vouchers" element={<VouchersPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/pos" replace />} />
        </Routes>
      </BrowserRouter>
      <ToastContainer />
    </QueryClientProvider>
  );
}
