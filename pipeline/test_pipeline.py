"""数据转换脚本的单元测试：python3 -I -m unittest discover -s pipeline"""
import json
import os
import struct
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import ships  # noqa: E402

SHIPS_JSON = os.path.join(HERE, "..", "public", "data", "ships.json")
PLATES_JSON = os.path.join(HERE, "..", "public", "data", "plates.json")


class ArmorTest(unittest.TestCase):
    def test_parse_material(self):
        self.assertEqual(ships.parse_material("Cas_Deck"), (["Cas"], "Deck"))
        self.assertEqual(ships.parse_material("Dual_Cit_Cas_Deck"), (["Cit", "Cas"], "Deck"))
        self.assertEqual(ships.parse_material("SideCas"), (["Cas"], "Belt"))
        self.assertEqual(ships.parse_material("SideBow"), (["Bow"], "ConstrSide"))
        self.assertEqual(ships.parse_material("Bulge"), ([], "Bulge"))

    def test_category(self):
        cases = {
            "Cas_Deck": "deckMid", "Bow_Deck": "deckEnds", "St_ConstrSide": "sideEnds", "Cas_ConstrSide": "sideMid",
            "Cit_Belt": "belt", "Cit_Deck": "armDeck", "Dual_Cit_Cas_Deck": "armDeck", "Cit_Side": "citSide",
            "Cit_Inclin": "slope", "Cit_Trans": "bulkhead", "Cit_Bulge": "bulge", "SS_Side": "ss",
            "Tur1GkBar": "barbette", "TurretFwd": None, "Rudder": None, "ConstrSide": None, "Cit_Bottom": "bottom",
        }
        for name, cat in cases.items():
            self.assertEqual(ships.armor_category(name), cat, name)

    def test_summary(self):
        names = ["zero", "Cas_Deck", "Bow_ConstrSide", "Cit_Belt", "Cas_ConstrSide"]
        armor = {1: 57.0, 2: 32.0, 3: 410.0, 4: 32.0, (1 << 16) | 4: 300.0, 0: 0.0}
        out, raw, plates = ships.armor_summary(armor, names)
        self.assertEqual(out["deckMid"], [57])
        self.assertEqual(out["sideEnds"], [32])
        self.assertEqual(out["sideMid"], [32, 300])
        self.assertEqual(out["beltMax"], 410)
        self.assertIn("zero", raw)
        self.assertIn(["sideMid", "舯部舷侧板", [32, 300]], plates)

    def test_layers_are_regions(self):
        # 莫昂宗德舯部甲板：同一材质两块（60 mm、15 mm），看不出哪块是主体，两块都列出（从薄到厚）
        names = ["zero", "Cas_Deck", "SideCas"]
        armor = {1: 60.0, (1 << 16) | 1: 15.0, 2: 60.0, (1 << 16) | 2: 60.0}
        out, _, plates = ships.armor_summary(armor, names)
        self.assertEqual(out["deckMid"], [15, 60])
        self.assertEqual(plates[0], ["deckMid", "舯部甲板", [15, 60]])
        self.assertEqual(plates[1], ["sideMid", "舯部装甲带", [60]])  # 同厚度的两块只列一次

    def test_plate_label(self):
        cases = {"Cas_Deck": "舯部甲板", "Dual_Cit_Cas_Deck": "核心区与舯部之间的甲板", "Dual_SS_SS_Side": "上层建筑内部侧壁",
                 "Tur2GkBar": "2 号主炮炮座", "Tur1GkTop": "1 号主炮炮座顶", "Belt": "装甲带（未标区域）",
                 "BridgeBottom": "舰桥底", "SS_BridgeTop": "上层建筑舰桥顶", "RudderSide": "舵侧壁"}
        for name, label in cases.items():
            self.assertEqual(ships.plate_label(name), label, name)

    def test_duplicate_labels(self):
        _, _, plates = ships.armor_summary({1: 60.0, 2: 30.0}, ["zero", "Cas_Belt", "SideCas"])
        self.assertEqual([p[1] for p in plates], ["舯部装甲带", "舯部装甲带 ②"])


class WeaponTest(unittest.TestCase):
    def test_dispersion(self):
        gun = {"minRadius": 2.6, "idealRadius": 9.5, "idealDistance": 1000.0, "radiusOnZero": 0.2, "radiusOnDelim": 0.6,
               "radiusOnMax": 0.8, "delim": 0.5}
        d = ships.dispersion(gun, 5000)
        self.assertEqual(d, {"h0": 78.0, "hk": 6.9, "v": [0.2, 0.6, 0.8], "delim": 0.5, "taper": 5.0})
        self.assertAlmostEqual(d["h0"] + d["hk"] * 26.63, 261.7, places=1)  # 大和港口最大散布 262 m
        self.assertIsNone(ships.dispersion({"minRadius": 1.0}))

    def test_sigma_half(self):
        self.assertAlmostEqual(ships.sigma_half(2.0), 0.326, delta=0.002)  # erf(√2·t) + (1 − erf(√2))·t = 0.5
        h = ships.sigma_half(1.7)
        self.assertGreater(h, ships.sigma_half(2.1))
        self.assertIsNone(ships.sigma_half(0))


