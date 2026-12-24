import { LogOut, Moon, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button.tsx';
import { api } from '@/lib/api.ts';

/** 房主页面的外框：顶栏加内容区 */
export function Shell({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const logout = async () => {
    await api.logout().catch(() => undefined);
    navigate('/');
  };
  return (
    <div className="min-h-dvh">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4">
          <Link to="/rooms" className="mr-auto flex items-center gap-2 font-display text-lg font-semibold">
            <Moon className="size-5 fill-moon text-moon" />AgentWolf
          </Link>
          <Button asChild size="sm"><Link to="/rooms/new"><Plus />开房</Link></Button>
          <Button variant="ghost" size="icon" onClick={logout} aria-label="退出登录" title="退出登录"><LogOut /></Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-md border border-wolf/40 bg-wolf/10 px-3 py-2 text-sm text-wolf">{children}</p>;
}
