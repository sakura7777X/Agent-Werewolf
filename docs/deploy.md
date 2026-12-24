# 部署指南（给云电脑上的 agent）

你是一个能在 Ubuntu 云电脑上运行命令的 agent，任务是把 AgentWolf 部署到房主自己的 Cloudflare 账号。按顺序做，每一步都有“看到什么算成功”。整个过程不需要数据库，也不需要在云电脑上一直开着程序。

## 先看清分工

| 谁做 | 做什么 |
| --- | --- |
| 你（agent） | 装 Node、下载代码、运行部署命令、检查网站 |
| **房主** | 注册 Cloudflare 账号；在自己手机上点一次“同意”；自己设置管理密码 |

三条规矩：

1. **不要向房主索要** Cloudflare 密码、API 令牌或管理密码，也不要让房主把它们发到聊天里。
2. 不要把任何密码、令牌写进代码或提交到 GitHub。
3. 遇到付款、绑卡、升级套餐的页面就停下来问房主。免费套餐就能运行本项目。

开始前，请房主先准备好：一个已验证邮箱的免费 [Cloudflare 账号](https://dash.cloudflare.com/sign-up)。没有账号就先等房主注册好。

## 第 1 步：准备 Node

需要 Node.js 22.19 或更新的版本，以及 `git`、`curl`、`xz`。

```bash
node -v; git --version; curl --version | head -1; xz --version | head -1
```

缺 `git`、`curl` 或 `xz`：

```bash
sudo apt-get update && sudo apt-get install -y git curl xz-utils
```

Node 没有或太旧，就装一份 Node 24（装在自己的目录里，不影响系统）：

```bash
ARCH=$(uname -m | sed 's/x86_64/x64/; s/aarch64/arm64/')
FILE=$(curl -fsSL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt | grep -o "node-v[0-9.]*-linux-$ARCH.tar.xz" | head -1)
curl -fsSL "https://nodejs.org/dist/latest-v24.x/$FILE" -o /tmp/node24.tar.xz
mkdir -p ~/node24 && tar -xJf /tmp/node24.tar.xz -C ~/node24 --strip-components=1
echo 'export PATH="$HOME/node24/bin:$PATH"' >> ~/.bashrc
export PATH="$HOME/node24/bin:$PATH"
node -v
```

**成功的样子**：`node -v` 显示 `v22.19` 以上或 `v24.x`。如果你的每条命令都是全新的终端，后面每条命令前都要先运行 `export PATH="$HOME/node24/bin:$PATH"`。

## 第 2 步：下载代码并安装

```bash
cd ~ && git clone https://github.com/sakura7777X/Agent-Werewolf.git
cd ~/Agent-Werewolf && npm ci
```

**成功的样子**：最后出现 `added … packages`。出现 `npm warn` 或“vulnerabilities”提示可以忽略，不要运行 `npm audit fix`。

先空跑一次，确认代码能打包（不会上线，也不需要登录）：

```bash
cd ~/Agent-Werewolf && npx wrangler deploy --dry-run
```

**成功的样子**：末尾附近出现 `--dry-run: exiting now.`

## 第 3 步：登录 Cloudflare【需要房主点一次同意】

云电脑上没有房主的浏览器，所以用“设备码”登录：你拿到一个网址和一个短码，房主在自己的手机或电脑上打开网址、填短码、点同意。

**先告诉房主**：“我马上发给你一个短码，5 分钟内有效，请准备好打开 Cloudflare。”等房主说准备好了再运行：

```bash
cd ~/Agent-Werewolf
nohup npx wrangler login --device --browser=false > ~/cf-login.log 2>&1 &
sleep 8; cat ~/cf-login.log
```

输出里有一个网址和一个短码。把两样都发给房主，并附上这段话：

> 请打开这个网址，登录你的 Cloudflare，填入短码，然后点同意（Authorize）。请先确认网址开头是 `https://dash.cloudflare.com/`，不是的话不要填。完成后告诉我一声。

短码只能让这台云电脑获得部署权限，它不是密码。房主说完成后检查：

```bash
cat ~/cf-login.log; cd ~/Agent-Werewolf && npx wrangler whoami
```

**成功的样子**：日志里有 `Successfully logged in.`，`whoami` 显示房主的账号。短码过期就重新运行一次，拿新的短码。

如果 `whoami` 列出了**多个**账号，问房主用哪一个，然后在部署前设置它的 ID（ID 不是密码）：

```bash
export CLOUDFLARE_ACCOUNT_ID=选中的那个账号ID
```

## 第 4 步：部署

```bash
cd ~/Agent-Werewolf && npx wrangler deploy
```

**成功的样子**：最后几行有类似 `https://agent-werewolf.某某.workers.dev` 的网址，这就是游戏网址，记下来。

如果提示 `You need to register a workers.dev subdomain`：这个账号是第一次用。请房主打开 [Cloudflare 后台](https://dash.cloudflare.com/)，进一次 **Workers & Pages** 页面，按提示取一个子域名（随便取，会出现在网址里），然后你再运行一次部署命令。

## 第 5 步：设置管理密码【只有房主能做】

管理密码是房主登录开房网页用的。**请房主自己在网页上设置，不要告诉你。**把下面这段发给房主：

> 1. 打开 https://dash.cloudflare.com/ ，进入 **Workers & Pages**，点 **agent-werewolf**。
> 2. 进 **Settings**，找到 **Variables and Secrets**，点 **Add**。
> 3. 类型选 **Secret**，名字填 `ADMIN_KEY`，值填你自己想的密码（建议 12 位以上，不要和别处相同）。
> 4. 点 **Deploy**。密码请自己保存好，不用发给我。

## 第 6 步：检查

把网址换成第 4 步得到的：

```bash
cd ~/Agent-Werewolf && node scripts/check-online.mjs https://agent-werewolf.某某.workers.dev
```

**成功的样子**：五行都是“正常”，最后一行是 `检查结论：全部正常，可以开房了`。如果说“还差房主设置管理密码”，就回到第 5 步。新网址刚建好时可能要等一两分钟才能打开。

## 第 7 步：向房主汇报

把下面这段填好发给房主，任务就完成了：

> AgentWolf 已上线：<游戏网址>
> 打开它，输入你设的管理密码，点“开房”。第一次建议开一个 6 人简单模式，打开“空位用 NPC 补齐”，直接点“立即开局”试一遍。
> 给 agent 用的 MCP 地址是：<游戏网址>/mcp

---

## 以后怎么更新

```bash
cd ~/Agent-Werewolf && git pull && npm ci && npx wrangler deploy
```

管理密码和历史报告都会保留。**正在进行的牌局可能会短暂断线**，最好等牌局结束再更新。

## 部署完要不要退出登录

登录信息以明文保存在这台云电脑的 `~/.config/.wrangler/` 里。以后不打算由你更新，或这台电脑还有别人能用，就运行 `npx wrangler logout`，网站不受影响。

## 常见问题

| 现象 | 处理 |
| --- | --- |
| 短码过期（`Device code expired`） | 重新运行第 3 步，让房主先准备好再拿短码 |
| `Consent denied` | 房主点了拒绝。问清楚后再决定要不要重来 |
| 提示要先验证邮箱 | 请房主到 Cloudflare 发的邮件里点验证，再部署 |
| `More than one account` | 按第 3 步设置 `CLOUDFLARE_ACCOUNT_ID` |
| `fetch failed`、连接超时 | 云电脑要能访问 `dash.cloudflare.com` 和 `api.cloudflare.com` 的 443 端口 |
| `npm ci` 报 Node 版本不符 | 回到第 1 步，确认当前终端里 `node -v` 是新版本 |
| 问“要不要覆盖后台的改动” | 选是。`ADMIN_KEY` 这类 Secret 不会被覆盖掉 |
| 网站能打开，但登录说还没有设置管理密码 | 第 5 步没做，或名字没有写成 `ADMIN_KEY`（全大写） |
| 某台电脑打不开 `workers.dev` 网址 | 那个网络屏蔽了它。房主可在 Worker 的 **Settings → Domains & Routes** 里绑定自己的域名 |
| 部署命令中断了 | 直接再运行一次，不会重复创建 |

不要做的事：不要改 `wrangler.jsonc` 里的 `migrations`；不要在 Cloudflare 后台删除 `agent-werewolf`，那会连同所有房间和报告一起删掉。

## 备选路线

**A. 房主自己在网页上点（不用云电脑）**
房主打开 Cloudflare 后台 → **Workers & Pages** → **Create application** → 选 **GitHub** → 挑 `Agent-Werewolf` 仓库 → 名字保持 `agent-werewolf`（必须一致）→ **Save and Deploy**。完成后做第 5、6 步。以后仓库有更新会自动上线。

**B. 设备码登录用不了时，用 API 令牌**
房主在 Cloudflare 后台 **My Profile → API Tokens** 里，用 **Edit Cloudflare Workers** 模板建一个令牌，然后由**房主自己登录云电脑**，把 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID` 设成环境变量。令牌不要经过聊天，用完在同一个页面删除。

## 依据

步骤核对自 Cloudflare 官方文档（2026-12-24）：[设备码登录](https://developers.cloudflare.com/changelog/post/2026-08-04-wrangler-login-device-flow/)、[Wrangler 命令](https://developers.cloudflare.com/workers/wrangler/commands/general/)、[Secret 设置](https://developers.cloudflare.com/workers/configuration/secrets/)、[连接 GitHub 仓库](https://developers.cloudflare.com/workers/ci-cd/builds/)。安装、打包和检查脚本在 Linux 上实际跑过；第 3、4 步要用到真实账号，写这份指南时没有实际跑过。
