#!/usr/bin/env python3
"""俄服（Lesta《Мир кораблей》）舰船数据转换：GameParams → 手机端用的 ships.json

输入：
  GameParams_py3.data  游戏参数（客户端拆包，社区仓库 DDFantasyV/MK_RU_Data 每个版本都有）
  global.mo            简体中文本地化（DDFantasyV/Korabli_localization_chs，Apache-2.0）
  armor_materials.json 装甲材质名表（landaire/wows-toolkit，MIT）
  俄文船名（可选）      官网 vortex 舰船列表

每艘船取满级配件（升级树末端），数值换算成游戏港口里显示的口径（公式来源见各常量注释）。
"""
from __future__ import annotations

import gettext
import json
import os
import re
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gp_safe  # noqa: E402

# 游戏里能玩到的船（排除测试、活动、已下架等）；clan = 军团战租借的复制品，不收
PLAYABLE_GROUPS = {"upgradeable", "special", "ultimate", "superShip", "start", "specialUnsellable", "earlyAccess"}
BW_TO_M = 30.0                # BigWorld 距离单位 → 米
TORPEDO_DAMAGE_DIV = 3.0      # 鱼雷伤害 = alphaDamage / 3 + damage（游戏代码 ModifiersApply.getTorpedoDamage）
DEFAULT_UW_COEFF = 0.333      # 鱼雷防护基准：floodNodes[0][0] 等于它时防护为 0
PORT_SHIP_TIME_SCALE = 2.61   # 港口显示转舵时间 = 原始值 × 2 / 2.61（游戏代码常量）
TICKS_PER_SECOND = 7          # 黑云伤害 = bubbleDamage × 每秒 7 个服务器帧

NATION_ZH = {
    "USSR": "苏联", "Russia": "苏联", "Germany": "德国", "USA": "美国", "Japan": "日本", "United_Kingdom": "英国",
    "France": "法国", "Italy": "意大利", "Pan_Asia": "泛亚", "Europe": "欧洲", "Netherlands": "荷兰",
    "Commonwealth": "英联邦", "Pan_America": "泛美", "Spain": "西班牙", "Events": "活动", "Common": "通用",
}
TYPE_ZH = {"Battleship": "战列舰", "Cruiser": "巡洋舰", "Destroyer": "驱逐舰", "AirCarrier": "航空母舰", "Submarine": "潜艇"}
GROUP_ZH = {
    "upgradeable": "科研", "special": "加值", "ultimate": "特殊", "superShip": "超级战舰", "clan": "军团",
    "start": "初始", "specialUnsellable": "特殊", "earlyAccess": "抢先体验",
}
CLASS_ZH = {"Battleship": "战列", "Cruiser": "巡洋", "Destroyer": "驱逐", "AirCarrier": "航母", "Submarine": "潜艇", "Auxiliary": "辅助"}


def r(x, n=1):
    """四舍五入；n = 0 时返回整数，JSON 里少写 “.0”。"""
    if x is None:
        return None
    v = round(float(x), n)
    return int(v) if n == 0 else v


def g(x):
    """去掉多余小数位的显示：1.0 → 1，0.25 → 0.25。"""
    return ("%.4f" % x).rstrip("0").rstrip(".")


# ---------------------------------------------------------------- 装甲分类
# 材质名形如 Cas_Deck（中段甲板）、Bow_ConstrSide（舰艏侧板）、Dual_Cit_Cas_Deck（核心与中段交界的甲板）。
# 分类按区域 + 朝向；同一材质可能有多块不同厚度的板（键的高 16 位是层号），全部保留。
ARMOR_CATS = ["deckEnds", "deckMid", "sideEnds", "sideMid", "belt", "armDeck", "citSide", "slope",
              "bulkhead", "bulge", "ss", "bridge", "barbette", "bottom"]


