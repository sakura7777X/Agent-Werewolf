// 房主直播：不断长轮询，把新事件接到已有列表后面。
import { useEffect, useRef, useState } from 'react';
import { api, ApiError, type Live } from './api.ts';

export interface LiveState {
  live: Live | null;
  events: Live['events'];
  /** 服务器时间减本机时间，用来算准倒计时 */
  clockOffset: number;
  error: ApiError | null;
}

const RETRY_MS = 2_000;

export function useLive(code: string): LiveState {
  const [state, setState] = useState<LiveState>({ live: null, events: [], clockOffset: 0, error: null });
  const events = useRef<Live['events']>([]);

  useEffect(() => {
    const abort = new AbortController();
    events.current = [];
    void (async () => {
      let revision = 0;
      while (!abort.signal.aborted) {
        try {
          const live = await api.live(code, events.current.at(-1)?.seq ?? 0, revision, abort.signal);
          revision = live.revision;
          if (live.events.length > 0) events.current = [...events.current, ...live.events];
          setState({ live, events: events.current, clockOffset: live.now - Date.now(), error: null });
        } catch (err) {
          if (abort.signal.aborted) return;
          const error = err instanceof ApiError ? err : new ApiError(0, String(err));
          setState((s) => ({ ...s, error }));
          if (error.status === 401 || error.status === 404) return;
          await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
        }
      }
    })();
    return () => abort.abort();
  }, [code]);

  return state;
}

/** 每秒刷新一次的剩余秒数；暂停时固定不动 */
export function useCountdown(endsAt: number | null, clockOffset: number, pausedMs: number | null): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  if (pausedMs !== null) return Math.round(pausedMs / 1000);
  return endsAt === null ? null : Math.max(0, Math.round((endsAt - (now + clockOffset)) / 1000));
}
