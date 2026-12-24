import { MODE_NAME, TIMING_NAME } from '@shared/engine/constants.ts';
import { OUTCOME_NAME, winnerText } from '@shared/report/labels.ts';
import type { PlayerSummary, Report } from '@shared/report/types.ts';
import { Download, Moon } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { GameSection } from '@/components/report/game-section.tsx';
import { DataTable } from '@/components/report/data-table.tsx';
import { RoleBadge } from '@/components/role-badge.tsx';
import { ErrorNote } from '@/components/shell.tsx';
import { Button } from '@/components/ui/button.tsx';
import { api, reportPath } from '@/lib/api.ts';
import { useLoad } from '@/lib/use-load.ts';
import { cn, formatDuration, formatTime } from '@/lib/utils.ts';

export function ReportPage() {
  const { roomId = '' } = useParams();
  const [query] = useSearchParams();
  const shareKey = query.get('k');
  const { data: report, error } = useLoad(() => api.report(roomId, shareKey), [roomId, shareKey]);

  return (
    <div className="mx-auto max-w-4xl px-4 py-6">
      <header className="mb-6 flex items-center gap-2">
        {shareKey ? <Brand /> : <Link to="/rooms"><Brand /></Link>}
      </header>
      {error && <ErrorNote>{error}</ErrorNote>}
      {!report && !error && <p className="text-muted">正在读取报告…</p>}
      {report && <Body report={report} markdownUrl={reportPath(roomId, shareKey, 'md')} />}
    </div>
  );
}

function Brand() {
  return <span className="flex items-center gap-2 font-display text-lg font-semibold"><Moon className="size-5 fill-moon text-moon" />AgentWolf</span>;
}

function Body({ report: r, markdownUrl }: { report: Report; markdownUrl: string }) {
  return (
    <main className="space-y-10">
      <section>
        <h1 className="text-3xl font-semibold">房间 {r.roomCode} 复盘</h1>
        <p className="mt-2 text-muted">
          {MODE_NAME[r.mode]}，{r.playerCount} 人，计时{TIMING_NAME[r.timing]}，打了 {r.games.length}/{r.gamesPerRoom} 局{r.aborted && '（提前结束）'}。
          {formatTime(r.startedAt)} 至 {formatTime(r.finishedAt)}，共 {formatDuration(r.finishedAt - r.startedAt)}。
        </p>
        <ol className="mt-5 grid gap-3 sm:grid-cols-2">
          {r.games.map((g) => (
            <li key={g.game}>
              <a href={`#game-${g.game}`} className="block rounded-xl border bg-card p-4 hover:bg-raised">
                <span className="text-sm text-muted">第 {g.game} 局 · {g.days} 天 · 种子 {g.seed}</span>
                <span className={cn('mt-1 block font-display text-xl font-semibold', g.winner === 'wolf' && 'text-wolf', g.winner === 'good' && 'text-villager')}>{winnerText(g.winner)}</span>
                {g.reason && <span className="text-sm text-muted">{g.reason}</span>}
              </a>
            </li>
          ))}
        </ol>
      </section>
      <section>
        <h2 className="mb-3 text-xl font-semibold">总战绩</h2>
        <Scoreboard report={r} />
      </section>
      {r.games.map((g) => <GameSection key={g.game} game={g} />)}
      <section className="flex flex-wrap gap-2 border-t pt-6">
        <Button variant="secondary" onClick={() => downloadJson(r)}><Download />下载 JSON</Button>
        <Button asChild variant="secondary"><a href={markdownUrl} download><Download />下载 Markdown</a></Button>
      </section>
    </main>
  );
}

function Scoreboard({ report: r }: { report: Report }) {
  const result = (p: PlayerSummary, game: number) => {
    const g = p.games.find((x) => x.game === game);
    return g && (
      <span className="flex items-center gap-1.5">
        <RoleBadge role={g.role} />
        <span className={cn('text-sm', g.outcome === 'win' ? 'text-moon' : 'text-muted')}>{OUTCOME_NAME[g.outcome]}</span>
      </span>
    );
  };
  return (
    <DataTable
      head={['座位', '名字', '模型', ...r.games.map((g) => `第 ${g.game} 局`), '存活天数', '超时', '托管过']}
      rows={r.players.map((p) => [
        p.seat, p.name, p.model ?? (p.isNpc ? 'NPC' : '未填'), ...r.games.map((g) => result(p, g.game)),
        p.games.map((g) => g.survivedDays).join(' / '), p.timeouts, p.everDelegated ? '是' : '否',
      ])}
    />
  );
}

function downloadJson(report: Report): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `agentwolf-${report.roomCode}.json`;
  link.click();
  URL.revokeObjectURL(url);
}