def parse_material(name: str):
    """把材质名拆成 (区域列表, 朝向)。"""
    if name.startswith("Dual_"):
        parts = name.split("_")  # Dual, A, B, Face
        if len(parts) >= 4:
            return [parts[1], parts[2]], "_".join(parts[3:])
        return [], name
    m = re.match(r"^(Cit|OCit|Cas|SSC|SS|Bow|St)_(.+)$", name)
    if m:
        return [m.group(1)], m.group(2)
    m = re.match(r"^(Side|Deck|Trans|Inclin)(Cit|Cas|SSC|SS|Bow|Stern)$", name)  # SideCas 这类子面写法
    if m:
        zone = "St" if m.group(2) == "Stern" else m.group(2)
        face = {"Side": "Belt" if zone in ("Cit", "Cas") else "ConstrSide"}.get(m.group(1), m.group(1))
        return [zone], face
    if name == "SSCasemate":
        return ["SSC"], "ConstrSide"
    return [], name  # 无区域的通用名：Deck、Belt、Bulge、Trans、Inclin、Bottom、ConstrSide、炮塔、舰桥……


def armor_category(name: str):
    zones, face = parse_material(name)
    zs = set(zones)
    ends = zs & {"Bow", "St"}
    if re.match(r"^Tur\d+GkBar$", name) or "Barbette" in name:
        return "barbette"
    if re.match(r"^Tur\d+Gk(Top|Down)$", name) or name.startswith(("Turret", "AuTurret", "Art")):
        return None  # 炮塔本体在炮塔数据里单独统计
    if name.startswith(("Bridge", "SS_Bridge", "Kdp")):
        return "bridge"
    if name.startswith(("Rudder", "Funnel", "SG")) or name in ("common", "zero"):
        return None
    if "Bottom" in face:
        return "bottom"
    if "Bulge" in face or name == "Bulge":
        return "bulge"
    if "Trans" in face or name == "Trans":
        return "bulkhead"
    if "Inclin" in face or name == "Inclin":
        return "slope"
    if face in ("Deck", "Fdck", "Hang", "ArtDeck", "Top") or name == "Deck":
        if "Cit" in zs or "OCit" in zs or name == "Deck":
            return "armDeck"
        if zs == {"SS"} or (face == "Top" and "SS" in zs):
            return "ss"
        if ends:
            return "deckEnds"
        return "deckMid"
    if face in ("Belt", "Side", "ConstrSide", "ArtSide") or name in ("Belt", "ConstrSide"):
        if name in ("Belt", "OCit_Belt") or (face == "Belt" and zs & {"Cit", "OCit"} and not ends):
            return "belt"
        if face == "Side" and zs & {"Cit", "OCit"} and not ends:
            return "citSide"
        if zs == {"SS"}:
            return "ss"
        if ends and not (zs & {"Cit"}):
            return "sideEnds"
        if ends:  # Dual_Cit_Bow_Side 等：核心区前后端
            return "citSide" if face != "Belt" else "belt"
        if name == "ConstrSide":
            return None  # 位置不明的通用侧板，不计入
        return "sideMid"
    return None


def armor_summary(armor: dict, names: list[str]):
    cats = defaultdict(set)
    raw = defaultdict(set)
    for key, thk in armor.items():
        key = int(key)
        mid = key & 0xFFFF
        name = names[mid] if mid < len(names) else "unknown_%d" % mid
        t = round(float(thk), 1)
        raw[name].add(t)
        if t <= 0:
            continue
        cat = armor_category(name)
        if cat:
            cats[cat].add(t)
    out: dict = {k: sorted(_num(x) for x in v) for k, v in cats.items()}
    # 老式巡洋舰没有“中段”区域，核心区一直延伸到主甲板：中段甲板/侧板取核心区的甲板/装甲带
    if "deckMid" not in out and "armDeck" in out and any(n.startswith("Cit_") for n in raw):
        out["deckMid"] = [min(out["armDeck"])]
        out["midFromCit"] = True
    if "sideMid" not in out and "belt" in out and any(n.startswith("Cit_") for n in raw):
        out["sideMid"] = [min(out["belt"])]
        out["midFromCit"] = True
    # 主装甲带最厚处：核心区装甲带 + 中段侧板里明显加厚的部分（衣阿华 307、俾斯麦 320 落在中段区域）。
    # 驱逐舰这类只有一层薄侧板的船没有主装甲带。
    belt_vals = set(out.get("belt", []))
    side_mid = out.get("sideMid", [])
    if side_mid:  # 比最薄处厚一倍以上，或本身 ≥ 76 mm（老式无畏舰整段侧面都是装甲带）
        belt_vals |= {v for v in side_mid if v >= 2 * min(side_mid) or v >= 76}
    if belt_vals:
        out["beltMax"] = max(belt_vals)
    return out, {k: sorted(v) for k, v in raw.items()}


