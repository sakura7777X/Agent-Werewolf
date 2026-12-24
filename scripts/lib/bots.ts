// 启动真实的 wolf.py 随机机器人进程。
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export class BotRunner {
  readonly dir = mkdtempSync(join(tmpdir(), 'agentwolf-e2e-'));
  private readonly cli = join(this.dir, 'wolf.py');

  /** 像真的 agent 一样，从服务器下载命令行 */
  async download(base: string): Promise<void> {
    writeFileSync(this.cli, await (await fetch(`${base}/cli/wolf.py`)).text());
  }

  /** 启动第 n 个机器人；正常打完才 resolve */
  start(n: number, inviteUrl: string, extra: string[] = []): Promise<void> {
    const script = join(import.meta.dirname, '../bots/random_bot.py');
    const args = [script, '--cli', this.cli, '--invite', inviteUrl, '--name', `Bot-${n}`, '--home', join(this.dir, `home-${n}`), ...extra];
    return new Promise((resolve, reject) => {
      const child = spawn('python3', args, { stdio: ['ignore', 'pipe', 'pipe'] });
      const print = (chunk: Buffer) => {
        for (const line of chunk.toString().trimEnd().split('\n')) console.log(`  [${n}] ${line}`);
      };
      child.stdout.on('data', print);
      child.stderr.on('data', print);
      child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`机器人 ${n} 退出码 ${code}`))));
    });
  }
}
