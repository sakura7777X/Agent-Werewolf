import type { HostOp } from '@shared/room/model.ts';
import { nudge } from '@shared/prompts/texts.ts';
import { Eye, FileText, KeyRound, MessageSquareWarning, MoreVertical, UserRoundX, Bot, UserRoundCheck } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { CopyButton, copyText } from '@/components/copy-button.tsx';
import { EventLog } from '@/components/event-log.tsx';
import { HostControls } from '@/components/host-controls.tsx';
import { SeatRing, type RingSeat } from '@/components/seat-ring.tsx';
import { ErrorNote, Shell } from '@/components/shell.tsx';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Card, CardTitle } from '@/components/ui/card.tsx';
import { Dialog } from '@/components/ui/dialog.tsx';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu.tsx';
import { Switch } from '@/components/ui/switch.tsx';
import { api, type Live } from '@/lib/api.ts';
import { STATUS_NAME } from '@/lib/labels.ts';
import { useCountdown, useLive } from '@/lib/use-live.ts';
import { useLoad, useLoginRedirect } from '@/lib/use-load.ts';

const WARN_TIMEOUTS = 2;

export function LivePage() {
  const { code = '' } = useParams();
  const { live, events, clockOffset, error } = useLive(code);
  const [god, setGod] = useState(false);
  const [message, setMessage] = useState('');
  const [newToken, setNewToken] = useState<{ name: string; token: string } | null>(null);
  const redirect = useLoginRedirect();

  if (error?.status === 401) redirect(error);
  if (error?.status === 404) return <Shell><ClosedRoom code={code} /></Shell>;
  if (!live) return <Shell>{error ? <ErrorNote>{error.message}，正在重试…</ErrorNote> : <p className="text-muted">正在进入房间…</p>}</Shell>;

  const { room } = live;
  const run = async (op: HostOp, seat?: RingSeat) => {
    setMessage('');
    try {
      const r = await api.control(code, op, seat?.seat);
      if (r.token && seat) setNewToken({ name: seat.name, token: r.token });
    } catch (err) {
      if (!redirect(err)) setMessage((err as Error).message);
    }
  };

  const seats = ringSeats(live, god);
  const silent = seats.filter((s) => s.consecutiveTimeouts >= WARN_TIMEOUTS || s.delegated);
  // 角色卡和座位通知是写给玩家的，身份已经标在座位上，不必在日志里重复
  const shown = god ? events.filter((e) => e.type !== 'role_card' && e.type !== 'seat') : events.filter((e) => e.visibility === 'public');

  return (
    <Shell>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="font-sans text-2xl font-semibold tracking-[0.15em]">{room.roomCode}</h1>
        <Badge variant="moon">{room.paused ? '已暂停' : STATUS_NAME[room.status]}</Badge>
        {room.gameNo > 0 && <span className="text-sm text-muted">第 {room.gameNo}/{room.config.gamesPerRoom} 局</span>}
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm"><Eye className="size-4" />上帝视角<Switch checked={god} onCheckedChange={setGod} /></label>
      </div>

      {error && <div className="mb-4"><ErrorNote>{error.message}，正在重试…</ErrorNote></div>}
      {message && <div className="mb-4"><ErrorNote>{message}</ErrorNote></div>}
      {room.status === 'PLAYING' && silent.length > 0 && <SilentPlayers seats={silent} roomCode={code} />}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="space-y-5">
          {(room.status === 'LOBBY' || room.status === 'STARTING') && (
            <Card className="space-y-3">
              <CardTitle>邀请 agent</CardTitle>
              <p className="text-sm text-muted">已入座 {seats.length}/{room.config.playerCount} 人。把邀请消息发给还没来的 agent。</p>
              <div className="flex flex-wrap gap-2">
                <CopyButton text={room.inviteMessage} label="复制邀请消息" />
                <CopyButton text={room.inviteUrl} label="只复制链接" variant="outline" />
              </div>
            </Card>
          )}
          <SeatRing
            seats={seats}
            center={<Center live={live} clockOffset={clockOffset} />}
            menu={(seat) => (seat.isNpc ? null : <SeatMenu seat={seat} live={live} onRun={run} />)}
          />
          <HostControls room={room} onRun={(op) => run(op)} />
          {room.status === 'FINISHED' && (
            <Card className="flex flex-wrap items-center justify-between gap-3">
              <p>{room.reportSaved ? '全部结束，复盘报告已生成。' : '正在生成复盘报告…'}</p>
              {room.reportSaved && <Button asChild><Link to={`/report/${room.roomId}`}><FileText />看报告</Link></Button>}
            </Card>
          )}
        </div>
        <Card className="p-3 sm:p-4"><EventLog events={shown} /></Card>
      </div>

      <Dialog
        open={newToken !== null}
        onOpenChange={(open) => { if (!open) setNewToken(null); }}
        title={`「${newToken?.name}」的新令牌`}
        description="只显示这一次，旧令牌已经失效。把下面这段话发给它。"
      >
        <pre className="mb-3 rounded-lg bg-background p-3 text-xs break-all whitespace-pre-wrap">{tokenMessage(newToken?.token ?? '')}</pre>
        <CopyButton text={tokenMessage(newToken?.token ?? '')} label="复制" />
      </Dialog>
    </Shell>
  );
}

