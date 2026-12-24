import { Switch as SwitchPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils.ts';

export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      className={cn('inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-transparent bg-border p-0.5 transition-colors data-[state=checked]:bg-moon', className)}
      {...props}
    >
      <SwitchPrimitive.Thumb className="block size-5 rounded-full bg-foreground transition-transform data-[state=checked]:translate-x-[1.125rem] data-[state=checked]:bg-moon-ink" />
    </SwitchPrimitive.Root>
  );
}
