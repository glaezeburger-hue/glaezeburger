import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/format';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'outline';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  loading?: boolean;
  children: ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className,
  children,
  ...props
}: ButtonProps) {
  const variants: Record<NonNullable<ButtonProps['variant']>, string> = {
    primary: 'bg-[#0A56C8] text-white hover:bg-[#0844A0] border border-transparent shadow-sm',
    secondary: 'bg-[#F1F5F9] text-[#0F172A] hover:bg-[#E2E8F0] border border-transparent',
    outline: 'bg-white text-[#0F172A] hover:bg-[#F8FAFC] border border-[#E2E8F0]',
    ghost: 'bg-transparent text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] border border-transparent',
    danger: 'bg-[#EF4444] text-white hover:bg-[#DC2626] border border-transparent shadow-sm',
    success: 'bg-[#10B981] text-white hover:bg-[#059669] border border-transparent shadow-sm',
  };

  const sizes: Record<NonNullable<ButtonProps['size']>, string> = {
    sm: 'min-h-[36px] px-3 text-xs rounded-lg gap-1.5',
    md: 'min-h-[44px] px-4 text-sm rounded-xl gap-2',
    lg: 'min-h-[52px] px-5 text-base rounded-xl gap-2',
    icon: 'h-[44px] w-[44px] p-0 rounded-xl shrink-0',
  };

  return (
    <button
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center font-semibold transition-colors duration-150 select-none disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
}