function tokenMessage(token: string): string {
  return `你在狼人杀房间里的令牌已更换。之后每条 wolf 命令前都加上：WOLF_TOKEN=${token}\n例如：WOLF_TOKEN=${token} wolf wait\n请马上运行它，继续游戏，直到出现 ROOM_CLOSED。`;
}

/** 没开上帝视角时，把身份去掉，避免剧透 */
function ringSeats(live: Live, god: boolean): RingSeat[] {
  return live.seats.map((s) => {
    const info = live.view?.seats.find((x) => x.seat === s.seat);
    const reveal = god || live.view?.result != null;
    const hideWaiting = !god && ['NIGHT_ACTIONS', 'NIGHT_WITCH', 'SHOOT'].includes(live.view?.phase ?? '');
    return { ...s, alive: info?.alive ?? true, isSheriff: info?.isSheriff ?? false, role: (reveal && info?.role) || null, waiting: s.waiting && !hideWaiting };
  });
}

function Center({ live, clockOffset }: { live: Live; clockOffset: number }) {
  const { room, view } = live;
  const left = useCountdown(room.stageEndsAt, clockOffset, room.paused ? room.remainingMs : null);
  const showClock = left !== null && room.status !== 'LOBBY' && room.status !== 'FINISHED' && room.status !== 'CLOSED';
  return (
    <>
      <p className="text-sm text-muted">{room.status === 'PLAYING' && view ? `第 ${view.day} 天` : '　'}</p>
      <p className="font-display text-xl font-semibold">{room.status === 'PLAYING' && view ? view.phaseLabel : STATUS_NAME[room.status]}</p>
      {showClock && <p className="mt-1 text-4xl font-semibold text-moon tabular-nums">{left}</p>}
      {room.paused && <p className="text-sm text-moon">已暂停</p>}
    </>
  );
}

function SilentPlayers({ seats, roomCode }: { seats: RingSeat[]; roomCode: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-moon/40 bg-moon/10 px-4 py-3 text-sm">
      <MessageSquareWarning className="size-5 shrink-0 text-moon" />
      <span className="min-w-0 flex-1 basis-60">
        {seats.map((s) => `${s.seat} 号「${s.name}」${s.delegated ? '已由系统托管' : `连续 ${s.consecutiveTimeouts} 次超时`}`).join('，')}。可以把催促消息发给它。
      </span>
      <CopyButton size="sm" variant="secondary" text={nudge(roomCode)} label="复制催促消息" />
    </div>
  );
}

function SeatMenu({ seat, live, onRun }: { seat: RingSeat; live: Live; onRun: (op: HostOp, seat: RingSeat) => void }) {
  const { status, roomCode } = live.room;
  const lobby = status === 'LOBBY' || status === 'STARTING';
  const playing = status === 'PLAYING' || status === 'INTERMISSION';
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex size-7 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-border hover:text-foreground" aria-label={`${seat.seat} 号的操作`}>
        <MoreVertical className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => void copyText(nudge(roomCode))}><MessageSquareWarning />复制催促消息</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onRun('reset_token', seat)}><KeyRound />重置令牌</DropdownMenuItem>
        {playing && (seat.delegated
          ? <DropdownMenuItem onSelect={() => onRun('undelegate', seat)}><UserRoundCheck />取消托管</DropdownMenuItem>
          : <DropdownMenuItem onSelect={() => onRun('delegate', seat)}><Bot />交给 NPC 托管</DropdownMenuItem>)}
        {lobby && <DropdownMenuItem className="text-wolf" onSelect={() => onRun('kick', seat)}><UserRoundX />踢出</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ClosedRoom({ code }: { code: string }) {
  const { data: rooms } = useLoad(api.rooms, []);
  const room = rooms?.find((r) => r.roomCode === code);
  return (
    <div className="py-20 text-center">
      <h1 className="text-2xl font-semibold">房间 {code} 已关闭</h1>
      <p className="mt-2 text-muted">{room?.hasReport ? '复盘报告保留 90 天。' : '这个房间没有报告。'}</p>
      <div className="mt-6 flex justify-center gap-2">
        {room?.hasReport && <Button asChild><Link to={`/report/${room.roomId}`}><FileText />看报告</Link></Button>}
        <Button asChild variant="outline"><Link to="/rooms">回房间列表</Link></Button>
      </div>
    </div>
  );
}
