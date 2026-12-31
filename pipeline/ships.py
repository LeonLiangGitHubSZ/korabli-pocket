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
import html
import json
import math
import os
import re
import struct
import sys
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gp_safe  # noqa: E402

# 游戏里能玩到的船（排除活动、已下架等）；clan = 军团战租借的复制品，不收
PLAYABLE_GROUPS = {"upgradeable", "special", "ultimate", "superShip", "start", "specialUnsellable", "earlyAccess"}
# 正在测试的船（科研 / 加值）：数值会随测试调整，前端标“测试”
TEST_GROUPS = {"demoWithoutStats", "demoWithoutStatsPrem"}
INCLUDED_GROUPS = PLAYABLE_GROUPS | TEST_GROUPS
BW_TO_M = 30.0                # BigWorld 距离单位 → 米
TORPEDO_DAMAGE_DIV = 3.0      # 鱼雷伤害 = alphaDamage / 3 + damage（游戏代码 ModifiersApply.getTorpedoDamage）
# 鱼雷每秒走的距离（米）= 航速（节）× 0.514444 × 5.22。反应时间 = 被发现距离 ÷ 这个速度，上浮距离 = armingTime × 这个速度；
# 和浩舰 593 种鱼雷逐个核对：上浮距离全部一致，反应时间只差 1 种（浩舰把同航速同射程的另一种鱼雷算进去了）
TORP_M_PER_KN = 0.514444 * 5.22
IA_KMS = (10, 14, 18, 22)     # 浩舰给的落角对应这几个距离（km）
DEFAULT_UW_COEFF = 0.333      # 鱼雷防护基准：floodNodes[0][0] 等于它时防护为 0
PORT_SHIP_TIME_SCALE = 2.61   # 港口显示转舵时间 = 原始值 × 2 / 2.61（游戏代码常量）
TICKS_PER_SECOND = 7          # 黑云伤害 = bubbleDamage × 每秒 7 个服务器帧
SHIP_MODEL_TO_M = 15.0        # 船体模型坐标 1 单位 ≈ 15 米（landaire/wows-toolkit 实测，误差约 ±3%）；水线在 y = 0
SCHEMA = 7                    # ships.json 结构版本：改了生成逻辑就加 1，每日任务会据此重建（游戏数据没变也重建）
DEFAULT_FORSAG_MAX_SPEED = 2.5  # 引擎“起步加力”默认只到 2.5 节（几乎没有效果），比它大才算弹射起步