class HullTest(unittest.TestCase):
    def test_hit_locations(self):
        hull = {"SS": {"maxHP": 5000.0}, "Cit": {"maxHP": 165500.0}, "Bow": {"maxHP": 2700.0}, "Hull": {"maxHP": 1.0}, "St": 3}
        self.assertEqual(ships.hit_locations(hull), {"ss": 5000, "cit": 165500, "bow": 2700})
        self.assertIsNone(ships.hit_locations({}))

    def test_boost(self):
        self.assertIsNone(ships.engine_boost({"forwardEngineForsag": 2.5, "forwardEngineForsagMaxSpeed": 2.5}))
        self.assertEqual(ships.engine_boost({"forwardEngineForsag": 1.75, "forwardEngineForsagMaxSpeed": 24.0}),
                         {"k": 1.75, "until": 24.0})


class RageTest(unittest.TestCase):
    def test_rage(self):
        tr = {"IDS_DOCK_RAGE_MODE_TITLE_TANKING_BOOST": "即时攻击反制",
              "IDS_RAGE_MODE_DESCRIPTION_TANKING_AUTO": "<p>每当您……都将自动激活。</p>",
              "IDS_PARAMS_MODIFIER_GSSHOTDELAY": "副炮装填时间", "IDS_PARAMS_MODIFIER_HEALTHREGEN": "战舰持续修理"}
        rm = {"rageModeName": "tanking_boost", "descriptionIDS": "IDS_RAGE_MODE_DESCRIPTION_TANKING", "isAutoUsage": True,
              "boostDuration": 8.0, "maxActivationCount": -1, "modifiers": {"GSShotDelay": 0.8, "healthRegen": 250.0},
              "GameLogicTrigger": {"Action": {"progress": 100.0, "progressName": "tanking", "type": "RageModeProgressAction"},
                                   "Activator": {"subRibbons": [56], "type": "RibbonActivator"}}}
        r = ships.rage_info({"RageMode": rm}, tr, "Battleship")
        self.assertEqual(r["name"], "即时攻击反制")
        self.assertEqual(r["desc"], "每当您……都将自动激活。")
        self.assertTrue(r["auto"])
        self.assertEqual(r["dur"], 8.0)
        self.assertNotIn("max", r)
        self.assertEqual(r["fx"], ["副炮装填时间 ×0.8（−20%）", "战舰持续修理 +250"])
        self.assertEqual(r["progress"], ["15 秒内受到 3 艘敌舰的潜在伤害：直接充满"])
        self.assertIsNone(ships.rage_info({}, tr, "Battleship"))

    def test_progress_text(self):
        rm = {"rageModeName": "x", "decrementCount": 15.0, "decrementDelay": 15.0, "decrementPeriod": 1.0,
              "GameLogicTrigger": {"Action": {"progress": 3.0, "type": "RageModeProgressAction"},
                                   "Activator": {"type": "HitActivator", "weaponTypes": ["WEAPONS_MAIN"]}}}
        r = ships.rage_info({"RageMode": rm}, {}, "Cruiser")
        self.assertEqual(r["progress"], ["主炮每命中一次 +3%", "15 秒没有进度后，每 1 秒减少 15%"])


class SplashTest(unittest.TestCase):
    @staticmethod
    def box(name: str, *v: float) -> bytes:
        b = name.encode()
        return struct.pack("<I", len(b)) + b + struct.pack("<6f", *v)

    def test_parse_and_citadel(self):
        data = struct.pack("<I", 3) + self.box("CM_SB_cit_1", -4, -0.6, -2, 4, 0.27, 3) + \
            self.box("CM_SB_cit_2", -4, -0.5, 3, 4, 0.1, 6.9) + self.box("CM_SB_bow", -4, -1, 7, 4, 1, 9)
        boxes = ships.parse_splash(data)
        self.assertEqual(len(boxes), 3)
        cit = ships.citadel_shape(boxes, ["CM_SB_cit_1", "CM_SB_cit_2", "missing"])
        self.assertEqual(cit, {"top": 4.1, "bottom": -9.0, "len": 134})
        self.assertIsNone(ships.citadel_shape(boxes, ["missing"]))

    def test_parse_rejects_bad_data(self):
        self.assertEqual(ships.parse_splash(b""), {})
        self.assertEqual(ships.parse_splash(struct.pack("<II", 1, 10 ** 6) + b"x" * 40), {})  # 名字长度越界
        trunc = struct.pack("<I", 2) + self.box("a", 0, 0, 0, 1, 1, 1)
        self.assertEqual(list(ships.parse_splash(trunc)), ["a"])  # 数量写 2 但只有 1 个：读到哪算哪
        nan = struct.pack("<I", 1) + self.box("n", float("nan"), 0, 0, 1, 1, 1)
        self.assertEqual(ships.parse_splash(nan), {})

    def test_splash_file(self):
        self.assertEqual(ships.splash_file("content/gameplay/japan/ship/battleship/JSB039_Yamato_1945/JSB039_Yamato_1945.model"),
                         "japan__ship__battleship__JSB039_Yamato_1945__JSB039_Yamato_1945.splash")
        for bad in (None, "", "content/gameplay/../x.model", "/etc/passwd", "content/gameplay/a b.model", "content/gameplay/x.splash"):
            self.assertIsNone(ships.splash_file(bad), bad)

    def test_apply(self):
        with tempfile.TemporaryDirectory() as d:
            model = "content/gameplay/x/ship/A_1/A_1.model"
            with open(os.path.join(d, ships.splash_file(model)), "wb") as fh:
                fh.write(struct.pack("<I", 1) + self.box("cit", -1, -0.5, -2, 1, 0.1, 2))
            items = [{"armor": {}, "_model": model, "_citBoxes": ["cit"]}, {"armor": {}, "_model": None, "_citBoxes": None}]
            self.assertEqual(ships.apply_splash(items, d), 1)
            self.assertEqual(items[0]["armor"]["cit"], {"top": 1.5, "bottom": -7.5, "len": 60})
            self.assertNotIn("_model", items[0])
            self.assertNotIn("_citBoxes", items[1])


