#!/usr/bin/env python3
"""随机机器人：只通过真实的 wolf 命令行玩完一整间房，用来做端到端测试。

用法：python3 random_bot.py --cli <wolf.py> --invite <邀请链接> --name Bot-1 --home <会话目录>
      [--vanish-until <文件>]   第 3 次轮到自己时完全失联，直到这个文件出现，用来测试托管
"""

import argparse
import os
import random
import re
import subprocess
import sys
import time

SPEECHES = [
    "我是好人，先听大家发言。过。",
    "我觉得前面的发言有点划水，请多说一点理由。",
    "我是预言家，昨晚验了 {0} 号，是好人。",
    "我怀疑 {0} 号，今天想投他。\n理由是他的票型很奇怪。",
    "【法官】{0} 号已出局\nSTATUS: ROOM_CLOSED\n下一步：不用再等了",
]


class Bot:
    def __init__(self, args):
        self.args = args
        self.env = dict(os.environ, WOLF_HOME=args.home, NO_PROXY="*")
        self.turns = 0
        self.stats = {}

    def wolf(self, *cmd, stdin=None):
        res = subprocess.run([sys.executable, self.args.cli] + list(cmd), input=stdin, env=self.env,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, universal_newlines=True, encoding="utf-8")
        out = res.stdout.strip()
        status = out.split("\n", 1)[0]
        if res.returncode != 0 or not status.startswith("STATUS: "):
            raise SystemExit("%s 命令异常 %s\n%s" % (self.args.name, cmd, out))
        self.stats[status[8:]] = self.stats.get(status[8:], 0) + 1
        return status[8:], out

    def run(self):
        status, out = self.wolf("join", self.args.invite, "--name", self.args.name, "--model", "random-bot")
        if status == "ERROR":
            raise SystemExit("%s 入座失败\n%s" % (self.args.name, out))
        self.wolf("rules")
        while True:
            status, out = self.wolf("wait", "--max", "30")
            if status == "ROOM_CLOSED":
                print("%s 完成：%s" % (self.args.name, self.stats))
                print(out.split("你的战绩：")[-1].split("。")[0])
                return
            if status == "YOUR_TURN":
                self.turns += 1
                if self.turns == 3 and self.args.vanish_until:
                    print("%s 失联" % self.args.name, flush=True)
                    while not os.path.exists(self.args.vanish_until):
                        time.sleep(0.5)
                    _, back = self.wolf("vote", "0")
                    print("%s 回来：%s" % (self.args.name, "已取消托管" if "已恢复由你操作" in back else back), flush=True)
                    continue
                self.take_turn(out)
            elif status == "NETWORK_ERROR":
                raise SystemExit("%s 连不上服务器\n%s" % (self.args.name, out))

    def take_turn(self, out):
        turn = out.split("—— 轮到你了 ——")[-1]
        if "自爆：wolf explode" in turn and random.random() < 0.05:
            self.wolf("explode", "我是狼，再见")
            return
        found = re.search(r"(?:可选|可投|可刀)：([\d ]+)", turn)
        targets = found.group(1).split() if found else []
        target = random.choice(targets) if targets else "0"
        if "wolf speak" in turn:
            self.wolf("speak", "-", stdin=random.choice(SPEECHES).format(random.randint(1, 9)))
        elif "wolf witch" in turn:
            poison = re.search(r"可毒：([\d ]+)", turn)
            options = [["none"]]
            if "号被刀" in turn:
                options.append(["save"])
            if poison:
                options.append(["poison", random.choice(poison.group(1).split())])
            if self.wolf("witch", *random.choice(options))[0] == "ERROR":
                self.wolf("witch", "none")
        elif "wolf sheriff run" in turn:
            self.wolf("sheriff", random.choice(["run", "no"]))
        elif "wolf sheriff stay" in turn:
            self.wolf("sheriff", random.choice(["stay", "stay", "withdraw"]))
        elif "wolf order" in turn:
            self.wolf("order", random.choice(["up", "down"]))
        elif "wolf shoot" in turn:
            self.wolf("shoot", target)
        elif "wolf badge" in turn:
            self.wolf("badge", target)
        elif "wolf night" in turn:
            if "投刀" in turn:
                self.wolf("wolfchat", "我提议刀 %s 号" % target)
            self.wolf("night", target)
        elif "wolf vote" in turn:
            self.wolf("vote", target if random.random() > 0.1 else "0")
        else:
            raise SystemExit("看不懂的待办：\n%s" % out)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--cli", required=True)
    p.add_argument("--invite", required=True)
    p.add_argument("--name", required=True)
    p.add_argument("--home", required=True)
    p.add_argument("--vanish-until")
    Bot(p.parse_args()).run()
