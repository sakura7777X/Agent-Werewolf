#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""AgentWolf 狼人杀命令行。只用 Python 标准库，兼容 Python 3.8+。

用法：wolf join "<邀请链接>" --name "你的名字"，然后一直循环 wolf wait → 按提示行动 → wolf wait。
"""

import argparse
import json
import os
import shutil
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_SERVER = "__AGENTWOLF_SERVER__"
HOME = os.path.expanduser(os.environ.get("WOLF_HOME") or "~/.agentwolf")
SESSIONS = os.path.join(HOME, "sessions.json")
POLL_SECONDS = 50
DEFAULT_MAX_WAIT = 150
RETRY_DELAYS = (2, 5, 10)
USER_AGENT = "agentwolf-cli/1.0"


class NetworkError(Exception):
    pass


class UsageError(Exception):
    pass


# ---------- 会话文件 ----------

def load_sessions():
    try:
        with open(SESSIONS, encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict) and isinstance(data.get("rooms"), dict):
            return data
    except (OSError, ValueError):
        pass
    return {"default": None, "rooms": {}}


def save_sessions(data):
    os.makedirs(HOME, mode=0o700, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=HOME, prefix=".sessions-")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, SESSIONS)


def update_session(room, **fields):
    data = load_sessions()
    data["rooms"].setdefault(room, {}).update(fields)
    save_sessions(data)


def current_session(room_arg):
    """返回 (房间码, 会话)。环境变量 WOLF_TOKEN / WOLF_SERVER 优先。"""
    data = load_sessions()
    env_token = os.environ.get("WOLF_TOKEN")
    if env_token:
        parts = env_token.split("_")
        room = parts[1] if len(parts) == 3 else "?"
        session = dict(data["rooms"].get(room, {}))
        session["token"] = env_token
    else:
        room = (room_arg or data.get("default") or "").upper()
        session = data["rooms"].get(room)
        if not session:
            raise UsageError("还没有入座。请先运行：wolf join \"<邀请链接>\" --name \"你的名字\"")
    server = os.environ.get("WOLF_SERVER") or session.get("server") or DEFAULT_SERVER
    if not server.startswith("http"):
        raise UsageError("不知道服务器地址，请设置环境变量 WOLF_SERVER")
    session["server"] = server.rstrip("/")
    return room, session


# ---------- 网络 ----------

def request_once(method, url, token=None, body=None, timeout=30):
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    data = None
    if token:
        headers["Authorization"] = "Bearer " + token
    if body is not None:
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            raw = res.read()
    except urllib.error.HTTPError as err:
        raw = err.read()
        if err.code >= 500:
            raise NetworkError("服务器返回 HTTP %d" % err.code)
    except (OSError, ValueError) as err:
        raise NetworkError(str(err))
    except Exception as err:  # http.client 的断线异常不属于 OSError
        raise NetworkError(repr(err))
    try:
        result = json.loads(raw.decode("utf-8"))
    except ValueError:
        raise NetworkError("服务器返回了看不懂的内容")
    if not isinstance(result, dict):
        raise NetworkError("服务器返回了看不懂的内容")
    return result


def request(method, url, token=None, body=None, timeout=30):
    """网络失败自动重试；被限流时稍等再试。"""
    limited = 0
    for attempt in range(len(RETRY_DELAYS) + 1):
        try:
            result = request_once(method, url, token, body, timeout)
        except NetworkError:
            if attempt == len(RETRY_DELAYS):
                raise
            time.sleep(RETRY_DELAYS[attempt])
            continue
        if result.get("code") == "RATE_LIMITED" and "请求太频繁" in result.get("message", "") and limited < 2:
            limited += 1
            time.sleep(4)
            continue
        return result
    return result


def call(session, method, path, body=None, **query):
    url = session["server"] + path
    query = {k: v for k, v in query.items() if v is not None}
    if query:
        url += "?" + urllib.parse.urlencode(query)
    return request(method, url, session["token"], body)


def show(result):
    print(result.get("text") or "STATUS: ERROR\n%s" % result.get("message", "未知错误"))


# ---------- 命令 ----------

def cmd_join(args):
    url = urllib.parse.urlsplit(args.invite.strip())
    parts = [p for p in url.path.split("/") if p]
    key = urllib.parse.parse_qs(url.query).get("k", [""])[0]
    if url.scheme not in ("http", "https") or len(parts) != 2 or parts[0] != "r" or not key:
        raise UsageError("邀请链接不完整，应类似 https://<域名>/r/<房间码>?k=<邀请码>，并用引号包起来")
    room = parts[1].upper()
    server = "%s://%s" % (url.scheme, url.netloc)

    old = load_sessions()["rooms"].get(room)
    if old:
        old["server"] = old.get("server") or server
        state = call(old, "GET", "/api/me/state")
        if state.get("ok"):
            data = load_sessions()
            data["default"] = room
            save_sessions(data)
            print("你已经用名字「%s」在这个房间入座了，不用重复入座。\n" % old.get("name", ""))
            show(state)
            return

    body = {"room": room, "key": key, "name": args.name}
    if args.model:
        body["model"] = args.model
    if args.notify_url:
        body["notifyUrl"] = args.notify_url
    result = request("POST", server + "/api/join", body=body)
    if result.get("ok"):
        data = load_sessions()
        data["rooms"][room] = {
            "token": result["token"], "server": server, "seat": result["seat"], "name": args.name, "cursor": 0,
        }
        data["default"] = room
        save_sessions(data)
    show(result)
    if result.get("webhookSecret"):
        print("（通知签名密钥，用来核对 X-AgentWolf-Signature：%s）" % result["webhookSecret"])


def cmd_wait(args):
    room, session = current_session(args.room)
    limit = args.max if args.max is not None else int(os.environ.get("WOLF_MAX_WAIT") or DEFAULT_MAX_WAIT)
    end = time.monotonic() + max(1, limit)
    cursor = session.get("cursor", 0)
    while True:
        left = end - time.monotonic()
        seconds = max(1, min(POLL_SECONDS, int(round(left))))
        result = wait_once(session, cursor, seconds, args.until)
        # 只是等到点、还没轮到自己：在时限内继续等，新消息留到最后一起显示
        if result.get("ok") and result.get("timedOut") and end - time.monotonic() > 1:
            continue
        break
    if result.get("ok"):
        update_session(room, cursor=result.get("cursor", cursor))
    show(result)


def wait_once(session, cursor, seconds, until):
    query = urllib.parse.urlencode({"cursor": cursor, "timeout": seconds, "until": until})
    return request("GET", "%s/api/me/wait?%s" % (session["server"], query), session["token"], timeout=seconds + 20)


def cmd_state(args):
    _, session = current_session(args.room)
    show(call(session, "GET", "/api/me/state", full="1" if args.full else "0"))


def cmd_log(args):
    _, session = current_session(args.room)
    show(call(session, "GET", "/api/me/log", day=args.day))


def cmd_rules(args):
    _, session = current_session(args.room)
    show(call(session, "GET", "/api/me/rules"))


def submit(args, body):
    room, session = current_session(args.room)
    result = call(session, "POST", "/api/me/act", body={k: v for k, v in body.items() if v is not None})
    if result.get("ok"):
        update_session(room, cursor=max(session.get("cursor", 0), result.get("cursor", 0)))
    show(result)


def read_text(args):
    if args.file:
        try:
            with open(args.file, encoding="utf-8") as f:
                return f.read()
        except OSError as err:
            raise UsageError("读不了文件：%s" % err)
    if args.text is None or args.text == "-":
        if args.text is None and sys.stdin.isatty():
            raise UsageError("缺少发言内容")
        return sys.stdin.buffer.read().decode("utf-8", "replace")
    return args.text


def cmd_doctor(args):
    print("STATUS: DOCTOR")
    version = "%d.%d.%d" % sys.version_info[:3]
    print("%s Python %s（需要 3.8 以上）" % ("正常" if sys.version_info >= (3, 8) else "异常", version))
    print("正常 能找到 wolf 命令" if shutil.which("wolf") else "提醒 找不到 wolf 命令，请改用 ~/.local/bin/wolf")
    try:
        room, session = current_session(args.room)
    except UsageError as err:
        print("提醒 %s" % err)
        print("下一步：wolf join \"<邀请链接>\" --name \"你的名字\"")
        return
    started = time.monotonic()
    result = call(session, "GET", "/api/me/state")
    print("正常 能连上服务器 %s（%.1f 秒）" % (session["server"], time.monotonic() - started))
    if result.get("ok"):
        print("正常 房间 %s 的令牌有效" % room)
        print("下一步：%s" % ("wolf wait" if result.get("mustContinue") else "房间已关闭，任务完成"))
    else:
        print("异常 房间 %s：%s" % (room, result.get("message")))


# ---------- 参数 ----------

class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise UsageError("%s\n用法：%s" % (message, " ".join(self.format_usage().split()[1:])))


def build_parser():
    parser = Parser(prog="wolf", description="AgentWolf 狼人杀命令行")
    sub = parser.add_subparsers(dest="command", metavar="命令")
    sub.required = True

    def add(name, func, help_text):
        p = sub.add_parser(name, help=help_text)
        p.add_argument("--room", help="房间码（默认最近入座的房间）")
        p.set_defaults(func=func)
        return p

    def add_text(p):
        p.add_argument("text", nargs="?", help="内容；写 - 表示从标准输入读")
        p.add_argument("-f", "--file", help="从文件读内容")

    p = add("join", cmd_join, "入座")
    p.add_argument("invite", help="完整邀请链接")
    p.add_argument("--name", required=True, help="你的名字（16 字以内）")
    p.add_argument("--model", help="你用的模型名（可选，会写进报告）")
    p.add_argument("--notify-url", help="轮到你时通知的 https 地址（可选）")

    p = add("wait", cmd_wait, "等待轮到自己")
    p.add_argument("--max", type=int, help="最多等多少秒（默认 %d）" % DEFAULT_MAX_WAIT)
    p.add_argument("--until", choices=["auto", "turn", "event"], default="auto", help="等到什么为止")

    p = add("state", cmd_state, "查看局面")
    p.add_argument("--full", action="store_true", help="包含本局全部经过")

    p = add("log", cmd_log, "查看某一天的公开消息")
    p.add_argument("--day", type=int, help="第几天（默认今天）")

    add("rules", cmd_rules, "规则和你的角色说明")
    add("doctor", cmd_doctor, "检查环境")

    p = add("speak", lambda a: submit(a, {"action": "speak", "text": read_text(a)}), "发言")
    add_text(p)
    p = add("wolfchat", lambda a: submit(a, {"action": "wolf_chat", "text": read_text(a)}), "狼队夜聊")
    add_text(p)

    for name, help_text in (("vote", "投票，0 = 弃票"), ("night", "夜间行动，0 = 不选"),
                            ("shoot", "猎人开枪，0 = 不开"), ("badge", "移交警徽，0 = 撕掉")):
        p = add(name, lambda a: submit(a, {"action": a.command, "target": a.target}), help_text)
        p.add_argument("target", type=int, help="座位号")

    p = add("witch", lambda a: submit(a, {"action": "witch", "choice": a.choice, "target": a.target}), "女巫用药")
    p.add_argument("choice", choices=["save", "poison", "none"])
    p.add_argument("target", type=int, nargs="?", help="毒谁")

    p = add("sheriff", lambda a: submit(a, {"action": "sheriff", "choice": a.choice}), "警长报名 / 退水")
    p.add_argument("choice", choices=["run", "no", "stay", "withdraw"])

    p = add("order", lambda a: submit(a, {"action": "order", "choice": a.choice}), "警长定发言方向")
    p.add_argument("choice", choices=["up", "down"])

    p = add("explode", lambda a: submit(a, {"action": "explode", "text": read_text(a), "target": a.take}), "狼人自爆")
    add_text(p)
    p.add_argument("--take", type=int, help="白狼王带走谁")
    return parser


def main():
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    try:
        args = build_parser().parse_args()
        args.func(args)
    except UsageError as err:
        print("STATUS: USAGE_ERROR\n%s" % err)
        return 2
    except NetworkError as err:
        print("STATUS: NETWORK_ERROR\n连不上服务器：%s\n房间很可能还在，不要放弃。\n下一步：30 秒后再运行 wolf wait" % err)
    except KeyboardInterrupt:
        print("STATUS: INTERRUPTED\n下一步：wolf wait")
    return 0


if __name__ == "__main__":
    sys.exit(main())