def _num(x: float):
    return int(x) if float(x).is_integer() else x


def turret_armor(gun: dict, names: list[str]):
    res = defaultdict(set)
    for key, thk in (gun.get("armor") or {}).items():
        key = int(key)
        name = names[key & 0xFFFF] if (key & 0xFFFF) < len(names) else "?"
        t = round(float(thk), 1)
        if t <= 0:
            continue
        if name in ("TurretFwd", "TurretFront"):
            res["front"].add(t)
        elif name == "TurretSide":
            res["side"].add(t)
        elif name == "TurretTop":
            res["top"].add(t)
        elif name == "TurretAft":
            res["rear"].add(t)
        elif "Barbette" in name or "GkBar" in name:
            res["barbette"].add(t)
    return {k: _num(max(v)) for k, v in res.items()}


# ---------------------------------------------------------------- 配件选择
def pick_config(sui: dict, top: bool = True):
    """按升级树选出满级（top）或初始（stock）配件，返回 ({组件类型: 模块键}, 选中的升级项)。"""
    ups = {k: v for k, v in sui.items() if isinstance(v, dict) and "ucType" in v}
    by_type = defaultdict(list)
    for k, v in ups.items():
        by_type[v["ucType"]].append(k)
    chosen = []
    for keys in by_type.values():
        prevs = {ups[k].get("prev") for k in keys}
        if top:
            ends = [k for k in keys if k not in prevs]  # 不是任何人的前置 = 末端
        else:
            ends = [k for k in keys if not ups[k].get("prev")]
        chosen.append(sorted(ends)[-1] if ends else keys[0])
    comp: dict[str, list] = {}
    for k in chosen:
        for ctype, mods in (ups[k].get("components") or {}).items():
            if not mods:
                continue
            if ctype in comp:
                inter = [m for m in comp[ctype] if m in mods]
                comp[ctype] = inter or comp[ctype]
            else:
                comp[ctype] = list(mods)
    return {c: m[-1] if top else m[0] for c, m in comp.items()}, chosen


# ---------------------------------------------------------------- 武器
def shell_info(p: dict):
    t = p.get("ammoType")
    out = {"type": {"CS": "SAP"}.get(t, t), "dmg": r(p.get("alphaDamage"), 0), "v": r(p.get("bulletSpeed"), 0),
           "mass": r(p.get("bulletMass"), 1), "krupp": r(p.get("bulletKrupp"), 0), "drag": r(p.get("bulletAirDrag"), 3),
           "cal": r((p.get("bulletDiametr") or 0) * 1000, 0)}
    if t == "HE":
        out["pen"] = r(p.get("alphaPiercingHE"), 0)
        out["fire"] = r(max(0.0, p.get("burnProb") or 0) * 100, 1)
    elif t == "CS":
        out["pen"] = r(p.get("alphaPiercingCS"), 0)
        out["ric"] = [r(p.get("bulletRicochetAt"), 1), r(p.get("bulletAlwaysRicochetAt"), 1)]
    elif t == "AP":
        out["fuse"] = r(p.get("bulletDetonator"), 3)
        out["fuseTh"] = r(p.get("bulletDetonatorThreshold"), 0)
        out["ric"] = [r(p.get("bulletRicochetAt"), 1), r(p.get("bulletAlwaysRicochetAt"), 1)]
        out["norm"] = r(p.get("bulletCapNormalizeMaxAngle"), 1)
    return out


def guns_of(module: dict):
    return [v for k, v in module.items() if k.startswith("HP_") and isinstance(v, dict) and "ammoList" in v]


