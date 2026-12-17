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


if __name__ == "__main__":
    unittest.main()
