import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  BarChart3,
  ChefHat,
  Clock,
  Layers,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  Receipt,
  ReceiptText,
  Settings,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  TicketPercent,
  Users,
  Wallet,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { cn } from '@/lib/format';
import { db } from '@/db/schema';
import { authApi } from '@/api/endpoints';
import { isOwnerRole, isSuperOwnerRole, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { printerService } from '@/services/printer/bluetoothPrinter';
import { ConfirmModal } from '@/components/ui/ConfirmModal';

interface NavItem {
  to: string;
  label: string;
  icon: typeof ShoppingBag;
  group: 'Operasional' | 'Manajemen' | 'Sistem';
  ownerOnly?: boolean;
  superOwnerOnly?: boolean;
  mobilePrimary?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/pos', label: 'Kasir', icon: ShoppingBag, group: 'Operasional', mobilePrimary: true },
  { to: '/kds', label: 'Layar Dapur', icon: ChefHat, group: 'Operasional', mobilePrimary: true },
  { to: '/orders', label: 'Riwayat Pesanan', icon: ReceiptText, group: 'Operasional', mobilePrimary: true },
  { to: '/shift', label: 'Shift Kasir', icon: Wallet, group: 'Operasional', mobilePrimary: true },
  { to: '/vouchers', label: 'Voucher', icon: TicketPercent, group: 'Operasional' },

  { to: '/products', label: 'Produk & Stok', icon: Layers, group: 'Manajemen', ownerOnly: true },
  { to: '/variations', label: 'Variasi & Add-ons', icon: SlidersHorizontal, group: 'Manajemen', ownerOnly: true },
  { to: '/expenses', label: 'Pengeluaran & Wastage', icon: Receipt, group: 'Manajemen', ownerOnly: true },
  { to: '/reports', label: 'Laporan Keuangan', icon: BarChart3, group: 'Manajemen', ownerOnly: true, mobilePrimary: true },
  { to: '/users', label: 'Akun & Cabang', icon: Users, group: 'Manajemen', ownerOnly: true },

  { to: '/settings', label: 'Pengaturan', icon: Settings, group: 'Sistem' },
];

export function AppShell() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const activeBranch = useAuthStore((s) => s.activeBranch);
  const availableBranches = useAuthStore((s) => s.availableBranches);
  const setActiveBranch = useAuthStore((s) => s.setActiveBranch);
  const clearSession = useAuthStore((s) => s.clearSession);

  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const mobileMenuOpen = useUiStore((s) => s.mobileMenuOpen);
  const setMobileMenuOpen = useUiStore((s) => s.setMobileMenuOpen);
  const isOnline = useUiStore((s) => s.isOnline);
  const networkState = useUiStore((s) => s.networkState);
  const syncAuthPaused = useUiStore((s) => s.syncAuthPaused);
  const printerConnected = useUiStore((s) => s.printerConnected);
  const toast = useUiStore((s) => s.toast);

  const [nowDateTimeStr, setNowDateTimeStr] = useState('');
  const [printerBusy, setPrinterBusy] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const pendingQueueCount =
    useLiveQuery(
      () => db.offlineOrders.where('status').anyOf(['pending', 'conflict', 'failed']).count(),
      []
    ) ?? 0;

  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const datePart = now.toLocaleDateString('id-ID', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Jakarta',
      });
      const timePart = now.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Jakarta',
      });
      setNowDateTimeStr(`${datePart} • ${timePart}`);
    };
    tick();
    const id = setInterval(tick, 15000);
    return () => clearInterval(id);
  }, []);

  const canSeeOwner = isOwnerRole(user);
  const canSeeSuperOwner = isSuperOwnerRole(user);
  const canSwitchBranch = canSeeSuperOwner && availableBranches.length > 0;
  const visibleItems = NAV_ITEMS.filter(
    (item) =>
      (!item.ownerOnly || canSeeOwner) &&
      (!item.superOwnerOnly || canSeeSuperOwner)
  ).map((item) =>
    item.to === '/users' && !canSeeSuperOwner
      ? { ...item, label: 'Kelola Akun' }
      : item
  );
  const mobilePrimaryItems = visibleItems.filter((item) => item.mobilePrimary).slice(0, 5);
  const navGroups: Array<'Operasional' | 'Manajemen' | 'Sistem'> = ['Operasional', 'Manajemen', 'Sistem'];

  const performLogout = async () => {
    setLogoutConfirmOpen(false);
    try {
      if (navigator.onLine) await authApi.logout();
    } catch {
      // ignore error on logout
    }
    clearSession();
    toast({ type: 'info', title: 'Berhasil keluar', message: 'Sampai jumpa kembali.' });
    navigate('/login', { replace: true });
  };

  const handleLogout = () => {
    if (pendingQueueCount > 0) {
      setLogoutConfirmOpen(true);
      return;
    }
    void performLogout();
  };

  const handleBranchChange = async (value: string) => {
    const target: number | 'all' = value === 'all' ? 'all' : Number(value);
    try {
      if (navigator.onLine) {
        const res = await authApi.switchBranch(target);
        setActiveBranch(target, res.data.branch ?? null);
      } else {
        setActiveBranch(target);
      }
      toast({
        type: 'success',
        title: 'Cabang diperbarui',
        message: target === 'all' ? 'Mode Semua Cabang aktif.' : 'Konteks cabang berhasil diganti.',
      });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal ganti cabang',
        message: err instanceof Error ? err.message : 'Coba lagi beberapa saat.',
      });
    }
  };

  const handleQuickPrinter = async () => {
    if (printerBusy) return;
    if (printerConnected) {
      printerService.disconnect();
      toast({ type: 'info', title: 'Printer terputus' });
      return;
    }

    setPrinterBusy(true);
    try {
      // First-time pairing (or browser without getDevices): open Bluetooth picker directly
      // so Chrome preserves the user-gesture requirement.
      if (!printerService.hasSavedPrinter() || !printerService.supportsAutoConnect()) {
        const res = await printerService.connect();
        if (res.success) {
          toast({ type: 'success', title: 'Printer terhubung', message: res.name });
        } else {
          toast({ type: 'warning', title: 'Printer belum terhubung', message: res.error });
        }
        return;
      }

      // Already paired previously: try silent auto-reconnect first
      const auto = await printerService.autoConnect({ attempts: 2 });
      if (auto.success) {
        toast({ type: 'success', title: 'Printer tersambung ulang', message: auto.name });
      } else {
        toast({
          type: 'warning',
          title: 'Printer belum menyambung',
          message: 'Pastikan printer menyala, atau buka Pengaturan → Pilih Printer.',
        });
      }
    } finally {
      setPrinterBusy(false);
    }
  };

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-[#F8FAFC] text-[#0F172A]">
      {/* Desktop / Tablet Slim Collapsible Sidebar (TD coffee style) */}
      <aside
        className={cn(
          'hidden md:flex flex-col border-r border-[#E2E8F0] bg-white transition-all duration-150 shrink-0',
          sidebarCollapsed ? 'w-[72px]' : 'w-[244px]'
        )}
      >
        {/* Brand Header */}
        <div
          className={cn(
            'flex h-16 items-center border-b border-[#E2E8F0]',
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          )}
        >
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#0A56C8] p-0.5">
                <img
                  src="/spa/brand/glaeze-logo-mark.png"
                  alt="Glaeze Burger"
                  className="h-full w-full object-contain"
                />
              </div>
              <p className="truncate text-sm font-bold tracking-tight text-[#0F172A]">
                Glaeze Burger
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={toggleSidebar}
            title={sidebarCollapsed ? 'Perluas menu' : 'Ciutkan menu'}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[#64748B] transition-colors hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-5 w-5" />
            ) : (
              <PanelLeftClose className="h-5 w-5" />
            )}
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto overscroll-contain py-3 space-y-4 scrollbar-thin">
          {navGroups.map((groupName) => {
            const groupItems = visibleItems.filter((i) => i.group === groupName);
            if (!groupItems.length) return null;
            return (
              <div key={groupName} className="space-y-1">
                {!sidebarCollapsed && (
                  <p className="px-4 pb-1 text-[10px] font-bold uppercase tracking-widest text-[#94A3B8]">
                    {groupName}
                  </p>
                )}
                {groupItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      title={sidebarCollapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        cn(
                          'relative flex min-h-[42px] items-center transition-colors duration-150 text-sm',
                          sidebarCollapsed ? 'justify-center mx-2 rounded-xl' : 'gap-3 pl-4 pr-3',
                          isActive
                            ? sidebarCollapsed
                              ? 'bg-[#EFF6FF] text-[#0A56C8] font-semibold'
                              : 'bg-gradient-to-r from-[#EFF6FF] to-[#DBEAFE]/65 text-[#0A56C8] font-semibold border-r-[3px] border-[#0A56C8]'
                            : sidebarCollapsed
                            ? 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] font-medium'
                            : 'text-[#64748B] hover:bg-[#F8FAFC] hover:text-[#0F172A] font-medium mx-2 rounded-xl'
                        )
                      }
                    >
                      <Icon className="h-[19px] w-[19px] shrink-0" strokeWidth={1.9} />
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </NavLink>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Sidebar Footer: Connection Badge + Printer + Shift + Logout */}
        <div className="border-t border-[#E2E8F0] p-2.5 space-y-2">
          {/* Online / Offline Queue Badge */}
          <button
            type="button"
            onClick={() => navigate('/settings')}
            title={
              syncAuthPaused
                ? `Sesi habis — login kembali untuk sync ${pendingQueueCount} antrean`
                : networkState === 'online' && pendingQueueCount === 0
                ? 'Online — Tersinkron'
                : networkState === 'degraded'
                ? 'Koneksi lambat / tidak stabil'
                : pendingQueueCount > 0
                ? `${pendingQueueCount} transaksi menunggu sinkron`
                : 'Offline'
            }
            className={cn(
              'flex min-h-[40px] w-full items-center rounded-xl border px-2.5 text-xs font-semibold transition-colors',
              sidebarCollapsed ? 'justify-center' : 'gap-2',
              syncAuthPaused
                ? 'border-red-200 bg-red-50 text-[#EF4444]'
                : networkState === 'online' && pendingQueueCount === 0
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-amber-200 bg-amber-50 text-amber-700'
            )}
          >
            {networkState === 'online' && !syncAuthPaused && pendingQueueCount === 0 ? (
              <Wifi className="h-4 w-4 shrink-0" />
            ) : (
              <WifiOff className="h-4 w-4 shrink-0" />
            )}
            {!sidebarCollapsed && (
              <span className="truncate tabular-nums">
                {syncAuthPaused
                  ? `Sesi Habis • ${pendingQueueCount}`
                  : networkState === 'online'
                  ? pendingQueueCount > 0
                    ? `Online • ${pendingQueueCount} Antrean`
                    : 'Online'
                  : networkState === 'degraded'
                  ? pendingQueueCount > 0
                    ? `Lambat • ${pendingQueueCount}`
                    : 'Lambat'
                  : pendingQueueCount > 0
                  ? `Offline • ${pendingQueueCount} Antrean`
                  : 'Offline'}
              </span>
            )}
          </button>

          {/* Printer Quick Toggle */}
          <button
            type="button"
            disabled={printerBusy}
            onClick={handleQuickPrinter}
            title={
              printerBusy
                ? 'Menyambungkan printer...'
                : printerConnected
                ? 'Printer VSC MP-58A Terhubung'
                : 'Sambungkan Printer Bluetooth'
            }
            className={cn(
              'flex min-h-[40px] w-full items-center rounded-xl border px-2.5 text-xs font-semibold transition-colors disabled:opacity-60',
              sidebarCollapsed ? 'justify-center' : 'gap-2',
              printerConnected
                ? 'border-blue-200 bg-[#EFF6FF] text-[#0A56C8]'
                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B] hover:text-[#0F172A]'
            )}
          >
            <Printer className={cn('h-4 w-4 shrink-0', printerBusy && 'animate-pulse')} />
            {!sidebarCollapsed && (
              <span className="truncate">
                {printerBusy
                  ? 'Menyambungkan...'
                  : printerConnected
                  ? 'Printer Aktif'
                  : 'Printer Off'}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleLogout}
            title="Keluar"
            className={cn(
              'flex min-h-[40px] w-full items-center rounded-xl text-xs font-semibold text-[#64748B] transition-colors hover:bg-red-50 hover:text-[#EF4444]',
              sidebarCollapsed ? 'justify-center' : 'gap-2 px-3'
            )}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>Keluar</span>}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Compact Top Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[#E2E8F0] bg-white px-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-[#475569] hover:bg-[#F1F5F9] md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#0A56C8] p-0.5 md:hidden">
              <img
                src="/spa/brand/glaeze-logo-mark.png"
                alt="Glaeze Burger"
                className="h-full w-full object-contain"
              />
            </div>
            <div className="min-w-0">
              {canSwitchBranch ? (
                <div className="flex items-center gap-1.5">
                  <Store className="h-4 w-4 shrink-0 text-[#0A56C8]" />
                  <select
                    value={activeBranchId === 'all' ? 'all' : String(activeBranchId ?? '')}
                    onChange={(e) => handleBranchChange(e.target.value)}
                    className="h-9 w-full min-w-0 max-w-[165px] rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-base font-semibold text-[#0F172A] focus:border-[#0A56C8] focus:outline-none sm:max-w-[230px] sm:text-xs"
                  >
                    {availableBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.code})
                      </option>
                    ))}
                    <option value="all">Semua Cabang</option>
                  </select>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-sm font-semibold text-[#0F172A]">
                  <Store className="h-4 w-4 shrink-0 text-[#0A56C8]" />
                  <span className="truncate">{activeBranch?.name ?? 'GLÆZE Burger'}</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Mobile Connection Dot */}
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold md:hidden tabular-nums',
                syncAuthPaused
                  ? 'border-red-200 bg-red-50 text-[#EF4444]'
                  : isOnline && networkState === 'online' && pendingQueueCount === 0
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200 bg-amber-50 text-amber-700'
              )}
            >
              {isOnline && !syncAuthPaused ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              {pendingQueueCount > 0
                ? `${pendingQueueCount}`
                : syncAuthPaused
                ? 'Login'
                : networkState === 'degraded'
                ? 'Slow'
                : isOnline
                ? 'On'
                : 'Off'}
            </span>
            <div className="hidden sm:flex items-center gap-1.5 rounded-lg bg-[#F1F5F9] px-2.5 py-1 text-xs font-semibold text-[#475569] tabular-nums">
              <Clock className="h-3.5 w-3.5 text-[#0A56C8]" />
              {nowDateTimeStr} WIB
            </div>
            <div className="hidden lg:flex items-center gap-2 rounded-lg border border-[#E2E8F0] px-2.5 py-1">
              <span className="text-xs font-semibold text-[#0F172A]">{user?.name}</span>
              <span className="rounded bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#0A56C8]">
                {user?.role === 'super_owner'
                  ? 'Super Owner'
                  : user?.role === 'owner'
                  ? 'Owner'
                  : user?.role === 'kitchen'
                  ? 'Dapur'
                  : 'Kasir'}
              </span>
            </div>
          </div>
        </header>

        {/* Active Route Viewport */}
        <main className="min-h-0 flex-1 overflow-hidden pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex min-h-16 items-center justify-around border-t border-[#E2E8F0] bg-white px-1 pb-[env(safe-area-inset-bottom)] md:hidden">
        {mobilePrimaryItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'flex min-h-[48px] flex-1 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-semibold transition-colors',
                  isActive ? 'text-[#0A56C8] bg-[#EFF6FF]' : 'text-[#64748B]'
                )
              }
            >
              <Icon className="h-5 w-5" strokeWidth={1.9} />
              <span className="max-w-full truncate">
                {item.label.replace('Layar ', '').replace('Riwayat ', '').replace('Laporan ', '').replace(' Kasir', '')}
              </span>
            </NavLink>
          );
        })}
      </nav>

      {/* Mobile Slide-Over Menu Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="flex h-full w-72 flex-col bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex h-16 items-center justify-between border-b border-[#E2E8F0] px-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#0A56C8] p-0.5">
                  <img
                    src="/spa/brand/glaeze-logo-mark.png"
                    alt="Glaeze Burger"
                    className="h-full w-full object-contain"
                  />
                </div>
                <p className="text-sm font-bold text-[#0F172A]">Glaeze Burger</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[#64748B] hover:bg-[#F1F5F9]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto p-3 space-y-4">
              {navGroups.map((groupName) => {
                const groupItems = visibleItems.filter((i) => i.group === groupName);
                if (!groupItems.length) return null;
                return (
                  <div key={groupName} className="space-y-1">
                    <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-[#94A3B8]">
                      {groupName}
                    </p>
                    {groupItems.map((item) => {
                      const Icon = item.icon;
                      return (
                        <NavLink
                          key={item.to}
                          to={item.to}
                          onClick={() => setMobileMenuOpen(false)}
                          className={({ isActive }) =>
                            cn(
                              'flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm font-medium',
                              isActive
                                ? 'bg-[#EFF6FF] text-[#0A56C8] font-semibold'
                                : 'text-[#64748B] hover:bg-[#F1F5F9]'
                            )
                          }
                        >
                          <Icon className="h-5 w-5" />
                          {item.label}
                        </NavLink>
                      );
                    })}
                  </div>
                );
              })}
            </nav>

            <div className="border-t border-[#E2E8F0] p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] space-y-2">
              <button
                type="button"
                disabled={printerBusy}
                onClick={handleQuickPrinter}
                className="flex min-h-[44px] w-full items-center gap-2 rounded-xl border border-[#E2E8F0] px-3 text-xs font-semibold text-[#334155] disabled:opacity-60"
              >
                <Printer className={cn('h-4 w-4', printerBusy && 'animate-pulse')} />
                {printerBusy
                  ? 'Menyambungkan printer...'
                  : printerConnected
                  ? 'Putuskan Printer'
                  : 'Sambungkan Printer VSC MP-58A'}
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 text-xs font-semibold text-[#EF4444] hover:bg-red-50"
              >
                <LogOut className="h-4 w-4" />
                Keluar
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={logoutConfirmOpen}
        onClose={() => setLogoutConfirmOpen(false)}
        onConfirm={performLogout}
        title="Masih Ada Transaksi Offline!"
        description={`Terdapat ${pendingQueueCount} transaksi offline di perangkat ini yang belum tersinkron ke server. Antrean tetap tersimpan di browser, tetapi pastikan Anda login kembali untuk mengirimkannya. Yakin ingin keluar?`}
        confirmLabel="Ya, Tetap Keluar"
      />
    </div>
  );
}
