import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Printer, RefreshCw, ShieldCheck, Trash2, WifiOff } from 'lucide-react';
import { authApi, financeApi } from '@/api/endpoints';
import { db } from '@/db/schema';
import { syncOfflineQueue } from '@/db/sync';
import { printerService } from '@/services/printer/bluetoothPrinter';
import { formatDateTime, formatRupiah } from '@/lib/format';
import { isOwnerRole, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { PageLoader, Pagination } from '@/components/ui/Misc';

export function SettingsPage() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const canOwner = isOwnerRole(user);

  const printerConnected = useUiStore((s) => s.printerConnected);
  const printerName = useUiStore((s) => s.printerName);
  const isOnline = useUiStore((s) => s.isOnline);
  const toast = useUiStore((s) => s.toast);

  const [tab, setTab] = useState<'general' | 'offline' | 'audit'>('general');
  const [syncing, setSyncing] = useState(false);
  const [discardKey, setDiscardKey] = useState<string | null>(null);
  const [auditPage, setAuditPage] = useState(1);

  const [brandName, setBrandName] = useState('GLÆZE Burger');
  const [pb1Rate, setPb1Rate] = useState('10');
  const [hppMethod, setHppMethod] = useState<'weighted_average' | 'latest'>('weighted_average');
  const [kdsOverdue, setKdsOverdue] = useState('10');
  const [qrisExpiry, setQrisExpiry] = useState('15');
  const [saving, setSaving] = useState(false);
  const [printerBusy, setPrinterBusy] = useState(false);

  const offlineOrders =
    useLiveQuery(() => db.offlineOrders.orderBy('createdAt').reverse().toArray(), []) ?? [];

  const settingsQuery = useQuery({
    queryKey: ['settings'],
    enabled: isOnline,
    queryFn: async () => (await authApi.getSettings()).data,
  });

  useEffect(() => {
    if (!settingsQuery.data) return;
    setBrandName(settingsQuery.data.brand_name || 'GLÆZE Burger');
    setPb1Rate(String(settingsQuery.data.pb1_tax_rate ?? 10));
    setHppMethod(settingsQuery.data.hpp_costing_method ?? 'weighted_average');
    setKdsOverdue(String(settingsQuery.data.kds_overdue_minutes ?? 10));
    setQrisExpiry(String(settingsQuery.data.qris_expiry_minutes ?? 15));
  }, [settingsQuery.data]);

  const auditQuery = useQuery({
    queryKey: ['audit-logs', auditPage],
    enabled: tab === 'audit' && canOwner && isOnline,
    queryFn: () => financeApi.auditLogs({ page: auditPage, per_page: 20 }),
  });

  const handleSaveSettings = async () => {
    setSaving(true);
    try {
      await authApi.updateSettings({
        brand_name: brandName,
        pb1_tax_rate: Number(pb1Rate || 0),
        hpp_costing_method: hppMethod,
        kds_overdue_minutes: Number(kdsOverdue || 10),
        qris_expiry_minutes: Number(qrisExpiry || 15),
      });
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      queryClient.invalidateQueries({ queryKey: ['pos-bootstrap'] });
      toast({ type: 'success', title: 'Pengaturan disimpan' });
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

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await syncOfflineQueue();
      toast({
        type: res.failed > 0 ? 'warning' : 'success',
        title: 'Sinkronisasi selesai',
        message: `${res.synced} berhasil, ${res.failed} perlu ditinjau.`,
      });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
    } finally {
      setSyncing(false);
    }
  };

  const handleDiscardOffline = async () => {
    if (!discardKey) return;
    await db.offlineOrders.delete(discardKey);
    setDiscardKey(null);
    toast({ type: 'info', title: 'Antrean dihapus dari perangkat' });
  };

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-4xl space-y-5">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">Pengaturan</h1>
          <p className="text-xs text-[#64748B]">
            Printer Bluetooth VSC MP-58A, antrean transaksi offline, dan konfigurasi outlet.
          </p>
        </div>

        <div className="flex gap-1.5 rounded-xl border border-[#E2E8F0] bg-white p-1">
          {[
            { id: 'general', label: 'Umum & Printer', show: true },
            { id: 'offline', label: `Antrean Offline (${offlineOrders.filter((o) => o.status !== 'synced').length})`, show: true },
            { id: 'audit', label: 'Audit Log', show: canOwner },
          ]
            .filter((t) => t.show)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as 'general' | 'offline' | 'audit')}
                className={`min-h-[38px] rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                  tab === t.id ? 'bg-[#0A56C8] text-white' : 'text-[#64748B] hover:bg-[#F1F5F9]'
                }`}
              >
                {t.label}
              </button>
            ))}
        </div>

        {tab === 'general' && (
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
                <div className="flex items-center gap-2">
                  {printerConnected ? (
                    <Button
                      variant="outline"
                      onClick={() => {
                        printerService.disconnect();
                        toast({ type: 'info', title: 'Printer diputuskan' });
                      }}
                    >
                      Putuskan
                    </Button>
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

            {/* Outlet Settings (Owner+) */}
            {canOwner && (
              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                <h2 className="mb-4 text-sm font-bold text-[#0F172A]">Konfigurasi Bisnis &amp; Pajak</h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Input
                    label="Nama Brand"
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                  />
                  <Input
                    type="number"
                    min={0}
                    max={50}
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
                      onChange={(e) =>
                        setHppMethod(e.target.value as 'weighted_average' | 'latest')
                      }
                      className="min-h-[44px] w-full rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3 text-sm"
                    >
                      <option value="weighted_average">Rata-Rata Tertimbang (Weighted Average)</option>
                      <option value="latest">Harga Beli Terakhir (Latest Cost)</option>
                    </select>
                  </div>
                  <Input
                    type="number"
                    min={1}
                    max={120}
                    label="Batas Prioritas KDS (menit)"
                    value={kdsOverdue}
                    onChange={(e) => setKdsOverdue(e.target.value)}
                  />
                  <Input
                    type="number"
                    min={1}
                    max={120}
                    label="Masa Berlaku QRIS (menit)"
                    value={qrisExpiry}
                    onChange={(e) => setQrisExpiry(e.target.value)}
                  />
                </div>
                <div className="mt-4 flex justify-end">
                  <Button loading={saving} onClick={handleSaveSettings}>
                    Simpan Pengaturan
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'offline' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs text-[#64748B]">
                Transaksi yang dibuat saat offline tersimpan aman di IndexedDB perangkat ini.
              </p>
              <Button variant="primary" size="sm" loading={syncing} disabled={!isOnline} onClick={handleSyncNow}>
                <RefreshCw className="h-3.5 w-3.5" />
                Sinkron Sekarang
              </Button>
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
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-[#0F172A] tabular-nums">
                          {order.serverInvoice || order.customerName}
                        </span>
                        <Badge
                          variant={
                            order.status === 'synced'
                              ? 'success'
                              : order.status === 'pending' || order.status === 'syncing'
                              ? 'warning'
                              : 'danger'
                          }
                        >
                          {order.status}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
                        {order.summaryItems} item • {formatRupiah(order.summaryTotal)} •{' '}
                        {formatDateTime(order.clientCreatedAt)}
                      </p>
                      {order.errorMessage && (
                        <p className="mt-1 text-xs font-medium text-[#EF4444]">
                          {order.errorMessage}
                        </p>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-[#EF4444]"
                      onClick={() => setDiscardKey(order.idempotencyKey)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'audit' && canOwner && (
          auditQuery.isLoading ? (
            <PageLoader />
          ) : (
            <>
              <div className="overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-sm">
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
                    {(auditQuery.data?.data ?? []).map((log) => (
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
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination meta={auditQuery.data?.meta} onPageChange={setAuditPage} />
            </>
          )
        )}
      </div>

      <ConfirmModal
        open={Boolean(discardKey)}
        onClose={() => setDiscardKey(null)}
        onConfirm={handleDiscardOffline}
        title="Hapus Transaksi dari Antrean?"
        description="Pastikan transaksi ini belum perlu masuk ke laporan penjualan sebelum menghapusnya dari perangkat."
        confirmLabel="Ya, Hapus"
      />
    </div>
  );
}