class ConfigTest(unittest.TestCase):
    def test_pick_top(self):
        sui = {
            "A_Hull": {"ucType": "_Hull", "prev": "", "components": {"hull": ["A_Hull"]}},
            "B_Hull": {"ucType": "_Hull", "prev": "A_Hull", "components": {"hull": ["B_Hull"]}},
            "A_Art": {"ucType": "_Artillery", "prev": "", "components": {"artillery": ["A_Art", "B_Art"]}},
        }
        cfg, _ = ships.pick_config(sui, top=True)
        self.assertEqual(cfg["hull"], "B_Hull")
        self.assertEqual(cfg["artillery"], "B_Art")
        cfg, _ = ships.pick_config(sui, top=False)
        self.assertEqual(cfg["hull"], "A_Hull")


class ConsumableTest(unittest.TestCase):
    def test_fx(self):
        hull = {"regen": [0.5, 0.1]}
        fx = ships.cons_fx("regenCrew", {"regenerationHPSpeed": 0.005, "workTime": 28}, hull, {})
        self.assertEqual(fx[0], "每秒回复最大血量的 0.5%，共 14%")
        self.assertIn("核心区的 10%", fx[1])
        self.assertEqual(ships.cons_fx("sonar", {"distShip": 166.6666, "distTorpedo": 116.6666, "distSeaMine": "30"}, {}, {}),
                         ["探测舰船 5 km", "探测鱼雷 3.5 km", "探测水雷 0.9 km"])
        self.assertEqual(ships.cons_fx("airDefenseDisp", {"areaDamageMultiplier": 1.5, "bubbleDamageMultiplier": 4.0}, {}, {}),
                         ["持续伤害 +50%", "黑云伤害 +300%"])
        self.assertEqual(ships.cons_fx("rls", {"distShip": 300.0, "affectedClasses": ["Battleship", "AirCarrier"]}, {}, {}),
                         ["探测舰船 9 km", "只能探测：战列、航母"])
        self.assertEqual(ships.cons_fx("crashCrew", {"isAutoConsumable": True}, {}, {}), ["自动使用"])


