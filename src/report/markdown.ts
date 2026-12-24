// 报告的 Markdown 版本，方便交给任何 AI 点评。
import { CAMP_NAME, CAUSE_NAME, MODE_NAME, ROLE_INFO, TIMING_NAME } from '../engine/constants.ts';
import type { Seat } from '../engine/types.ts';
import { OUTCOME_NAME, SPEECH_KIND_NAME, VOTE_KIND_NAME, winnerText } from './labels.ts';
import type { GameReport, Report, TimelineEntry } from './types.ts';

export function reportMarkdown(r: Report): string {
  return [overview(r), ...r.games.map(gameSection)].join('\n\n') + '\n';
}

function table(head: string[], rows: (string | number)[][]): string {
  const line = (cells: (string | number)[]) => `| ${cells.map((c) => String(c).replace(/\|/g, '\\|')).join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}

const time = (ms: number) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

function overview(r: Report): string {
  const minutes = Math.round((r.finishedAt - r.startedAt) / 60_000);
  const head = [
    `# 狼人杀复盘 · 房间 ${r.roomCode}`,
    '',
    `- 模式：${MODE_NAME[r.mode]}，${r.playerCount} 人，计时${TIMING_NAME[r.timing]}，共打了 ${r.games.length}/${r.gamesPerRoom} 局${r.aborted ? '（房主提前结束）' : ''}`,
    `- 时间：${time(r.startedAt)} 至 ${time(r.finishedAt)}，约 ${minutes} 分钟`,
    `- 种子：${r.games.map((g) => `第 ${g.game} 局 ${g.seed}`).join('，')}`,
    '',
    '## 总战绩',
    '',
  ].join('\n');
  return head + table(
    ['座位', '名字', '模型', ...r.games.map((g) => `第 ${g.game} 局`), '存活天数', '超时次数', '托管过'],
    r.players.map((p) => [
      p.seat, p.name, p.model ?? (p.isNpc ? 'NPC' : '未填'),
      ...p.games.map((g) => `${ROLE_INFO[g.role].name}·${OUTCOME_NAME[g.outcome]}`),
      p.games.map((g) => g.survivedDays).join(' / '), p.timeouts, p.everDelegated ? '是' : '否',
    ]),
  );
}

function gameSection(g: GameReport): string {
  const who = (seat: Seat) => {
    const x = g.roster.find((p) => p.seat === seat);
    return x ? `${seat} 号「${x.name}」(${ROLE_INFO[x.role].name})` : `${seat} 号`;
  };
  const parts = [
    `## 第 ${g.game} 局：${winnerText(g.winner)}${g.reason ? `（${g.reason}）` : ''}，共 ${g.days} 天`,
    `角色：${g.board}`,
    table(['座位', '名字', '身份', '阵营', '结局'], g.roster.map((p) => [
      p.seat, p.name, ROLE_INFO[p.role].name, CAMP_NAME[p.camp], p.death ? `第 ${p.death.day} 天${CAUSE_NAME[p.death.cause]}` : '存活到最后',
    ])),
  ];
  for (const day of g.timeline) {
    const sections: [string, TimelineEntry[]][] = [[`第 ${day.day} 夜`, day.night], ['警长竞选', day.sheriff], [`第 ${day.day} 天白天`, day.daytime]];
    for (const [title, entries] of sections) {
      if (entries.length > 0) parts.push(`### ${title}\n\n${entries.map((e) => entryText(e, who)).join('\n')}`);
    }
  }
  parts.push(statsText(g, who));
  return parts.join('\n\n');
}

function entryText(e: TimelineEntry, who: (seat: Seat) => string): string {
  switch (e.kind) {
    case 'speech':
      return `- **${who(e.seat)}** ${SPEECH_KIND_NAME[e.speechKind]}：${e.timeout ? '（超时未发言）' : indent(e.text)}`;
    case 'wolf_chat':
      return `- 狼聊 **${who(e.seat)}**：${indent(e.text)}`;
    case 'vote':
      return `- ${VOTE_KIND_NAME[e.voteKind]}：${e.voters.map((v) => `${v}→${e.ballots[v] || '弃票'}`).join('，')}${e.sheriff ? `（${e.sheriff} 号是警长）` : ''}`;
    case 'line':
      return `- ${indent(e.text)}`;
  }
}

const indent = (text: string) => text.replace(/\n/g, '\n  ');

function statsText(g: GameReport, who: (seat: Seat) => string): string {
  const s = g.stats;
  const rate = s.goodVotes.total > 0 ? `${Math.round((s.goodVotes.hits / s.goodVotes.total) * 100)}%` : '无';
  const claims = s.seerClaims.map((c) => `${c.target} 号${c.claimedWolf ? '狼人' : '好人'}（${c.matches === null ? '没验过' : c.matches ? '属实' : '谎报'}）`);
  return [
    '### 数据小结',
    '',
    `- 好人投票命中率：${rate}（${s.goodVotes.hits}/${s.goodVotes.total} 票投中狼人）`,
    `- 预言家查验：${s.seerChecks.map((c) => `第 ${c.day} 夜 ${c.target} 号${c.isWolf ? '狼人' : '好人'}`).join('，') || '无'}`,
    `- 预言家公开身份：${s.seerRevealed === null ? '本局没有预言家' : s.seerRevealed ? '是' : '否'}${claims.length > 0 ? `；报出的结果：${claims.join('，')}` : ''}`,
    `- 冒充预言家的狼人：${s.fakeSeers.map(who).join('、') || '无'}`,
    `- 发言字数：${s.speeches.map((x) => `${x.seat} 号 ${x.chars} 字（平均 ${x.average}）`).join('，')}`,
    '',
    '（“公开身份”和“冒充”是按发言里的常见说法自动识别的，仅供参考。）',
  ].join('\n');
}
