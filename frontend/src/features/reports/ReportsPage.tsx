import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownRight,
  ArrowUpRight,
  Award,
  BarChart3,
  Clock,
  CreditCard,
  Download,
  FileSpreadsheet,
  Info,
  Minus,
  Package,
  Receipt,
  ShoppingBag,
  Store,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { financeApi } from '@/api/endpoints';
import { apiDownloadCsv } from '@/api/client';
import {
  cn,
  formatCompactRupiah,
  formatNumber,
  formatRupiah,
  translateChannel,
} from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Button } from '@/components/ui/Button';
import { PageLoader } from '@/components/ui/Misc';
import {
  formatPeriodLabel,
  PeriodFilterBar,
  type ReportPeriod,
} from './PeriodFilterBar';

type Tab = 'dashboard' | 'overview' | 'pl';
type ChartView = 'area' | 'bar' | 'orders';

const PIE_COLORS = ['#0A56C8', '#10B981', '#F59E0B', '#64748B', '#EF4444'];
const CHANNEL_COLORS: Record<string, string> = {
  takeaway: '#0A56C8',
  dine_in: '#0284C7',
  pos: '#334155',
  gofood: '#10B981',
  grabfood: '#059669',
  shopeefood: '#F59E0B',
};

const WASTAGE_LABELS: Record<string, string> = {
  expired: 'Kedaluwarsa',
  damaged: 'Rusak / Cacat',
  spillage: 'Tumpah / Terbuang',
  other: 'Lainnya',
};

function calcDeltaPct(current: number, previous: number | undefined | null): number | null {
  if (previous === undefined || previous === null) return null;
  if (previous === 0) return current === 0 ? 0 : 100;
  return ((current - previous) / Math.abs(previous)) * 100;
}

function DeltaBadge({
  current,
  previous,
  invertColor = false,
  className,
}: {
  current: number;
  previous: number | undefined | null;
  invertColor?: boolean;
  className?: string;
}) {
  const delta = calcDeltaPct(current, previous);
  if (delta === null) return null;

  const isZero = Math.abs(delta) < 0.05;
  const isUp = delta > 0;
  const isGood = invertColor ? !isUp : isUp;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums',
        isZero
          ? 'bg-[#F1F5F9] text-[#64748B]'
          : isGood
          ? 'bg-emerald-50 text-emerald-700'
          : 'bg-red-50 text-red-600',
        className
      )}
    >
      {isZero ? (
        <Minus className="h-3 w-3" />
      ) : isUp ? (
        <ArrowUpRight className="h-3 w-3" />
      ) : (
        <ArrowDownRight className="h-3 w-3" />
      )}
      {isZero ? '0%' : `${isUp ? '+' : ''}${delta.toFixed(1)}%`}
    </span>
  );
}