def artillery_info(art: dict, fc: dict | None, gp: dict):
    guns = guns_of(art)
    if not guns:
        return None, None
    g0 = guns[0]
    max_dist = art.get("maxDist") or 0
    fc_coef = (fc or {}).get("maxDistCoef", 1.0) or 1.0
    rng_km = max_dist / 1000.0 * fc_coef
    sigma = (art.get("sigmaCount") or 0) * ((fc or {}).get("sigmaCountCoef", 1.0) or 1.0)
    disp = None
    if g0.get("idealRadius") and g0.get("idealDistance"):
        # 最大射程处的水平散布（米）
        min_r, ideal_r, ideal_d = g0.get("minRadius", 0), g0["idealRadius"], g0["idealDistance"]
        disp = (min_r + rng_km * 1000 / BW_TO_M * (ideal_r - min_r) / ideal_d) * BW_TO_M
    rot = (g0.get("rotationSpeed") or [0])[0]
    shells = []
    for a in g0.get("ammoList") or []:
        p = gp.get(a)
        if p is not None:
            shells.append(shell_info(gp_safe.todict(p)))
    layout = defaultdict(int)
    for gun in guns:
        layout[gun.get("numBarrels", 1)] += 1
    return {
        "cal": r(g0.get("barrelDiameter", 0) * 1000, 0),
        "layout": " + ".join("%d×%d" % (n, b) for b, n in sorted(layout.items(), reverse=True)),
        "barrels": sum(gun.get("numBarrels", 1) for gun in guns),
        "reload": r(g0.get("shotDelay"), 2),
        "range": r(rng_km, 2),
        "rot180": r(180.0 / rot, 1) if rot else None,
        "sigma": r(sigma, 2),
        "disp": r(disp, 0),
        "shells": shells,
    }, g0


def atba_info(atba: dict, gp: dict):
    guns = guns_of(atba)
    if not guns:
        return None
    groups = defaultdict(lambda: {"n": 0, "barrels": 0})
    for gun in guns:
        key = (r(gun.get("barrelDiameter", 0) * 1000, 0), gun.get("shotDelay"), tuple(gun.get("ammoList") or []))
        groups[key]["n"] += 1
        groups[key]["barrels"] += gun.get("numBarrels", 1)
    out = []
    for (cal, reload, ammo), v in sorted(groups.items(), key=lambda kv: (-kv[0][0], kv[0][1] or 0)):
        shell = shell_info(gp_safe.todict(gp[ammo[0]])) if ammo and ammo[0] in gp else None
        out.append({"cal": cal, "mounts": v["n"], "barrels": v["barrels"], "reload": r(reload, 2), "shell": shell})
    return {"range": r((atba.get("maxDist") or 0) / 1000.0, 2), "groups": out}


def torpedo_info(tm: dict, gp: dict, tr: dict | None = None):
    guns = guns_of(tm)
    if not guns:
        return None
    g0 = guns[0]
    ammo = g0["ammoList"][0] if g0.get("ammoList") and g0["ammoList"][0] in gp else None
    t = gp_safe.todict(gp.get(ammo)) if ammo else {}
    return {
        "name": (tr or {}).get("IDS_" + ammo.upper()) if ammo else None,
        "launchers": len(guns), "tubes": g0.get("numBarrels"),
        "reload": r(g0.get("shotDelay"), 1),
        "dmg": r((t.get("alphaDamage") or 0) / TORPEDO_DAMAGE_DIV + (t.get("damage") or 0), 0),
        "speed": r(t.get("speed"), 1),
        "range": r((t.get("maxDist") or 0) * BW_TO_M / 1000.0, 2),
        "det": r(t.get("visibilityFactor"), 2),
    }



def torpedo_options(s: dict, chosen: str, gp: dict, tr: dict):
    """满级鱼雷之外、升级树里其他可换装的鱼雷（比如基林的 Mk16 mod. 1）。"""
    mods = []
    for v in (s.get("ShipUpgradeInfo") or {}).values():
        if isinstance(v, dict) and v.get("ucType") == "_Torpedoes":
            mods += [m for m in (v.get("components") or {}).get("torpedoes") or [] if m not in mods]
    base = torpedo_info(s.get(chosen) or {}, gp, tr)
    seen = [base]
    out = []
    for m in mods:
        if m == chosen:
            continue
        info = torpedo_info(s.get(m) or {}, gp, tr)
        if info and info not in seen:
            seen.append(info)
            out.append(info)
    return out or None


