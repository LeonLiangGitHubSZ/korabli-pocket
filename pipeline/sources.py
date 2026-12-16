"""下载数据转换需要的输入。下载来的文件只当数据读，不执行其中任何代码。"""
from __future__ import annotations

import json
import os
import re
import urllib.request

UA = {"User-Agent": "korabli-pocket-data/1.0"}
GP_REPO = "DDFantasyV/MK_RU_Data"
GP_URL = "https://raw.githubusercontent.com/%s/main/Live/latest/content/GameParams_py3.data" % GP_REPO
MO_URL = "https://raw.githubusercontent.com/DDFantasyV/Korabli_localization_chs/main/texts/ru/LC_MESSAGES/global.mo"
VEHICLES_RU_URL = "https://vortex.korabli.su/api/encyclopedia/ru/vehicles/"
PR_EXPECTED_URL = "https://api.wows-numbers.com/personal/rating/expected/json/"


def get(url: str, headers: dict | None = None, timeout: int = 180) -> bytes:
    req = urllib.request.Request(url, headers={**UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def live_version() -> str:
    """Live/latest 目录没有版本号：取已归档的最大版本 + 1（26.11 → 26.12，26.12 → 27.01）。"""
    headers = {"Accept": "application/vnd.github+json"}
    if os.environ.get("GITHUB_TOKEN"):
        headers["Authorization"] = "Bearer " + os.environ["GITHUB_TOKEN"]
    items = json.loads(get("https://api.github.com/repos/%s/contents/Live" % GP_REPO, headers, timeout=60))
    vers = sorted((int(m.group(1)), int(m.group(2))) for it in items
                  if (m := re.fullmatch(r"(\d+)\.(\d+)", it.get("name", ""))))
    if not vers:
        return "latest"
    major, minor = vers[-1]
    major, minor = (major + 1, 1) if minor >= 12 else (major, minor + 1)
    return "%d.%02d" % (major, minor)


def download_inputs(out_dir: str) -> dict:
    """下载 GameParams、中文 .mo、俄文船名（俄文船名可选，失败不影响），返回各文件路径和版本号。"""
    os.makedirs(out_dir, exist_ok=True)
    paths = {}
    for name, url in (("gp", GP_URL), ("mo", MO_URL)):
        data = get(url)
        path = os.path.join(out_dir, {"gp": "GameParams_py3.data", "mo": "global_zh.mo"}[name])
        with open(path, "wb") as fh:
            fh.write(data)
        paths[name] = path
        print("下载 %-22s %8.1f KB" % (os.path.basename(path), len(data) / 1024))
    try:
        data = get(VEHICLES_RU_URL, timeout=90)
        json.loads(data)
        paths["ru"] = os.path.join(out_dir, "vehicles_ru.json")
        with open(paths["ru"], "wb") as fh:
            fh.write(data)
        print("下载 vehicles_ru.json       %8.1f KB" % (len(data) / 1024))
    except Exception as e:  # 官网接口偶尔连不上：俄文船名沿用上一版
        print("俄文船名下载失败（沿用上一版）：%s" % e)
    try:
        paths["version"] = live_version()
    except Exception as e:
        print("版本号识别失败：%s" % e)
        paths["version"] = "latest"
    return paths


def pr_expected(known_ids: set[int]) -> dict[str, list]:
    """wows-numbers 的 PR 期望值：{船 ID: [场均伤害, 场均击沉, 胜率%]}，只保留数据里有的船。"""
    raw = json.loads(get(PR_EXPECTED_URL, {"Accept": "application/json"}, timeout=90))
    out = {}
    for sid, v in (raw.get("data") or {}).items():
        if not v or not sid.isdigit() or int(sid) not in known_ids:
            continue
        try:
            out[sid] = [round(float(v["average_damage_dealt"]), 1), round(float(v["average_frags"]), 3),
                        round(float(v["win_rate"]), 2)]
        except (KeyError, TypeError, ValueError):
            continue
    return dict(sorted(out.items(), key=lambda kv: int(kv[0])))