NATION_ZH = {
    "USSR": "苏联", "Russia": "苏联", "Germany": "德国", "USA": "美国", "Japan": "日本", "United_Kingdom": "英国",
    "France": "法国", "Italy": "意大利", "Pan_Asia": "泛亚", "Europe": "欧洲", "Netherlands": "荷兰",
    "Commonwealth": "英联邦", "Pan_America": "泛美", "Spain": "西班牙", "Events": "活动", "Common": "通用",
}
TYPE_ZH = {"Battleship": "战列舰", "Cruiser": "巡洋舰", "Destroyer": "驱逐舰", "AirCarrier": "航空母舰", "Submarine": "潜艇"}
GROUP_ZH = {
    "upgradeable": "科研", "special": "加值", "ultimate": "特殊", "superShip": "超级战舰", "clan": "军团",
    "start": "初始", "specialUnsellable": "特殊", "earlyAccess": "抢先体验",
    "demoWithoutStats": "测试", "demoWithoutStatsPrem": "测试·加值",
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


ZONE_ZH = {"Bow": "艏部", "St": "艉部", "Cas": "舯部", "Cit": "核心区", "OCit": "外层核心区", "SS": "上层建筑",
           "SSC": "舯部上层建筑"}
FACE_ZH = {"Deck": "甲板", "Belt": "装甲带", "Side": "侧壁", "ConstrSide": "舷侧板", "ArtSide": "炮位侧壁", "ArtDeck": "炮位甲板",
           "Bottom": "舰底", "Bulge": "防雷带", "Trans": "横隔壁", "FwdTrans": "前横隔壁", "AftTrans": "后横隔壁",
           "Inclin": "倾斜装甲", "Top": "顶部", "Fdck": "飞行甲板", "Hang": "机库", "Barbette": "炮座",
           "BridgeTop": "舰桥顶", "BridgeSide": "舰桥侧壁", "BridgeBottom": "舰桥底", "SGBarbette": "副炮炮座",
           "SGDown": "副炮座底"}
PART_ZH = {"Bridge": "舰桥", "Kdp": "指挥仪", "Funnel": "烟囱", "Rudder": "舵", "Turret": "主炮塔", "AuTurret": "副炮塔",
           "Art": "炮位"}
SIDE_ZH = {"Top": "顶", "Side": "侧壁", "Bottom": "底", "Down": "底", "Fwd": "正面", "Front": "正面", "Aft": "背面",
           "Barbette": "炮座", "Barbette2": "炮座（第二段）"}
CAT_ZH = {"deckEnds": "艏艉甲板", "deckMid": "中段甲板", "sideEnds": "艏艉侧板", "sideMid": "中段侧板",
          "belt": "主装甲带（核心区）", "armDeck": "装甲甲板", "citSide": "核心区侧壁", "slope": "倾斜装甲",
          "bulkhead": "横向隔壁", "bulge": "防雷带", "ss": "上层建筑", "bridge": "舰桥 / 指挥仪", "barbette": "炮座",
          "bottom": "舰底", "other": "其他"}


def plate_label(name: str) -> str:
    """装甲材质名 → 中文说明，比如 Cas_Deck → 舯部甲板、Dual_Cit_Cas_Deck → 核心区与舯部之间的甲板。"""
    m = re.match(r"^Tur(\d+)Gk(Bar|Top|Down)$", name)
    if m:
        return "%s 号主炮炮座%s" % (m.group(1), {"Bar": "", "Top": "顶", "Down": "底"}[m.group(2)])
    if name.startswith("Dual_"):
        parts = name.split("_")
        if len(parts) >= 4:
            a, b, face = parts[1], parts[2], "_".join(parts[3:])
            fz = FACE_ZH.get(face, face)
            if a == b:
                return "%s内部%s" % (ZONE_ZH.get(a, a), fz)
            return "%s与%s之间的%s" % (ZONE_ZH.get(a, a), ZONE_ZH.get(b, b), fz)
    zones, face = parse_material(name)
    if zones:
        return ZONE_ZH.get(zones[0], zones[0]) + FACE_ZH.get(face, face)
    for part in sorted(PART_ZH, key=len, reverse=True):
        if name.startswith(part):
            rest = name[len(part):]
            return PART_ZH[part] + SIDE_ZH.get(rest, rest)
    if name in ("SGBarbetteSS", "SGDownSS"):
        return "上层建筑" + FACE_ZH[name[:-2]]
    if name in FACE_ZH:  # Belt、Deck 这类不带区域的材质名：游戏数据没写在哪个区域
        return FACE_ZH[name] + "（未标区域）"
    return name


def armor_summary(armor: dict, names: list[str]):
    """按类别汇总装甲。返回 (类别 → [厚度，从薄到厚], 原始 {材质: [厚度]}, 逐块列表 [类别, 中文名, [厚度，从薄到厚]])。

    同一材质的多块板（键的高 16 位是层号）在船上是不同位置的板，并不叠在一起（比如莫昂宗德舯部甲板
    有 60 mm 和 15 mm 两块）。层号和面积大小没有固定关系（统计过：艏艉甲板多数第 1 块更薄，舯部甲板
    一半一半），游戏参数里也没有几何数据，看不出哪块是主体，所以全部列出，不挑“代表值”。
    """
    layers: dict[str, dict[int, float]] = defaultdict(dict)
    for key, thk in armor.items():
        key = int(key)
        mid = key & 0xFFFF
        name = names[mid] if mid < len(names) else "unknown_%d" % mid
        layers[name][key >> 16] = round(float(thk), 1)
    allv = defaultdict(set)
    plates = []
    seen_labels: dict[str, int] = defaultdict(int)
    for name in sorted(layers):
        vals = [t for _, t in sorted(layers[name].items()) if t > 0]
        if not vals:
            continue
        cat = armor_category(name)
        label = plate_label(name)
        seen_labels[label] += 1
        if seen_labels[label] > 1:  # 两种材质译名相同（如 Cas_Belt 和 SideCas），加序号区分
            label += " " + "①②③④⑤⑥⑦⑧⑨"[min(seen_labels[label], 9) - 1]
        plates.append([cat or "other", label, sorted({_num(v) for v in vals})])
        if cat:
            allv[cat].update(vals)
    out: dict = {cat: sorted(_num(x) for x in vals) for cat, vals in allv.items()}
    # 老式巡洋舰没有“中段”区域，核心区一直延伸到主甲板：中段甲板/侧板取核心区的甲板/装甲带
    if "deckMid" not in out and "armDeck" in out and any(n.startswith("Cit_") for n in layers):
        out["deckMid"] = [min(out["armDeck"])]
        out["midFromCit"] = True
    if "sideMid" not in out and "belt" in out and any(n.startswith("Cit_") for n in layers):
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
    order = {c: i for i, c in enumerate(ARMOR_CATS + ["other"])}
    plates.sort(key=lambda x: (order.get(x[0], 99), x[1]))
    raw = {k: sorted(v.values()) for k, v in layers.items()}
    return out, raw, plates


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


def can_turn_360(gun: dict) -> bool:
    """炮塔能不能水平转一整圈。游戏参数里能转一整圈的炮塔，horizSector 写成 [0, 0]，
    转不过去的角度不写在这里，而是用 deadZone 写“不能开火区”（比如彼得罗巴甫洛夫斯克 [[155, -155]]：
    船尾那 50° 能转过去、但不能开火；也有不写 deadZone 的）。普通炮塔写成 [-150, 150] 这种范围，剩下的角度转不过去。"""
    hs = gun.get("horizSector")
    return isinstance(hs, (list, tuple)) and len(hs) == 2 and hs[0] == 0 and hs[1] == 0


def turn_360_numbers(art: dict) -> list[int]:
    """能 360° 转的炮塔编号（从船头往船尾数，就是挂点名 HP_xGM_N 的 N；207 艘有 360° 炮塔的船都核对过顺序）。
    和浩舰“特色 → 360度转炮(2,3,1)”的编号逐艘对过，861 艘全部一致。"""
    out = []
    names = sorted((k for k, v in art.items() if k.startswith("HP_") and isinstance(v, dict) and "ammoList" in v),
                   key=lambda k: (int(m.group(1)) if (m := re.search(r"(\d+)$", k)) else 0, k))
    for i, k in enumerate(names):
        if can_turn_360(art[k]):
            m = re.search(r"(\d+)$", k)
            out.append(int(m.group(1)) if m else i + 1)
    return sorted(out)


def dispersion(gun: dict, taper_m: float | None = None):
    """散布公式参数（游戏代码里的算法，landaire/wows-toolkit 核对过）：
    水平半径(m) = h0 + hk × 距离(km)，其中 h0 = 30 × minRadius，hk = 1000 × (idealRadius − minRadius) / idealDistance；
    垂直半径 = 水平半径 × 系数，系数在 0 km 时为 v[0]，到 delim × 最大射程时线性变到 v[1]，再到最大射程时变到 v[2]。
    taperDist（km）以内游戏还会再收窄水平散布，公式算出来的偏大。最大射程用所在武器的 range。
    """
    min_r, ideal_r, ideal_d = gun.get("minRadius"), gun.get("idealRadius"), gun.get("idealDistance")
    if min_r is None or not ideal_r or not ideal_d:
        return None
    out = {"h0": r(min_r * BW_TO_M, 1), "hk": r(1000.0 * (ideal_r - min_r) / ideal_d, 2),
           "v": [r(gun.get("radiusOnZero") or 0, 3), r(gun.get("radiusOnDelim") or 0, 3), r(gun.get("radiusOnMax") or 0, 3)],
           "delim": r(gun.get("delim") or 0.5, 3)}
    if taper_m:
        out["taper"] = r(taper_m / 1000.0, 1)
    return out


def sigma_half(sigma: float):
    """sigma 下一半炮弹落在散布圈多大比例的半径以内。
    每发炮弹的落点比例 r 服从 N(0, 1/sigma) 截在 [−1, 1]，超出的改为均匀分布，所以
    P(|r| ≤ t) = erf(t·sigma/√2) + (1 − erf(sigma/√2))·t（游戏脚本 gaussClamped，见 landaire/wows-toolkit）。"""
    if not sigma or sigma <= 0:
        return None
    tail = 1 - math.erf(sigma / math.sqrt(2))
    lo, hi = 0.0, 1.0
    for _ in range(50):
        mid = (lo + hi) / 2
        if math.erf(mid * sigma / math.sqrt(2)) + tail * mid < 0.5:
            lo = mid
        else:
            hi = mid
    return r((lo + hi) / 2, 3)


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
        "r360": turn_360_numbers(art),
        "reload": r(g0.get("shotDelay"), 2),
        "range": r(rng_km, 2),
        "rot180": r(180.0 / rot, 1) if rot else None,
        "sigma": r(sigma, 2),
        "sigmaHalf": sigma_half(sigma),
        "disp": r(disp, 0),
        "dispF": dispersion(g0, art.get("taperDist")),
        "shells": shells,
    }, g0


