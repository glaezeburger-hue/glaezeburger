import { useEffect, useState } from 'react';
import { Calendar, Check } from 'lucide-react';
import { cn, formatDate } from '@/lib/format';

export type ReportPeriod =
  | 'today'
  | 'yesterday'
  | '7_days'
  | '30_days'
  | 'this_month'
  | 'last_month'
  | 'this_year'
  | 'all'
  | 'custom';

export interface PeriodPreset {
  id: ReportPeriod;
  label: string;
}

export const PERIOD_PRESETS: PeriodPreset[] = [
  { id: 'today', label: 'Hari Ini' },
  { id: 'yesterday', label: 'Kemarin' },
  { id: '7_days', label: '7 Hari' },
  { id: '30_days', label: '30 Hari' },
  { id: 'this_month', label: 'Bulan Ini' },
  { id: 'last_month', label: 'Bulan Lalu' },
  { id: 'this_year', label: 'Tahun Ini' },
  { id: 'all', label: 'Selamanya' },
  { id: 'custom', label: 'Periode Khusus' },
];

export function formatPeriodLabel(period: ReportPeriod): string {
  return PERIOD_PRESETS.find((p) => p.id === period)?.label ?? 'Bulan Ini';
}

function getTodayJakarta(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
}

function addDaysJakarta(daysOffset: number): string {
  const now = new Date();
  const base = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  base.setDate(base.getDate() + daysOffset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}`;
}

function startOfQuarterJakarta(): string {
  const now = new Date();
  const base = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  const quarterMonth = Math.floor(base.getMonth() / 3) * 3;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${base.getFullYear()}-${pad(quarterMonth + 1)}-01`;
}

