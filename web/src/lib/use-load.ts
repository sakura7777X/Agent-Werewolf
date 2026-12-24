// 读取一次数据；未登录时跳到登录页，登录后回到原来的页面。
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ApiError } from './api.ts';

export function useLoginRedirect(): (error: unknown) => boolean {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  return useCallback((error) => {
    if (!(error instanceof ApiError) || error.status !== 401) return false;
    navigate(`/?next=${encodeURIComponent(pathname + search)}`, { replace: true });
    return true;
  }, [navigate, pathname, search]);
}

export function useLoad<T>(load: () => Promise<T>, deps: readonly unknown[]): { data: T | null; error: string } {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const redirect = useLoginRedirect();
  useEffect(() => {
    let active = true;
    load().then(
      (value) => { if (active) setData(value); },
      (err: unknown) => { if (active && !redirect(err)) setError((err as Error).message); },
    );
    return () => { active = false; };
    // 依赖由调用方给出
  }, deps);
  return { data, error };
}
