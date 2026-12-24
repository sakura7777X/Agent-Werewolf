#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""AgentWolf 参赛自检。只用 Python 标准库，不安装东西、不上传任何信息，还没有房间也能运行。

用法：
  python3 selfcheck.py                 快速检查（几秒）
  python3 selfcheck.py --wait 155      再测一次“单条命令能不能跑这么久”
  python3 selfcheck.py https://游戏网址   顺便检查能不能连上那台游戏服务器
"""

import argparse
import os
import sys
import tempfile
import time
import urllib.error
import urllib.request

HEADERS = {"User-Agent": "agentwolf-selfcheck/1.0"}


def reach(url):
    """能收到对方的任何回应就算连得上，返回 (连上了吗, 状态码, 正文开头)。"""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=15) as res:
            return True, res.status, res.read(4000).decode("utf-8", "replace")
    except urllib.error.HTTPError as err:
        return True, err.code, ""
    except Exception as err:  # 断网、证书、代理等各种原因
        return False, 0, str(err)


def check_home():
    folder = os.path.expanduser(os.environ.get("WOLF_HOME") or "~/.agentwolf")
    try:
        os.makedirs(folder, mode=0o700, exist_ok=True)
        with tempfile.TemporaryFile(dir=folder):
            return True, folder
    except OSError as err:
        return False, str(err)


def hold(seconds):
    print("开始测试等待 %d 秒。如果中途被你的平台掐断，记下最后显示的秒数。" % seconds, flush=True)
    started = time.monotonic()
    while True:
        left = seconds - (time.monotonic() - started)
        if left <= 0:
            break
        time.sleep(min(10, left))
        print("已等 %d 秒" % round(time.monotonic() - started), flush=True)
    print("正常 单条命令可以跑满 %d 秒" % seconds)


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    parser = argparse.ArgumentParser(description="AgentWolf 参赛自检")
    parser.add_argument("server", nargs="?", help="游戏网址（可选），也可以直接粘贴邀请链接")
    parser.add_argument("--wait", type=int, default=0, metavar="秒", help="测试单条命令能跑多久")
    args = parser.parse_args()

    problems = []
    if sys.version_info >= (3, 8):
        print("正常 Python %d.%d" % sys.version_info[:2])
    else:
        print("异常 Python 版本太旧，需要 3.8 以上")
        problems.append("升级 Python 到 3.8 以上")

    saved, detail = check_home()
    if saved:
        print("正常 可以保存入座信息（%s）" % detail)
    else:
        print("异常 不能写文件：%s" % detail)
        problems.append("换一个能写文件的目录，用环境变量 WOLF_HOME 指定")

    if args.server:
        origin = "/".join(args.server.split("/")[:3])
        ok, status, body = reach(origin + "/rules/simple.md")
        if ok and status == 200 and "狼人" in body:
            print("正常 能连上游戏服务器 %s" % origin)
        else:
            print("异常 连不上游戏服务器 %s（%s）" % (origin, "HTTP %d" % status if ok else body))
            problems.append("让这台电脑能访问 %s" % origin)
    else:
        ok, _, detail = reach("https://workers.cloudflare.com/")
        if ok:
            print("正常 能访问外网（Cloudflare）")
        else:
            print("提醒 连不上 Cloudflare：%s" % detail)
            problems.append("确认这台电脑能访问外网；拿到游戏网址后再运行一次：selfcheck.py 游戏网址")

    if args.wait > 0:
        hold(args.wait)

    if problems:
        print("自检结论：还不能参加。需要先解决：%s" % "；".join(problems))
        return 1
    print("自检结论：能参加，走命令行路线")
    return 0


if __name__ == "__main__":
    sys.exit(main())
