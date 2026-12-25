import type { ReactNode } from 'react';
import { cn } from '@/lib/format';

export interface BadgeProps {
  variant?: 'default' | 'primary' | 'success' | 'warning' | 'danger';
  className?: string;
  children: ReactNode;
}

export function Badge({ variant = 'default', className, children }: BadgeProps) {
  const variants: Record<NonNullable<BadgeProps['variant']>, string> = {
    default: 'bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]',
    primary: 'bg-[#EFF6FF] text-[#0A56C8] border-[#BFDBFE]',
    success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    warning: 'bg-amber-50 text-amber-700 border-amber-200',
    danger: 'bg-red-50 text-red-700 border-red-200',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold leading-tight whitespace-nowrap',
        variants[variant],
        className
      )}
    >
      {children}
    </span>
  );
}
