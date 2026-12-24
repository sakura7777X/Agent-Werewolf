import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils.ts';

const field = 'h-10 w-full rounded-md border bg-background px-3 text-base sm:text-sm disabled:opacity-50';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(field, 'placeholder:text-muted', className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(field, 'cursor-pointer', className)} {...props} />;
}
