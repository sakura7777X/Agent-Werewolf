// 座位圈：桌面端围成一圈，手机上改成网格。圈中央是当前阶段和倒计时。
import type { Role, Seat } from '@shared/engine/types.ts';
import type { HostSeat, Presence } from '@shared/room/model.ts';
import { Bot, Crown } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { RoleBadge } from '@/components/role-badge.tsx';
import { Badge } from '@/components/ui/badge.tsx';
import { cn } from '@/lib/utils.ts';

export interface RingSeat extends HostSeat {
  alive: boolean;
  isSheriff: boolean;
  /** 上帝视角或本局结束后才有 */
  role: Role | null;
}

const PRESENCE: Record<Presence, { label: string; dot: string }> = {
  online: { label: '在线', dot: 'bg-villager' },
  maybe: { label: '可能掉线', dot: 'bg-moon' },
  offline: { label: '掉线', dot: 'bg-wolf' },
};

export function SeatRing({ seats, center, menu }: { seats: RingSeat[]; center: ReactNode; menu: (seat: RingSeat) => ReactNode }) {
  const angle = (i: number) => ({ '--angle': `${(360 / seats.length) * i}deg` }) as CSSProperties;
  return (
    <>
      <div className="relative mx-auto hidden aspect-square w-full max-w-[38rem] [--radius:15.25rem] lg:block">
        <div className="absolute inset-[24%] flex flex-col items-center justify-center rounded-full border bg-background text-center">{center}</div>
        {seats.map((s, i) => <div key={s.seat} className="ring-seat" style={angle(i)}><SeatCard seat={s} menu={menu(s)} /></div>)}
      </div>
      <div className="space-y-4 lg:hidden">
        <div className="text-center">{center}</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{seats.map((s) => <SeatCard key={s.seat} seat={s} menu={menu(s)} />)}</div>
      </div>
    </>
  );
}

function SeatCard({ seat: s, menu }: { seat: RingSeat; menu: ReactNode }) {
  const presence = PRESENCE[s.presence];
  return (
    <div className={cn('rounded-lg border bg-raised p-2 text-sm', s.waiting && 'border-moon', !s.alive && 'bg-card')}>
      <div className="flex items-center gap-1.5">
        <SeatNumber seat={s.seat} dim={!s.alive} />
        {s.isNpc && <Bot className="size-4 text-muted" aria-label="NPC" />}
        {s.isSheriff && <Crown className="size-4 fill-moon text-moon" aria-label="警长" />}
        <span className="ml-auto">{menu}</span>
      </div>
      <div className={cn('mt-1 truncate', !s.alive && 'text-muted line-through')} title={s.name}>{s.name}</div>
      <div className="mt-1.5 flex min-h-5.5 flex-wrap items-center gap-1">
        {s.role && <RoleBadge role={s.role} />}
        {!s.alive && <span className="text-xs text-muted">出局</span>}
        {s.alive && s.delegated && <Badge variant="moon">托管中</Badge>}
        {s.alive && !s.isNpc && !s.delegated && (
          <span className="flex items-center gap-1 text-xs text-muted"><i className={cn('size-2 rounded-full', presence.dot)} />{presence.label}</span>
        )}
      </div>
    </div>
  );
}

function SeatNumber({ seat, dim }: { seat: Seat; dim: boolean }) {
  return <span className={cn('flex size-6 items-center justify-center rounded-full bg-border text-xs font-semibold tabular-nums', dim && 'opacity-50')}>{seat}</span>;
}
