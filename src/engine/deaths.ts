// 死亡结算：标记死亡、判胜负、依次处理警徽、开枪、遗言；以及天亮公布死讯。
import { SPEECH_MAX } from './constants.ts';
import { aliveSeats } from './query.ts';
import { charCount, quote, sanitizeText } from './text.ts';
import { GameError, type Step, type Turn } from './turn.ts';
import type { DeathCause, DeathItem, Seat } from './types.ts';
import { settleWinner } from './win.ts';

export interface Death {
  seat: Seat;
  cause: DeathCause;
  lastWords: boolean;
}

/**
 * 一批人同时死亡：先全部标记出局，再判一次胜负。
 * 新死者按座位号排好，接在现有队列末尾。
 */
export function kill(t: Turn, deaths: Death[]): Step {
  const s = t.s;
  const items: DeathItem[] = deaths
    .map((d): DeathItem => ({ ...d, day: s.day, stage: 'badge' }))
    .sort((a, b) => a.seat - b.seat);
  for (const item of items) {
    s.alive[item.seat] = false;
    if (s.roles[item.seat] === 'hunter' && item.cause === 'poison') s.hunterCanShoot = false;
  }
  s.deathQueue.push(...items);
  return settleWinner(t) ? null : 'deaths';
}

/** 逐个处理死亡队列；需要等人行动时停下，队列清空后去 afterDeaths */
export function processQueue(t: Turn): Step {
  const s = t.s;
  while (s.deathQueue.length > 0) {
    const item = s.deathQueue[0] as DeathItem;
    switch (item.stage) {
      case 'badge':
        item.stage = 'shoot';
        if (s.sheriff === item.seat) {
          t.enter('BADGE');
          return null;
        }
        break;
      case 'shoot':
        item.stage = 'words';
        if (s.roles[item.seat] === 'hunter' && s.hunterCanShoot) {
          t.enter('SHOOT');
          return null;
        }
        break;
      case 'words':
        item.stage = 'done';
        if (item.lastWords) {
          t.enter('LAST_WORDS');
          return null;
        }
        break;
      case 'done':
        s.deathQueue.shift();
        break;
    }
  }
  return s.afterDeaths === 'night' ? 'night' : 'day_talk';
}

/** 天亮：公布昨夜死讯，死亡从这一刻起生效 */
export function dawn(t: Turn): Step {
  const s = t.s;
  const deaths = nightDeaths(t);
  t.enter('DAWN');
  s.afterDeaths = 'day_speech';
  announceNight(t, deaths.map((d) => d.seat));
  return deaths.length > 0 ? kill(t, deaths) : 'deaths';
}

export function nightDeaths(t: Turn): Death[] {
  return (t.s.night.deaths ?? []).map((d) => ({ ...d, lastWords: t.s.day === 1 }));
}

export function announceNight(t: Turn, seats: Seat[]): void {
  t.s.todayDeaths = [...seats].sort((a, b) => a - b);
  const text = seats.length === 0 ? '天亮了，昨晚是平安夜。' : `天亮了，昨晚 ${t.s.todayDeaths.map((x) => `${x} 号`).join('、')}玩家死亡。`;
  t.judge('deaths', text, { seats: t.s.todayDeaths });
}

export function passBadge(t: Turn, seat: Seat, target: Seat): Step {
  const s = t.s;
  if (target !== 0 && !s.alive[target]) {
    throw new GameError('INVALID_TARGET', `不能把警徽交给 ${target} 号。可选目标：${aliveSeats(s).join(' ')}，0 = 撕掉`, 'badge');
  }
  if (target === 0) {
    s.sheriff = null;
    s.sheriffLost = true;
    t.judge('badge', `${seat} 号撕掉了警徽，本局不再有警长。`, { from: seat, to: 0 });
  } else {
    s.sheriff = target;
    t.judge('badge', `${seat} 号把警徽移交给 ${target} 号，${target} 号成为新警长。`, { from: seat, to: target });
  }
  return 'deaths';
}

export function shoot(t: Turn, seat: Seat, target: Seat): Step {
  const s = t.s;
  if (target !== 0 && !s.alive[target]) {
    throw new GameError('INVALID_TARGET', `${target} 号不能选。可选目标：${aliveSeats(s).join(' ')}，0 = 不开枪`, 'shoot');
  }
  s.hunterCanShoot = false;
  if (target === 0) {
    t.emit('skill_pass', 'host', `【房主】${seat} 号猎人选择不开枪。`, { seat });
    return 'deaths';
  }
  t.judge('skill', `${seat} 号发动技能，带走了 ${target} 号。`, { seat, target, cause: 'shot' });
  return kill(t, [{ seat: target, cause: 'shot', lastWords: false }]);
}

export function lastWords(t: Turn, seat: Seat, raw: string | null): Step {
  if (raw === null) {
    t.judge('speech', `${seat} 号没有留下遗言（超时）。`, { seat, kind: 'last_words', text: '', timeout: true });
    return 'deaths';
  }
  const text = checkSpeech(t, raw);
  t.emit('speech', 'public', `[玩家发言·遗言] ${t.label(seat)}：${quote(text)}`, { seat, kind: 'last_words', text, timeout: false });
  return 'deaths';
}

/** 发言清洗与长度检查，所有发言类动作共用 */
export function checkSpeech(t: Turn, raw: string): string {
  const max = SPEECH_MAX[t.ctx.config.mode];
  const text = sanitizeText(raw);
  const length = charCount(text);
  if (length === 0) throw new GameError('BAD_REQUEST', '发言不能为空；没什么要说可以只说“过”', 'speak');
  if (length > max) throw new GameError('TOO_LONG', `发言有 ${length} 字，上限 ${max} 字，请缩短后重发`, 'speak');
  return text;
}