class IwarshipTest(unittest.TestCase):
    """浩舰补充数据：主炮 / 副炮齐射角、鱼雷射界、落角的解析和挑行；取不到时沿用上一版。"""

    def write_iw(self, sections, path=None):
        if path is None:
            fd, path = tempfile.mkstemp(suffix=".json")
            os.close(fd)
            self.addCleanup(os.remove, path)
        with open(path, "w", encoding="utf-8") as fh:
            json.dump({k: json.dumps(v) for k, v in sections.items()}, fh)  # 浩舰每一段都是 JSON 字符串
        return path

    def test_firing_angles(self):
        path = self.write_iw({"artillery": [
            {"name": "A_Yamato", "barrelDiameter": 460, "number": "3x3", "horizSector": [32, 30]},
            # 一艘船几种主炮配置：先按口径挑，口径相同再按炮塔布局挑
            {"name": "B_Monaghan", "barrelDiameter": 127, "number": "4x1", "horizSector": [35, 32]},
            {"name": "B_Monaghan", "barrelDiameter": 127, "number": "2x1", "horizSector": [0, 32]},
            {"name": "C_Mogami", "barrelDiameter": 155, "number": "5x3", "horizSector": [45, 50]},
            {"name": "C_Mogami", "barrelDiameter": 203, "number": "5x2", "horizSector": [35, 31]},
            # 格式不对的行跳过
            {"name": "D_Bad", "barrelDiameter": 100, "number": "1x1", "horizSector": [200, 30]},
            {"name": "E_Bad", "barrelDiameter": 100, "number": "1x1", "horizSector": "32/30"},
            {"name": "F_Bad", "barrelDiameter": True, "number": "1x1", "horizSector": [1, 2]},
        ], "hull": []})
        art = ships.iwarship_extra(path)["art"]
        self.assertEqual(set(art), {"A_Yamato", "B_Monaghan", "C_Mogami"})
        items = [
            {"id": 1, "key": "A_Yamato", "main": {"cal": 460, "layout": "3×3"}},
            {"id": 2, "key": "B_Monaghan", "main": {"cal": 127, "layout": "2×1"}},
            {"id": 3, "key": "C_Mogami", "main": {"cal": 203, "layout": "5×2"}},
            {"id": 4, "key": "Z_Unknown", "main": {"cal": 100, "layout": "1×1"}},
            {"id": 5, "key": "A_Yamato"},  # 没有主炮
            {"id": 6, "key": "C_Mogami", "main": {"cal": 180, "layout": "5×2"}},  # 口径对不上：不填
        ]
        self.assertEqual(ships.match_firing_angles(items, art), {1: [32, 30], 2: [0, 32], 3: [35, 31]})
        self.assertEqual(ships.layout_key("1×4 + 2×3"), "1x4+2x3")

    def test_sec_torp_impact(self):
        path = self.write_iw({
            "atba": [
                {"name": "A", "horizSector": [50, 32]},
                {"name": "B", "horizSector": [54, 44]}, {"name": "B", "horizSector": [40, 44]},  # 两行不一样：不填
                {"name": "C", "horizSector": [54]},  # 格式不对
            ],
            "torpedoes": [
                {"name": "D", "speed": 62.0, "maxDist": 20, "horizSector": [55, 50]},
                {"name": "D", "speed": 76.0, "maxDist": 8, "horizSector": [55, 50]},
            ],
            "penetration": [
                {"name": "A", "ammoType": "AP", "Pms": 1460.0, "Psp": 780.0,
                 "impactAngleAt10": 6.3, "impactAngleAt14": 9.7, "impactAngleAt18": 13.9, "impactAngleAt22": 18.6},
                {"name": "A", "ammoType": "HE", "Pms": 1360.0, "Psp": 804.5,  # 浩舰的初速带半米
                 "impactAngleAt10": 7.8, "impactAngleAt14": None, "impactAngleAt18": "x", "impactAngleAt22": 120},
                {"name": "E", "ammoType": "CS", "Pms": 55.0, "Psp": 950.0,
                 "impactAngleAt10": 12.04, "impactAngleAt14": 20, "impactAngleAt18": 30, "impactAngleAt22": 41},
            ],
        })
        ex = ships.iwarship_extra(path)
        self.assertEqual(set(ex["sec"]), {"A", "B"})
        items = [
            {"id": 1, "key": "A", "sec": {"groups": []}, "main": {"shells": [
                {"type": "HE", "mass": 1360, "v": 805}, {"type": "AP", "mass": 1460, "v": 780}, {"type": "AP", "mass": 1000, "v": 780}]}},
            {"id": 2, "key": "B", "sec": {"groups": []}},
            {"id": 3, "key": "D", "torp": {"speed": 62.0, "range": 20.0}},
            {"id": 4, "key": "D", "torp": {"speed": 67.0, "range": 12.0}},  # 浩舰没有这种鱼雷
            {"id": 5, "key": "E", "main": {"shells": [{"type": "SAP", "mass": 55, "v": 950}]}},  # 浩舰写 CS
        ]
        self.assertEqual(ships.match_sec_angles(items, ex["sec"]), {1: [50, 32]})
        self.assertEqual(ships.match_torp_angles(items, ex["torp"]), {3: [55, 50]})
        self.assertEqual(ships.match_impact_angles(items, ex["shell"]), {
            (1, 0): [7.8, None, None, None],  # 不是 0–90 的数当没有
            (1, 1): [6.3, 9.7, 13.9, 18.6],
            (5, 0): [12.0, 20, 30, 41],
        })

    def test_features(self):
        ex = {k: {} for k in ("f_art", "f_hull", "f_torp", "f_sec", "f_drum")}
        ex["f_drum"] = {"A": ["最多连续射击2轮，每轮间隔1.6秒，装填32.0秒。"]}
        ex["f_art"] = {"A": [(203, "3x3", [], False, False), (152, "6x2", [], True, True)],
                       "B": [(100, "1x1", ships.feat_art({"disabled": True, "proSS": {"delay": 0.0, "lifetime": 20.0, "radius": 0.3}}), False, True)]}
        ex["f_hull"] = {"A": [(30000, ships.feat_hull({"heavyHullArmor": 27.0})), (40000, ships.feat_hull({"lightHullArmor": 19.0, "AccessoriesMaintenance": True}))]}
        ex["f_torp"] = {"A": [(62.0, 8.0, ships.feat_torp({"useOneShot": True})), (67.0, 12.0, ships.feat_torp({"useOneShot": True, "ignoreClasses": ["Destroyer", "Submarine"]}))]}
        ex["f_sec"] = {"A": [ships.feat_sec([{}, {"CSbulletRicochetAt": [60.0, 75.0]}])]}
        items = [
            {"id": 1, "key": "A", "hull": {"hp": 40000}, "main": {"cal": 203, "layout": "3×3"}, "sec": {"groups": []},
             "torp": {"speed": 62.0, "range": 8.0, "alt": [{"name": "Type93", "speed": 67.0, "range": 12.0}]}},
            {"id": 2, "key": "B", "hull": {"hp": 1}, "main": {"cal": 100, "layout": "1×1"}},
            {"id": 3, "key": "Z", "hull": {"hp": 1}},
        ]
        got = ships.match_features(items, ex)
        self.assertEqual([f["n"] for f in got[1]], ["连发射击", "二级主炮", "配件少损坏", "副炮跳弹角", "可单发", "深水鱼雷"])
        by = {f["n"]: f for f in got[1]}
        self.assertEqual(by["二级主炮"]["t"], "另有一组 152 mm 主炮（6×2），不能常规射击")
        self.assertEqual(by["配件少损坏"]["t"], "更低的配件损坏概率")  # 按血量挑满级船体；轻型 / 重型船壳不收
        self.assertEqual(by["可单发"]["t"], "鱼雷可以一发一发地射")  # 默认鱼雷和可换鱼雷都有：只写一次
        self.assertEqual(by["深水鱼雷"]["t"], "打不到驱逐、潜艇（可换鱼雷 Type93）")
        self.assertEqual(by["副炮跳弹角"]["t"], "SAP 60/75°（开始跳弹 / 一定跳弹）")
        self.assertEqual([f["n"] for f in got[2]], ["无常规射击", "烟雾弹"])
        self.assertEqual(got[2][1]["t"], "持续 20 秒，延迟 0 秒，半径 0.3 公里")
        self.assertNotIn(3, got)  # 浩舰没有这艘船：不给（沿用上一版）

    def test_fallback_to_previous(self):
        import update
        current = [
            {"id": 1, "key": "A", "main": {"cal": 460, "layout": "3×3", "shells": [{"type": "AP", "mass": 1460, "v": 780}]},
             "sec": {"groups": [{"cal": 155, "mounts": 2, "barrels": 6}]}, "torp": {"speed": 62.0, "range": 20.0, "launchers": 3, "tubes": 5}},
            {"id": 2, "key": "B", "main": {"cal": 406, "layout": "3×3", "shells": [{"type": "AP", "mass": 1225, "v": 762}]},  # 换了主炮、炮弹：不沿用
             "sec": {"groups": [{"cal": 127, "mounts": 10, "barrels": 20}]}, "torp": {"speed": 66.0, "range": 10.5, "launchers": 2, "tubes": 5}},
            {"id": 3, "key": "C"},
        ]
        current_feat_old = {"g": "hull", "n": "配件少损坏", "t": "更低的配件损坏概率"}
        old = [
            {"id": 1, "key": "A", "main": {"cal": 460, "layout": "3×3", "fa": [32, 30], "shells": [{"type": "AP", "mass": 1460, "v": 780, "ia": [6.3, 9.7, 13.9, 18.6]}]},
             "sec": {"fa": [50, 32], "groups": [{"cal": 155, "mounts": 2, "barrels": 6}]}, "torp": {"speed": 62.0, "range": 20.0, "launchers": 3, "tubes": 5, "fa": [55, 50]},
             "feat": [current_feat_old]},
            {"id": 2, "key": "B", "main": {"cal": 380, "layout": "4×2", "fa": [35, 42], "shells": [{"type": "AP", "mass": 1220, "v": 830, "ia": [1, 2, 3, 4]}]},
             "sec": {"fa": [54, 44], "groups": [{"cal": 150, "mounts": 6, "barrels": 12}]}, "torp": {"speed": 66.0, "range": 10.5, "launchers": 2, "tubes": 4, "fa": [30, 30]}},
        ]
        with tempfile.TemporaryDirectory() as work:
            self.assertIsNone(update.add_iwarship(current, old, work, None))  # 浩舰查不到版本：全部沿用上一版
        a, b = current[0], current[1]
        self.assertEqual((a["main"]["fa"], a["sec"]["fa"], a["torp"]["fa"], a["main"]["shells"][0]["ia"]),
                         ([32, 30], [50, 32], [55, 50], [6.3, 9.7, 13.9, 18.6]))
        self.assertFalse({"fa"} & (set(b["main"]) | set(b["sec"]) | set(b["torp"])))
        self.assertNotIn("ia", b["main"]["shells"][0])
        self.assertNotIn("main", current[2])
        self.assertEqual(a["feat"], [current_feat_old])  # 特色整份沿用
        self.assertNotIn("feat", b)

    def test_too_few_matches_keeps_previous(self):
        # 浩舰改了格式、几乎对不上时不用它的数据（防止一次性清空），沿用上一版
        import update
        current = [{"id": i, "key": "K%d" % i, "main": {"cal": 100, "layout": "1×1"}} for i in range(10)]
        current[0] = {"id": 0, "key": "A", "main": {"cal": 460, "layout": "3×3"}, "sec": {"groups": []}}
        old = [{"id": 0, "key": "A", "main": {"cal": 460, "layout": "3×3", "fa": [32, 30]}, "sec": {"groups": [], "fa": [50, 32]}}]
        with tempfile.TemporaryDirectory() as work:
            os.makedirs(os.path.join(work, "iwarship"))
            # 本地已有这个版本的文件就不联网；10 艘里只对上 1 艘：副炮的新值也不用
            self.write_iw({"artillery": [{"name": "A", "barrelDiameter": 460, "number": "3x3", "horizSector": [1, 1]}],
                           "atba": [{"name": "A", "horizSector": [2, 2]}]},
                          os.path.join(work, "iwarship", "iwarship_999999.json"))
            self.assertIsNone(update.add_iwarship(current, old, work, 999999))
        self.assertEqual((current[0]["main"]["fa"], current[0]["sec"]["fa"]), ([32, 30], [50, 32]))


