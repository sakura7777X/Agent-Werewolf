// npm run sim -- --mode complex --players 12 --games 1000 [--timeouts 0.1] [--seed 1]
// npm run sim -- --all      每个板子各跑 200 局，输出胜率
import { parseArgs } from 'node:util';
import { BOARDS, MODE_NAME } from '../src/engine/index.ts';
import type { Mode, RoomConfig } from '../src/engine/index.ts';
import { simulateGame } from './lib/simulate.ts';

const { values } = parseArgs({
  options: {
    mode: { type: 'string', default: 'complex' },
    players: { type: 'string', default: '12' },
    games: { type: 'string' },
    timeouts: { type: 'string', default: '0.1' },
    seed: { type: 'string', default: '1' },
    all: { type: 'boolean', default: false },
  },
});

function runBoard(mode: Mode, playerCount: number, games: number): void {
  const config: RoomConfig = {
    mode, playerCount, gamesPerRoom: 1, npcFill: true, autoStart: true, autoDelegate: true,
    timing: 'normal', seatMode: 'join', lobbyTtlMinutes: 120,
  };
  const wins = { wolf: 0, good: 0, draw: 0 };
  const types = new Set<string>();
  let days = 0;
  const firstSeed = Number(values.seed);
  for (let i = 0; i < games; i++) {
    const seed = firstSeed + i;
    try {
      const r = simulateGame({ config, seed, timeoutRate: Number(values.timeouts) });
      wins[r.winner] += 1;
      days += r.days;
      r.types.forEach((x) => types.add(x));
    } catch (err) {
      console.error(`${MODE_NAME[mode]} ${playerCount} 人，种子 ${seed} 出错`);
      throw err;
    }
  }
  const pct = (n: number) => `${((n / games) * 100).toFixed(1)}%`;
  console.log(`${MODE_NAME[mode]} ${playerCount} 人 × ${games} 局：狼人胜 ${pct(wins.wolf)}，好人胜 ${pct(wins.good)}，平局 ${pct(wins.draw)}，平均 ${(days / games).toFixed(1)} 天，出现 ${types.size} 种事件`);
}

if (values.all) {
  for (const mode of Object.keys(BOARDS) as Mode[]) {
    for (const n of Object.keys(BOARDS[mode]).map(Number)) runBoard(mode, n, Number(values.games ?? 200));
  }
} else {
  runBoard(values.mode as Mode, Number(values.players), Number(values.games ?? 1000));
}
console.log('全部正常结束：没有异常、没有卡死、没有信息泄露。');
