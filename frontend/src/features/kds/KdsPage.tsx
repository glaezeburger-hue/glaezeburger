import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChefHat, Clock, RefreshCw, Volume2, VolumeX, AlertTriangle } from 'lucide-react';
import { authApi, kdsApi } from '@/api/endpoints';
import type { KdsOrder } from '@/types/api';
import { playKdsChime } from '@/lib/devicePrefs';
import { cn, formatTime, translateChannel } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState, PageLoader } from '@/components/ui/Misc';

function formatElapsedTimer(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function KdsPage() {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const isOnline = useUiStore((s) => s.isOnline);
  const toast = useUiStore((s) => s.toast);

  const [soundEnabled, setSoundEnabled] = useState(true);
  const soundInitRef = useRef(false);
  const [hiddenOrderIds, setHiddenOrderIds] = useState<Set<number>>(() => new Set());
  const [nowMs, setNowMs] = useState(() => Date.now());
  const prevOrderIdsRef = useRef<Set<number>>(new Set());

  const numericBranchId = typeof activeBranchId === 'number' ? activeBranchId : null;

  const settingsQuery = useQuery({
    queryKey: ['settings', numericBranchId],
    enabled: numericBranchId !== null && isOnline,
    staleTime: 30_000,
    queryFn: async () => (await authApi.getSettings()).data,
  });

  const WARNING_MINUTES = Number(settingsQuery.data?.kds_warning_minutes ?? 5);
  const OVERDUE_MINUTES = Number(settingsQuery.data?.kds_overdue_minutes ?? 10);
  const REFRESH_SECONDS = Math.max(3, Number(settingsQuery.data?.kds_refresh_seconds ?? 5));

  useEffect(() => {
    if (soundInitRef.current || settingsQuery.data?.kds_sound_enabled === undefined) return;
    setSoundEnabled(Boolean(settingsQuery.data.kds_sound_enabled));
    soundInitRef.current = true;
  }, [settingsQuery.data?.kds_sound_enabled]);

  // Local live stopwatch tick every 1 second (zero extra network requests)
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const ordersQuery = useQuery({
    queryKey: ['kds-orders', numericBranchId],
    enabled: numericBranchId !== null && isOnline,
    refetchInterval: isOnline ? REFRESH_SECONDS * 1000 : false,
    queryFn: async () => {
      const res = await kdsApi.orders();
      return res.data;
    },
  });

  const orders: KdsOrder[] = ordersQuery.data ?? [];
  const visibleOrders: KdsOrder[] = orders.filter((o) => !hiddenOrderIds.has(o.id));

  useEffect(() => {
    if (!ordersQuery.data) return;
    const nextIds = new Set(orders.map((o) => o.id));
    if (prevOrderIdsRef.current.size > 0) {
      const hasNew = orders.some((o) => !prevOrderIdsRef.current.has(o.id));
      if (hasNew && soundEnabled) {
        playKdsChime();
      }
    }
    prevOrderIdsRef.current = nextIds;
  }, [orders, ordersQuery.data, soundEnabled]);

  const handleComplete = async (order: KdsOrder) => {
    const kdsKey = ['kds-orders', numericBranchId] as const;

    // 1. Optimistic UI: hide card instantly (0ms) before network request finishes
    setHiddenOrderIds((prev) => {
      const next = new Set(prev);
      next.add(order.id);
      return next;
    });
    await queryClient.cancelQueries({ queryKey: kdsKey });
    queryClient.setQueryData<KdsOrder[]>(kdsKey, (current) =>
      current ? current.filter((o) => o.id !== order.id) : current
    );

    // 2. Complete order in the background
    try {
      await kdsApi.complete(order.id);
      toast({
        type: 'success',
        title: `Pesanan ${order.invoice_number} selesai`,
        message: 'Telah dikeluarkan dari layar dapur.',
      });
      await queryClient.invalidateQueries({ queryKey: kdsKey });
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
    } catch (err) {
      // Rollback: restore card visibly if request fails so no order is ever silently lost
      await queryClient.invalidateQueries({ queryKey: kdsKey });
      toast({
        type: 'error',
        title: 'Gagal menyelesaikan pesanan',
        message: err instanceof Error ? err.message : 'Kartu pesanan dikembalikan. Coba lagi.',
      });
    } finally {
      setHiddenOrderIds((prev) => {
        if (!prev.has(order.id)) return prev;
        const next = new Set(prev);
        next.delete(order.id);
        return next;
      });
    }
  };

  if (numericBranchId === null) {
    return (
      <div className="p-6">
        <EmptyState
          icon={<ChefHat className="h-6 w-6" />}
          title="Pilih cabang spesifik untuk Layar Dapur"
          description="Gunakan pemilih cabang di bilah atas agar antrean pesanan dapur tampil akurat."
        />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#F8FAFC]">
      {/* Header Bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] bg-white px-4 py-3 sm:px-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EFF6FF] text-[#0A56C8]">
            <ChefHat className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">Layar Dapur</h1>
            <p className="text-xs text-[#64748B] tabular-nums">
              {visibleOrders.length} pesanan aktif • Refresh otomatis tiap {REFRESH_SECONDS} detik
            </p>
          </div>
        </div>

        <div className="flex w-full items-center gap-2 sm:w-auto">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            className={cn(
              'flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors sm:flex-none',
              soundEnabled
                ? 'border-blue-200 bg-[#EFF6FF] text-[#0A56C8]'
                : 'border-[#E2E8F0] bg-white text-[#64748B]'
            )}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            {soundEnabled ? 'Suara Aktif' : 'Bisu'}
          </button>

          <Button
            variant="outline"
            className="flex-1 sm:flex-none"
            disabled={ordersQuery.isFetching}
            onClick={() => ordersQuery.refetch()}
          >
            <RefreshCw className={cn('h-4 w-4', ordersQuery.isFetching && 'animate-spin')} />
            Muat Ulang
          </Button>
        </div>
      </div>

      {/* Board Area */}
      <div className="flex-1 overflow-y-auto overscroll-contain p-4 scrollbar-thin sm:p-5">
        {ordersQuery.isLoading ? (
          <PageLoader label="Memuat antrean dapur..." />
        ) : visibleOrders.length === 0 ? (
          <EmptyState
            icon={<ChefHat className="h-7 w-7 text-[#10B981]" />}
            title="Semua pesanan selesai"
            description="Pesanan baru dari kasir akan otomatis muncul di layar ini."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {visibleOrders.map((order) => {
              const createdMs = new Date(order.created_at).getTime();
              const elapsedSec = Math.max(0, Math.floor((nowMs - createdMs) / 1000));
              const elapsedMin = Math.floor(elapsedSec / 60);
              const isWaitingPayment = order.payment_status === 'Pending';
              const isPriority = !isWaitingPayment && elapsedMin >= OVERDUE_MINUTES;
              const isWarning = !isWaitingPayment && !isPriority && elapsedMin >= WARNING_MINUTES;

              return (
                <div
                  key={order.id}
                  className={cn(
                    'flex flex-col rounded-2xl border-2 bg-white shadow-sm overflow-hidden',
                    isWaitingPayment
                      ? 'border-dashed border-amber-400'
                      : isPriority
                      ? 'border-[#EF4444]'
                      : isWarning
                      ? 'border-[#F59E0B]'
                      : 'border-[#0A56C8]'
                  )}
                >
                  {/* Card Top */}
                  <div
                    className={cn(
                      'flex items-center justify-between gap-2.5 border-b px-4 py-3',
                      isWaitingPayment
                        ? 'border-amber-200 bg-amber-50'
                        : isPriority
                        ? 'border-red-200 bg-red-50'
                        : isWarning
                        ? 'border-amber-200 bg-amber-50/70'
                        : 'border-blue-100 bg-[#EFF6FF]'
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-bold leading-tight text-[#0F172A] tabular-nums">
                        {order.invoice_number}
                      </p>
                      <p className="mt-1 truncate text-xs font-medium leading-tight text-[#475569]">
                        {order.customer_name || 'Pelanggan'} • {translateChannel(order.order_channel)}
                      </p>
                    </div>

                    <div
                      className={cn(
                        'flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-base font-extrabold leading-none tracking-tight tabular-nums',
                        elapsedSec >= 3600 && 'text-[15px]',
                        isWaitingPayment
                          ? 'bg-amber-100 text-amber-800'
                          : isPriority
                          ? 'bg-red-100 text-red-700 animate-pulse'
                          : isWarning
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-white text-[#0A56C8]'
                      )}
                    >
                      {isPriority ? (
                        <AlertTriangle className="h-4 w-4 shrink-0" />
                      ) : (
                        <Clock className="h-4 w-4 shrink-0" />
                      )}
                      {formatElapsedTimer(elapsedSec)}
                    </div>
                  </div>

                  {/* Status Pill + Time */}
                  <div className="flex items-center justify-between px-4 pt-3">
                    <Badge
                      variant={
                        isWaitingPayment || isWarning ? 'warning' : isPriority ? 'danger' : 'primary'
                      }
                    >
                      {isWaitingPayment
                        ? 'WAITING PAYMENT'
                        : isPriority
                        ? 'PRIORITY'
                        : isWarning
                        ? 'PERHATIAN'
                        : 'IN PROGRESS'}
                    </Badge>
                    <span className="text-[11px] text-[#64748B] tabular-nums">
                      {formatTime(order.created_at)} WIB
                    </span>
                  </div>

                  {/* Items List */}
                  <div className="flex-1 space-y-2.5 px-4 py-3">
                    {order.items.map((item) => (
                      <div key={item.id} className="rounded-xl bg-[#F8FAFC] px-3 py-2">
                        <div className="flex items-baseline gap-2">
                          <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-md bg-[#0F172A] px-1 text-xs font-bold text-white tabular-nums">
                            {item.quantity}x
                          </span>
                          <p className="text-sm font-semibold leading-snug text-[#0F172A]">
                            {item.name}
                          </p>
                        </div>

                        {item.variations.length > 0 && (
                          <p className="mt-1 pl-8 text-xs font-medium text-[#475569]">
                            {item.variations.map((v) => v.name).join(', ')}
                          </p>
                        )}
                        {item.addons.length > 0 && (
                          <p className="mt-0.5 pl-8 text-xs font-medium text-[#0A56C8]">
                            + {item.addons.map((a) => `${a.quantity > 1 ? `${a.quantity}x ` : ''}${a.name}`).join(', ')}
                          </p>
                        )}
                        {item.notes && (
                          <p className="mt-1 pl-8 text-xs font-semibold italic text-amber-700">
                            Catatan: {item.notes}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Action Button (Always icon + text per Design System, 2x height for easy kitchen tap) */}
                  <div className="border-t border-[#E2E8F0] p-3">
                    <Button
                      variant={isWaitingPayment ? 'secondary' : isPriority ? 'danger' : 'primary'}
                      className="min-h-[88px] w-full rounded-2xl text-base font-bold"
                      disabled={isWaitingPayment}
                      onClick={() => void handleComplete(order)}
                    >
                      <Check className="h-6 w-6" strokeWidth={2.5} />
                      {isWaitingPayment ? 'Menunggu Pembayaran' : 'Selesai'}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