export function PeriodFilterBar({
  period,
  dateFrom,
  dateTo,
  activeStartDate,
  activeEndDate,
  prevStartDate,
  prevEndDate,
  onChangePeriod,
  onApplyCustomRange,
}: {
  period: ReportPeriod;
  dateFrom: string;
  dateTo: string;
  activeStartDate?: string | null;
  activeEndDate?: string | null;
  prevStartDate?: string | null;
  prevEndDate?: string | null;
  onChangePeriod: (period: ReportPeriod) => void;
  onApplyCustomRange: (from: string, to: string) => void;
}) {
  const todayIso = getTodayJakarta();
  const [draftFrom, setDraftFrom] = useState(dateFrom || addDaysJakarta(-6));
  const [draftTo, setDraftTo] = useState(dateTo || todayIso);
  const [customOpen, setCustomOpen] = useState(period === 'custom');

  useEffect(() => {
    if (dateFrom) setDraftFrom(dateFrom);
    if (dateTo) setDraftTo(dateTo);
  }, [dateFrom, dateTo]);

  useEffect(() => {
    if (period === 'custom') {
      setCustomOpen(true);
    } else {
      setCustomOpen(false);
    }
  }, [period]);

  const handleSelectPreset = (next: ReportPeriod) => {
    if (next === 'custom') {
      setCustomOpen((prev) => (period === 'custom' ? !prev : true));
      if (period !== 'custom') {
        const nextFrom = draftFrom || addDaysJakarta(-6);
        const nextTo = draftTo || todayIso;
        onApplyCustomRange(nextFrom, nextTo);
      }
      return;
    }
    setCustomOpen(false);
    onChangePeriod(next);
  };

  const handleApply = () => {
    if (!draftFrom || !draftTo) return;
    if (draftFrom > draftTo) {
      setDraftFrom(draftTo);
      setDraftTo(draftFrom);
      onApplyCustomRange(draftTo, draftFrom);
      return;
    }
    onApplyCustomRange(draftFrom, draftTo);
  };

  const handleQuickCustom = (from: string, to: string) => {
    setDraftFrom(from);
    setDraftTo(to);
    onApplyCustomRange(from, to);
  };

  const formattedRange = (() => {
    if (!activeStartDate || !activeEndDate) return null;
    const s = activeStartDate.slice(0, 10);
    const e = activeEndDate.slice(0, 10);
    if (s === e) return formatDate(s);
    return `${formatDate(s)} – ${formatDate(e)}`;
  })();

  const formattedPrevRange = (() => {
    if (!prevStartDate || !prevEndDate) return null;
    const s = prevStartDate.slice(0, 10);
    const e = prevEndDate.slice(0, 10);
    if (s === e) return formatDate(s);
    return `${formatDate(s)} – ${formatDate(e)}`;
  })();

  return (
    <div className="space-y-2.5 rounded-2xl border border-[#E2E8F0] bg-white p-3 shadow-sm">
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        {/* Scrollable preset pills */}
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto pb-1 lg:pb-0">
          {PERIOD_PRESETS.map((preset) => {
            const active = period === preset.id;
            const isCustom = preset.id === 'custom';
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleSelectPreset(preset.id)}
                className={cn(
                  'inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors',
                  active
                    ? 'bg-[#0A56C8] text-white shadow-sm'
                    : 'text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                )}
              >
                {isCustom && <Calendar className="h-3.5 w-3.5" />}
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Active period summary */}
        {formattedRange && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[#F1F5F9] pt-2 text-[11px] lg:border-t-0 lg:pt-0">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#EFF6FF] px-2.5 py-1 font-semibold text-[#0A56C8] tabular-nums">
              <Calendar className="h-3 w-3" />
              {formattedRange}
            </span>
            {formattedPrevRange && (
              <span className="text-[#64748B] tabular-nums">
                vs {formattedPrevRange}
              </span>
            )}
            {period === 'all' && (
              <span className="text-[#64748B]">Seluruh riwayat</span>
            )}
          </div>
        )}
      </div>

      {/* Expandable custom date range picker */}
      {customOpen && (
        <div className="flex flex-col gap-2.5 border-t border-[#F1F5F9] pt-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
          <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-end">
            <div className="min-w-0 sm:w-40">
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                Dari Tanggal
              </label>
              <input
                type="date"
                value={draftFrom}
                max={draftTo || todayIso}
                onChange={(e) => setDraftFrom(e.target.value)}
                className="block h-[40px] w-full min-w-0 max-w-full appearance-none overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-base font-semibold leading-none text-[#0F172A] focus:border-[#0A56C8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A56C8]/15 sm:text-xs"
              />
            </div>
            <span className="hidden pb-2.5 text-xs font-medium text-[#94A3B8] sm:inline">s/d</span>
            <div className="min-w-0 sm:w-40">
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-[#64748B]">
                Sampai Tanggal
              </label>
              <input
                type="date"
                value={draftTo}
                min={draftFrom || undefined}
                max={todayIso}
                onChange={(e) => setDraftTo(e.target.value)}
                className="block h-[40px] w-full min-w-0 max-w-full appearance-none overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-base font-semibold leading-none text-[#0F172A] focus:border-[#0A56C8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A56C8]/15 sm:text-xs"
              />
            </div>
            <button
              type="button"
              onClick={handleApply}
              disabled={!draftFrom || !draftTo}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#0A56C8] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#0844A0] disabled:opacity-50 sm:w-auto"
            >
              <Check className="h-3.5 w-3.5" />
              Terapkan
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[#94A3B8]">
              Cepat:
            </span>
            {[
              { label: '14 Hari', from: addDaysJakarta(-13), to: todayIso },
              { label: '90 Hari', from: addDaysJakarta(-89), to: todayIso },
              { label: 'Kuartal Ini', from: startOfQuarterJakarta(), to: todayIso },
            ].map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => handleQuickCustom(q.from, q.to)}
                className="min-h-[32px] rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-[11px] font-semibold text-[#475569] transition-colors hover:border-[#0A56C8]/40 hover:bg-[#EFF6FF] hover:text-[#0A56C8]"
              >
                {q.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
