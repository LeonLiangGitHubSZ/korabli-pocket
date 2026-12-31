#!/usr/bin/env python3
"""更新 public/data 里的数据。GitHub Actions 每天跑一次，也可以在本机手动跑：

  python3 -I pipeline/update.py --out public/data [--inputs 已下载的目录] [--force] [--no-pr]

- 舰船数据：GameParams、中文文本或生成逻辑（ships.SCHEMA）有变化才重建 ships.json 和 plates.json；
  核心区位置来自社区仓库的船体伤害判定盒（.splash），下载失败的船沿用上一版；
  主炮 / 副炮前后齐射角、鱼雷前后最小射界、主炮落角来自浩舰（iwarship.net），取不到的沿用上一版；
  只有浩舰换了数据版本时，在上一版数据上重填这几样；
- PR 期望值：每 7 天取一次，数值有变化才写 pr.json；
- meta.json 记录游戏版本、输入文件的 SHA-256 和更新时间。
在 GitHub Actions 里会输出 changed=true/false 和一句 summary，后续步骤据此决定要不要提交。
"""
from __future__ import annotations

import argparse
import copy
import datetime as dt
import hashlib
import json
import os
import re
import sys
import tempfile
import time
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import ships  # noqa: E402
import sources  # noqa: E402


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def read_json(path: str, default):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return default


