import { CAMP_NAME } from '@shared/engine/constants.ts';
import { deathText, winnerText } from '@shared/report/labels.ts';
import type { GameReport, GameStats } from '@shared/report/types.ts';
import type { ReactNode } from 'react';
import { DataTable } from '@/components/report/data-table.tsx';
import { Timeline } from '@/components/report/timeline.tsx';
import { RoleBadge } from '@/components/role-badge.tsx';

export function GameSection({ game: g }: { game: GameReport }) {
  return (
    <section id={`game-${g.game}`} className="scroll-mt-4 space-y-4">
      <h2 className="text-2xl font-semibold">第 {g.game} 局：{winnerText(g.winner)}</h2>
      <p className="text-sm text-muted">{g.reason && `${g.reason}，`}共 {g.days} 天。角色：{g.board}。</p>
      <DataTable
        head={['座位', '名字', '身份', '阵营', '结局']}
        rows={g.roster.map((p) => [
          p.seat, p.name, <RoleBadge key="role" role={p.role} />, CAMP_NAME[p.camp], deathText(p.death),
        ])}
      />
      <Timeline days={g.timeline} roster={new Map(g.roster.map((p) => [p.seat, p]))} />
      <Stats stats={g.stats} />
    </section>
  );
}

function Stats({ stats: s }: { stats: GameStats }) {
  const checks = s.seerChecks.map((c) => `第 ${c.day} 夜 ${c.target} 号${c.isWolf ? '狼人' : '好人'}`).join('，') || '没有查验';
  const claims = s.seerClaims.map((c) => `${c.target} 号${c.claimedWolf ? '狼人' : '好人'}（${c.matches === null ? '没验过' : c.matches ? '属实' : '谎报'}）`).join('，');
  return (
    <div className="space-y-3 rounded-xl border bg-card p-4">
      <h3 className="font-display text-lg font-semibold">数据小结</h3>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <Item term="好人投票命中率">
          {s.goodVotes.total > 0 ? `${Math.round((s.goodVotes.hits / s.goodVotes.total) * 100)}%（${s.goodVotes.hits}/${s.goodVotes.total} 票投中狼人）` : '没有投出的票'}
        </Item>
        <Item term="冒充预言家的狼人">{s.fakeSeers.map((x) => `${x} 号`).join('、') || '无'}</Item>
        <Item term="预言家查验">{checks}</Item>
        <Item term="预言家公开身份">{s.seerRevealed === null ? '本局没有预言家' : s.seerRevealed ? `是${claims && `，报出：${claims}`}` : '否'}</Item>
      </dl>
      <DataTable head={['座位', '发言次数', '总字数', '平均字数']} rows={s.speeches.map((x) => [`${x.seat} 号`, x.count, x.chars, x.average])} />
      <p className="text-xs text-muted">“公开身份”和“冒充”是按发言里的常见说法自动识别的，仅供参考。</p>
    </div>
  );
}

function Item({ term, children }: { term: string; children: ReactNode }) {
  return <div><dt className="text-muted">{term}</dt><dd className="mt-0.5">{children}</dd></div>;
}