def atba_info(atba: dict, gp: dict):
    guns = guns_of(atba)
    if not guns:
        return None
    rng_km = (atba.get("maxDist") or 0) / 1000.0
    groups = defaultdict(lambda: {"n": 0, "barrels": 0, "gun": None})
    for gun in guns:
        key = (r(gun.get("barrelDiameter", 0) * 1000, 0), gun.get("shotDelay"), tuple(gun.get("ammoList") or []))
        groups[key]["n"] += 1
        groups[key]["barrels"] += gun.get("numBarrels", 1)
        groups[key]["gun"] = groups[key]["gun"] or gun
    out = []
    for (cal, reload, ammo), v in sorted(groups.items(), key=lambda kv: (-kv[0][0], kv[0][1] or 0)):
        shell = shell_info(gp_safe.todict(gp[ammo[0]])) if ammo and ammo[0] in gp else None
        out.append({"cal": cal, "mounts": v["n"], "barrels": v["barrels"], "reload": r(reload, 2), "shell": shell,
                    "disp": dispersion(v["gun"], atba.get("taperDist"))})
    sigma = atba.get("sigmaCount")
    res = {"range": r(rng_km, 2), "sigma": r(sigma, 2), "sigmaHalf": sigma_half(sigma or 0), "groups": out}
    disps = {json.dumps(gr["disp"], sort_keys=True) for gr in out}
    if len(disps) == 1:  # 绝大多数船各组副炮散布参数相同：只存一份
        res["disp"] = out[0]["disp"]
        for gr in out:
            gr.pop("disp", None)
    return res


def torpedo_info(tm: dict, gp: dict, tr: dict | None = None):
    guns = guns_of(tm)
    if not guns:
        return None
    g0 = guns[0]
    ammo = g0["ammoList"][0] if g0.get("ammoList") and g0["ammoList"][0] in gp else None
    t = gp_safe.todict(gp.get(ammo)) if ammo else {}
    speed, det, arming = t.get("speed") or 0, t.get("visibilityFactor") or 0, t.get("armingTime")
    m_per_s = speed * TORP_M_PER_KN
    # 几种发射管混装（比如 2 座四联装 + 4 座单装）：写出组成；散布角度取管数最多的那种（浩舰也是这么挑的）
    kinds = defaultdict(int)
    for gun in guns:
        kinds[gun.get("numBarrels") or 1] += 1
    main_gun = max(guns, key=lambda x: x.get("numBarrels") or 1)
    ang = [r(x, 1) for x in (main_gun.get("torpedoAngles") or [])[:2] if isinstance(x, (int, float))]
    info = {
        "name": (tr or {}).get("IDS_" + ammo.upper()) if ammo else None,
        "launchers": len(guns), "tubes": g0.get("numBarrels"),
        "reload": r(g0.get("shotDelay"), 1),
        "dmg": r((t.get("alphaDamage") or 0) / TORPEDO_DAMAGE_DIV + (t.get("damage") or 0), 0),
        "speed": r(t.get("speed"), 1),
        "range": r((t.get("maxDist") or 0) * BW_TO_M / 1000.0, 2),
        "det": r(t.get("visibilityFactor"), 2),
        "rt": r(det * 1000 / m_per_s, 1) if det and m_per_s else None,
        "arm": r(arming * m_per_s, 0) if arming and m_per_s else None,
        "ang": ang if len(ang) == 2 else None,
    }
    if len(kinds) > 1:
        info["mix"] = " + ".join("%d×%d" % (n, b) for b, n in sorted(kinds.items(), reverse=True))
        info["total"] = sum(b * n for b, n in kinds.items())
    return info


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


HL_KEYS = {"Bow": "bow", "St": "st", "Cas": "cas", "SS": "ss", "SSC": "ssc", "Cit": "cit", "OCit": "ocit"}


def hit_locations(hull: dict):
    """船体各部位的血量上限：艏、艉、舯部、上层建筑、核心区……打满之后再命中这里伤害会大幅减少。"""
    out = {}
    for k, short in HL_KEYS.items():
        v = hull.get(k)
        if isinstance(v, dict) and v.get("maxHP"):
            out[short] = r(v["maxHP"], 0)
    return out or None


def engine_boost(engine: dict):
    """弹射起步（游戏参数 forwardEngineForsag）：航速低于 until 节时推力 × k，起步加速快。"""
    k, until = engine.get("forwardEngineForsag"), engine.get("forwardEngineForsagMaxSpeed")
    if not k or not until or float(until) <= DEFAULT_FORSAG_MAX_SPEED + 1e-6:
        return None
    return {"k": r(k, 2), "until": r(until, 1)}


# ---------------------------------------------------------------- 作战指令（F 键）
WEAPON_ZH = {"WEAPONS_MAIN": "主炮", "WEAPONS_ATBA": "副炮", "WEAPONS_SECONDARY": "副炮", "WEAPONS_TORPEDO": "鱼雷",
             "WEAPONS_TORPEDOES": "鱼雷"}
ABSOLUTE_MODS = {"healthRegen", "regenerationHPSpeed"}  # 这些是加数值，其余修正项都是乘系数
MOD_ZH = {"engineForwardForsageMaxSpeed": "弹射起步（前进）的航速上限", "engineBackwardForsageMaxSpeed": "弹射起步（倒车）的航速上限",
          "GMRotationSpeed": "主炮回转速度"}
