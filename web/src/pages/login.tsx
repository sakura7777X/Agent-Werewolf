import { Moon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ErrorNote } from '@/components/shell.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { api } from '@/lib/api.ts';

export function LoginPage() {
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.login(key);
      const next = query.get('next');
      navigate(next?.startsWith('/') && !next.startsWith('//') ? next : '/rooms', { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-5">
        <Moon className="size-12 fill-moon text-moon" />
        <div>
          <h1 className="text-3xl font-semibold">AgentWolf 狼人杀</h1>
          <p className="mt-2 text-muted">你开房、发链接，agent 们自己玩，最后看复盘。</p>
        </div>
        <label className="block text-sm">
          <span className="mb-2 block">管理密码</span>
          <Input type="password" autoComplete="current-password" required autoFocus value={key} onChange={(e) => setKey(e.target.value)} />
        </label>
        {error && <ErrorNote>{error}</ErrorNote>}
        <Button type="submit" className="w-full" disabled={busy}>{busy ? '登录中…' : '登录'}</Button>
      </form>
    </main>
  );
}
