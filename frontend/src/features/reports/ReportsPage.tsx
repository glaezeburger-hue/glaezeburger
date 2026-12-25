import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, TrendingUp } from 'lucide-react';
import { financeApi } from '@/api/endpoints';
import { apiDownloadCsv } from '@/api/client';
import { cn, formatCompactRupiah, formatRupiah } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { Button } from '@/components/ui/Button';
import { PageLoader } from '@/components/ui/Misc';

type Tab = 'dashboard' | 'overview' | 'pl';

export function ReportsPage() {
  const activeBranchId = useAuthStore((s) => s.activeBranchId);
  const toast = useUiStore((s) => s.toast);

  const [tab, setTab] = useState<Tab>('dashboard');
  const [period, setPeriod] = useState('this_month');
  const [exporting, setExporting] = useState(false);

  const dashQuery = useQuery({
    queryKey: ['dashboard-summary', activeBranchId],
    enabled: tab === 'dashboard',
    queryFn: async () => (await financeApi.dashboardSummary()).data,
  });

  const overviewQuery = useQuery({
    queryKey: ['finance-overview', activeBranchId, period],
    enabled: tab === 'overview',
    queryFn: async () => (await financeApi.overview({ period })).data,
  });

  const plQuery = useQuery({
    queryKey: ['finance-pl', activeBranchId, period],
    enabled: tab === 'pl',
    queryFn: async () => (await financeApi.profitLoss({ period })).data,
  });

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      await apiDownloadCsv('/reports/export', `glaeze_laporan_${period}.csv`);
      toast({ type: 'success', title: 'CSV berhasil diunduh' });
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

  return (
    <div className="h-full overflow-y-auto overscroll-contain p-4 sm:p-6 scrollbar-thin">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">Laporan Keuangan</h1>
            <p className="text-xs text-[#64748B]">
              Satu sumber kebenaran: Laba Bersih Dashboard = Keuangan = Laba Rugi (PB1 dikecualikan dari pendapatan).
            </p>
          </div>
          <Button variant="outline" loading={exporting} onClick={handleExportCsv}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        </div>

        {/* Tabs & Period Selector */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-1.5 rounded-xl border border-[#E2E8F0] bg-white p-1">
            {[
              { id: 'dashboard', label: 'Ringkasan' },
              { id: 'overview', label: 'Keuangan' },
              { id: 'pl', label: 'Laba Rugi (P&L)' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as Tab)}
                className={cn(
                  'min-h-[38px] rounded-lg px-3.5 text-xs font-semibold transition-colors',
                  tab === item.id
                    ? 'bg-[#0A56C8] text-white'
                    : 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab !== 'dashboard' && (
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              className="min-h-[40px] rounded-xl border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#0F172A]"
            >
              <option value="today">Hari Ini</option>
              <option value="7_days">7 Hari Terakhir</option>
              <option value="this_month">Bulan Ini</option>
              <option value="last_month">Bulan Lalu</option>
              <option value="this_year">Tahun Ini</option>
            </select>
          )}
        </div>

        {/* Dashboard Tab */}
        {tab === 'dashboard' && (
          dashQuery.isLoading ? (
            <PageLoader label="Memuat ringkasan..." />
          ) : dashQuery.data ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  { label: 'Penjualan Bersih Hari Ini', value: formatRupiah(dashQuery.data.today.net_sales), sub: `${dashQuery.data.today.order_count} transaksi` },
                  { label: 'Laba Bersih Hari Ini', value: formatRupiah(dashQuery.data.today.net_profit), sub: `PB1: ${formatRupiah(dashQuery.data.today.tax_collected)}` },
                  { label: 'Penjualan Bersih Bulan Ini', value: formatRupiah(dashQuery.data.this_month.net_sales), sub: `${dashQuery.data.this_month.order_count} transaksi` },
                  { label: 'Laba Bersih Bulan Ini', value: formatRupiah(dashQuery.data.this_month.net_profit), sub: `Stok tipis: ${dashQuery.data.low_stock_materials_count} bahan` },
                ].map((kpi) => (
                  <div key={kpi.label} className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
                    <p className="text-[11px] font-medium text-[#64748B]">{kpi.label}</p>
                    <p className="mt-1.5 text-xl font-bold text-[#0F172A] tabular-nums">{kpi.value}</p>
                    <p className="mt-1 text-[11px] text-[#64748B] tabular-nums">{kpi.sub}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                <div className="mb-4 flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-[#0A56C8]" />
                  <h2 className="text-sm font-semibold text-[#0F172A]">Penjualan vs Pengeluaran (7 Hari Terakhir)</h2>
                </div>
                <div className="h-[280px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={(dashQuery.data.last_7_days?.days ?? []).map((label, idx) => ({
                        date: label,
                        sales: Number(dashQuery.data.last_7_days?.revenueData?.[idx] ?? 0),
                        expense: Number(dashQuery.data.last_7_days?.expenseData?.[idx] ?? 0),
                      }))}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#64748B' }}
                        tickFormatter={(v) => formatCompactRupiah(Number(v))}
                      />
                      <Tooltip
                        formatter={(val: number, name: string) => [
                          formatRupiah(val),
                          name === 'sales' ? 'Penjualan Bersih' : 'Pengeluaran',
                        ]}
                      />
                      <Bar dataKey="sales" fill="#0A56C8" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="expense" fill="#F59E0B" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          ) : null
        )}

        {/* Overview Tab */}
        {tab === 'overview' && (
          overviewQuery.isLoading ? (
            <PageLoader label="Memuat laporan keuangan..." />
          ) : overviewQuery.data ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  { label: 'Penjualan Bersih', value: overviewQuery.data.summary.net_sales },
                  { label: 'Laba Kotor', value: overviewQuery.data.summary.gross_profit },
                  { label: 'Beban Operasional', value: overviewQuery.data.summary.operating_expenses },
                  { label: 'Laba Bersih', value: overviewQuery.data.summary.net_profit },
                ].map((c) => (
                  <div key={c.label} className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
                    <p className="text-[11px] font-medium text-[#64748B]">{c.label}</p>
                    <p className="mt-1.5 text-xl font-bold text-[#0F172A] tabular-nums">
                      {formatRupiah(c.value)}
                    </p>
                  </div>
                ))}
              </div>

              {overviewQuery.data.daily_series && overviewQuery.data.daily_series.days.length > 0 && (
                <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                  <h2 className="mb-3 text-sm font-semibold text-[#0F172A]">Tren Harian</h2>
                  <div className="h-[240px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={overviewQuery.data.daily_series.days.map((label, idx) => ({
                          date: label,
                          sales: Number(overviewQuery.data.daily_series?.revenueData?.[idx] ?? 0),
                          expense: Number(overviewQuery.data.daily_series?.expenseData?.[idx] ?? 0),
                        }))}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                        <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} />
                        <YAxis
                          tick={{ fontSize: 11, fill: '#64748B' }}
                          tickFormatter={(v) => formatCompactRupiah(Number(v))}
                        />
                        <Tooltip
                          formatter={(val: number, name: string) => [
                            formatRupiah(val),
                            name === 'sales' ? 'Penjualan Bersih' : 'Pengeluaran',
                          ]}
                        />
                        <Bar dataKey="sales" fill="#0A56C8" radius={[6, 6, 0, 0]} />
                        <Bar dataKey="expense" fill="#F59E0B" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
                <h2 className="mb-3 text-sm font-semibold text-[#0F172A]">Pengeluaran per Kategori</h2>
                {overviewQuery.data.expenses_by_category.length === 0 ? (
                  <p className="text-xs text-[#64748B]">Tidak ada pengeluaran operasional di periode ini.</p>
                ) : (
                  <div className="divide-y divide-[#E2E8F0] text-xs tabular-nums">
                    {overviewQuery.data.expenses_by_category.map((e) => (
                      <div key={e.category_id} className="flex justify-between py-2.5">
                        <span className="font-medium text-[#334155]">{e.category_name}</span>
                        <span className="font-bold text-[#0F172A]">{formatRupiah(e.total)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null
        )}

        {/* P&L Tab */}
        {tab === 'pl' && (
          plQuery.isLoading ? (
            <PageLoader label="Memuat laba rugi..." />
          ) : plQuery.data ? (
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
              <div className="mb-4 flex items-center justify-between border-b border-[#E2E8F0] pb-3">
                <h2 className="text-base font-bold text-[#0F172A]">Laporan Laba Rugi (P&amp;L)</h2>
                <span className="text-xs font-medium text-[#64748B] tabular-nums">
                  {plQuery.data.start_date} s/d {plQuery.data.end_date}
                </span>
              </div>

              <div className="space-y-2 text-sm tabular-nums">
                <div className="flex justify-between">
                  <span className="text-[#475569]">Penjualan Kotor</span>
                  <span className="font-semibold">{formatRupiah(plQuery.data.gross_sales)}</span>
                </div>
                <div className="flex justify-between text-[#EF4444]">
                  <span>Diskon &amp; Voucher</span>
                  <span>-{formatRupiah(plQuery.data.discounts)}</span>
                </div>
                <div className="flex justify-between border-t border-[#E2E8F0] pt-2 font-bold text-[#0F172A]">
                  <span>Penjualan Bersih</span>
                  <span>{formatRupiah(plQuery.data.net_sales)}</span>
                </div>
                <div className="flex justify-between text-xs text-[#64748B]">
                  <span>Titipan Pajak PB1 (bukan pendapatan)</span>
                  <span>{formatRupiah(plQuery.data.tax_collected)}</span>
                </div>
                <div className="flex justify-between pt-2 text-[#EF4444]">
                  <span>HPP / COGS (snapshot)</span>
                  <span>-{formatRupiah(plQuery.data.cogs)}</span>
                </div>
                <div className="flex justify-between text-[#EF4444]">
                  <span>Kerugian Wastage</span>
                  <span>-{formatRupiah(plQuery.data.wastage_loss)}</span>
                </div>
                <div className="flex justify-between border-t border-[#E2E8F0] pt-2 font-bold text-[#0F172A]">
                  <span>Laba Kotor</span>
                  <span>{formatRupiah(plQuery.data.gross_profit)}</span>
                </div>
                <div className="flex justify-between pt-2 text-[#EF4444]">
                  <span>Total Beban Operasional (Non-Restock)</span>
                  <span>-{formatRupiah(plQuery.data.total_operating_expenses)}</span>
                </div>
                <div className="mt-3 flex justify-between rounded-xl bg-[#EFF6FF] px-4 py-3 text-base font-bold text-[#0A56C8]">
                  <span>Laba Bersih</span>
                  <span>{formatRupiah(plQuery.data.net_profit)}</span>
                </div>
              </div>
            </div>
          ) : null
        )}
      </div>
    </div>
  );
}
