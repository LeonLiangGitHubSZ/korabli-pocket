#!/usr/bin/env python3
"""更新 public/data 里的数据。GitHub Actions 每天跑一次，也可以在本机手动跑：

  python3 -I pipeline/update.py --out public/data [--inputs 已下载的目录] [--force] [--no-pr]

- 舰船数据：GameParams、中文文本或生成逻辑（ships.SCHEMA）有变化才重建 ships.json 和 plates.json；
  核心区位置来自社区仓库的船体伤害判定盒（.splash），下载失败的船沿用上一版；
- PR 期望值：每 7 天取一次，数值有变化才写 pr.json；
- meta.json 记录游戏版本、输入文件的 SHA-256 和更新时间。
在 GitHub Actions 里会输出 changed=true/false 和一句 summary，后续步骤据此决定要不要提交。
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import sys
import tempfile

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
    old_ships = read_json(ships_path, {}).get("ships", [])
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
    current = old_ships
    if (a.force or not old_ships or gp_sha != meta.get("gpSha256") or mo_sha != meta.get("moSha256")
            or meta.get("schema") != ships.SCHEMA):
        ru = ships.load_ru_names(paths.get("ru"))
        if not ru:
            ru = {s["id"]: s["ru"] for s in old_ships if s.get("ru")}
        current = ships.build(paths["gp"], paths["mo"], os.path.join(HERE, "armor_materials.json"), ru)
        check_ships(current, old_ships)
        add_citadel(current, old_ships, os.path.join(work, "splash"))
        label = "Live " + paths["version"]
        ships.write_ships(ships_path, current, label)
        old_ids, new_ids = {s["id"] for s in old_ships}, {s["id"] for s in current}
        added = [s["zh"] for s in current if s["id"] not in old_ids] if old_ships else []
        removed = len(old_ids - new_ids) if old_ships else 0
        meta.update({"gameVersion": label, "gpSha256": gp_sha, "moSha256": mo_sha, "schema": ships.SCHEMA,
                     "count": len(current), "shipsUpdated": now})
        note = "；新增 " + "、".join(added[:6]) + ("等 %d 艘" % len(added) if len(added) > 6 else "") if added else ""
        note += "；下架 %d 艘" % removed if removed else ""
        changes.append("舰船数据 %s，%d 艘%s" % (label, len(current), note))
        print("舰船数据已更新：%s，%d 艘" % (label, len(current)))
    else:
        print("舰船数据没有变化（%s）" % meta.get("gameVersion"))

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
    changed = bool(changes) or checked_only
    if changed:
        write_json(meta_path, meta)
    summary = "；".join(changes) or "检查 PR 期望值（无变化）"
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as fh:
            fh.write("changed=%s\ndeploy=%s\nsummary=%s\n" % (
                "true" if changed else "false", "true" if changes else "false", summary.replace("\n", " ")))
    print("结果：" + (summary if changed else "没有变化"))


if __name__ == "__main__":
    main()