PROGRESS_ZH = {"citadel_hits": "每次击穿敌舰核心区", "suppcv": "每次协助友军（烟幕掩护、侦察、为友军校射）",
               "tanking": "15 秒内受到 3 艘敌舰的潜在伤害", "stay_visible": "被发现期间", "stay_invisible": "未被发现期间"}


def html_to_text(s: str) -> str:
    s = re.sub(r"</p>|<br\s*/?>", "\n", s or "")
    s = html.unescape(re.sub(r"<[^>]+>", "", s))
    return "\n".join(line.strip() for line in s.splitlines() if line.strip())


def mod_label(key: str, tr: dict) -> str:
    return tr.get("IDS_PARAMS_MODIFIER_" + key.upper()) or MOD_ZH.get(key) or key


def mod_value(val, species: str):
    if isinstance(val, dict):
        val = val.get(species, next(iter(val.values()), None))
    return val if isinstance(val, (int, float)) and not isinstance(val, bool) else None


def mod_text(key: str, val, tr: dict, species: str) -> str:
    """效果修正项 → 中文，比如 GSShotDelay 0.8 → 副炮装填时间 ×0.8（−20%）。名称取游戏自己的中文。"""
    label, val = mod_label(key, tr), mod_value(val, species)
    if val is None:
        return label
    if key in ABSOLUTE_MODS:
        return "%s +%s" % (label, g(val))
    pct_v = round((val - 1) * 100)
    return "%s ×%s（%s%d%%）" % (label, g(val), "+" if pct_v > 0 else "−", abs(pct_v))


def _parts(trig: dict, prefix: str):
    return [v for k, v in trig.items() if k.startswith(prefix) and isinstance(v, dict)]


def rage_info(module: dict, tr: dict, species: str, gp: dict | None = None):
    """作战指令（游戏里叫 RageMode，按 F 启用；部分船进度满了自动启用）。"""
    rm = (module or {}).get("RageMode")
    if not isinstance(rm, dict):
        return None
    key = (rm.get("rageModeName") or "").upper()
    desc_id = rm.get("descriptionIDS") or ""
    auto = bool(rm.get("isAutoUsage"))
    desc = (tr.get(desc_id + "_AUTO") if auto else tr.get(desc_id + "_OVERRIDE_FOR_WEB")) or tr.get(desc_id) or ""
    out = {"name": tr.get("IDS_DOCK_RAGE_MODE_TITLE_" + key) or rm.get("rageModeName") or "作战指令",
           "desc": html_to_text(desc).replace("[CMD_ACTIVATE_RAGE_MODE]", "F"), "auto": auto}
    if (rm.get("boostDuration") or 0) > 0:
        out["dur"] = r(rm["boostDuration"], 1)
    if (rm.get("maxActivationCount") or -1) > 0:
        out["max"] = rm["maxActivationCount"]
    fx = [mod_text(k, v, tr, species) for k, v in (rm.get("modifiers") or {}).items()]
    # 分等级的效果（每启用一次升一级）放在单独的修正项对象里
    buff = gp.get(rm.get("buffParamsName") or "") if gp else None
    if buff is not None:
        b = gp_safe.todict(buff)
        levels = [b[k] for k in sorted((k for k in b if re.fullmatch(r"level_\d+", k)), key=lambda k: int(k[6:])) if b[k]]
        if levels:
            out["levels"] = len(levels)
            for mk in dict.fromkeys(k for lv in levels for k in lv):
                vals = [mod_value(lv.get(mk), species) for lv in levels]
                if any(v is None for v in vals):
                    continue
                sign = "+" if mk in ABSOLUTE_MODS else "×"
                fx.append("%s %s" % (mod_label(mk, tr), " / ".join(sign + g(v) for v in vals)))
    triggers = {k: v for k, v in rm.items() if k.startswith("GameLogicTrigger") and isinstance(v, dict)}
    # 有的进度只在“被发现 / 未被发现”期间累积：由另一个触发器开关
    gated = {}
    for trig in triggers.values():
        for act in _parts(trig, "Action"):
            if act.get("type") == "ToggleRageModeProgressAction":
                for a in _parts(trig, "Activator"):
                    if a.get("type") == "VisibilityChangedActivator":
                        gated[act.get("triggerName")] = "被发现期间" if a.get("isVisible") else "未被发现期间"
    progress = []
    for tk, trig in triggers.items():
        acts = _parts(trig, "Activator")
        a = acts[0] if acts else {}
        for act in _parts(trig, "Action"):
            t = act.get("type")
            if t == "RageModeProgressAction":
                pn, at = act.get("progressName") or "", a.get("type")
                if at == "HitActivator":
                    cond = "%s每命中一次" % ("、".join(WEAPON_ZH.get(w, w) for w in a.get("weaponTypes") or []) or "武器")
                elif at == "PotentialDamageActivator":
                    cond = "每承受 %s 潜在伤害" % g(a.get("potentialDamageShift") or 0)
                elif at == "AdjustmentShotActivator":
                    cond = "主炮炮弹每次落在敌舰附近"
                elif at == "TimerActivator":
                    cond = (gated.get(tk) or PROGRESS_ZH.get(pn, "")) + "每 %s 秒" % g(a.get("duration") or 0)
                else:
                    cond = PROGRESS_ZH.get(pn) or "每次满足条件"
                v = act.get("progress") or 0
                progress.append("%s：直接充满" % cond if v >= 100 else "%s +%s%%" % (cond, g(v)))
            elif t == "ApplyHealBonusAction":
                fx.append("每秒回复 %s 血量，持续 %s 秒" % (g(act.get("healPerSecond") or 0), g(act.get("duration") or 0)))
            elif t == "ReduceSquadronPreparationTimeAction":
                fx.append("中队准备时间 −%s 秒" % g(act.get("reduceTime") or 0))
            elif t == "IncreaseConsumablesCountAction":
                fx.append("消耗品可用次数 +%s" % g(act.get("count") or 1))
    if rm.get("decrementCount") and rm.get("decrementPeriod"):
        progress.append("%s 秒没有进度后，每 %s 秒减少 %s%%" % (g(rm.get("decrementDelay") or 0), g(rm["decrementPeriod"]),
                                                       g(rm["decrementCount"])))
    if fx:
        out["fx"] = fx
    if progress:
        out["progress"] = progress
    return out


