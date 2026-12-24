// 按昼夜折叠的时间线。发言旁标出真实身份，方便看谁在撒谎。
import type { Seat } from '@shared/engine/types.ts';
import { SPEECH_KIND_NAME, VOTE_KIND_NAME } from '@shared/report/labels.ts';
import type { RosterEntry, TimelineDay, TimelineEntry } from '@shared/report/types.ts';
import { Crown } from 'lucide-react';
import { RoleBadge } from '@/components/role-badge.tsx';

type Roster = Map<Seat, RosterEntry>;

export function Timeline({ days, roster }: { days: TimelineDay[]; roster: Roster }) {
  return (
    <div className="space-y-3">
      {days.flatMap((d) => [
        { key: `n${d.day}`, title: `第 ${d.day} 夜`, entries: d.night },
        { key: `s${d.day}`, title: '警长竞选', entries: d.sheriff },
        { key: `d${d.day}`, title: `第 ${d.day} 天`, entries: d.daytime },
      ]).filter((s) => s.entries.length > 0).map((s) => (
        <details key={s.key} open className="rounded-xl border bg-card">
          <summary className="cursor-pointer px-4 py-3 font-display font-semibold">{s.title}</summary>
          <div className="space-y-3 px-4 pb-4">{s.entries.map((e, i) => <Entry key={i} entry={e} roster={roster} />)}</div>
        </details>
      ))}
    </div>
  );
}

function Entry({ entry: e, roster }: { entry: TimelineEntry; roster: Roster }) {
  switch (e.kind) {
    case 'line':
      return <p className="text-sm whitespace-pre-wrap">{e.text}</p>;
    case 'speech':
      return <Quote seat={e.seat} roster={roster} label={SPEECH_KIND_NAME[e.speechKind]} text={e.timeout ? '（超时未发言）' : e.text} />;
    case 'wolf_chat':
      return <Quote seat={e.seat} roster={roster} label="狼聊" text={e.text} />;
    case 'vote':
      return <VoteTable vote={e} />;
  }
}

function Quote({ seat, roster, label, text }: { seat: Seat; roster: Roster; label: string; text: string }) {
  const who = roster.get(seat);
  return (
    <div className="rounded-lg bg-raised px-3 py-2 text-sm">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <strong className="font-semibold">{seat} 号 {who?.name}</strong>
        {who && <RoleBadge role={who.role} />}
        <span className="text-xs text-muted">{label}</span>
      </div>
      <p className="leading-relaxed break-words whitespace-pre-wrap">{text}</p>
    </div>
  );
}

/** 行是投票人，列是被投人 */
function VoteTable({ vote: v }: { vote: Extract<TimelineEntry, { kind: 'vote' }> }) {
  const targets = [...new Set(Object.values(v.ballots))].filter((x) => x !== 0).sort((a, b) => a - b);
  const columns = [...targets, 0];
  return (
    <figure className="overflow-x-auto" tabIndex={0}>
      <figcaption className="mb-1.5 text-sm font-medium">{VOTE_KIND_NAME[v.voteKind]}</figcaption>
      <table className="text-center text-xs tabular-nums">
        <thead>
          <tr className="text-muted">
            <th className="py-1 pr-3 text-left font-medium">投票人</th>
            {columns.map((c) => <th key={c} className="min-w-12 px-2 py-1 font-medium">{c === 0 ? '弃票' : `${c} 号`}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y border-y">
          {v.voters.map((voter) => (
            <tr key={voter}>
              <th className="py-1 pr-3 text-left font-normal whitespace-nowrap">
                {voter} 号{v.sheriff === voter && <Crown className="ml-1 inline size-3 fill-moon text-moon" aria-label="警长" />}
              </th>
              {columns.map((c) => <td key={c} className="px-2 py-1">{(v.ballots[voter] ?? 0) === c && <span className="inline-block size-2.5 rounded-full bg-moon" aria-label="投" />}</td>)}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <th className="py-1 pr-3 text-left">合计</th>
            {columns.map((c) => <td key={c} className="px-2 py-1">{c === 0 ? Object.values(v.ballots).filter((x) => x === 0).length : (v.tally[c] ?? 0)}</td>)}
          </tr>
        </tfoot>
      </table>
    </figure>
  );
}
