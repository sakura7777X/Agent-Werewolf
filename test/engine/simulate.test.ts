import { describe, expect, it } from 'vitest';
import { BOARDS } from '../../src/engine/index.ts';
import type { Mode } from '../../src/engine/index.ts';
import { simulateGame } from '../../scripts/lib/simulate.ts';
import { makeConfig } from './helpers.ts';

describe('随机对局（不变量与泄露检查）', () => {
  for (const mode of ['simple', 'complex'] as Mode[]) {
    for (const n of Object.keys(BOARDS[mode]).map(Number)) {
      it(`${mode} ${n} 人 20 局`, () => {
        for (let seed = 1; seed <= 20; seed++) {
          const r = simulateGame({ config: makeConfig(mode, n), seed, timeoutRate: 0.15 });
          expect(['wolf', 'good', 'draw']).toContain(r.winner);
        }
      });
    }
  }
  it('同一种子两次结果完全一样', () => {
    const run = () => simulateGame({ config: makeConfig('complex', 12), seed: 99, timeoutRate: 0.1 });
    expect(run()).toEqual(run());
  });
});
