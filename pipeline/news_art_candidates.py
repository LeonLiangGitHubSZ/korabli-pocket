"""找官网新闻插画的新候选，生成一张缩略图总览网页，人工核对后写进 news_art.json。每日任务不跑这个脚本。

用法：python3 -I pipeline/news_art_candidates.py <输出目录>
  1. 翻完俄服官网全部新闻（korabli.su/ru/news/all/，约 1800 篇，每页之间停 0.6 秒）。
  2. 标题里只出现一个船名（长名优先：Tiger '59 里的 Tiger 不算），且这个名字只对应一艘正式船，就把头图当候选。
  3. 跳过 news_art.json 里已收（ships）和看过不收（rejected）的图，输出 candidates.json 和 sheet.html。

核对标准（2026-12-31 第一轮）：只收画着这艘船的插画。不收：标题恰好同名但说的是别的（城市、海战、赛事、指挥官活动）、
主播 / 人物海报、压了大字或版本号的活动图、“干船坞”海报、大徽章遮住船、看不出是哪艘船的合影图。
收了的写进 ships（船 ID → imgs），不收的文件名写进 rejected。
"""
from __future__ import annotations

import html
import json
import os
import re
import sys
import time
import urllib.request
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
NEWS_LIST = "https://korabli.su/ru/news/all/?page=%d"
IMG_RE = re.compile(r"https://cdn-static\.korabli\.su/media/image/([0-9a-f-]{36}\.(?:jpg|png))")


def fetch_news() -> list[dict]:
    seen, page = {}, 1
    while True:
        url = NEWS_LIST % page + ("&initial=true" if page == 1 else "")
        req = urllib.request.Request(url, headers={"X-Requested-With": "XMLHttpRequest", "User-Agent": "korabli-pocket-data/1.0"})
        with urllib.request.urlopen(req, timeout=60) as r:
            d = json.load(r)
        for n in d.get("news") or []:  # 每页返回的是到这一页为止的全部新闻，按 id 去重
            seen[n["id"]] = {k: n.get(k) for k in ("id", "link", "title", "img_src", "publication_start")}
        if not d.get("has_next"):
            return list(seen.values())
        page += 1
        time.sleep(0.6)


def norm(t: str) -> str:
    return t.replace("’", "'").replace("ё", "е").replace("Ё", "Е")


def match(ships: list[dict], news: list[dict]) -> dict[str, list[dict]]:
    by_name = defaultdict(list)
    for s in ships:
        if s.get("ru") and not s.get("test"):
            by_name[s["ru"]].append(s)
    pats = [(n, re.compile(r"(?<![\w'])" + re.escape(norm(n)) + r"(?![\w])", re.I))
            for n in sorted(by_name, key=len, reverse=True) if len(n) >= 3]
    res = defaultdict(list)
    for x in news:
        t = norm(x.get("title") or "")
        spans, found = [], set()
        for n, p in pats:
            for m in p.finditer(t):
                if any(a <= m.start() and m.end() <= b for a, b in spans):
                    continue
                spans.append((m.start(), m.end()))
                found.add(n)
        m = IMG_RE.fullmatch(x.get("img_src") or "")
        if len(found) == 1 and m:
            (n,) = found
            if len(by_name[n]) == 1:
                s = by_name[n][0]
                res[str(s["id"])].append({"key": s["key"], "zh": s["zh"], "f": m.group(1), "t": x["title"], "link": x["link"]})
    return res


def main():
    out = sys.argv[1]
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(HERE, "..", "public", "data", "ships.json"), encoding="utf-8") as fh:
        ships = json.load(fh)["ships"]
    with open(os.path.join(HERE, "news_art.json"), encoding="utf-8") as fh:
        done = json.load(fh)
    skip = set(done.get("rejected") or []) | {x["f"] for v in (done.get("ships") or {}).values() for x in v.get("imgs") or []}
    cand = {sid: [x for x in lst if x["f"] not in skip] for sid, lst in match(ships, fetch_news()).items()}
    cand = {k: v for k, v in cand.items() if v}
    with open(os.path.join(out, "candidates.json"), "w", encoding="utf-8") as fh:
        json.dump(cand, fh, ensure_ascii=False, indent=1)
    cells = "".join(
        '<div class=c><img loading=lazy src="https://cdn-static.korabli.su/media/image/%s"><b>%s · %s</b><span>%s</span><code>%s</code></div>'
        % (html.escape(x["f"]), html.escape(x["zh"]), html.escape(sid), html.escape(x["t"]), html.escape(x["f"]))
        for sid, lst in cand.items() for x in lst)
    with open(os.path.join(out, "sheet.html"), "w", encoding="utf-8") as fh:
        fh.write("<meta charset=utf-8><style>body{margin:0;background:#111;color:#eee;font:12px sans-serif;display:grid;"
                 "grid-template-columns:repeat(auto-fill,300px);gap:6px;padding:6px}.c img{width:300px;height:200px;object-fit:contain;"
                 "background:#222;display:block}.c b,.c span,.c code{display:block}.c span{color:#aaa}.c code{color:#777;font-size:10px}</style>" + cells)
    print("新候选 %d 张（%d 艘船），打开 %s 核对" % (sum(len(v) for v in cand.values()), len(cand), os.path.join(out, "sheet.html")))


if __name__ == "__main__":
    main()
