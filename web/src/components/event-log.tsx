// 实时日志：法官消息、玩家发言、私密消息用不同样式区分。
import { ArrowDown } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button.tsx';
import type { Live } from '@/lib/api.ts';
import { cn } from '@/lib/utils.ts';

type Event = Live['events'][number];

const NEAR_BOTTOM_PX = 80;

export function EventLog({ events }: { events: Event[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);

  useEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [events.length, follow]);

  const onScroll = () => {
    const el = box.current;
    if (el) setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX);
  };

  return (
    <div className="relative">
      <div ref={box} onScroll={onScroll} className="h-[60dvh] space-y-2 overflow-y-auto pr-1 lg:h-[42rem]" tabIndex={0} role="log" aria-label="实时日志">
        {events.length === 0 && <p className="py-10 text-center text-sm text-muted">还没有消息，等玩家入座。</p>}
        {events.map((e) => <EventLine key={e.seq} event={e} />)}
      </div>
      {!follow && (
        <Button size="sm" variant="secondary" className="absolute bottom-3 left-1/2 -translate-x-1/2 shadow-lg" onClick={() => setFollow(true)}>
          <ArrowDown />看最新
        </Button>
      )}
    </div>
  );
}

function EventLine({ event: e }: { event: Event }) {
  const secret = e.visibility !== 'public';
  const speech = e.type === 'speech' || e.type === 'wolf_chat';
  const newNight = e.type === 'phase' && e.text.includes('天黑');
  return (
    <p className={cn(
      'text-sm leading-relaxed break-words whitespace-pre-wrap',
      speech && 'rounded-lg bg-raised px-3 py-2',
      secret && !speech && 'text-muted',
      e.visibility === 'wolves' && 'text-wolf',
      newNight && 'border-t pt-3 text-moon',
      (e.type === 'game_over' || e.type === 'game_start') && 'font-semibold text-moon',
    )}>{e.text}</p>
  );
}