# ---------------------------------------------------------------- 核心区位置（伤害判定盒）
_MODEL_RE = re.compile(r"^content/gameplay/[A-Za-z0-9_][A-Za-z0-9_./-]*\.model$")


def splash_file(model_path: str | None):
    """船体模型路径 → 本地 .splash 文件名（社区仓库里和模型放在同一目录）。路径来自下载的数据，先校验格式。"""
    if not model_path or not _MODEL_RE.match(model_path) or ".." in model_path:
        return None
    return model_path[len("content/gameplay/"):-len(".model")].replace("/", "__") + ".splash"


def parse_splash(data: bytes) -> dict[str, tuple]:
    """.splash 文件：u32 个数，每个盒子 u32 名字长度 + 名字 + 6 个 float（min xyz, max xyz）。只当数据读，越界就停。"""
    out: dict[str, tuple] = {}
    if len(data) < 4:
        return out
    (n,) = struct.unpack_from("<I", data, 0)
    o = 4
    for _ in range(min(n, 5000)):
        if o + 4 > len(data):
            break
        (ln,) = struct.unpack_from("<I", data, o)
        o += 4
        if ln > 256 or o + ln + 24 > len(data):
            break
        name = data[o:o + ln].decode("ascii", "replace")
        o += ln
        box = struct.unpack_from("<6f", data, o)
        o += 24
        if all(math.isfinite(v) and abs(v) < 100 for v in box):
            out[name] = box
    return out


def citadel_shape(boxes: dict[str, tuple], names: list[str] | None):
    """核心区位置（米）：top = 顶部高出水线多少（负数 = 在水线下），bottom = 底部在水线下多深，len = 长度。"""
    bx = [boxes[n] for n in names or [] if n in boxes]
    if not bx:
        return None
    return {"top": r(max(b[4] for b in bx) * SHIP_MODEL_TO_M, 1) + 0.0,  # + 0.0：不输出 -0.0
            "bottom": r(min(b[1] for b in bx) * SHIP_MODEL_TO_M, 1) + 0.0,
            "len": r((max(b[5] for b in bx) - min(b[2] for b in bx)) * SHIP_MODEL_TO_M, 0)}


def apply_splash(items: list[dict], splash_dir: str | None):
    """给每艘船加上核心区位置（armor.cit），并去掉 build() 留下的临时字段。返回成功的船数。"""
    ok = 0
    for s in items:
        model, names = s.pop("_model", None), s.pop("_citBoxes", None)
        fn = splash_file(model)
        path = os.path.join(splash_dir, fn) if splash_dir and fn else None
        if not path or not os.path.exists(path):
            continue
        with open(path, "rb") as fh:
            cit = citadel_shape(parse_splash(fh.read()), names)
        if cit:
            s["armor"]["cit"] = cit
            ok += 1
    return ok


# ---------------------------------------------------------------- 浩舰补充数据
# 游戏参数里算不出来的几样用浩舰（iwarship.net）的值（主人同意）：主炮 / 副炮前后齐射角、鱼雷前后最小射界
# （炮塔、发射管朝向在游戏模型里，GameParams 没有），主炮落角（按公开弹道模型算的和浩舰差 0.2–0.5°）。
# 下载来的文件只当数据读；格式不对的行跳过；挑出来的几行值不一样就不填（宁缺毋错）。
IW_AMMO = {"AP": "AP", "HE": "HE", "CS": "SAP"}  # 浩舰的弹种写法 → 我们的


def layout_key(s) -> str:
    """炮塔布局的统一写法：我们的“1×4 + 2×3”和浩舰的“1x4+2x3”都变成“1x4+2x3”。"""
    return s.replace("×", "x").replace(" ", "") if isinstance(s, str) else ""


def _is_num(x) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def _pair(v):
    """浩舰的 [前, 后]：两个 0–180 的数，取整；格式不对返回 None。"""
    if isinstance(v, list) and len(v) == 2 and all(_is_num(x) and 0 <= x <= 180 for x in v):
        return [r(v[0], 0), r(v[1], 0)]
    return None


# 浩舰“特色”：游戏参数里要找很多散落的字段，主人同意直接用浩舰的（2026-12-30“不好算就拿他们的”）。
# 每项 {"g": 分区, "n": 短名（对比表用）, "t": 说明（详情页用，可以没有）}；写法照浩舰页面。
# 不收：360 度转炮（自己算，main.r360）、作战指令（rage）、弹射起步（hull.boost）、替换鱼雷（torp.alt）这几样已经有了；
# 轻型 / 重型船壳（装甲分区更细）；航母飞机的几项（主人 12-19 没选飞机）；diffSplashArmorCoeff、newDiametr 浩舰页面上不显示、含义不明。
SPECIES_ZH = {"Destroyer": "驱逐", "Cruiser": "巡洋", "Battleship": "战列", "AirCarrier": "航母", "Submarine": "潜艇", "Auxiliary": "辅助舰"}


def _f(g, n, t=None):
    return {"g": g, "n": n, "t": t} if t else {"g": g, "n": n}


def _fnum(v):
    return ("%g" % v) if _is_num(v) else None


def feat_art(sp) -> list[dict]:
    sp = sp if isinstance(sp, dict) else {}
    out = []
    if sp.get("disabled") is True:
        out.append(_f("main", "无常规射击", "禁用常规射击模式（主炮不能用常规方式开火）"))
    ss = sp.get("proSS")
    if isinstance(ss, dict) and _is_num(ss.get("lifetime")):
        t = "持续 %s 秒" % _fnum(ss["lifetime"])
        if _is_num(ss.get("delay")) and abs(ss["delay"] - 2.7) > 1e-6:
            t += "，延迟 %s 秒" % _fnum(ss["delay"])
        if _is_num(ss.get("radius")):
            t += "，半径 %s 公里" % _fnum(ss["radius"])
        out.append(_f("main", "烟雾弹", t))
    return out


def feat_hull(sp) -> list[dict]:
    """不收浩舰的轻型 / 重型船壳（后面的数是船壳厚度 mm）：我们的装甲分区写得更细，主人 12-30 说没必要。"""
    sp = sp if isinstance(sp, dict) else {}
    out = []
    if sp.get("AccessoriesMaintenance") is True:
        out.append(_f("hull", "配件少损坏", "更低的配件损坏概率"))
    return out