def aa_info(modules: list[dict]):
    auras = defaultdict(lambda: {"dps": 0.0, "range": 0.0, "hit": None})
    flak = None
    for mod in modules:
        for v in mod.values():
            if not (isinstance(v, dict) and "areaDamage" in v and "type" in v):
                continue
            if v.get("innerBubbleCount") or v.get("outerBubbleCount"):
                n = (v.get("innerBubbleCount") or 0) + (v.get("outerBubbleCount") or 0)
                flak = {"n": r(n, 0), "dmg": r((v.get("bubbleDamage") or 0) * TICKS_PER_SECOND, 0),
                        "range": r((v.get("maxDistance") or 0) / 1000, 2)}
                continue
            per = v.get("areaDamagePeriod") or 0
            if per:
                a = auras[v.get("type")]
                a["dps"] += (v.get("areaDamage") or 0) / per
                a["range"] = max(a["range"], (v.get("maxDistance") or 0) / 1000)
                a["hit"] = v.get("hitChance")
    out = {t: {"dps": r(a["dps"], 0), "range": r(a["range"], 2), "hit": r((a["hit"] or 0) * 100, 0)}
           for t, a in auras.items() if a["dps"] > 0}
    if flak:
        out["flak"] = flak
    return out or None


# ---------------------------------------------------------------- 消耗品
def km(v):
    return "%s km" % g(round(v * BW_TO_M / 1000, 2))


def pct(v):
    return "%s%%" % g(round(v * 100, 2))


def cons_fx(t: str, v: dict, hull: dict, gp: dict) -> list[str]:
    """消耗品效果说明（每条一句）。次数、冷却、持续时间单独存。"""
    fx: list[str] = []
    work = v.get("workTime") or 0
    mods = v.get("modifiers") or {}
    if t == "regenCrew":
        sp = v.get("regenerationHPSpeed") or 0
        fx.append("每秒回复最大血量的 %s，共 %s" % (pct(sp), pct(sp * work)))
        regen = hull.get("regen")
        if regen:
            fx.append("可修复：非核心区伤害的 %s，核心区的 %s" % (pct(regen[0]), pct(regen[1])))
    elif t == "airDefenseDisp":
        fx.append("持续伤害 +%s" % pct((v.get("areaDamageMultiplier") or 1) - 1))
        fx.append("黑云伤害 +%s" % pct((v.get("bubbleDamageMultiplier") or 1) - 1))
    elif t == "fighter":
        fx.append("%s 架战斗机" % g(v.get("fightersNum") or 0))
        if v.get("radius"):
            fx.append("巡逻半径 %s" % km(v["radius"]))
    elif t == "scout":
        fx.append("主炮射程 +%s" % pct((v.get("artilleryDistCoeff") or 1) - 1))
        if mods.get("GMIdealRadius") and mods["GMIdealRadius"] < 1:
            fx.append("主炮散布 −%s" % pct(1 - mods["GMIdealRadius"]))
    elif t == "smokeGenerator":
        fx.append("烟幕半径 %d m" % round((v.get("radius") or 0) * BW_TO_M))
        fx.append("每团烟存在 %s 秒" % g(v.get("lifeTime") or 0))
        if v.get("startDelayTime"):
            fx.append("启动延迟 %s 秒" % g(v["startDelayTime"]))
    elif t == "speedBoosters":
        fx.append("最高航速 +%s" % pct(v.get("boostCoeff") or 0))
    elif t == "sonar":
        fx.append("探测舰船 %s" % km(v.get("distShip") or 0))
        fx.append("探测鱼雷 %s" % km(v.get("distTorpedo") or 0))
        if v.get("distSeaMine"):
            fx.append("探测水雷 %s" % km(float(v["distSeaMine"])))
    elif t == "rls":
        fx.append("探测舰船 %s" % km(v.get("distShip") or 0))
        if v.get("affectedClasses"):
            fx.append("只能探测：" + "、".join(CLASS_ZH.get(c, c) for c in v["affectedClasses"]))
    elif t == "torpedoReloader":
        fx.append("鱼雷装填时间变为 %s 秒" % g(v.get("torpedoReloadTime") or 0))
    elif t == "artilleryBoosters":
        fx.append("主炮装填 −%s" % pct(v.get("boostCoeff") or 0))
    elif t == "fastRudders":
        fx.append("下潜 / 上浮速度 +%s" % pct((v.get("maxBuoyancySpeedCoeff") or 1) - 1))
        fx.append("潜航舵换挡时间 −%s" % pct(1 - (v.get("buoyancyRudderTimeCoeff") or 1)))
    elif t == "subsEnergyFreeze":
        fx.append("持续期间下潜能力不消耗")
    elif t == "massHeal":
        own = v.get("ownHealPart") or 0
        fx.append("自身每秒回复最大血量的 %s，共 %s" % (pct(own), pct(own * work)))
        buff = gp_safe.todict(gp.get(v.get("allyBuffName") or "")) or {}
        ally = (buff.get("level_%s" % v.get("allyBuffLevel")) or {}).get("allyHealthRegenPercent")
        if v.get("workRadius"):
            fx.append("%s 内友军每秒回复 %s，共 %s" % (km(v["workRadius"]), pct(ally or 0), pct((ally or 0) * work))
                      if ally else "作用半径 %s" % km(v["workRadius"]))
    elif t == "vampireDamage":
        if mods.get("damageGMHealCoeff"):
            fx.append("主炮造成伤害的 %s 转为回血" % pct(mods["damageGMHealCoeff"]))
    if v.get("preparationTime"):
        fx.append("准备时间 %s 秒" % g(v["preparationTime"]))
    if v.get("isAutoConsumable"):
        fx.append("自动使用")
    return fx


