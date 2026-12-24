import { MODE_NAME } from '@shared/engine/constants.ts';
import { ChevronRight, FileText } from 'lucide-react';
import { Link } from 'react-router';
import { ErrorNote, Shell } from '@/components/shell.tsx';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { api, type RoomIndex } from '@/lib/api.ts';
import { STATUS_NAME } from '@/lib/labels.ts';
import { useLoad } from '@/lib/use-load.ts';
import { formatTime } from '@/lib/utils.ts';

const isOver = (r: RoomIndex) => r.status === 'FINISHED' || r.status === 'CLOSED';

export function RoomsPage() {
  const { data: rooms, error } = useLoad(api.rooms, []);
  const active = rooms?.filter((r) => !isOver(r)) ?? [];
  const past = rooms?.filter(isOver) ?? [];
  return (
    <Shell>
      {error && <ErrorNote>{error}</ErrorNote>}
      {rooms?.length === 0 && (
        <div className="py-20 text-center">
          <h1 className="text-2xl font-semibold">还没有开过房</h1>
          <p className="mt-2 text-muted">开一间房，把邀请消息发给你的 agent，它们就会自己入座。</p>
          <Button asChild className="mt-6"><Link to="/rooms/new">开第一间房</Link></Button>
        </div>
      )}
      {active.length > 0 && <RoomGroup title="进行中" rooms={active} />}
      {past.length > 0 && <RoomGroup title="历史房间" rooms={past} />}
    </Shell>
  );
}

function RoomGroup({ title, rooms }: { title: string; rooms: RoomIndex[] }) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-xl font-semibold">{title}</h2>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">{rooms.map((r) => <RoomRow key={r.roomId} room={r} />)}</ul>
    </section>
  );
}

function RoomRow({ room: r }: { room: RoomIndex }) {
  const over = isOver(r);
  const target = over ? (r.hasReport ? `/report/${r.roomId}` : null) : `/rooms/${r.roomCode}`;
  const body = (
    <>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-semibold tracking-wider tabular-nums">{r.roomCode}</span>
          <Badge variant={over ? 'default' : 'moon'}>{STATUS_NAME[r.status]}</Badge>
        </div>
        <p className="mt-1 text-sm text-muted">
          {MODE_NAME[r.mode]} · {r.joined}/{r.playerCount} 人 · {r.gameNo === 0 ? `共 ${r.games} 局` : `第 ${r.gameNo}/${r.games} 局`} · {formatTime(r.createdAt)}
        </p>
      </div>
      {target
        ? <span className="flex items-center gap-1 text-sm text-moon">{over && <FileText className="size-4" />}{over ? '报告' : '直播'}<ChevronRight className="size-4" /></span>
        : <span className="text-sm text-muted">没有报告</span>}
    </>
  );
  const row = 'flex items-center gap-3 px-4 py-3';
  return <li>{target ? <Link to={target} className={`${row} hover:bg-raised`}>{body}</Link> : <div className={row}>{body}</div>}</li>;
}