def feat_torp(sp) -> list[dict]:
    sp = sp if isinstance(sp, dict) else {}
    out = []
    if sp.get("useOneShot") is True:
        out.append(_f("torp", "可单发", "鱼雷可以一发一发地射"))
    if sp.get("subTorpedoType") == 1:
        out.append(_f("torp", "声导雷", "潜艇的声呐引导鱼雷"))
    ign = sp.get("ignoreClasses")
    if isinstance(ign, list) and ign:
        out.append(_f("torp", "深水鱼雷", "打不到" + "、".join(SPECIES_ZH.get(c, str(c)) for c in ign)))
    drop = sp.get("dropTargetAtDistance")
    if isinstance(drop, dict) and drop:
        parts = []
        for c in ("Destroyer", "Cruiser", "Battleship", "AirCarrier", "Submarine"):
            v = drop.get(c)
            v = v.get("0") if isinstance(v, dict) else None
            if isinstance(v, str):
                parts.append("%s %s" % (SPECIES_ZH[c], v))
        out.append(_f("torp", "特殊脱锁", "离目标这么近时声导雷不再追踪（括号里是和同级标准的差）：" + "，".join(parts) if parts else None))
    return out


def feat_sec(sp) -> list[dict]:
    out, seen = [], set()
    for x in sp if isinstance(sp, list) else []:
        for key, name in (("CSbulletRicochetAt", "SAP"), ("APbulletRicochetAt", "AP")):
            v = x.get(key) if isinstance(x, dict) else None
            if isinstance(v, list) and len(v) == 2 and all(_is_num(a) for a in v):
                seen.add("%s %s/%s°" % (name, _fnum(v[0]), _fnum(v[1])))
    if seen:
        out.append(_f("sec", "副炮跳弹角", "、".join(sorted(seen)) + "（开始跳弹 / 一定跳弹）"))
    return out


def match_features(items: list[dict], ex: dict) -> dict[int, list[dict]]:
    """浩舰特色：{船 ID: [特色]}。主炮按口径 + 布局、船体按血量挑我们用的那一行；鱼雷按航速 + 射程分默认和可换的；
    连发射击来自浩舰的“特殊”表。浩舰有这艘船、但一项都没有时给空列表（和“没取到”区分开）。"""
    out = {}
    for s in items:
        key = s.get("key")
        if not any(key in ex[k] for k in ("f_art", "f_hull", "f_torp", "f_sec", "f_drum")):
            continue
        feats: list[dict] = []
        for drum in ex["f_drum"].get(key, [])[:1]:
            feats.append(_f("main", "连发射击", drum.rstrip("。")))
        m = s.get("main")
        art_rows = ex["f_art"].get(key, [])
        if m:
            rows = [x for x in art_rows if not x[3] and abs(x[0] - (m.get("cal") or 0)) <= 1]
            rows = [x for x in rows if x[1] == layout_key(m.get("layout"))] or rows
            feats += rows[0][2] if rows else []
        # 二级主炮：另一组口径小一些、按主炮方式操作的炮（三笠 04、先军等），浩舰单独一行
        for x in art_rows:
            if x[3]:
                feats.append(_f("main", "二级主炮", "另有一组 %s mm 主炮（%s）%s" % (
                    _fnum(x[0]), x[1].replace("x", "×").replace("+", " + "), "，不能常规射击" if x[4] else "")))
                break
        hp = (s.get("hull") or {}).get("hp")
        rows = [x for x in ex["f_hull"].get(key, []) if hp and abs(x[0] - hp) < 1]
        feats += rows[0][1] if rows else []
        sec_rows = ex["f_sec"].get(key, [])
        if s.get("sec") and sec_rows:
            feats += sec_rows[0]
        t = s.get("torp")
        if t:
            opts = [(None, t)] + [(a.get("name"), a) for a in t.get("alt") or []]
            seen = set()  # 同一项特色默认鱼雷和可换鱼雷都有时只写一次（写在默认鱼雷上）
            for name, o in opts:
                rows = [x for x in ex["f_torp"].get(key, [])
                        if abs(x[0] - (o.get("speed") or 0)) < 0.6 and abs(x[1] - (o.get("range") or 0)) < 0.06]
                for f in rows[0][2] if rows else []:
                    if f["n"] in seen:
                        continue
                    seen.add(f["n"])
                    f = dict(f)
                    if name:
                        f["t"] = ("%s（可换鱼雷 %s）" % (f["t"], name)) if f.get("t") else "可换鱼雷 %s" % name
                    feats.append(f)
        out[s["id"]] = feats
    return out


def iwarship_extra(path: str) -> dict[str, dict[str, list[tuple]]]:
    """浩舰舰船详情里要用的几样，按船 key 分好（有几种配置的船有几行）：
    art   主炮：(口径 mm, 布局, [前齐射角, 后齐射角])
    sec   副炮：([前齐射角, 后齐射角],)
    torp  鱼雷：(航速 节, 射程 km, [前最小射界, 后最小射界])
    shell 主炮炮弹：(弹种, 弹重 kg, 初速 m/s, [IA_KMS 各距离的落角])
    每一段是 JSON 字符串，要再解析一次。"""
    with open(path, encoding="utf-8") as fh:
        raw = json.load(fh)

    def rows(name):
        v = raw.get(name) if isinstance(raw, dict) else None
        if isinstance(v, str):
            v = json.loads(v)
        return [x for x in v if isinstance(x, dict) and isinstance(x.get("name"), str)] if isinstance(v, list) else []

    out = {k: defaultdict(list) for k in ("art", "sec", "torp", "shell", "f_art", "f_hull", "f_torp", "f_sec", "f_drum")}
    for x in rows("artillery"):
        if _is_num(x.get("barrelDiameter")):
            sp = x.get("special") if isinstance(x.get("special"), dict) else {}
            out["f_art"][x["name"]].append((x["barrelDiameter"], layout_key(x.get("number")), feat_art(sp), sp.get("isSecArt") is True,
                                            sp.get("disabled") is True))
        fa, cal = _pair(x.get("horizSector")), x.get("barrelDiameter")
        if fa and _is_num(cal):
            out["art"][x["name"]].append((cal, layout_key(x.get("number")), fa))
    for x in rows("hull"):
        if _is_num(x.get("health")):
            out["f_hull"][x["name"]].append((x["health"], feat_hull(x.get("special"))))
    for x in rows("specials"):
        drum = (x.get("specials") or {}).get("drumMode") if isinstance(x.get("specials"), dict) else None
        if isinstance(drum, str) and drum.strip():
            out["f_drum"][x["name"]].append(drum.strip())
    for x in rows("atba"):
        out["f_sec"][x["name"]].append(feat_sec(x.get("special")))
        fa = _pair(x.get("horizSector"))
        if fa:
            out["sec"][x["name"]].append((fa,))
    for x in rows("torpedoes"):
        if _is_num(x.get("speed")) and _is_num(x.get("maxDist")):
            out["f_torp"][x["name"]].append((x["speed"], x["maxDist"], feat_torp(x.get("special"))))
        fa, speed, rng = _pair(x.get("horizSector")), x.get("speed"), x.get("maxDist")
        if fa and _is_num(speed) and _is_num(rng):
            out["torp"][x["name"]].append((speed, rng, fa))
    for x in rows("penetration"):
        typ, mass, v = IW_AMMO.get(x.get("ammoType")), x.get("Pms"), x.get("Psp")
        ia = [x.get("impactAngleAt%d" % km) for km in IA_KMS]
        ia = [r(a, 1) if _is_num(a) and 0 <= a <= 90 else None for a in ia]
        if typ and _is_num(mass) and _is_num(v) and any(a is not None for a in ia):
            out["shell"][x["name"]].append((typ, mass, v, ia))
    return {k: dict(v) for k, v in out.items()}