@unittest.skipUnless(os.path.exists(SHIPS_JSON), "没有 public/data/ships.json")
class DataTest(unittest.TestCase):
    """对照游戏港口 / 浩舰核对过的数值，防止转换逻辑改坏。"""

    @classmethod
    def setUpClass(cls):
        with open(SHIPS_JSON, encoding="utf-8") as fh:
            cls.data = json.load(fh)
        cls.by = {s["key"]: s for s in cls.data["ships"]}

    def test_count(self):
        self.assertGreater(self.data["count"], 800)
        self.assertEqual(self.data["count"], len(self.data["ships"]))

    def test_yamato(self):
        y = self.by["PJSB018_Yamato_1944"]
        self.assertEqual(y["zh"], "大和")
        self.assertEqual(y["hull"]["hp"], 97200)
        self.assertEqual(y["armor"]["beltMax"], 410)
        self.assertEqual(min(y["armor"]["deckEnds"]), 32)
        self.assertEqual(y["main"]["cal"], 460)
        self.assertEqual(y["aa"]["flak"]["dmg"], 1610)

    def test_test_ships(self):
        # 正在测试的船也收录：科研线（欧洲巡洋舰“国王”）标“测试”，加值船（贝蒂）标“测试·加值”；正式船没有 test 字段
        konung, beatty, yamato = self.by["PWSC110_Konung"], self.by["PBSB521_Beatty"], self.by["PJSB018_Yamato_1944"]
        self.assertEqual((konung["group"], konung["groupZh"], konung.get("test")), ("demoWithoutStats", "测试", True))
        self.assertEqual((beatty["groupZh"], beatty.get("test")), ("测试·加值", True))
        self.assertNotIn("test", yamato)
        self.assertTrue(all(s["group"] in ships.INCLUDED_GROUPS for s in self.data["ships"]))

    def test_torpedo_options(self):
        # 基林：满级 Mk17（16.5 km，50100/3 + 1200 = 17900），另可换 Mk16 mod. 1（10.5 km，19033）
        g = self.by["PASD013_Gearing_1945"]["torp"]
        self.assertEqual((g["name"], g["range"], g["dmg"]), ("Mk17", 16.5, 17900))
        self.assertEqual([(a["name"], a["range"], a["dmg"]) for a in g["alt"]], [("Mk16 mod. 1", 10.5, 19033)])

    def test_new_fields(self):
        y, m = self.by["PJSB018_Yamato_1944"], self.by["PRSC540_Moonsund_1965"]
        self.assertEqual(y["armor"]["cit"]["top"], 4.1)  # 大和核心区顶在水线上 4.1 m
        self.assertEqual(m["armor"]["deckMid"], [15, 60])  # 莫昂宗德舯部甲板有 15、60 mm 两块
        self.assertEqual(m["hull"]["hl"]["ss"], 5000)
        self.assertEqual(self.by["PASB520_President"]["hull"]["boost"], {"k": 1.75, "until": 24.0})
        self.assertEqual(self.by["PRSB530_Krasnoe_Znamya"]["rage"]["name"], "即时攻击反制")
        self.assertEqual(y["main"]["dispF"]["h0"], 78.0)
        self.assertIn("disp", y["sec"])
        for s in self.data["ships"]:
            self.assertNotIn("plates", s["armor"], s["key"])
            self.assertFalse([k for k in s if k.startswith("_")], s["key"])

    def test_features_data(self):
        # 浩舰特色（2026-12-30 和浩舰页面对过）：阿斯图里亚斯连发射击、汾阳深水鱼雷、纳尼声导雷、三笠 04 二级主炮；丰后的轻型船壳不收
        f = lambda key: {x["n"]: x.get("t") for x in self.by[key].get("feat") or []}
        self.assertEqual(f("PSSC107_Asturias"), {"连发射击": "最多连续射击2轮，每轮间隔1.6秒，装填32.0秒"})
        self.assertEqual(f("PJSB210_Bungo"), {})
        self.assertEqual(f("PZSD518_Fen_Yang")["深水鱼雷"], "打不到驱逐、巡洋、潜艇、辅助舰")
        self.assertIn("声导雷", f("PISS508_Nani"))
        self.assertIn("二级主炮", f("PJSB503_Mikasa_04"))
        self.assertEqual(self.by["PRSC310_Petropavlovsk"]["feat"], [])
        self.assertTrue(all("feat" in s for s in self.data["ships"]))
        self.assertGreater(sum(1 for s in self.data["ships"] if s["feat"]), 150)

    def test_turn_360(self):
        # 360° 转炮（游戏参数 horizSector 为 [0, 0]）：记炮塔编号。彼得罗巴甫洛夫斯克 3 座全能、莫斯科一座都不能、施里芬 4 号；
        # 2026-12-30 和浩舰“特色 → 360度转炮”（fullAngleTurret）逐艘对过，861 艘全部一致
        self.assertEqual(self.by["PRSC310_Petropavlovsk"]["main"]["r360"], [1, 2, 3])
        self.assertEqual(self.by["PRSC110_Pr_66_Moskva"]["main"]["r360"], [])
        self.assertEqual(self.by["PGSB210_Schlieffen"]["main"]["r360"], [4])
        self.assertTrue(ships.can_turn_360({"horizSector": [0.0, 0.0], "deadZone": [[155.0, -155.0]]}))
        self.assertFalse(ships.can_turn_360({"horizSector": [-170.0, 170.0], "deadZone": []}))
        self.assertFalse(ships.can_turn_360({}))
        with_main = [s for s in self.data["ships"] if s.get("main")]
        self.assertTrue(all("r360" in s["main"] for s in with_main))
        self.assertGreater(sum(1 for s in with_main if s["main"]["r360"]), 150)
        self.assertEqual(ships.turn_360_numbers({"HP_AGM_2": {"ammoList": [], "horizSector": [0, 0]}, "HP_AGM_10": {"ammoList": [], "horizSector": [0, 0]},
                                                 "HP_AGM_1": {"ammoList": [], "horizSector": [-150, 150]}, "HP_X": {"horizSector": [0, 0]}}), [2, 10])

    def test_firing_angles(self):
        # 主炮前后齐射角（浩舰的值）：大和 32/30、路易斯安那 45/35、黎塞留炮塔全在前面 0/36；有主炮的船几乎都有
        self.assertEqual(self.by["PJSB018_Yamato_1944"]["main"]["fa"], [32, 30])
        self.assertEqual(self.by["PASB210_Louisiana"]["main"]["fa"], [45, 35])
        self.assertEqual(self.by["PFSB108_Richelieu"]["main"]["fa"], [0, 36])
        with_main = [s for s in self.data["ships"] if s.get("main")]
        with_fa = [s for s in with_main if "fa" in s["main"]]
        self.assertGreater(len(with_fa), 0.95 * len(with_main))
        for s in with_fa:
            fa = s["main"]["fa"]
            self.assertTrue(len(fa) == 2 and all(isinstance(x, int) and 0 <= x <= 180 for x in fa), s["key"])

    def test_iwarship_extra(self):
        # 副炮前后齐射角、鱼雷前后最小射界、落角（浩舰的值）
        self.assertEqual(self.by["PJSB018_Yamato_1944"]["sec"]["fa"], [50, 32])
        self.assertEqual(self.by["PGSB108_Bismarck"]["sec"]["fa"], [54, 44])
        self.assertEqual(self.by["PGSD110_Z_52"]["torp"]["fa"], [40, 47])
        ia = {sh["type"]: sh.get("ia") for sh in self.by["PJSB018_Yamato_1944"]["main"]["shells"]}
        self.assertEqual(ia["AP"], [6.3, 9.7, 13.9, 18.6])
        self.assertEqual(ia["HE"], [7.8, 13.4, 20.9, 29.8])
        with_sec = [s for s in self.data["ships"] if s.get("sec")]
        self.assertGreater(sum(1 for s in with_sec if s["sec"].get("fa")), 0.95 * len(with_sec))
        with_torp = [s for s in self.data["ships"] if s.get("torp")]
        self.assertGreater(sum(1 for s in with_torp if s["torp"].get("fa")), 0.9 * len(with_torp))
        shells = [sh for s in self.data["ships"] for sh in (s.get("main") or {}).get("shells", []) if sh["type"] in ("AP", "HE", "SAP")]
        self.assertGreater(sum(1 for sh in shells if sh.get("ia")), 0.9 * len(shells))

    def test_torpedo_details(self):
        # 反应时间、上浮距离用游戏参数算，和浩舰一致：岛风三种鱼雷 15 s / 166 m、9.4 s / 180 m、8.8 s / 204 m；Z-52 7.6 s / 185 m
        shima = self.by["PJSD012_Shimakaze_1943"]["torp"]
        opts = {o["speed"]: o for o in [shima] + shima.get("alt", [])}
        self.assertEqual((opts[62.0]["rt"], opts[62.0]["arm"]), (15.0, 166))
        self.assertEqual((opts[67.0]["rt"], opts[67.0]["arm"]), (9.4, 180))
        self.assertEqual((opts[76.0]["rt"], opts[76.0]["arm"]), (8.8, 204))
        self.assertEqual(shima["ang"], [6.0, 20.0])
        z52 = self.by["PGSD110_Z_52"]["torp"]
        self.assertEqual((z52["rt"], z52["arm"], z52["ang"]), (7.6, 185, [4.8, 16.0]))
        # 几种发射管混装：总统号 2 座四联装 + 4 座单装，散布角度取四联装的
        pres = self.by["PASB520_President"]["torp"]
        self.assertEqual((pres["mix"], pres["total"], pres["ang"]), ("2×4 + 4×1", 12, [4.8, 16.0]))

    @unittest.skipUnless(os.path.exists(PLATES_JSON), "没有 plates.json")
    def test_plates(self):
        with open(PLATES_JSON, encoding="utf-8") as fh:
            plates = json.load(fh)["ships"]
        self.assertEqual(set(plates), {str(s["id"]) for s in self.data["ships"] if s["armor"]})
        m = plates[str(self.by["PRSC540_Moonsund_1965"]["id"])]
        self.assertIn(["deckMid", "舯部甲板", [15, 60]], m)

    def test_every_ship_has_basics(self):
        for s in self.data["ships"]:
            self.assertTrue(s["hull"].get("hp"), s["key"])
            self.assertTrue(s["zh"], s["key"])
            self.assertTrue(s["cons"], s["key"])

    def test_art(self):
        with_art = [s for s in self.data["ships"] if s.get("art")]
        self.assertGreater(len(with_art), 100)
        for s in with_art:
            for x in s["art"]:
                self.assertRegex(x, r"^[\w.-]+\.[0-9a-f]{32}\.jpg$", s["key"])

    def test_images(self):
        for s in self.data["ships"]:
            self.assertRegex(s.get("img") or "", r"^[0-9a-f]{64}$", s["key"])


