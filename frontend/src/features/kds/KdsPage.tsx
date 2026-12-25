import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChefHat, Clock, RefreshCw, Volume2, VolumeX, AlertTriangle } from 'lucide-react';
import { kdsApi } from '@/api/endpoints';
import type { KdsOrder } from '@/types/api';
import { cn, formatTime, translateChannel } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState, PageLoader } from '@/components/ui/Misc';

function playNewOrderChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(660, ctx.currentTime + 0.18);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // autoplay blocked
  }
}

export function KdsPage() {
  const queryClient = useQueryClient();
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const isOnline = useUiStore((s) => s.isOnline);
  const toast = useUiStore((s) => s.toast);

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [completingId, setCompletingId] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const prevOrderIdsRef = useRef<Set<number>>(new Set());

  const numericBranchId = typeof activeBranchId === 'number' ? activeBranchId : null;
  const OVERDUE_MINUTES = 10;

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);

  const ordersQuery = useQuery({
    queryKey: ['kds-orders', numericBranchId],
    enabled: numericBranchId !== null && isOnline,
    refetchInterval: isOnline ? 5000 : false,
    queryFn: async () => {
      const res = await kdsApi.orders();
      return res.data;
    },
  });

  const orders: KdsOrder[] = ordersQuery.data ?? [];

  useEffect(() => {
    if (!ordersQuery.data) return;
    const nextIds = new Set(orders.map((o) => o.id));
    if (prevOrderIdsRef.current.size > 0) {
      const hasNew = orders.some((o) => !prevOrderIdsRef.current.has(o.id));
      if (hasNew && soundEnabled) {
        playNewOrderChime();
      }
    }
    prevOrderIdsRef.current = nextIds;
  }, [orders, ordersQuery.data, soundEnabled]);

  const handleComplete = async (order: KdsOrder) => {
    setCompletingId(order.id);
    try {
      await kdsApi.complete(order.id);
      toast({
        type: 'success',
        title: `Pesanan ${order.invoice_number} selesai`,
        message: 'Telah dikeluarkan dari layar dapur.',
      });
      queryClient.invalidateQueries({ queryKey: ['kds-orders', numericBranchId] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal menyelesaikan pesanan',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setCompletingId(null);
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
              {orders.length} pesanan aktif • Refresh otomatis tiap 5 detik
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            className={cn(
              'flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors',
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
            onClick={() => ordersQuery.refetch()}
            loading={ordersQuery.isFetching}
          >
            <RefreshCw className="h-4 w-4" />
            Muat Ulang
          </Button>
        </div>
      </div>

      {/* Board Area */}
      <div className="flex-1 overflow-y-auto overscroll-contain p-4 scrollbar-thin sm:p-5">
        {ordersQuery.isLoading ? (
          <PageLoader label="Memuat antrean dapur..." />
        ) : orders.length === 0 ? (
          <EmptyState
            icon={<ChefHat className="h-7 w-7 text-[#10B981]" />}
            title="Semua pesanan selesai"
            description="Pesanan baru dari kasir akan otomatis muncul di layar ini."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {orders.map((order) => {
              const createdMs = new Date(order.created_at).getTime();
              const elapsedMin = Math.max(0, Math.floor((nowMs - createdMs) / 60000));
              const isWaitingPayment = order.payment_status === 'Pending';
              const isPriority = !isWaitingPayment && elapsedMin >= OVERDUE_MINUTES;

              return (
                <div
                  key={order.id}
                  className={cn(
                    'flex flex-col rounded-2xl border-2 bg-white shadow-sm overflow-hidden',
                    isWaitingPayment
                      ? 'border-dashed border-amber-400'
                      : isPriority
                      ? 'border-[#EF4444]'
                      : 'border-[#0A56C8]'
                  )}
                >
                  {/* Card Top */}
                  <div
                    className={cn(
                      'flex items-start justify-between gap-2 border-b px-4 py-3',
                      isWaitingPayment
                        ? 'border-amber-200 bg-amber-50'
                        : isPriority
                        ? 'border-red-200 bg-red-50'
                        : 'border-blue-100 bg-[#EFF6FF]'
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#0F172A] tabular-nums">
                        {order.invoice_number}
                      </p>
                      <p className="mt-0.5 truncate text-xs font-medium text-[#475569]">
                        {order.customer_name || 'Pelanggan'} • {translateChannel(order.order_channel)}
                      </p>
                    </div>

                    <div
                      className={cn(
                        'flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums',
                        isWaitingPayment
                          ? 'bg-amber-100 text-amber-800'
                          : isPriority
                          ? 'bg-red-100 text-red-700 animate-pulse'
                          : 'bg-white text-[#0A56C8]'
                      )}
                    >
                      {isPriority ? (
                        <AlertTriangle className="h-3 w-3" />
                      ) : (
                        <Clock className="h-3 w-3" />
                      )}
                      {elapsedMin} mnt
                    </div>
                  </div>

                  {/* Status Pill + Time */}
                  <div className="flex items-center justify-between px-4 pt-3">
                    <Badge
                      variant={
                        isWaitingPayment ? 'warning' : isPriority ? 'danger' : 'primary'
                      }
                    >
                      {isWaitingPayment
                        ? 'WAITING PAYMENT'
                        : isPriority
                        ? 'PRIORITY'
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

                  {/* Action Button (Always icon + text per Design System) */}
                  <div className="border-t border-[#E2E8F0] p-3">
                    <Button
                      variant={isWaitingPayment ? 'secondary' : isPriority ? 'danger' : 'primary'}
                      className="w-full"
                      disabled={isWaitingPayment}
                      loading={completingId === order.id}
                      onClick={() => handleComplete(order)}
                    >
                      <Check className="h-4 w-4" />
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
