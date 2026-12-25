import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/lib/format';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  leftIcon?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, leftIcon, className, id, ...props },
  ref
) {
  return (
    <div className="w-full min-w-0">
      {label && (
        <label htmlFor={id} className="mb-1.5 block text-xs font-semibold text-[#334155]">
          {label}
        </label>
      )}
      <div className="relative min-w-0">
        {leftIcon && (
          <div className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[#64748B]">
            {leftIcon}
          </div>
        )}
        <input
          ref={ref}
          id={id}
          className={cn(
            'min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2E8F0] bg-[#F1F5F9] px-3.5 text-base text-[#0F172A] placeholder:text-[#94A3B8] transition-colors duration-150 focus:border-[#0A56C8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0A56C8]/15 sm:text-sm',
            (props.type === 'date' || props.type === 'time' || props.type === 'datetime-local') &&
              'block h-[44px] max-w-full appearance-none overflow-hidden leading-none',
            leftIcon && 'pl-10',
            error && 'border-[#EF4444] focus:border-[#EF4444] focus:ring-[#EF4444]/15',
            className
          )}
          {...props}
        />
      </div>
      {error && <p className="mt-1 text-xs font-medium text-[#EF4444]">{error}</p>}
    </div>
  );
});
