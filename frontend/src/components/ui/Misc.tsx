import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import type { ApiMetaPagination } from '@/types/api';
import { Button } from './Button';

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#CBD5E1] bg-white px-6 py-12 text-center">
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F1F5F9] text-[#64748B]">
        {icon}
      </div>
      <p className="text-sm font-semibold text-[#0F172A]">{title}</p>
      {description && <p className="mt-1 max-w-xs text-xs text-[#64748B]">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageLoader({ label = 'Memuat data...' }: { label?: string }) {
  return (
    <div className="flex min-h-[240px] flex-col items-center justify-center gap-2.5 text-[#64748B]">
      <Loader2 className="h-7 w-7 animate-spin text-[#0A56C8]" />
      <p className="text-xs font-medium">{label}</p>
    </div>
  );
}

export function Pagination({
  meta,
  onPageChange,
}: {
  meta?: ApiMetaPagination | null;
  onPageChange: (page: number) => void;
}) {
  if (!meta || meta.last_page <= 1) return null;

  return (
    <div className="mt-4 flex flex-col gap-2.5 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-4">
      <p className="text-center text-xs text-[#64748B] tabular-nums sm:text-left">
        Menampilkan <span className="font-semibold text-[#0F172A]">{meta.from ?? 0}</span>–
        <span className="font-semibold text-[#0F172A]">{meta.to ?? 0}</span> dari{' '}
        <span className="font-semibold text-[#0F172A]">{meta.total}</span> data
      </p>
      <div className="flex items-center justify-center gap-1.5 sm:justify-end">
        <Button
          variant="outline"
          size="sm"
          disabled={meta.current_page <= 1}
          onClick={() => onPageChange(meta.current_page - 1)}
          aria-label="Halaman sebelumnya"
        >
          <ChevronLeft className="h-4 w-4" />
          <span className="hidden sm:inline">Sebelumnya</span>
          <span className="sm:hidden">Prev</span>
        </Button>
        <span className="min-w-[52px] px-2 text-center text-xs font-semibold text-[#334155] tabular-nums">
          {meta.current_page} / {meta.last_page}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={meta.current_page >= meta.last_page}
          onClick={() => onPageChange(meta.current_page + 1)}
          aria-label="Halaman berikutnya"
        >
          <span className="hidden sm:inline">Berikutnya</span>
          <span className="sm:hidden">Next</span>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