def write_json(path: str, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write("\n")
    os.replace(tmp, path)


def check_ships(new: list[dict], old: list[dict]):
    """数据格式变了导致解析出错时宁可不更新，也不发布坏数据。"""
    if len(new) < 300 or (old and len(new) < 0.85 * len(old)):
        raise SystemExit("舰船数量异常：%d（上一版 %d），不更新" % (len(new), len(old)))
    bad = [s["key"] for s in new if not (s.get("hull") or {}).get("hp")]
    if len(bad) > 5:
        raise SystemExit("有 %d 艘船没有血量数据（%s…），不更新" % (len(bad), ", ".join(bad[:5])))


def add_citadel(current: list[dict], old_ships: list[dict], splash_dir: str):
    """核心区位置（armor.cit）：下载船体伤害判定盒算出来；下载不到的船沿用上一版。"""
    jobs = sorted({(s["_model"], fn) for s in current if s.get("_citBoxes") and (fn := ships.splash_file(s.get("_model")))})
    try:
        fetched = sources.download_splash(jobs, splash_dir)
    except Exception as e:  # 社区仓库连不上：全部沿用上一版
        print("判定盒下载失败（沿用上一版）：%s" % e)
        fetched = 0
    ok = ships.apply_splash(current, splash_dir)
    prev = {s["id"]: s["armor"]["cit"] for s in old_ships if (s.get("armor") or {}).get("cit")}
    kept = 0
    for s in current:
        if "cit" not in s["armor"] and s["id"] in prev:
            s["armor"]["cit"] = prev[s["id"]]
            kept += 1
    print("核心区位置：%d 艘（新下载判定盒 %d 个，沿用上一版 %d 艘）" % (ok, fetched, kept))


def local_iwarship_version(work: str) -> int | None:
    """本机调试（--inputs）时优先用输入目录里已下载的浩舰数据，不联网。"""
    try:
        names = os.listdir(os.path.join(work, "iwarship"))
    except OSError:
        return None
    vers = [int(m.group(1)) for n in names if (m := re.fullmatch(r"iwarship_(\d+)\.json", n))]
    return max(vers) if vers else None


def _sec_sig(sec: dict):
    return [(x.get("cal"), x.get("mounts"), x.get("barrels")) for x in sec.get("groups") or []]


def _torp_sig(t: dict):
    return (t.get("speed"), t.get("range"), t.get("launchers"), t.get("tubes"))


def _shell_sig(sh: dict):
    return (sh.get("type"), sh.get("mass"), sh.get("v"))


def add_iwarship(current: list[dict], old_ships: list[dict], work: str, iw_ver: int | None) -> int | None:
    """浩舰补充的数据（游戏参数里算不出来的）：主炮 / 副炮前后齐射角（main.fa、sec.fa）、鱼雷前后最小射界（torp.fa）、
    主炮各弹种落角（main.shells[].ia）、特色（feat，连发射击、轻型船壳、声导雷等）。没取到的沿用上一版（对应的主炮 / 副炮 / 鱼雷 / 炮弹没变时）。
    返回用上的浩舰数据版本号；下载失败或主炮齐射角对上的船太少（浩舰改了格式）时返回 None，全部沿用上一版。"""
    found: dict[str, dict] = {}
    if iw_ver:
        try:
            path = sources.download_iwarship(iw_ver, os.path.join(work, "iwarship"))
            ex = ships.iwarship_extra(path)
            found = {"main": ships.match_firing_angles(current, ex["art"]), "sec": ships.match_sec_angles(current, ex["sec"]),
                     "torp": ships.match_torp_angles(current, ex["torp"]), "ia": ships.match_impact_angles(current, ex["shell"]),
                     "feat": ships.match_features(current, ex)}
            with_main = sum(1 for s in current if s.get("main"))
            if len(found["main"]) < 0.5 * with_main:
                raise ValueError("主炮齐射角只对上 %d / %d 艘，可能是浩舰改了数据格式" % (len(found["main"]), with_main))
        except Exception as e:  # 浩舰连不上或格式变了：沿用上一版
            print("浩舰数据下载或解析失败（沿用上一版）：%s" % e)
            found = {}
    for s in current:
        sid = s["id"]
        for kind in ("main", "sec", "torp"):
            if sid in found.get(kind, {}):
                s[kind]["fa"] = found[kind][sid]
        if sid in found.get("feat", {}):
            s["feat"] = found["feat"][sid]
        for i, sh in enumerate((s.get("main") or {}).get("shells") or []):
            if (sid, i) in found.get("ia", {}):
                sh["ia"] = found["ia"][(sid, i)]
    # 没取到的：对应的主炮 / 副炮 / 鱼雷 / 炮弹没变，就沿用上一版
    prev = {s["id"]: s for s in old_ships}
    kept: dict[str, int] = defaultdict(int)
    sigs = {"main": lambda m: (m.get("cal"), m.get("layout")), "sec": _sec_sig, "torp": _torp_sig}
    for s in current:
        p = prev.get(s["id"]) or {}
        for kind, sig in sigs.items():
            cur, old = s.get(kind), p.get(kind)
            if cur and old and "fa" not in cur and old.get("fa") and sig(cur) == sig(old):
                cur["fa"] = old["fa"]
                kept[kind] += 1
        # 特色：浩舰没取到这艘船时整份沿用上一版
        if "feat" not in s and "feat" in p:
            s["feat"] = p["feat"]
            kept["feat"] += 1
        old_ia = {_shell_sig(x): x["ia"] for x in (p.get("main") or {}).get("shells") or [] if x.get("ia")}
        for sh in (s.get("main") or {}).get("shells") or []:
            if "ia" not in sh and _shell_sig(sh) in old_ia:
                sh["ia"] = old_ia[_shell_sig(sh)]
                kept["ia"] += 1
    shells = [sh for s in current for sh in (s.get("main") or {}).get("shells") or []]
    names = {"main": "主炮齐射角", "sec": "副炮齐射角", "torp": "鱼雷射界", "ia": "落角", "feat": "特色"}
    for kind, name in names.items():
        if kind == "feat":
            missing, unit = sum(1 for s in current if "feat" not in s), "艘"
        elif kind == "ia":
            missing, unit = sum(1 for sh in shells if "ia" not in sh), "种炮弹"
        else:
            missing, unit = sum(1 for s in current if s.get(kind) and "fa" not in s[kind]), "艘"
        print("%s：浩舰 %d %s（数据版本 %s），沿用上一版 %d，没有数据 %d" % (
            name, len(found.get(kind, {})), unit, iw_ver if found else "—", kept[kind], missing))
    return iw_ver if found else None


def wayback_art(current: list[dict], max_snapshots: int = 40, budget_s: int = 900) -> tuple[int, bool]:
    """从网页存档里的旧商店页面收插画（已下架的船），返回（新增了几艘, 是否连上了存档网站）。
    只收现在还打得开的图；出错不影响其余步骤。"""
    t0 = time.time()
    try:
        snaps = sources.wayback_snapshots(max_snapshots)
    except Exception as e:
        print("网页存档查询失败：%s" % e)
        return 0, False
    if not snaps:
        print("网页存档：没查到快照（可能连不上）")
        return 0, False
    found: dict[int, list[str]] = {}
    parsed = 0
    for ts, page in snaps:
        if time.time() - t0 > budget_s:
            print("网页存档：超过 %d 秒，先停在这里（下个月接着翻）" % budget_s)
            break
        try:
            st = sources.wayback_state(ts, page)
        except Exception as e:
            print("网页存档 %s 读取失败：%s" % (ts, e))
            continue
        if not st:
            continue
        parsed += 1
        for sid, fs in ships.armory_art(st).items():
            lst = found.setdefault(sid, [])
            lst += [f for f in fs if f not in lst]
    have = {s["id"]: {x.rsplit(".", 2)[1] for x in s.get("art") or []} for s in current}
    ok: dict[int, list[str]] = {}
    for sid, fs in found.items():
        if sid not in have:
            continue
        for f in fs:
            if f.rsplit(".", 2)[1] not in have[sid] and sources.url_ok(sources.ARMORY_IMG + f):
                ok.setdefault(sid, []).append(f)
    n = ships.merge_art(current, ok)
    print("网页存档：快照 %d 份（能解析 %d 份），旧商店插画涉及 %d 艘，新增 %d 艘" % (len(snaps), parsed, len(found), n))
    return n, True


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True, help="输出目录（public/data）")
    ap.add_argument("--inputs", help="已下载好的输入目录（本机调试用，跳过下载）")
    ap.add_argument("--work", help="下载输入用的临时目录")
    ap.add_argument("--version", help="手动指定游戏版本号，如 26.12")
    ap.add_argument("--force", action="store_true", help="输入没变也重建")
    ap.add_argument("--no-pr", action="store_true", help="不更新 PR 期望值")
    a = ap.parse_args()

    os.makedirs(a.out, exist_ok=True)
    meta_path = os.path.join(a.out, "meta.json")
    ships_path = os.path.join(a.out, "ships.json")
    pr_path = os.path.join(a.out, "pr.json")
    meta = read_json(meta_path, {})
    old = read_json(ships_path, {})
    old_ships = old.get("ships", [])
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
    changes: list[str] = []

    # ---- 舰船数据
    work = a.inputs or a.work or tempfile.mkdtemp(prefix="kp-inputs-")
    if a.inputs:
        paths = {"gp": os.path.join(a.inputs, "GameParams_py3.data"), "mo": os.path.join(a.inputs, "global_zh.mo"),
                 "ru": os.path.join(a.inputs, "vehicles_ru.json"), "version": "latest"}
        vt = os.path.join(a.inputs, "version.txt")
        if os.path.exists(vt):
            with open(vt, encoding="utf-8") as fh:
                paths["version"] = fh.read().strip().replace("Live ", "")
    else:
        paths = sources.download_inputs(work)
    if a.version:
        paths["version"] = a.version
    gp_sha, mo_sha = sha256(paths["gp"]), sha256(paths["mo"])
    # 浩舰的数据版本（齐射角、鱼雷射界、落角）：本机调试先用输入目录里已下载的，否则联网查；查不到不影响其余数据
    iw_ver = local_iwarship_version(work) if a.inputs else None
    if iw_ver is None:
        try:
            iw_ver = sources.iwarship_version()
        except Exception as e:
            print("浩舰数据版本查询失败：%s" % e)
    current = old_ships
    meta_only = False  # 只有 meta.json 变了（记下浩舰版本号）：要提交，不用重新发布
    if (a.force or not old_ships or gp_sha != meta.get("gpSha256") or mo_sha != meta.get("moSha256")
            or meta.get("schema") != ships.SCHEMA):
        ru = ships.load_ru_names(paths.get("ru"))
        if not ru:
            ru = {s["id"]: s["ru"] for s in old_ships if s.get("ru")}
        current = ships.build(paths["gp"], paths["mo"], os.path.join(HERE, "armor_materials.json"), ru)
        # 船图：官网接口没连上就沿用上一版的
        ships.apply_images(current, ships.load_images(paths.get("ru")) or {s["id"]: s["img"] for s in old_ships if s.get("img")})
        ships.merge_art(current, {s["id"]: s["art"] for s in old_ships if s.get("art")})  # 商店插画是累积的，重建时先接上上一版
        check_ships(current, old_ships)
        add_citadel(current, old_ships, os.path.join(work, "splash"))
        iw_used = add_iwarship(current, old_ships, work, iw_ver)
        label = "Live " + paths["version"]
        ships.write_ships(ships_path, current, label)
        old_ids, new_ids = {s["id"] for s in old_ships}, {s["id"] for s in current}
        added = [s["zh"] for s in current if s["id"] not in old_ids] if old_ships else []
        removed = len(old_ids - new_ids) if old_ships else 0
        meta.update({"gameVersion": label, "gpSha256": gp_sha, "moSha256": mo_sha, "schema": ships.SCHEMA,
                     "count": len(current), "shipsUpdated": now})
        if iw_used:
            meta["iwVersion"] = iw_used
        note = "；新增 " + "、".join(added[:6]) + ("等 %d 艘" % len(added) if len(added) > 6 else "") if added else ""
        note += "；下架 %d 艘" % removed if removed else ""
        changes.append("舰船数据 %s，%d 艘%s" % (label, len(current), note))
        print("舰船数据已更新：%s，%d 艘" % (label, len(current)))
    elif iw_ver and iw_ver != meta.get("iwVersion"):
        # 游戏数据没变、只有浩舰换了数据版本（浩舰常比游戏数据晚一点更新）：在上一版数据上重填浩舰的几样，不重新解析游戏数据
        current = copy.deepcopy(old_ships)
        iw_used = add_iwarship(current, old_ships, work, iw_ver)
        if iw_used:
            meta["iwVersion"] = iw_used
            meta_only = True
            if current != old_ships:
                ships.write_ships(ships_path, current, old.get("version") or meta.get("gameVersion") or "", with_plates=False)
                meta["shipsUpdated"] = now
                changes.append("浩舰补充数据：齐射角、鱼雷射界、落角（浩舰数据版本 %d）" % iw_used)
            else:
                print("浩舰数据换了版本（%d），补充的数据没有变化" % iw_used)
    else:
        print("舰船数据没有变化（%s）" % meta.get("gameVersion"))

    checked_wb = False
    # ---- 船图地址：每天对一遍。官方换图后地址里的校验码会变，旧地址可能打不开，游戏数据没变也要跟着改
    # ---- 商店插画：每天看一遍官方商店，新上架的船把插画收进来（累积，下架不删）
    if current:
        fresh = copy.deepcopy(current)
        n_img = ships.apply_images(fresh, ships.load_images(paths.get("ru")))
        try:
            art = ships.armory_art(sources.armory_state())
            print("官方商店插画：%d 艘" % len(art))
        except Exception as e:  # 商店连不上就下次再收
            art = {}
            print("官方商店读取失败（插画沿用上一版）：%s" % e)
        n_art = ships.merge_art(fresh, art)
        # 已下架船的商店插画：每 30 天去网页存档翻一次旧的商店页面，图片现在还打得开才收
        last_wb = meta.get("waybackChecked")
        # 本机用 --inputs 重建时不查（开发机的网络连不上存档网站，也不能替线上记下“已检查”）
        if not a.inputs and (a.force or not last_wb or dt.datetime.fromisoformat(last_wb) < dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=30)):
            n_wb, reached = wayback_art(fresh)
            n_art += n_wb
            if reached:
                meta["waybackChecked"] = now
                checked_wb = True
        # 官网新闻插画：以 pipeline/news_art.json（人工核对过的）为准
        n_news = ships.apply_news_art(fresh, ships.load_news_art(os.path.join(HERE, "news_art.json")))
        if n_img or n_art or n_news:
            current = fresh
            ships.write_ships(ships_path, current, meta.get("gameVersion") or old.get("version") or "", with_plates=False)
            meta["shipsUpdated"] = now
            if n_img:
                changes.append("船图地址更新 %d 艘" % n_img)
            if n_art:
                changes.append("商店插画新增 %d 艘" % n_art)
            if n_news:
                changes.append("新闻插画更新 %d 艘" % n_news)
            print("船图地址更新 %d 艘，商店插画新增 %d 艘，新闻插画更新 %d 艘" % (n_img, n_art, n_news))

    # ---- PR 期望值（每 7 天一次）
    last = meta.get("prChecked")
    due = a.force or not last or dt.datetime.fromisoformat(last) < dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=7)
    checked_only = False
    if not a.no_pr and due:
        try:
            pr = sources.pr_expected({s["id"] for s in current})
            meta["prChecked"] = now
            checked_only = True
            if pr and pr != read_json(pr_path, {}).get("data"):
                write_json(pr_path, {"updated": now, "data": pr})
                meta["prUpdated"] = now
                changes.append("PR 期望值 %d 艘" % len(pr))
                print("PR 期望值已更新：%d 艘" % len(pr))
            else:
                print("PR 期望值没有变化")
        except Exception as e:  # 期望值取不到就继续用上一份
            print("PR 期望值下载失败（继续用上一份）：%s" % e)

    # changed = 需要提交（含只更新了检查时间，避免每天重复去取）；deploy = 数据有变化，需要重新发布网页
    changed = bool(changes) or checked_only or meta_only or checked_wb
    if changed:
        write_json(meta_path, meta)
    quiet = (["检查 PR 期望值（无变化）"] if checked_only else []) + (["记下浩舰数据版本 %s" % meta.get("iwVersion")] if meta_only else [])
    summary = "；".join(changes) or "；".join(quiet) or "没有变化"
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as fh:
            fh.write("changed=%s\ndeploy=%s\nsummary=%s\n" % (
                "true" if changed else "false", "true" if changes else "false", summary.replace("\n", " ")))
    print("结果：" + (summary if changed else "没有变化"))


if __name__ == "__main__":
    main()
