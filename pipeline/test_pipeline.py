"""数据转换脚本的单元测试：python3 -I -m unittest discover -s pipeline"""
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import ships  # noqa: E402

SHIPS_JSON = os.path.join(HERE, "..", "public", "data", "ships.json")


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
        out, raw = ships.armor_summary(armor, names)
        self.assertEqual(out["deckMid"], [57])
        self.assertEqual(out["sideEnds"], [32])
        self.assertEqual(out["sideMid"], [32, 300])
        self.assertEqual(out["beltMax"], 410)
        self.assertIn("zero", raw)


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

    def test_torpedo_options(self):
        # 基林：满级 Mk17（16.5 km，50100/3 + 1200 = 17900），另可换 Mk16 mod. 1（10.5 km，19033）
        g = self.by["PASD013_Gearing_1945"]["torp"]
        self.assertEqual((g["name"], g["range"], g["dmg"]), ("Mk17", 16.5, 17900))
        self.assertEqual([(a["name"], a["range"], a["dmg"]) for a in g["alt"]], [("Mk16 mod. 1", 10.5, 19033)])

    def test_every_ship_has_basics(self):
        for s in self.data["ships"]:
            self.assertTrue(s["hull"].get("hp"), s["key"])
            self.assertTrue(s["zh"], s["key"])
            self.assertTrue(s["cons"], s["key"])


if __name__ == "__main__":
    unittest.main()