class ImageTest(unittest.TestCase):
    """船图：只收 vehicle/large/<编号>_<校验码>.png，编号要和船名前缀一致；接口没连上时不动上一版。"""

    def test_load_and_apply(self):
        h = "ab" * 32
        data = {"data": {
            "1": {"name": "PRSC310_Petropavlovsk", "icons": {"large": "vehicle/large/PRSC310_%s.png" % h}},
            "2": {"name": "PRSC310_Other", "icons": {"large": "vehicle/large/PJSB018_%s.png" % h}},
            "3": {"name": "PASB018_X", "icons": {"large": "https://evil.example/x.png"}},
        }}
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "v.json")
            with open(path, "w", encoding="utf-8") as fh:
                json.dump(data, fh)
            imgs = ships.load_images(path)
        self.assertEqual(imgs, {1: h})
        sh = [{"id": 1}, {"id": 4, "img": "cd" * 32}]
        self.assertEqual(ships.apply_images(sh, imgs), 1)
        self.assertEqual(ships.apply_images(sh, imgs), 0)
        self.assertEqual(ships.apply_images(sh, {}), 0)
        self.assertEqual(sh[1]["img"], "cd" * 32)


class ArtTest(unittest.TestCase):
    """商店插画：只收单船商品、按校验码去重、累积不删、每艘最多 ART_KEEP 张。"""

    def test_armory_and_merge(self):
        base = "https://ops-media.korabli.su/armory/images/"
        def bundle(sid, name, h, primary=True, extra=()):
            ents = [{"type": "ship", "identifier": str(sid), "isPrimary": primary}, *extra]
            return {"entitlements": ents, "icons": {"innerBackground": base + "%s_image_inner_background.%s.jpg" % (name, h * 32)}}
        state = {"content": {"bundles": {
            "1": bundle(10, "259_A_Gold_Ship", "a"),
            "2": bundle(10, "259_A_Coal_Ship", "a"),          # 同一张图换了文件名：去重
            "3": bundle(11, "259_B_Ship", "b", primary=False),  # 船不是主商品：不收
            "4": bundle(12, "259_C_Ship", "c", extra=[{"type": "ship", "identifier": "13", "isPrimary": True}]),  # 一次卖两艘：不收
            "5": {"entitlements": [{"type": "ship", "identifier": "14", "isPrimary": True}], "icons": {"innerBackground": "https://evil.example/x.jpg"}},
        }}}
        art = ships.armory_art(state)
        self.assertEqual(art, {10: ["259_A_Gold_Ship_image_inner_background.%s.jpg" % ("a" * 32)]})
        sh = [{"id": 10}, {"id": 20, "art": ["old.%s.jpg" % ("d" * 32)]}]
        self.assertEqual(ships.merge_art(sh, art), 1)
        self.assertEqual(ships.merge_art(sh, art), 0)
        self.assertEqual(ships.merge_art(sh, {}), 0)
        self.assertEqual(sh[1]["art"], ["old.%s.jpg" % ("d" * 32)])
        many = {10: ["n%d.%s.jpg" % (i, str(i) * 32) for i in range(1, 7)]}
        ships.merge_art(sh, many)
        self.assertEqual(len(sh[0]["art"]), ships.ART_KEEP)
        self.assertTrue(sh[0]["art"][-1].startswith("n6."))