def _unique(vals):
    """几行的值都一样才返回这个值，否则 None。"""
    seen = {json.dumps(v) for v in vals}
    return json.loads(seen.pop()) if len(seen) == 1 else None


def match_firing_angles(items: list[dict], art: dict[str, list[tuple]]) -> dict[int, list[int]]:
    """主炮前后齐射角：{船 ID: [前, 后]}。有几种主炮配置时挑口径相同的，还不止一种再看炮塔布局。"""
    out = {}
    for s in items:
        m = s.get("main")
        rows = art.get(s.get("key")) if m else None
        if not rows:
            continue
        same_cal = [x for x in rows if abs(x[0] - (m.get("cal") or 0)) <= 1]
        pick = [x for x in same_cal if x[1] == layout_key(m.get("layout"))] or same_cal
        v = _unique(x[2] for x in pick) if pick else None
        if v:
            out[s["id"]] = v
    return out


def match_sec_angles(items: list[dict], sec: dict[str, list[tuple]]) -> dict[int, list[int]]:
    """副炮前后齐射角：{船 ID: [前, 后]}。"""
    out = {}
    for s in items:
        rows = sec.get(s.get("key")) if s.get("sec") else None
        v = _unique(x[0] for x in rows) if rows else None
        if v:
            out[s["id"]] = v
    return out


def match_torp_angles(items: list[dict], torp: dict[str, list[tuple]]) -> dict[int, list[int]]:
    """鱼雷前后最小射界（发射管的属性）：{船 ID: [前, 后]}，按默认鱼雷的航速和射程找浩舰的行
    （浩舰只收了每艘船的默认鱼雷，可换的鱼雷没有）。"""
    out = {}
    for s in items:
        t = s.get("torp")
        rows = torp.get(s.get("key")) if t else None
        if not rows:
            continue
        pick = [x for x in rows if abs(x[0] - (t.get("speed") or 0)) < 0.6 and abs(x[1] - (t.get("range") or 0)) < 0.06]
        v = _unique(x[2] for x in pick) if pick else None
        if v:
            out[s["id"]] = v
    return out


def match_impact_angles(items: list[dict], shell: dict[str, list[tuple]]) -> dict[tuple[int, int], list]:
    """主炮落角：{(船 ID, 第几种炮弹): [IA_KMS 各距离的落角]}，按弹种、弹重、初速找浩舰的行
    （我们的初速是整数，浩舰的带半米，比如 731.5，所以初速差 1 m/s 以内都算）。"""
    out = {}
    for s in items:
        m = s.get("main")
        rows = shell.get(s.get("key")) if m else None
        if not rows:
            continue
        for i, sh in enumerate(m.get("shells") or []):
            pick = [x for x in rows if x[0] == sh.get("type") and abs(x[1] - (sh.get("mass") or 0)) < 0.5
                    and abs(x[2] - (sh.get("v") or 0)) <= 1]
            v = _unique(x[3] for x in pick) if pick else None
            if v:
                out[(s["id"], i)] = v
    return out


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


IMG_RE = re.compile(r"vehicle/large/(\w+?)_([0-9a-f]{64})\.png")


def load_images(path: str | None) -> dict[int, str]:
    """官网 vortex 舰船列表里的大图（icons.large，870×512 透明底的港口渲染图）。

    路径是 vehicle/large/<船的编号>_<64 位校验码>.png，换图校验码就变，不带校验码的地址打不开。
    只存校验码（编号和 ships.json 的 idx 一致，对不上的不收）；网页拼成 glossary.korabli.su/icons/ 下的地址直接加载，图不进仓库。"""
    out: dict[int, str] = {}
    if path and os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            for vid, v in json.load(fh)["data"].items():
                m = IMG_RE.fullmatch(((v.get("icons") or {}).get("large")) or "")
                if m and m.group(1) == (v.get("name") or "").split("_")[0]:
                    out[int(vid)] = m.group(2)
    return out


ART_RE = re.compile(r"https://ops-media\.korabli\.su/armory/images/([\w.-]+?\.[0-9a-f]{32}\.jpg)")
ART_KEEP = 4  # 每艘船最多留几张插画（新的在后面）


def armory_art(state: dict) -> dict[int, list[str]]:
    """官方商店里单船商品的宣传插画（icons.innerBackground，2560×1440 的 jpg）。

    只收主商品是一艘船的商品（entitlements 里 isPrimary 的 ship 只有一个，identifier = 船的 ID）。
    同一艘船的几个商品（比如金币版、煤炭版）插画常常一样：按文件名里的 32 位校验码去重。只存文件名。"""
    out: dict[int, list[str]] = {}
    for b in ((state.get("content") or {}).get("bundles") or {}).values():
        sh = [e for e in (b.get("entitlements") or []) if e.get("type") == "ship" and e.get("isPrimary")]
        if len(sh) != 1 or not str(sh[0].get("identifier") or "").isdigit():
            continue
        m = ART_RE.fullmatch(((b.get("icons") or {}).get("innerBackground")) or "")
        if not m:
            continue
        lst = out.setdefault(int(sh[0]["identifier"]), [])
        if m.group(1).rsplit(".", 2)[1] not in {x.rsplit(".", 2)[1] for x in lst}:
            lst.append(m.group(1))
    return out


