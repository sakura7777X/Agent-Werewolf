// 端到端：先在另一个窗口 npm run dev，再运行
//   npm run e2e -- --mode complex --bots 9            9 个真实 wolf.py 进程打完一房两局
//   npm run e2e -- --mode simple --players 6 --bots 1 其余由 NPC 补齐
//   npm run e2e -- --vanish                           其中一个机器人中途失联，验证托管与恢复
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { winnerText } from '../src/report/labels.ts';
import { BotRunner } from './lib/bots.ts';
import { HostClient } from './lib/host-client.ts';

const { values } = parseArgs({
  options: {
    base: { type: 'string', default: 'http://localhost:8787' },
    key: { type: 'string', default: 'local-test' },
    mode: { type: 'string', default: 'complex' },
    players: { type: 'string', default: '9' },
    bots: { type: 'string', default: '9' },
    games: { type: 'string', default: '2' },
    vanish: { type: 'boolean', default: false },
  },
});

const players = Number(values.players);
const bots = Number(values.bots);
const runner = new BotRunner();
const host = new HostClient(values.base);
await host.login(values.key);

await runner.download(values.base);

const comeBack = join(runner.dir, 'come-back');
const room = await host.createRoom({ mode: values.mode, playerCount: players, gamesPerRoom: Number(values.games), npcFill: bots < players });
console.log(`房间 ${room.roomCode}：${values.mode} ${players} 人，${bots} 个命令行机器人`);

const started = Date.now();
const running = Array.from({ length: bots }, (_, i) => runner.start(i + 1, room.inviteUrl, values.vanish && i === 0 ? ['--vanish-until', comeBack] : []));
if (bots < players) {
  while ((await host.live(room.roomCode)).seats.length < bots) await new Promise((r) => setTimeout(r, 100));
  await host.control(room.roomCode, 'start');
}

let delegated = false;
let recovered = false;
const report = await host.waitForReport(room, (live) => {
  const missing = live.seats.find((x) => x.name === 'Bot-1');
  if (values.vanish && missing?.delegated && !delegated) {
    delegated = true;
    console.log(`Bot-1 已被托管（${live.view?.phaseLabel}），让它回来`);
    writeFileSync(comeBack, '');
  }
  if (delegated && missing && !missing.delegated) recovered = true;
});
await Promise.all(running);

const seconds = Math.round((Date.now() - started) / 1000);
console.log(`全部机器人正常退出，用时 ${seconds} 秒`);
for (const g of report.games) {
  const speeches = g.stats.speeches.reduce((n, x) => n + x.count, 0);
  const election = g.timeline.some((d) => d.sheriff.length > 0);
  const votes = g.timeline.flatMap((d) => [...d.sheriff, ...d.daytime]).filter((e) => e.kind === 'vote').length;
  console.log(`第 ${g.game} 局：${winnerText(g.winner)}（${g.reason}），${g.days} 天，发言 ${speeches} 段，投票 ${votes} 轮，警长竞选${election ? '有' : '无'}`);
}
console.log(`掉线托管：${delegated ? '发生过' : '无'}，恢复：${recovered ? '是' : '无'}；超时最多的玩家 ${Math.max(...report.players.map((p) => p.timeouts))} 次`);
if (report.games.length !== Number(values.games) || report.games.some((g) => g.winner === null)) throw new Error('没有打满局数');
if (values.vanish && !(delegated && recovered)) throw new Error('没有发生托管或恢复');
process.exit(0);