class NewsArtTest(unittest.TestCase):
    """官网新闻插画：news_art.json 为准；候选匹配长名优先；存档网站那一步只收还打得开的图。"""

    def test_load_and_apply(self):
        f = "57a106d4-6961-11f1-9747-8cdcd4b147d4.jpg"
        doc = {"ships": {"1": {"key": "A", "imgs": [{"f": f, "t": "x"}, {"f": "../evil.jpg", "t": "y"}]}}, "rejected": []}
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "n.json")
            with open(path, "w", encoding="utf-8") as fh:
                json.dump(doc, fh)
            news = ships.load_news_art(path)
        self.assertEqual(news, {1: [f]})
        sh = [{"id": 1}, {"id": 2, "news": [f]}]
        self.assertEqual(ships.apply_news_art(sh, news), 2)  # 1 加上，2 文件里没有了就去掉
        self.assertEqual(sh, [{"id": 1, "news": [f]}, {"id": 2}])
        self.assertEqual(ships.apply_news_art(sh, news), 0)

    def test_repo_file(self):
        news = ships.load_news_art(os.path.join(HERE, "news_art.json"))
        with open(SHIPS_JSON, encoding="utf-8") as fh:
            ids = {s["id"] for s in json.load(fh)["ships"]}
        self.assertGreater(len(news), 30)
        self.assertTrue(set(news) <= ids)

    def test_candidate_match(self):
        import news_art_candidates as c
        sh = [{"id": 1, "key": "T", "zh": "虎", "ru": "Tiger"}, {"id": 2, "key": "T59", "zh": "虎59", "ru": "Tiger '59"},
              {"id": 3, "key": "B", "zh": "布", "ru": "Budapest"}]
        img = "https://cdn-static.korabli.su/media/image/%s.jpg"
        news = [{"title": "Поднять флаг: Tiger '59", "img_src": img % ("a" * 8 + "-1111-1111-1111-" + "1" * 12), "link": "/1"},
                {"title": "Верфь: Budapest", "img_src": img % ("b" * 8 + "-1111-1111-1111-" + "1" * 12), "link": "/2"},
                {"title": "Budapest и Tiger", "img_src": img % ("c" * 8 + "-1111-1111-1111-" + "1" * 12), "link": "/3"}]
        res = c.match(sh, news)
        self.assertEqual(sorted(res), ["2", "3"])  # Tiger '59 不算 Tiger；标题里两艘船的不收

    def test_wayback(self):
        import update
        good, gone = "259_A_Ship_image_inner_background.%s.jpg" % ("a" * 32), "259_B_Ship_image_inner_background.%s.jpg" % ("b" * 32)
        base = "https://ops-media.korabli.su/armory/images/"
        state = {"content": {"bundles": {
            "1": {"entitlements": [{"type": "ship", "identifier": "10", "isPrimary": True}], "icons": {"innerBackground": base + good}},
            "2": {"entitlements": [{"type": "ship", "identifier": "11", "isPrimary": True}], "icons": {"innerBackground": base + gone}},
        }}}
        saved = (update.sources.wayback_snapshots, update.sources.wayback_state, update.sources.url_ok)
        try:
            update.sources.wayback_snapshots = lambda n=40: [("20250101000000", "armory.korabli.su/ru/")]
            update.sources.wayback_state = lambda ts, page: state
            update.sources.url_ok = lambda u: u.endswith(good)
            cur = [{"id": 10}, {"id": 11}]
            self.assertEqual(update.wayback_art(cur), (1, True))
            self.assertEqual(cur, [{"id": 10, "art": [good]}, {"id": 11}])
            update.sources.wayback_snapshots = lambda n=40: []
            self.assertEqual(update.wayback_art(cur), (0, False))
        finally:
            update.sources.wayback_snapshots, update.sources.wayback_state, update.sources.url_ok = saved


if __name__ == "__main__":
    unittest.main()