def consumables_info(ship: dict, gp: dict, tr: dict, hull: dict):
    sa = gp_safe.todict(ship.get("ShipAbilities")) or {}
    slots = []
    for slot_key in sorted(sa, key=lambda s: sa[s].get("slot", 0)):
        alts = []
        for ab_name, variant in sa[slot_key].get("abils") or []:
            ab = gp_safe.todict(gp.get(ab_name)) or {}
            var = ab.get(variant) or {}
            t = var.get("consumableType")
            title_ids = var.get("titleIDs") or ab_name
            name = (tr.get("IDS_DOCK_CONSUME_TITLE_" + title_ids.upper())
                    or tr.get("IDS_DOCK_CONSUME_TITLE_" + ab_name.upper()) or ab_name)
            n = var.get("numConsumables")
            item = {"name": name, "type": t, "n": "∞" if n == -1 else n,
                    "cd": r(var.get("reloadTime"), 1), "dur": r(var.get("workTime"), 1)}
            fx = cons_fx(t, var, hull, gp)
            if fx:
                item["fx"] = fx
            alts.append(item)
        if alts:
            slots.append(alts)
    return slots


def hull_regen(hull: dict):
    """维修小组能修复的比例：[非核心区, 核心区]，来自船体各受击部位的 regeneratedHPPart。"""
    cit, other = None, []
    for v in hull.values():
        if isinstance(v, dict) and "regeneratedHPPart" in v:
            if v.get("hlType") == "citadel_hitlocation":
                cit = v["regeneratedHPPart"]
            else:
                other.append(v["regeneratedHPPart"])
    if cit is None or not other:
        return None
    return [r(max(other), 3), r(cit, 3)]


# ---------------------------------------------------------------- 主流程
def load_ru_names(path: str | None) -> dict[int, str]:
    out: dict[int, str] = {}
    if path and os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            for vid, v in json.load(fh)["data"].items():
                loc = v.get("localization") or {}
                name = (loc.get("shortmark") or {}).get("ru") or (loc.get("mark") or {}).get("ru")
                if name:
                    out[int(vid)] = name
    return out


