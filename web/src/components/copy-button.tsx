import { Check, Copy } from 'lucide-react';
import { useState, type ComponentProps } from 'react';
import { Button } from '@/components/ui/button.tsx';

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

type Props = Omit<ComponentProps<typeof Button>, 'onClick'> & { text: string; label: string };

export function CopyButton({ text, label, ...props }: Props) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const copy = async () => {
    setState((await copyText(text)) ? 'done' : 'failed');
    setTimeout(() => setState('idle'), 2_000);
  };
  return (
    <Button onClick={copy} {...props}>
      {state === 'done' ? <Check /> : <Copy />}
      <span aria-live="polite">{state === 'done' ? '已复制' : state === 'failed' ? '复制失败，请手动选中' : label}</span>
    </Button>
  );
}
