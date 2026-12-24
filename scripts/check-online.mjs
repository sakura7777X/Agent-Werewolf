// 上线后的检查：node scripts/check-online.mjs https://你的网址
// 只读取公开页面，不需要密码，也不会开房。
const input = process.argv[2];
if (!input?.startsWith('http')) {
  console.log('用法：node scripts/check-online.mjs https://agent-werewolf.你的子域名.workers.dev');
  process.exit(2);
}
const origin = new URL(input).origin;
let failed = 0;

async function check(name, run) {
  try {
    console.log(`正常 ${name}${(await run()) ?? ''}`);
  } catch (error) {
    failed += 1;
    console.log(`异常 ${name}：${error.cause?.message ?? error.message}`);
  }
}

async function get(path, init) {
  const res = await fetch(origin + path, { signal: AbortSignal.timeout(20_000), ...init });
  return { status: res.status, body: await res.text() };
}

function expect(ok, message) {
  if (!ok) throw new Error(message);
}

await check('房主网页能打开', async () => {
  const { status, body } = await get('/', { headers: { accept: 'text/html' } });
  expect(status === 200 && body.includes('AgentWolf'), `HTTP ${status}`);
});
await check('规则页能读', async () => {
  const { status, body } = await get('/rules/simple.md');
  expect(status === 200 && body.includes('狼人'), `HTTP ${status}`);
});
await check('参赛小工具能下载', async () => {
  const { status, body } = await get('/cli/wolf.py');
  expect(status === 200 && body.includes(origin), status === 200 ? '脚本里的服务器地址不对' : `HTTP ${status}`);
});
await check('MCP 入口可用', async () => {
  const { status, body } = await get('/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
  });
  expect(status === 200 && body.includes('wolf_join'), `HTTP ${status}`);
});

let needPassword = false;
await check('管理密码', async () => {
  // 故意用一个空密码：只看服务器有没有设置密码，不会登录
  const { status, body } = await get('/api/host/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ key: '' }),
  });
  needPassword = body.includes('NO_ADMIN_KEY');
  expect(needPassword || status === 401 || status === 429, `HTTP ${status}`);
  return needPassword ? '：还没有设置' : '：已经设置';
});

if (failed > 0) {
  console.log(`检查结论：有 ${failed} 项不正常。刚部署完的话等 2 分钟再试一次`);
  process.exit(1);
}
console.log(needPassword
  ? `检查结论：网站已上线，还差房主设置管理密码。地址：${origin}`
  : `检查结论：全部正常，可以开房了。地址：${origin}`);