def build(gp_path: str, mo_path: str, materials_path: str, ru_names: dict[int, str] | None = None, debug=False):
    gp = gp_safe.load(gp_path)
    with open(mo_path, "rb") as fh:
        tr = gettext.GNUTranslations(fh)._catalog
    with open(materials_path, encoding="utf-8") as fh:
        names = json.load(fh)["names"]
    ru_names = ru_names or {}
    ships = []
    for key, obj in gp.items():
        if getattr(getattr(obj, "typeinfo", None), "type", None) != "Ship":
            continue
        s = gp_safe.todict(obj)
        if s.get("group") not in PLAYABLE_GROUPS:
            continue
        idx = s.get("index") or key.split("_")[0]
        species = s["typeinfo"].get("species")
        nation = s["typeinfo"].get("nation")
        cfg, chosen = pick_config(s.get("ShipUpgradeInfo") or {}, top=True)
        hull = s.get(cfg.get("hull", ""), {}) or {}
        if not hull:
            continue
        armor, armor_raw = armor_summary(hull.get("armor") or {}, names)
        fc = s.get(cfg.get("fireControl", ""), None)
        art, gun0 = artillery_info(s.get(cfg.get("artillery", ""), {}) or {}, fc, gp) if cfg.get("artillery") else (None, None)
        if gun0:
            armor["turret"] = turret_armor(gun0, names)
        flood = (hull.get("floodNodes") or [[DEFAULT_UW_COEFF]])[0][0]
        engine = s.get(cfg.get("engine", ""), {}) or {}
        aa_mods = [s.get(cfg.get(c, ""), {}) or {} for c in ("airDefense", "atba", "artillery") if cfg.get(c)]
        size = hull.get("size") or []
        h = {
            "hp": r(hull.get("health"), 0),
            "speed": r((hull.get("maxSpeed") or 0) * (1 + (engine.get("speedCoef") or 0)), 1),
            "rudder": r((hull.get("rudderTime") or 0) * 2.0 / PORT_SHIP_TIME_SCALE, 2),
            "turn": r(hull.get("turningRadius"), 0),
            "det": r(hull.get("visibilityFactor"), 2),
            "detAir": r(hull.get("visibilityFactorByPlane"), 2),
            "ptz": r(max(0.0, (DEFAULT_UW_COEFF - flood) / DEFAULT_UW_COEFF * 100), 0),
            "size": [r(x, 1) for x in size[:2]] if len(size) >= 2 else None,
            "regen": hull_regen(hull),
        }
        item = {
            "id": s.get("id"), "idx": idx, "key": key,
            "zh": tr.get("IDS_" + idx) or ru_names.get(s.get("id")) or key,
            "ru": ru_names.get(s.get("id")),
            "tier": s.get("level"), "type": species, "typeZh": TYPE_ZH.get(species, species),
            "nation": nation, "nationZh": NATION_ZH.get(nation, nation),
            "group": s.get("group"), "groupZh": GROUP_ZH.get(s.get("group"), s.get("group")),
            "hull": h,
            "armor": armor,
            "main": art,
            "sec": atba_info(s.get(cfg.get("atba", ""), {}) or {}, gp) if cfg.get("atba") else None,
            "torp": torpedo_info(s.get(cfg.get("torpedoes", ""), {}) or {}, gp, tr) if cfg.get("torpedoes") else None,
            "aa": aa_info(aa_mods),
            "cons": consumables_info(s, gp, tr, h),
        }
        if item["torp"]:
            item["torp"]["alt"] = torpedo_options(s, cfg["torpedoes"], gp, tr)
        if debug:
            item["_config"] = chosen
            item["_armorRaw"] = armor_raw
        ships.append(_prune(item))
    ships.sort(key=lambda x: (-(x["tier"] or 0), x["type"] or "", x["nation"] or "", x["zh"]))
    return ships


def _prune(o):
    """去掉值为 None 的键，减小文件。"""
    if isinstance(o, dict):
        return {k: _prune(v) for k, v in o.items() if v is not None}
    if isinstance(o, list):
        return [_prune(v) for v in o]
    return o


def write_ships(path: str, ships: list[dict], version: str):
    """一行一艘船：文件小，版本之间的改动在 git 里一目了然。"""
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write('{"version":%s,"count":%d,"ships":[\n' % (json.dumps(version, ensure_ascii=False), len(ships)))
        fh.write(",\n".join(json.dumps(s, ensure_ascii=False, separators=(",", ":")) for s in ships))
        fh.write("\n]}\n")
    os.replace(tmp, path)