def merge_art(ships: list[dict], art: dict[int, list[str]]) -> int:
    """把商店插画并进每艘船的 art（累积：商品下架了也保留，商店轮换上架的会越收越多），返回改了几艘。"""
    n = 0
    for s in ships:
        new = art.get(s["id"])
        if not new:
            continue
        old = list(s.get("art") or [])
        seen = {x.rsplit(".", 2)[1] for x in old}
        add = [x for x in new if x.rsplit(".", 2)[1] not in seen]
        if add:
            s["art"] = (old + add)[-ART_KEEP:]
            n += 1
    return n


NEWS_RE = re.compile(r"[0-9a-f-]{36}\.(?:jpg|png)")


def load_news_art(path: str) -> dict[int, list[str]]:
    """人工核对过的官网新闻插画（pipeline/news_art.json）：船 ID → cdn-static.korabli.su/media/image/ 下的文件名。"""
    out: dict[int, list[str]] = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as fh:
            for sid, v in (json.load(fh).get("ships") or {}).items():
                fs = [x["f"] for x in v.get("imgs") or [] if NEWS_RE.fullmatch(x.get("f") or "")]
                if fs and sid.isdigit():
                    out[int(sid)] = fs
    return out


def apply_news_art(ships: list[dict], news: dict[int, list[str]]) -> int:
    """按 news_art.json 重写每艘船的 news（以文件为准：删掉的也会去掉），返回改了几艘。"""
    n = 0
    for s in ships:
        want = news.get(s["id"])
        if want != s.get("news"):
            if want:
                s["news"] = want
            else:
                s.pop("news", None)
            n += 1
    return n


def apply_images(ships: list[dict], imgs: dict[int, str]) -> int:
    """把船图校验码写进每艘船的 img，返回改了几艘。imgs 为空（接口没连上）时不动，沿用上一版。"""
    n = 0
    for s in ships:
        h = imgs.get(s["id"])
        if h and s.get("img") != h:
            s["img"] = h
            n += 1
    return n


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
        if s.get("group") not in INCLUDED_GROUPS:
            continue
        idx = s.get("index") or key.split("_")[0]
        species = s["typeinfo"].get("species")
        nation = s["typeinfo"].get("nation")
        cfg, chosen = pick_config(s.get("ShipUpgradeInfo") or {}, top=True)
        hull = s.get(cfg.get("hull", ""), {}) or {}
        if not hull:
            continue
        armor, armor_raw, plates = armor_summary(hull.get("armor") or {}, names)
        fc = s.get(cfg.get("fireControl", ""), None)
        art, gun0 = artillery_info(s.get(cfg.get("artillery", ""), {}) or {}, fc, gp) if cfg.get("artillery") else (None, None)
        if gun0:
            armor["turret"] = turret_armor(gun0, names)
        armor["plates"] = plates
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
            "hl": hit_locations(hull),
            "boost": engine_boost(engine),
            "detSmoke": r(hull["visibilityCoefGKInSmoke"], 2) if (hull.get("visibilityCoefGKInSmoke") or 0) > 0.01 else None,
            "draft": r(hull.get("draft"), 1),
            "tonnage": r(hull.get("tonnage"), 0),
        }
        item = {
            "id": s.get("id"), "idx": idx, "key": key,
            "zh": tr.get("IDS_" + idx) or ru_names.get(s.get("id")) or key,
            "ru": ru_names.get(s.get("id")),
            "tier": s.get("level"), "type": species, "typeZh": TYPE_ZH.get(species, species),
            "nation": nation, "nationZh": NATION_ZH.get(nation, nation),
            "group": s.get("group"), "groupZh": GROUP_ZH.get(s.get("group"), s.get("group")),
            "test": True if s.get("group") in TEST_GROUPS else None,
            "hull": h,
            "armor": armor,
            "main": art,
            "sec": atba_info(s.get(cfg.get("atba", ""), {}) or {}, gp) if cfg.get("atba") else None,
            "torp": torpedo_info(s.get(cfg.get("torpedoes", ""), {}) or {}, gp, tr) if cfg.get("torpedoes") else None,
            "aa": aa_info(aa_mods),
            "cons": consumables_info(s, gp, tr, h),
            "rage": rage_info(s.get(cfg.get("specials", ""), {}), tr, species, gp) if cfg.get("specials") else None,
            "_model": hull.get("model"),
            "_citBoxes": (hull.get("Cit") or {}).get("splashBoxes"),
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


def write_ships(path: str, ships: list[dict], version: str, with_plates: bool = True):
    """一行一艘船：文件小，版本之间的改动在 git 里一目了然。

    逐块装甲（armor.plates）只有详情页用，单独写到同目录的 plates.json，打开详情页时才下载。
    with_plates = False：只重写 ships.json（在上一版数据上补数值时，手里没有逐块装甲，不能覆盖 plates.json）。"""
    rows, plates = [], {}
    for s in ships:
        s = {k: v for k, v in s.items() if k not in ("_model", "_citBoxes")}
        armor = dict(s.get("armor") or {})
        p = armor.pop("plates", None)
        if p:
            plates[str(s["id"])] = p
        s["armor"] = armor
        rows.append(s)
    _write_lines(path, '{"version":%s,"count":%d,"ships":[\n' % (json.dumps(version, ensure_ascii=False), len(rows)),
                 (json.dumps(s, ensure_ascii=False, separators=(",", ":")) for s in rows), "\n]}\n")
    if not with_plates:
        return
    _write_lines(os.path.join(os.path.dirname(path), "plates.json"),
                 '{"version":%s,"ships":{\n' % json.dumps(version, ensure_ascii=False),
                 ("%s:%s" % (json.dumps(k), json.dumps(v, ensure_ascii=False, separators=(",", ":"))) for k, v in plates.items()),
                 "\n}}\n")


def _write_lines(path: str, head: str, lines, tail: str):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(head)
        fh.write(",\n".join(lines))
        fh.write(tail)
    os.replace(tmp, path)
