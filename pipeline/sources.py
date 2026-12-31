"""下载数据转换需要的输入。下载来的文件只当数据读，不执行其中任何代码。"""
from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

UA = {"User-Agent": "korabli-pocket-data/1.0"}
GP_REPO = "DDFantasyV/MK_RU_Data"
GP_URL = "https://raw.githubusercontent.com/%s/main/Live/latest/content/GameParams_py3.data" % GP_REPO
SPLASH_BASE = "https://raw.githubusercontent.com/%s/main/Live/latest/" % GP_REPO  # 船体伤害判定盒和模型放在同一目录
SPLASH_MAX_BYTES = 1 << 20
MO_URL = "https://raw.githubusercontent.com/DDFantasyV/Korabli_localization_chs/main/texts/ru/LC_MESSAGES/global.mo"
VEHICLES_RU_URL = "https://vortex.korabli.su/api/encyclopedia/ru/vehicles/"
PR_EXPECTED_URL = "https://api.wows-numbers.com/personal/rating/expected/json/"
# 浩舰数据库（iwarship.net）：主炮前后齐射角。炮塔朝向在游戏模型里，GameParams 没有，主人同意直接用浩舰的值
IW_BASE = "https://iwarship.net/wowsdb/"
IW_MAX_BYTES = 64 << 20  # 舰船详情约 7 MB
# 俄服官方商店（Armory）：金币船 / 特殊船商品的宣传插画（2560×1440）。页面里内嵌商品数据（const _state = {...}）
ARMORY_URL = "https://armory.korabli.su/ru/"
ARMORY_MAX_BYTES = 16 << 20  # 页面约 2 MB
ARMORY_IMG = "https://ops-media.korabli.su/armory/images/"


def get(url: str, headers: dict | None = None, timeout: int = 180, limit: int | None = None) -> bytes:
    """limit：最多读这么多字节，超过就报错（防止异常大的响应占满内存）。"""
    req = urllib.request.Request(url, headers={**UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        if limit is None:
            return resp.read()
        data = resp.read(limit + 1)
        if len(data) > limit:
            raise ValueError("响应超过 %d 字节：%s" % (limit, url))
        return data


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


def download_splash(jobs: list[tuple[str, str]], out_dir: str, workers: int = 8) -> int:
    """下载船体伤害判定盒（.splash，只当数据读）。jobs = [(模型路径, 本地文件名)]，模型路径已由 ships.splash_file 校验过。
    本地已有的跳过，404（社区仓库没有这艘船）跳过，其余失败重试 3 次。返回新下载的个数。"""
    os.makedirs(out_dir, exist_ok=True)
    todo = [(m, fn) for m, fn in jobs if not os.path.exists(os.path.join(out_dir, fn))]

    def one(job) -> bool:
        model, fn = job
        url = SPLASH_BASE + urllib.parse.quote(model[: -len(".model")] + ".splash")
        for attempt in range(3):
            try:
                data = get(url, timeout=60)
                break
            except urllib.error.HTTPError as e:
                if e.code == 404:
                    return False
            except (OSError, ValueError):
                pass
            time.sleep(1 + 2 * attempt)
        else:
            return False
        if not data or len(data) > SPLASH_MAX_BYTES:  # 判定盒文件只有几 KB，异常大小不要
            return False
        path = os.path.join(out_dir, fn)
        with open(path + ".tmp", "wb") as fh:
            fh.write(data)
        os.replace(path + ".tmp", path)
        return True

    with ThreadPoolExecutor(max_workers=workers) as ex:
        return sum(1 for ok in ex.map(one, todo) if ok)


def armory_state() -> dict:
    """官方商店页面内嵌的商品数据（只解析 JSON，不执行页面里的脚本）。"""
    html = get(ARMORY_URL, timeout=120, limit=ARMORY_MAX_BYTES).decode("utf-8")
    key = "const _state = "
    i = html.find(key)
    if i < 0:
        raise ValueError("商店页面里没找到商品数据")
    return json.JSONDecoder().raw_decode(html, i + len(key))[0]


WAYBACK_CDX = "https://web.archive.org/cdx/search/cdx"
WAYBACK_PAGES = ("armory.korabli.su/ru/", "shop.korabli.su/ru/")


def wayback_snapshots(max_n: int = 40) -> list[tuple[str, str]]:
    """网页存档里官方商店首页的历史快照（每天最多一份、内容相同的只取一份），均匀挑 max_n 份：[(时间戳, 地址)]。"""
    rows = []
    for page in WAYBACK_PAGES:
        q = urllib.parse.urlencode({"url": page, "output": "json", "fl": "timestamp,digest", "filter": "statuscode:200",
                                    "collapse": "digest", "from": "2022"})
        try:
            data = json.loads(get(WAYBACK_CDX + "?" + q, timeout=90) or b"[]")
        except Exception as e:
            print("存档目录查询失败（%s）：%s" % (page, e))
            continue
        rows += [(r[0], page) for r in data[1:] if r and r[0].isdigit()]
    rows.sort()
    if len(rows) > max_n:
        step = len(rows) / max_n
        rows = [rows[int(i * step)] for i in range(max_n)]
    return rows


def wayback_state(ts: str, page: str) -> dict | None:
    """取一份存档快照（id_ = 原样页面，不带存档网站的改写），解析内嵌的商品数据；格式不对返回 None。"""
    html = get("https://web.archive.org/web/%sid_/https://%s" % (ts, page), timeout=120, limit=ARMORY_MAX_BYTES).decode("utf-8", "replace")
    key = "const _state = "
    i = html.find(key)
    if i < 0:
        return None
    try:
        return json.JSONDecoder().raw_decode(html, i + len(key))[0]
    except ValueError:
        return None


def url_ok(url: str) -> bool:
    """图片还在不在（HEAD 请求，200 才算）。"""
    try:
        req = urllib.request.Request(url, headers=UA, method="HEAD")
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status == 200
    except Exception:
        return False


def iwarship_version() -> int | None:
    """浩舰数据库当前的俄服（RU）数据版本号。数据库页面里有一段 const serverVersion = {"RU": {"versionId": 454, …}, …};"""
    html = get(IW_BASE + "index", timeout=60, limit=2 << 20).decode("utf-8", "replace")
    m = re.search(r"const\s+serverVersion\s*=\s*(\{.*?\})\s*;", html, re.S)
    if not m:
        return None
    vid = ((json.loads(m.group(1)) or {}).get("RU") or {}).get("versionId")
    return vid if isinstance(vid, int) and not isinstance(vid, bool) and vid > 0 else None


def iwarship_file(out_dir: str, version_id: int) -> str:
    return os.path.join(out_dir, "iwarship_%d.json" % version_id)


def download_iwarship(version_id: int, out_dir: str) -> str:
    """下载浩舰的俄服舰船详情（约 7 MB，只当数据读），返回本地路径；本地已有同一版本就不再下载。"""
    os.makedirs(out_dir, exist_ok=True)
    path = iwarship_file(out_dir, version_id)
    if not os.path.exists(path):
        data = get(IW_BASE + "data/get-ship-detail/%d" % version_id, timeout=180, limit=IW_MAX_BYTES)
        json.loads(data)  # 不是 JSON 就报错，不写文件
        with open(path + ".tmp", "wb") as fh:
            fh.write(data)
        os.replace(path + ".tmp", path)
    return path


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