function ChartTooltipBox({
  active,
  payload,
  label,
  valueLabels,
  isCount = false,
}: {
  active?: boolean;
  payload?: Array<{ dataKey?: string; value?: number; color?: string }>;
  label?: string;
  valueLabels: Record<string, string>;
  isCount?: boolean;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 text-xs shadow-lg tabular-nums">
      <p className="mb-1.5 font-semibold text-[#0F172A]">{label}</p>
      <div className="space-y-1">
        {payload.map((entry, idx) => {
          const key = String(entry.dataKey ?? idx);
          const val = Number(entry.value ?? 0);
          return (
            <div key={key} className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-[#64748B]">
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: entry.color ?? '#0A56C8' }}
                />
                {valueLabels[key] ?? key}
              </span>
              <span className="font-bold text-[#0F172A]">
                {isCount || key === 'orders' ? `${formatNumber(val)} order` : formatRupiah(val)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function getDefaultCustomFrom(): string {
  const now = new Date();
  const base = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  base.setDate(base.getDate() - 6);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}`;
}

function getTodayIso(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
}

export function ReportsPage() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const toast = useUiStore((s) => s.toast);

  const [tab, setTab] = useState<Tab>('overview');
  const [period, setPeriod] = useState<ReportPeriod>('this_month');
  const [dateFrom, setDateFrom] = useState<string>(getDefaultCustomFrom);
  const [dateTo, setDateTo] = useState<string>(getTodayIso);
  const [chartView, setChartView] = useState<ChartView>('area');
  const [exporting, setExporting] = useState(false);

  const queryParams = useMemo(
    () =>
      period === 'custom'
        ? { period, date_from: dateFrom, date_to: dateTo }
        : { period },
    [period, dateFrom, dateTo]
  );

  const dashQuery = useQuery({
    queryKey: ['dashboard-summary', activeBranchId],
    enabled: tab === 'dashboard',
    queryFn: async () => (await financeApi.dashboardSummary()).data,
  });

  const overviewQuery = useQuery({
    queryKey: ['finance-overview', activeBranchId, period, period === 'custom' ? dateFrom : '', period === 'custom' ? dateTo : ''],
    enabled: tab === 'overview',
    queryFn: async () => (await financeApi.overview(queryParams)).data,
  });

  const plQuery = useQuery({
    queryKey: ['finance-pl', activeBranchId, period, period === 'custom' ? dateFrom : '', period === 'custom' ? dateTo : ''],
    enabled: tab === 'pl',
    queryFn: async () => (await financeApi.profitLoss(queryParams)).data,
  });

  const handleApplyCustom = (from: string, to: string) => {
    setDateFrom(from);
    setDateTo(to);
    setPeriod('custom');
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const sp = new URLSearchParams({ period });
      if (period === 'custom') {
        sp.set('date_from', dateFrom);
        sp.set('date_to', dateTo);
      }
      const suffix = period === 'custom' ? `${dateFrom}_${dateTo}` : period;
      await apiDownloadCsv(`/reports/export?${sp.toString()}`, `glaeze_laporan_${suffix}.csv`);
      toast({ type: 'success', title: 'CSV berhasil diunduh', message: `Periode: ${formatPeriodLabel(period)}` });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Gagal export CSV',
        message: err instanceof Error ? err.message : 'Coba lagi.',
      });
    } finally {
      setExporting(false);
    }
  };

  const activeRangeMeta =
    tab === 'overview' && overviewQuery.data
      ? {
          start: overviewQuery.data.start_date_local ?? overviewQuery.data.start_date,
          end: overviewQuery.data.end_date_local ?? overviewQuery.data.end_date,
          prevStart: overviewQuery.data.previous_period?.start_date ?? null,
          prevEnd: overviewQuery.data.previous_period?.end_date ?? null,
        }
      : tab === 'pl' && plQuery.data
      ? {
          start: plQuery.data.start_date,
          end: plQuery.data.end_date,
          prevStart: plQuery.data.previous_period?.start_date ?? null,
          prevEnd: plQuery.data.previous_period?.end_date ?? null,
        }
      : null;

  // Derived Overview trend data
  const overviewChartData = useMemo(() => {
    const ts = overviewQuery.data?.trend_series;
    if (ts && ts.labels.length > 0) {
      return ts.labels.map((label, idx) => ({
        label,
        sales: Number(ts.revenue[idx] ?? 0),
        opex: Number(ts.operating_expenses[idx] ?? 0),
        expense: Number(ts.expenses[idx] ?? 0),
        orders: Number(ts.orders[idx] ?? 0),
      }));
    }
    const ds = overviewQuery.data?.daily_series;
    if (ds && ds.days.length > 0) {
      return ds.days.map((label, idx) => ({
        label,
        sales: Number(ds.revenueData[idx] ?? 0),
        opex: Number(ds.expenseData[idx] ?? 0),
        expense: Number(ds.expenseData[idx] ?? 0),
        orders: 0,
      }));
    }
    return [];
  }, [overviewQuery.data]);

  const granularityLabel =
    overviewQuery.data?.trend_series?.granularity === 'hour'
      ? 'Per Jam'
      : overviewQuery.data?.trend_series?.granularity === 'month'
      ? 'Bulanan'
      : 'Harian';

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">
              Laporan Keuangan
            </h1>
            <p className="text-xs text-[#64748B]">
              Satu sumber kebenaran: Laba Bersih Ringkasan = Keuangan = Rekap Laba Bersih (PB1 dikecualikan dari pendapatan).
            </p>
          </div>
          <Button variant="outline" loading={exporting} onClick={handleExportCsv} className="self-start sm:self-auto">
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="no-scrollbar flex w-full gap-1 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-sm sm:w-fit">
            {[
              { id: 'dashboard', label: 'Ringkasan', icon: BarChart3 },
              { id: 'overview', label: 'Keuangan', icon: TrendingUp },
              { id: 'pl', label: 'Rekap Laba Bersih', icon: FileSpreadsheet },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id as Tab)}
                  className={cn(
                    'inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors',
                    tab === item.id
                      ? 'bg-[#0A56C8] text-white'
                      : 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Modern Period Filter Bar (shown on Keuangan & Rekap Laba Bersih) */}
        {tab !== 'dashboard' && (
          <PeriodFilterBar
            period={period}
            dateFrom={dateFrom}
            dateTo={dateTo}
            activeStartDate={activeRangeMeta?.start ?? null}
            activeEndDate={activeRangeMeta?.end ?? null}
            prevStartDate={activeRangeMeta?.prevStart ?? null}
            prevEndDate={activeRangeMeta?.prevEnd ?? null}
            onChangePeriod={setPeriod}
            onApplyCustomRange={handleApplyCustom}
          />
        )}

        {/* ==================== TAB: RINGKASAN ==================== */}
        {tab === 'dashboard' && (
          dashQuery.isLoading ? (
            <PageLoader label="Memuat ringkasan..." />
          ) : dashQuery.data ? (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    label: 'Penjualan Bersih Hari Ini',
                    value: formatRupiah(dashQuery.data.today.net_sales),
                    sub: `${dashQuery.data.today.order_count} transaksi • AOV ${formatRupiah(dashQuery.data.today.average_order_value)}`,
                    icon: ShoppingBag,
                    iconBg: 'bg-[#EFF6FF] text-[#0A56C8]',
                  },
                  {
                    label: 'Laba Bersih Hari Ini',
                    value: formatRupiah(dashQuery.data.today.net_profit),
                    sub: `Titipan PB1: ${formatRupiah(dashQuery.data.today.tax_collected)}`,
                    icon: Wallet,
                    iconBg: dashQuery.data.today.net_profit >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-600',
                  },
                  {
                    label: 'Penjualan Bersih Bulan Ini',
                    value: formatRupiah(dashQuery.data.this_month.net_sales),
                    sub: `${dashQuery.data.this_month.order_count} transaksi`,
                    icon: TrendingUp,
                    iconBg: 'bg-[#EFF6FF] text-[#0A56C8]',
                  },
                  {
                    label: 'Laba Bersih Bulan Ini',
                    value: formatRupiah(dashQuery.data.this_month.net_profit),
                    sub: `Stok menipis: ${dashQuery.data.low_stock_materials_count} bahan`,
                    icon: Package,
                    iconBg: dashQuery.data.this_month.net_profit >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-600',
                  },
                ].map((kpi) => {
                  const Icon = kpi.icon;
                  return (
                    <div
                      key={kpi.label}
                      className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[11px] font-semibold text-[#64748B]">{kpi.label}</p>
                        <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-xl', kpi.iconBg)}>
                          <Icon className="h-4 w-4" />
                        </div>
                      </div>
                      <p className="mt-2 text-xl font-bold tracking-tight text-[#0F172A] tabular-nums">
                        {kpi.value}
                      </p>
                      <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">{kpi.sub}</p>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm lg:col-span-2">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-[#0A56C8]" />
                      <h2 className="text-sm font-semibold text-[#0F172A]">
                        Penjualan vs Pengeluaran (7 Hari Terakhir)
                      </h2>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] font-medium text-[#64748B]">
                      <span className="flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#0A56C8]" />
                        Penjualan
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#F59E0B]" />
                        Pengeluaran
                      </span>
                    </div>
                  </div>
                  <div className="h-[260px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={(dashQuery.data.last_7_days?.days ?? []).map((label, idx) => ({
                          date: label,
                          sales: Number(dashQuery.data.last_7_days?.revenueData?.[idx] ?? 0),
                          expense: Number(dashQuery.data.last_7_days?.expenseData?.[idx] ?? 0),
                        }))}
                      >
                        <defs>
                          <linearGradient id="dashSalesGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#0A56C8" stopOpacity={0.2} />
                            <stop offset="95%" stopColor="#0A56C8" stopOpacity={0} />
                          </linearGradient>
                          <linearGradient id="dashExpGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.2} />
                            <stop offset="95%" stopColor="#F59E0B" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                        <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                        <YAxis
                          tick={{ fontSize: 11, fill: '#64748B' }}
                          tickFormatter={(v) => formatCompactRupiah(Number(v))}
                          axisLine={false}
                          tickLine={false}
                          width={52}
                        />
                        <Tooltip
                          content={
                            <ChartTooltipBox
                              valueLabels={{ sales: 'Penjualan Bersih', expense: 'Pengeluaran' }}
                            />
                          }
                        />
                        <Area type="monotone" dataKey="sales" stroke="#0A56C8" strokeWidth={2.5} fill="url(#dashSalesGrad)" />
                        <Area type="monotone" dataKey="expense" stroke="#F59E0B" strokeWidth={2} fill="url(#dashExpGrad)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Today Hourly Pattern */}
                <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                  <div className="mb-4 flex items-center gap-2">
                    <Clock className="h-4 w-4 text-[#0A56C8]" />
                    <h2 className="text-sm font-semibold text-[#0F172A]">Jam Ramai Hari Ini</h2>
                  </div>
                  <div className="h-[180px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={(dashQuery.data.hourly_pattern_today ?? [])
                          .map((count, hour) => ({ hour: `${String(hour).padStart(2, '0')}`, orders: count }))
                          .filter((_, h) => h >= 9 && h <= 23)}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                        <XAxis dataKey="hour" tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} width={28} />
                        <Tooltip content={<ChartTooltipBox valueLabels={{ orders: 'Transaksi' }} isCount />} />
                        <Bar dataKey="orders" fill="#0A56C8" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-[#F1F5F9] pt-3 text-xs tabular-nums">
                    <span className="text-[#64748B]">Antrean Dapur Aktif</span>
                    <span className="rounded-full bg-[#EFF6FF] px-2.5 py-0.5 font-bold text-[#0A56C8]">
                      {dashQuery.data.pending_orders_today} pesanan
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ) : null
        )}

        {/* ==================== TAB: KEUANGAN ==================== */}
        {tab === 'overview' && (
          overviewQuery.isLoading ? (
            <PageLoader label="Memuat laporan keuangan..." />
          ) : overviewQuery.data ? (() => {
            const ov = overviewQuery.data;
            const s = ov.summary;
            const prev = ov.previous_period?.summary ?? null;
            const grossMargin = s.net_sales > 0 ? (s.gross_profit / s.net_sales) * 100 : 0;
            const netMargin = s.net_sales > 0 ? (s.net_profit / s.net_sales) * 100 : 0;
            const restockTotal = ov.restock_expenses ?? 0;
            const totalCashOut = ov.total_cash_out ?? s.operating_expenses;

            const paymentItems =
              ov.payment_split_detailed && ov.payment_split_detailed.length > 0
                ? ov.payment_split_detailed
                : Object.entries(ov.payment_split ?? {}).map(([method, total]) => ({
                    method,
                    orders: 0,
                    net_sales: Number(total),
                    total_amount: Number(total),
                  }));
            const paymentGrandTotal = paymentItems.reduce((acc, p) => acc + p.total_amount, 0);

            const channelItems = ov.channel_split ?? [];
            const channelGrandTotal = channelItems.reduce((acc, c) => acc + c.net_sales, 0);

            const expenseItems = ov.expenses_by_category ?? [];
            const maxExpense = Math.max(1, ...expenseItems.map((e) => e.total));

            const topProducts = ov.top_products ?? [];

            return (
              <div className="space-y-5">
                {/* 4 Executive KPI Cards with Delta */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[11px] font-semibold text-[#64748B]">Penjualan Bersih</p>
                      <DeltaBadge current={s.net_sales} previous={prev?.net_sales} />
                    </div>
                    <p className="mt-2 text-2xl font-bold tracking-tight text-[#0F172A] tabular-nums">
                      {formatRupiah(s.net_sales)}
                    </p>
                    <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
                      {formatNumber(s.order_count)} transaksi • AOV {formatRupiah(s.average_order_value)}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[11px] font-semibold text-[#64748B]">Laba Kotor</p>
                      <DeltaBadge current={s.gross_profit} previous={prev?.gross_profit} />
                    </div>
                    <p className="mt-2 text-2xl font-bold tracking-tight text-[#0F172A] tabular-nums">
                      {formatRupiah(s.gross_profit)}
                    </p>
                    <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
                      Margin kotor <span className="font-semibold text-[#0F172A]">{grossMargin.toFixed(1)}%</span>
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[11px] font-semibold text-[#64748B]">Beban Operasional</p>
                      <DeltaBadge current={s.operating_expenses} previous={prev?.operating_expenses} invertColor />
                    </div>
                    <p className="mt-2 text-2xl font-bold tracking-tight text-[#0F172A] tabular-nums">
                      {formatRupiah(s.operating_expenses)}
                    </p>
                    <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
                      Restock stok: <span className="font-semibold text-[#0F172A]">{formatRupiah(restockTotal)}</span>
                    </p>
                  </div>

                  <div
                    className={cn(
                      'rounded-2xl border p-4 shadow-sm',
                      s.net_profit >= 0
                        ? 'border-[#0A56C8]/25 bg-[#EFF6FF]/60'
                        : 'border-red-200 bg-red-50/70'
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className={cn(
                          'text-[11px] font-semibold',
                          s.net_profit >= 0 ? 'text-[#0A56C8]' : 'text-red-700'
                        )}
                      >
                        Laba Bersih
                      </p>
                      <DeltaBadge current={s.net_profit} previous={prev?.net_profit} />
                    </div>
                    <p
                      className={cn(
                        'mt-2 text-2xl font-bold tracking-tight tabular-nums',
                        s.net_profit >= 0 ? 'text-[#0A56C8]' : 'text-red-600'
                      )}
                    >
                      {formatRupiah(s.net_profit)}
                    </p>
                    <p className="mt-1 text-[11px] text-[#475569] tabular-nums">
                      Margin bersih <span className="font-semibold">{netMargin.toFixed(1)}%</span>
                    </p>
                  </div>
                </div>

                {/* Compact Secondary Metric Strip */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[
                    { label: 'Diskon & Voucher', value: formatRupiah(s.discounts), tone: 'text-[#EF4444]' },
                    { label: 'Titipan PB1 (Non-Omzet)', value: formatRupiah(s.tax_collected), tone: 'text-[#334155]' },
                    { label: 'Komisi Platform Ojol', value: formatRupiah(s.platform_commission), tone: 'text-amber-700' },
                    { label: 'Total Kas Keluar (Ops+Restock)', value: formatRupiah(totalCashOut), tone: 'text-[#0F172A]' },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="flex flex-col gap-0.5 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-2"
                    >
                      <span className="text-[#64748B]">{item.label}</span>
                      <span className={cn('shrink-0 font-bold tabular-nums', item.tone)}>{item.value}</span>
                    </div>
                  ))}
                </div>

                {/* Main Interactive Trend Chart */}
                <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                  <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <TrendingUp className="h-4 w-4 text-[#0A56C8]" />
                        <h2 className="text-sm font-semibold text-[#0F172A]">
                          Tren Keuangan ({granularityLabel})
                        </h2>
                      </div>
                      {ov.trend_series?.granularity === 'hour' && ov.trend_series.daily_totals_note && (
                        <p className="mt-0.5 text-[11px] text-[#64748B] tabular-nums">
                          Total pengeluaran hari tersebut: Ops {formatRupiah(ov.trend_series.daily_totals_note.operating_expenses)} • Restock {formatRupiah(ov.trend_series.daily_totals_note.restock_expenses)}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 rounded-xl bg-[#F1F5F9] p-1">
                      {[
                        { id: 'area', label: 'Arus' },
                        { id: 'bar', label: 'Bandingkan' },
                        { id: 'orders', label: 'Order' },
                      ].map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setChartView(v.id as ChartView)}
                          className={cn(
                            'min-h-[30px] rounded-lg px-3 text-[11px] font-semibold transition-colors',
                            chartView === v.id
                              ? 'bg-white text-[#0F172A] shadow-sm'
                              : 'text-[#64748B] hover:text-[#0F172A]'
                          )}
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {overviewChartData.length === 0 ? (
                    <div className="flex h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-[#E2E8F0] bg-[#F8FAFC] text-center">
                      <BarChart3 className="mb-2 h-6 w-6 text-[#94A3B8]" />
                      <p className="text-xs font-medium text-[#64748B]">
                        Belum ada data grafik untuk periode ini.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="h-[280px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          {chartView === 'area' ? (
                            <AreaChart data={overviewChartData}>
                              <defs>
                                <linearGradient id="ovSalesGrad" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor="#0A56C8" stopOpacity={0.2} />
                                  <stop offset="95%" stopColor="#0A56C8" stopOpacity={0} />
                                </linearGradient>
                                <linearGradient id="ovExpGrad" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.18} />
                                  <stop offset="95%" stopColor="#F59E0B" stopOpacity={0} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} minTickGap={16} />
                              <YAxis
                                tick={{ fontSize: 11, fill: '#64748B' }}
                                tickFormatter={(v) => formatCompactRupiah(Number(v))}
                                axisLine={false}
                                tickLine={false}
                                width={54}
                              />
                              <Tooltip
                                content={
                                  <ChartTooltipBox
                                    valueLabels={{
                                      sales: 'Penjualan Bersih',
                                      expense: 'Kas Keluar (Ops+Restock)',
                                    }}
                                  />
                                }
                              />
                              <Area type="monotone" dataKey="sales" stroke="#0A56C8" strokeWidth={2.5} fill="url(#ovSalesGrad)" />
                              {ov.trend_series?.granularity !== 'hour' && (
                                <Area type="monotone" dataKey="expense" stroke="#F59E0B" strokeWidth={2} fill="url(#ovExpGrad)" />
                              )}
                            </AreaChart>
                          ) : chartView === 'bar' ? (
                            <BarChart data={overviewChartData}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} minTickGap={16} />
                              <YAxis
                                tick={{ fontSize: 11, fill: '#64748B' }}
                                tickFormatter={(v) => formatCompactRupiah(Number(v))}
                                axisLine={false}
                                tickLine={false}
                                width={54}
                              />
                              <Tooltip
                                content={
                                  <ChartTooltipBox
                                    valueLabels={{
                                      sales: 'Penjualan Bersih',
                                      opex: 'Beban Operasional',
                                    }}
                                  />
                                }
                              />
                              <Bar dataKey="sales" fill="#0A56C8" radius={[5, 5, 0, 0]} />
                              {ov.trend_series?.granularity !== 'hour' && (
                                <Bar dataKey="opex" fill="#F59E0B" radius={[5, 5, 0, 0]} />
                              )}
                            </BarChart>
                          ) : (
                            <BarChart data={overviewChartData}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} minTickGap={16} />
                              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} width={38} />
                              <Tooltip content={<ChartTooltipBox valueLabels={{ orders: 'Jumlah Order' }} isCount />} />
                              <Bar dataKey="orders" fill="#10B981" radius={[5, 5, 0, 0]} />
                            </BarChart>
                          )}
                        </ResponsiveContainer>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-center gap-4 text-[11px] font-medium text-[#64748B]">
                        {chartView === 'orders' ? (
                          <span className="flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-full bg-[#10B981]" />
                            Jumlah Order Selesai
                          </span>
                        ) : (
                          <>
                            <span className="flex items-center gap-1.5">
                              <span className="h-2.5 w-2.5 rounded-full bg-[#0A56C8]" />
                              Penjualan Bersih
                            </span>
                            {ov.trend_series?.granularity !== 'hour' && (
                              <span className="flex items-center gap-1.5">
                                <span className="h-2.5 w-2.5 rounded-full bg-[#F59E0B]" />
                                {chartView === 'area' ? 'Total Kas Keluar (Ops + Restock)' : 'Beban Operasional'}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* Payment Method + Order Channel */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* Payment Method Donut */}
                  <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                    <div className="mb-4 flex items-center gap-2">
                      <CreditCard className="h-4 w-4 text-[#0A56C8]" />
                      <h2 className="text-sm font-semibold text-[#0F172A]">Metode Pembayaran</h2>
                    </div>
                    {paymentItems.length === 0 ? (
                      <p className="py-10 text-center text-xs text-[#64748B]">Belum ada transaksi di periode ini.</p>
                    ) : (
                      <div className="flex flex-col items-center gap-4 sm:flex-row">
                        <div className="h-[180px] w-[180px] shrink-0">
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie
                                data={paymentItems}
                                dataKey="total_amount"
                                nameKey="method"
                                cx="50%"
                                cy="50%"
                                innerRadius={52}
                                outerRadius={80}
                                paddingAngle={3}
                              >
                                {paymentItems.map((entry, idx) => (
                                  <Cell key={entry.method} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                                ))}
                              </Pie>
                              <Tooltip
                                formatter={(val: number, name: string) => [formatRupiah(val), name]}
                              />
                            </PieChart>
                          </ResponsiveContainer>
                        </div>
                        <div className="w-full flex-1 space-y-2.5 text-xs tabular-nums">
                          {paymentItems.map((p, idx) => {
                            const share = paymentGrandTotal > 0 ? (p.total_amount / paymentGrandTotal) * 100 : 0;
                            return (
                              <div key={p.method} className="space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="flex items-center gap-2 font-semibold text-[#0F172A]">
                                    <span
                                      className="h-2.5 w-2.5 rounded-full"
                                      style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                                    />
                                    {p.method}
                                    {p.orders > 0 && (
                                      <span className="font-normal text-[#64748B]">
                                        ({formatNumber(p.orders)} order)
                                      </span>
                                    )}
                                  </span>
                                  <span className="font-bold text-[#0F172A]">
                                    {formatRupiah(p.total_amount)}
                                  </span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                                  <div
                                    className="h-full rounded-full"
                                    style={{
                                      width: `${share}%`,
                                      backgroundColor: PIE_COLORS[idx % PIE_COLORS.length],
                                    }}
                                  />
                                </div>
                                <p className="text-right text-[10px] font-medium text-[#64748B]">
                                  {share.toFixed(1)}% dari total pembayaran
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Channel Breakdown */}
                  <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                    <div className="mb-4 flex items-center gap-2">
                      <Store className="h-4 w-4 text-[#0A56C8]" />
                      <h2 className="text-sm font-semibold text-[#0F172A]">Channel Penjualan</h2>
                    </div>
                    {channelItems.length === 0 ? (
                      <p className="py-10 text-center text-xs text-[#64748B]">Belum ada data channel di periode ini.</p>
                    ) : (
                      <div className="space-y-3 text-xs tabular-nums">
                        {channelItems.map((ch) => {
                          const share = channelGrandTotal > 0 ? (ch.net_sales / channelGrandTotal) * 100 : 0;
                          const color = CHANNEL_COLORS[ch.channel] ?? '#0A56C8';
                          return (
                            <div key={ch.channel} className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-[#0F172A]">
                                    {translateChannel(ch.channel)}
                                  </span>
                                  <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10px] font-semibold text-[#64748B]">
                                    {formatNumber(ch.orders)} order
                                  </span>
                                </div>
                                <div className="text-right">
                                  <span className="font-bold text-[#0F172A]">{formatRupiah(ch.net_sales)}</span>
                                  <span className="ml-1.5 text-[10px] font-medium text-[#64748B]">
                                    {share.toFixed(1)}%
                                  </span>
                                </div>
                              </div>
                              <div className="h-2 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                                <div
                                  className="h-full rounded-full transition-all"
                                  style={{ width: `${share}%`, backgroundColor: color }}
                                />
                              </div>
                              {ch.commission > 0 && (
                                <p className="text-[10px] font-medium text-amber-700">
                                  Komisi platform: {formatRupiah(ch.commission)}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Expenses by Category + Top Products */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* Operating Expenses by Category */}
                  <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                    <div className="mb-4 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Receipt className="h-4 w-4 text-[#0A56C8]" />
                        <h2 className="text-sm font-semibold text-[#0F172A]">
                          Beban Operasional per Kategori
                        </h2>
                      </div>
                      <span className="text-xs font-bold text-[#0F172A] tabular-nums">
                        {formatRupiah(s.operating_expenses)}
                      </span>
                    </div>
                    {expenseItems.length === 0 ? (
                      <p className="py-8 text-center text-xs text-[#64748B]">
                        Tidak ada pengeluaran operasional di periode ini.
                      </p>
                    ) : (
                      <div className="space-y-3 text-xs tabular-nums">
                        {expenseItems.map((e) => {
                          const share = s.operating_expenses > 0 ? (e.total / s.operating_expenses) * 100 : 0;
                          const barWidth = (e.total / maxExpense) * 100;
                          return (
                            <div key={e.category_id} className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate font-medium text-[#334155]">
                                  {e.category_name}
                                </span>
                                <span className="shrink-0 font-bold text-[#0F172A]">
                                  {formatRupiah(e.total)}{' '}
                                  <span className="text-[10px] font-medium text-[#64748B]">
                                    ({share.toFixed(1)}%)
                                  </span>
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                                <div
                                  className="h-full rounded-full bg-[#F59E0B]"
                                  style={{ width: `${barWidth}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Top Products */}
                  <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                    <div className="mb-4 flex items-center gap-2">
                      <Award className="h-4 w-4 text-[#0A56C8]" />
                      <h2 className="text-sm font-semibold text-[#0F172A]">Menu Terlaris</h2>
                    </div>
                    {topProducts.length === 0 ? (
                      <p className="py-8 text-center text-xs text-[#64748B]">
                        Belum ada data penjualan menu di periode ini.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs tabular-nums">
                          <thead>
                            <tr className="border-b border-[#E2E8F0] text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                              <th className="pb-2 pr-2">Menu</th>
                              <th className="pb-2 px-2 text-right">Qty</th>
                              <th className="pb-2 px-2 text-right">Omzet</th>
                              <th className="pb-2 pl-2 text-right">Margin</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#F1F5F9]">
                            {topProducts.map((item, idx) => (
                              <tr key={item.product_id}>
                                <td className="py-2.5 pr-2">
                                  <div className="flex items-center gap-2">
                                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#F1F5F9] text-[10px] font-bold text-[#475569]">
                                      {idx + 1}
                                    </span>
                                    <span className="truncate font-semibold text-[#0F172A]">
                                      {item.product_name}
                                    </span>
                                  </div>
                                </td>
                                <td className="py-2.5 px-2 text-right text-[#475569]">
                                  {formatNumber(item.quantity)}
                                </td>
                                <td className="py-2.5 px-2 text-right font-bold text-[#0F172A]">
                                  {formatRupiah(item.revenue)}
                                </td>
                                <td className="py-2.5 pl-2 text-right">
                                  <span
                                    className={cn(
                                      'inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold',
                                      item.margin_pct >= 50
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : item.margin_pct >= 30
                                        ? 'bg-amber-50 text-amber-700'
                                        : 'bg-red-50 text-red-600'
                                    )}
                                  >
                                    {item.margin_pct.toFixed(1)}%
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })() : null
        )}

        {/* ==================== TAB: REKAP LABA BERSIH ==================== */}
        {tab === 'pl' && (
          plQuery.isLoading ? (
            <PageLoader label="Memuat rekap laba bersih..." />
          ) : plQuery.data ? (() => {
            const pl = plQuery.data;
            const prev = pl.previous_period ?? null;
            const netSales = pl.net_sales;
            const pctOfSales = (val: number) =>
              netSales > 0 ? `${((val / netSales) * 100).toFixed(1)}%` : '0.0%';

            const grossMargin = pl.gross_margin_pct ?? (netSales > 0 ? (pl.gross_profit / netSales) * 100 : 0);
            const netMargin = pl.net_margin_pct ?? (netSales > 0 ? (pl.net_profit / netSales) * 100 : 0);
            const cogsPct = pl.cogs_pct ?? (netSales > 0 ? (pl.cogs / netSales) * 100 : 0);
            const opexPct = pl.opex_pct ?? (netSales > 0 ? (pl.total_operating_expenses / netSales) * 100 : 0);
            const wastePct = netSales > 0 ? (pl.wastage_loss / netSales) * 100 : 0;

            const compositionTotal = Math.max(
              1,
              pl.cogs + pl.wastage_loss + pl.total_operating_expenses + Math.max(0, pl.net_profit)
            );

            return (
              <div className="space-y-5">
                {/* Ratio Summary Cards */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[11px] font-semibold text-[#64748B]">Penjualan Bersih</p>
                      <DeltaBadge current={pl.net_sales} previous={prev?.net_sales} />
                    </div>
                    <p className="mt-1.5 text-xl font-bold text-[#0F172A] tabular-nums">
                      {formatRupiah(pl.net_sales)}
                    </p>
                    <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
                      {formatNumber(pl.order_count ?? 0)} order selesai
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[11px] font-semibold text-[#64748B]">Margin Kotor</p>
                      <DeltaBadge current={pl.gross_profit} previous={prev?.gross_profit} />
                    </div>
                    <p className="mt-1.5 text-xl font-bold text-[#0F172A] tabular-nums">
                      {grossMargin.toFixed(1)}%
                    </p>
                    <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
                      {formatRupiah(pl.gross_profit)}
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[11px] font-semibold text-[#64748B]">Rasio HPP (COGS)</p>
                      <DeltaBadge current={pl.cogs} previous={prev?.cogs} invertColor />
                    </div>
                    <p className="mt-1.5 text-xl font-bold text-[#0F172A] tabular-nums">
                      {cogsPct.toFixed(1)}%
                    </p>
                    <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">
                      {formatRupiah(pl.cogs)}
                    </p>
                  </div>

                  <div
                    className={cn(
                      'rounded-2xl border p-4 shadow-sm',
                      pl.net_profit >= 0
                        ? 'border-[#0A56C8]/25 bg-[#EFF6FF]/60'
                        : 'border-red-200 bg-red-50/70'
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className={cn(
                          'text-[11px] font-semibold',
                          pl.net_profit >= 0 ? 'text-[#0A56C8]' : 'text-red-700'
                        )}
                      >
                        Margin Bersih
                      </p>
                      <DeltaBadge current={pl.net_profit} previous={prev?.net_profit} />
                    </div>
                    <p
                      className={cn(
                        'mt-1.5 text-xl font-bold tabular-nums',
                        pl.net_profit >= 0 ? 'text-[#0A56C8]' : 'text-red-600'
                      )}
                    >
                      {netMargin.toFixed(1)}%
                    </p>
                    <p className="mt-1 text-[11px] text-[#475569] tabular-nums">
                      {formatRupiah(pl.net_profit)}
                    </p>
                  </div>
                </div>

                {/* Visual P&L Allocation Bar */}
                {netSales > 0 && (
                  <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold text-[#0F172A]">
                        Komposisi Pendapatan Bersih
                      </h2>
                      <span className="text-xs font-medium text-[#64748B] tabular-nums">
                        Total: {formatRupiah(pl.net_sales)}
                      </span>
                    </div>
                    <div className="flex h-4 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                      <div
                        className="h-full bg-[#EF4444]"
                        style={{ width: `${(pl.cogs / compositionTotal) * 100}%` }}
                        title={`HPP: ${formatRupiah(pl.cogs)}`}
                      />
                      <div
                        className="h-full bg-rose-400"
                        style={{ width: `${(pl.wastage_loss / compositionTotal) * 100}%` }}
                        title={`Wastage: ${formatRupiah(pl.wastage_loss)}`}
                      />
                      <div
                        className="h-full bg-[#F59E0B]"
                        style={{ width: `${(pl.total_operating_expenses / compositionTotal) * 100}%` }}
                        title={`Beban Operasional: ${formatRupiah(pl.total_operating_expenses)}`}
                      />
                      {pl.net_profit > 0 && (
                        <div
                          className="h-full bg-[#10B981]"
                          style={{ width: `${(pl.net_profit / compositionTotal) * 100}%` }}
                          title={`Laba Bersih: ${formatRupiah(pl.net_profit)}`}
                        />
                      )}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] font-medium text-[#475569] tabular-nums">
                      <span className="flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#EF4444]" />
                        HPP ({cogsPct.toFixed(1)}%)
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                        Wastage ({wastePct.toFixed(1)}%)
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#F59E0B]" />
                        Beban Ops ({opexPct.toFixed(1)}%)
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="h-2.5 w-2.5 rounded-full bg-[#10B981]" />
                        Laba Bersih ({Math.max(0, netMargin).toFixed(1)}%)
                      </span>
                    </div>
                  </div>
                )}

                {/* Structured Accounting Statement Table */}
                <div className="rounded-2xl border border-[#E2E8F0] bg-white shadow-sm overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-5 py-4">
                    <div className="flex items-center gap-2">
                      <FileSpreadsheet className="h-4 w-4 text-[#0A56C8]" />
                      <h2 className="text-base font-bold text-[#0F172A]">Rekap Laba Bersih</h2>
                    </div>
                    <span className="rounded-lg bg-[#F1F5F9] px-2.5 py-1 text-[11px] font-semibold text-[#475569] tabular-nums">
                      {pl.start_date} s/d {pl.end_date}
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-sm tabular-nums">
                      <thead>
                        <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                          <th className="py-2.5 pl-5 pr-3 text-left">Komponen</th>
                          <th className="py-2.5 px-3 text-right">Nominal</th>
                          <th className="hidden py-2.5 px-3 text-right sm:table-cell">% Penjualan</th>
                          <th className="py-2.5 pl-3 pr-5 text-right">vs Sebelumnya</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F5F9]">
                        {/* Pendapatan */}
                        <tr>
                          <td className="py-3 pl-5 pr-3 font-medium text-[#334155]">Penjualan Kotor</td>
                          <td className="py-3 px-3 text-right font-semibold text-[#0F172A]">
                            {formatRupiah(pl.gross_sales)}
                          </td>
                          <td className="hidden py-3 px-3 text-right text-xs text-[#64748B] sm:table-cell">
                            {pctOfSales(pl.gross_sales)}
                          </td>
                          <td className="py-3 pl-3 pr-5 text-right">
                            <DeltaBadge current={pl.gross_sales} previous={prev?.gross_sales} />
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2.5 pl-6 pr-3 text-xs text-[#EF4444] sm:pl-9">
                            Dikurangi: Diskon &amp; Voucher
                          </td>
                          <td className="py-2.5 px-3 text-right text-xs font-semibold text-[#EF4444]">
                            -{formatRupiah(pl.discounts)}
                          </td>
                          <td className="hidden py-2.5 px-3 text-right text-xs text-[#64748B] sm:table-cell">
                            {pctOfSales(pl.discounts)}
                          </td>
                          <td className="py-2.5 pl-3 pr-5 text-right">
                            <DeltaBadge current={pl.discounts} previous={prev?.discounts} invertColor />
                          </td>
                        </tr>
                        <tr className="bg-[#F8FAFC] font-bold text-[#0F172A]">
                          <td className="py-3 pl-5 pr-3">Penjualan Bersih</td>
                          <td className="py-3 px-3 text-right">{formatRupiah(pl.net_sales)}</td>
                          <td className="hidden py-3 px-3 text-right text-xs text-[#475569] sm:table-cell">
                            100.0%
                          </td>
                          <td className="py-3 pl-3 pr-5 text-right">
                            <DeltaBadge current={pl.net_sales} previous={prev?.net_sales} />
                          </td>
                        </tr>

                        {/* Harga Pokok Penjualan */}
                        <tr>
                          <td className="py-2.5 pl-6 pr-3 text-xs text-[#EF4444] sm:pl-9">
                            Dikurangi: HPP / COGS (snapshot bahan baku)
                          </td>
                          <td className="py-2.5 px-3 text-right text-xs font-semibold text-[#EF4444]">
                            -{formatRupiah(pl.cogs)}
                          </td>
                          <td className="hidden py-2.5 px-3 text-right text-xs text-[#64748B] sm:table-cell">
                            {pctOfSales(pl.cogs)}
                          </td>
                          <td className="py-2.5 pl-3 pr-5 text-right">
                            <DeltaBadge current={pl.cogs} previous={prev?.cogs} invertColor />
                          </td>
                        </tr>
                        <tr>
                          <td className="py-2.5 pl-6 pr-3 text-xs text-[#EF4444] sm:pl-9">
                            Dikurangi: Kerugian Wastage
                          </td>
                          <td className="py-2.5 px-3 text-right text-xs font-semibold text-[#EF4444]">
                            -{formatRupiah(pl.wastage_loss)}
                          </td>
                          <td className="hidden py-2.5 px-3 text-right text-xs text-[#64748B] sm:table-cell">
                            {pctOfSales(pl.wastage_loss)}
                          </td>
                          <td className="py-2.5 pl-3 pr-5 text-right">
                            <DeltaBadge current={pl.wastage_loss} previous={prev?.wastage_loss} invertColor />
                          </td>
                        </tr>
                        {(pl.wastage_by_reason ?? []).map((w) => (
                          <tr key={w.reason} className="bg-[#FFFFFF]">
                            <td className="py-1.5 pl-8 pr-3 text-[11px] text-[#64748B] sm:pl-14">
                              • {WASTAGE_LABELS[w.reason] ?? w.reason} ({w.count}x)
                            </td>
                            <td className="py-1.5 px-3 text-right text-[11px] text-[#64748B]">
                              -{formatRupiah(w.total_loss)}
                            </td>
                            <td className="hidden py-1.5 px-3 text-right text-[11px] text-[#94A3B8] sm:table-cell">
                              {pctOfSales(w.total_loss)}
                            </td>
                            <td className="py-1.5 pl-3 pr-5" />
                          </tr>
                        ))}

                        <tr className="bg-[#F8FAFC] font-bold text-[#0F172A]">
                          <td className="py-3 pl-5 pr-3">Laba Kotor</td>
                          <td className="py-3 px-3 text-right">{formatRupiah(pl.gross_profit)}</td>
                          <td className="hidden py-3 px-3 text-right text-xs text-[#475569] sm:table-cell">
                            {grossMargin.toFixed(1)}%
                          </td>
                          <td className="py-3 pl-3 pr-5 text-right">
                            <DeltaBadge current={pl.gross_profit} previous={prev?.gross_profit} />
                          </td>
                        </tr>

                        {/* Beban Operasional */}
                        <tr>
                          <td className="py-2.5 pl-6 pr-3 text-xs font-semibold text-[#EF4444] sm:pl-9">
                            Dikurangi: Total Beban Operasional (Non-Restock)
                          </td>
                          <td className="py-2.5 px-3 text-right text-xs font-semibold text-[#EF4444]">
                            -{formatRupiah(pl.total_operating_expenses)}
                          </td>
                          <td className="hidden py-2.5 px-3 text-right text-xs text-[#64748B] sm:table-cell">
                            {pctOfSales(pl.total_operating_expenses)}
                          </td>
                          <td className="py-2.5 pl-3 pr-5 text-right">
                            <DeltaBadge
                              current={pl.total_operating_expenses}
                              previous={prev?.operating_expenses}
                              invertColor
                            />
                          </td>
                        </tr>
                        {pl.operating_expenses.map((cat) => (
                          <tr key={cat.category_id}>
                            <td className="py-1.5 pl-8 pr-3 text-[11px] text-[#64748B] sm:pl-14">
                              • {cat.category_name}
                            </td>
                            <td className="py-1.5 px-3 text-right text-[11px] text-[#64748B]">
                              -{formatRupiah(cat.total)}
                            </td>
                            <td className="hidden py-1.5 px-3 text-right text-[11px] text-[#94A3B8] sm:table-cell">
                              {pctOfSales(cat.total)}
                            </td>
                            <td className="py-1.5 pl-3 pr-5" />
                          </tr>
                        ))}

                        {/* Bottom Line */}
                        <tr
                          className={cn(
                            'text-base font-bold',
                            pl.net_profit >= 0
                              ? 'bg-[#EFF6FF] text-[#0A56C8]'
                              : 'bg-red-50 text-red-600'
                          )}
                        >
                          <td className="py-4 pl-5 pr-3">
                            <span className="inline-flex items-center gap-2">
                              {pl.net_profit >= 0 ? (
                                <TrendingUp className="h-4 w-4" />
                              ) : (
                                <TrendingDown className="h-4 w-4" />
                              )}
                              Laba Bersih
                            </span>
                          </td>
                          <td className="py-4 px-3 text-right">{formatRupiah(pl.net_profit)}</td>
                          <td className="hidden py-4 px-3 text-right text-xs sm:table-cell">
                            {netMargin.toFixed(1)}%
                          </td>
                          <td className="py-4 pl-3 pr-5 text-right">
                            <DeltaBadge current={pl.net_profit} previous={prev?.net_profit} />
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Informational Cash & Non-P&L Note */}
                <div className="rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                  <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold text-[#334155]">
                    <Info className="h-3.5 w-3.5 text-[#64748B]" />
                    Catatan Arus Kas Non-Laba/Rugi (Informatif)
                  </div>
                  <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4 tabular-nums">
                    <div className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5">
                      <p className="text-[11px] text-[#64748B]">Titipan Pajak PB1</p>
                      <p className="mt-0.5 font-bold text-[#0F172A]">{formatRupiah(pl.tax_collected)}</p>
                    </div>
                    <div className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5">
                      <p className="text-[11px] text-[#64748B]">Belanja Restock Bahan Baku</p>
                      <p className="mt-0.5 font-bold text-[#0F172A]">
                        {formatRupiah(pl.restock_expenses ?? 0)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5">
                      <p className="text-[11px] text-[#64748B]">Komisi Platform Ojol</p>
                      <p className="mt-0.5 font-bold text-amber-700">
                        {formatRupiah(pl.platform_commission)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5">
                      <p className="text-[11px] text-[#64748B]">Penerimaan Kas (+PB1)</p>
                      <p className="mt-0.5 font-bold text-[#0F172A]">
                        {formatRupiah(pl.gross_receipts_incl_tax ?? pl.net_sales + pl.tax_collected)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            );
          })() : null
        )}
      </div>
    </div>
  );
}
