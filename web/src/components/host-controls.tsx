import type { HostOp } from '@shared/room/model.ts';
import { CirclePlay, FastForward, Pause, Play, Square, TimerReset } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button.tsx';
import { Dialog } from '@/components/ui/dialog.tsx';
import type { Live } from '@/lib/api.ts';

export function HostControls({ room, onRun }: { room: Live['room']; onRun: (op: HostOp) => void }) {
  const [confirming, setConfirming] = useState(false);
  const lobby = room.status === 'LOBBY' || room.status === 'STARTING';
  const playing = room.status === 'PLAYING';
  const running = playing || room.status === 'INTERMISSION';
  if (!lobby && !running) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {lobby && <Button onClick={() => onRun('start')}><CirclePlay />立即开局</Button>}
      {running && (room.paused
        ? <Button onClick={() => onRun('resume')}><Play />继续</Button>
        : <Button variant="secondary" onClick={() => onRun('pause')}><Pause />暂停</Button>)}
      {running && <Button variant="secondary" disabled={room.paused} onClick={() => onRun('skip')}><FastForward />跳过当前阶段</Button>}
      {playing && <Button variant="secondary" onClick={() => onRun('extend')}><TimerReset />延长 60 秒</Button>}
      <Button variant="destructive" onClick={() => setConfirming(true)}><Square />{lobby ? '关闭房间' : '提前结束'}</Button>
      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title={lobby ? '关闭这个房间？' : '提前结束这个房间？'}
        description={lobby ? '还没开局，关闭后不会有报告。' : '游戏会立刻停止，只生成已打部分的报告，不能恢复。'}
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirming(false)}>先不</Button>
          <Button variant="destructive" onClick={() => { setConfirming(false); onRun('abort'); }}>{lobby ? '关闭房间' : '提前结束'}</Button>
        </div>
      </Dialog>
    </div>
  );
}
