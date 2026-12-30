// 用真实的 public/data 检查：数据结构没坏，对比表的每一行在每艘船上都能算出来（不报错）
import { describe, expect, it } from "vitest";
import { matches } from "../compare/Picker";
import { buildSections, findRow, plainLabel, sortShips, sortValue } from "../compare/rows";
import type { PlateData, PrExpected, ShipData } from "./types";

const ships = Object.values(import.meta.glob<ShipData>("../../public/data/ships.json", { eager: true, import: "default" }))[0];
const plates = Object.values(import.meta.glob<PlateData>("../../public/data/plates.json", { eager: true, import: "default" }))[0];
const pr = Object.values(import.meta.glob<{ data: Record<string, PrExpected> }>("../../public/data/pr.json", { eager: true, import: "default" }))[0];

describe("ships.json", () => {
  it("数量对得上、ID 和 key 不重复", () => {
    expect(ships.count).toBe(ships.ships.length);
    expect(ships.count).toBeGreaterThanOrEqual(300);
    expect(new Set(ships.ships.map((s) => s.id)).size).toBe(ships.count);
    expect(new Set(ships.ships.map((s) => s.key)).size).toBe(ships.count);
  });

  it("每艘船都有名字、等级、血量", () => {
    for (const s of ships.ships) {
      expect(s.zh, s.key).toBeTruthy();
      expect(s.tier, s.key).toBeGreaterThanOrEqual(1);
      expect(s.tier, s.key).toBeLessThanOrEqual(11);
      expect(s.hull.hp, s.key).toBeGreaterThan(0);
    }
  });

  it("对比表每一行在每艘船上都能算出来", () => {
    const maxSlots = Math.max(...ships.ships.map((s) => s.cons.length));
    const rows = buildSections(maxSlots).flatMap((sec) => sec.rows);
    for (const s of ships.ships) {
      for (const r of rows) {
        const c = r.get(s);
        if (c?.text != null) expect(typeof c.text, `${s.key} ${r.label}`).toBe("string");
        if (c?.v != null) expect(Number.isFinite(c.v), `${s.key} ${r.label}`).toBe(true);
      }
    }
  });

  it("大和：甲板 32 mm，艏艉被碾压口径 ≥458", () => {
    const yamato = ships.ships.find((s) => s.key === "PJSB018_Yamato_1944")!;
    const row = buildSections(5).flatMap((sec) => sec.rows).find((r) => plainLabel(r) === "艏艉被碾压口径")!;
    expect(yamato.armor.deckEnds?.[0]).toBe(32);
    expect(row.get(yamato)?.v).toBe(458);
  });
});

describe("新增数据", () => {
  const find = (key: string) => ships.ships.find((s) => s.key === key)!;
  const rows = buildSections(5).flatMap((sec) => sec.rows);
  const cell = (label: string, key: string) => rows.find((r) => plainLabel(r) === label)!.get(find(key));

  it("莫昂宗德：舯部甲板 15 和 60 mm 两块都显示，上层建筑血量 5000", () => {
    expect(cell("中段甲板", "PRSC540_Moonsund_1965")?.text).toBe("15–60");
    expect(cell("上层建筑血量", "PRSC540_Moonsund_1965")?.text).toBe("5000");
  });

  it("核心区高度带正负号（和浩舰的核心高度一致）：大和 +4.1、印第安纳 −1.6、莫昂宗德 0", () => {
    expect(cell("核心区高度 m", "PJSB018_Yamato_1944")?.text).toBe("+4.1");
    expect(cell("核心区高度 m", "PASB309_Indiana")?.text).toBe("−1.6");
    expect(cell("核心区高度 m", "PRSC540_Moonsund_1965")?.text).toBe("0");
  });

  it("大和：散布公式按浩舰的写法；散布面积 5 / 10 / 15 / 20 km（π × 水平 × 垂直半径）", () => {
    expect(cell("水平散布 m", "PJSB018_Yamato_1944")?.text).toBe("6.9×R\n+78");
    expect(cell("垂直系数", "PJSB018_Yamato_1944")?.text).toBe("0.2~0.6\n(R=50%)\n~0.8");
    expect(cell("5 km 散布面积 m²", "PJSB018_Yamato_1944")).toMatchObject({ text: "13,924", sub: "半径 113×39" });
    expect(cell("10 km 散布面积 m²", "PJSB018_Yamato_1944")).toMatchObject({ text: "33,971", sub: "半径 147×74" });
    expect(cell("20 km 散布面积 m²", "PJSB018_Yamato_1944")?.text).toBe("102,662");
    expect(cell("20 km 散布面积 m²", "PGSD110_Z_52")).toBeNull(); // 驱逐射程不到 20 km：主炮不外推
  });

  it("副炮散布面积 6 / 11 / 12 / 15 km：超出射程按公式外推、标灰", () => {
    const secCell = (label: string, key: string) =>
      buildSections(5).find((s) => s.title === "副炮")!.rows.find((r) => plainLabel(r) === label)!.get(find(key));
    const b6 = secCell("6 km 散布面积 m²", "PGSB108_Bismarck")!; // 俾斯麦副炮射程 7.6 km
    expect(b6.dim).toBeUndefined();
    const b11 = secCell("11 km 散布面积 m²", "PGSB108_Bismarck")!;
    expect(b11.dim).toBe(true);
    expect(b11.sub).toContain("外推");
    expect(b11.v!).toBeGreaterThan(b6.v!);
    expect(secCell("12 km 散布面积 m²", "PFSB519_Jean_Bart_1943")?.dim).toBeUndefined(); // 让·巴尔43 副炮 12 km
  });

  it("大和：每个弹种的单轮 / 每分钟伤害（9 门炮、装填 29 s），副炮每分钟伤害合计", () => {
    expect(cell("HE 单轮伤害", "PJSB018_Yamato_1944")?.text).toBe("65700"); // 7300 × 9
    expect(cell("HE 每分钟伤害", "PJSB018_Yamato_1944")?.text).toBe("135931"); // 65700 × 60 / 29
    expect(cell("AP 单轮伤害", "PJSB018_Yamato_1944")?.text).toBe("133200"); // 14800 × 9
    expect(cell("AP 每分钟伤害", "PJSB018_Yamato_1944")?.text).toBe("275586");
    // 副炮：155 mm 6 管 12 s（2600）+ 127 mm 12 管 5 s 和 6 s（2100）= 78000 + 302400 + 252000
    expect(cell("每分钟伤害", "PJSB018_Yamato_1944")?.text).toBe("632400");
  });

  it("排序：副炮每分钟伤害、副炮伤害（几组不同时按最大那组）、等级", () => {
    const secs = buildSections(5);
    const trio = ["PJSB018_Yamato_1944", "PASC020_Des_Moines_1948", "PRSC540_Moonsund_1965"].map(find);
    const order = (key: string, dir: "desc" | "asc") => sortShips(trio, findRow(secs, key)!.row, dir).map((s) => s.zh);
    expect(order("副炮|每分钟伤害", "desc")).toEqual(["莫昂宗德", "大和", "得梅因"]); // 1018182 > 632400 > 216000
    expect(order("副炮|伤害", "desc")).toEqual(["大和", "得梅因", "莫昂宗德"]); // 2600（155 mm 那组）> 1800 > 1750
    expect(order("副炮|伤害", "asc")).toEqual(["莫昂宗德", "得梅因", "大和"]);
    const dmg = findRow(secs, "副炮|伤害")!.row.get(find("PJSB018_Yamato_1944"));
    expect(dmg?.v).toBeUndefined(); // 几组不同：不标最好
    expect(dmg?.sv).toBe(2600);
    expect(findRow(secs, "基本|等级")!.row.get(find("PJSB018_Yamato_1944"))?.v).toBe(10);
  });

  it("360° 转炮：彼得罗全部 3/3、施里芬 1/4、莫斯科无；按占比排序", () => {
    expect(cell("360° 转炮", "PRSC310_Petropavlovsk")).toMatchObject({ v: 1, text: "全部 3/3" });
    expect(cell("360° 转炮", "PGSB210_Schlieffen")).toMatchObject({ v: 0.25, text: "1/4", sub: "4 号" });
    expect(cell("360° 转炮", "PRSC110_Pr_66_Moskva")).toMatchObject({ v: 0, text: "无" });
    const secs = buildSections(5);
    const trio = ["PRSC110_Pr_66_Moskva", "PGSB210_Schlieffen", "PRSC310_Petropavlovsk"].map(find);
    expect(sortShips(trio, findRow(secs, "主炮|360° 转炮")!.row, "desc").map((s) => s.zh)).toEqual(["彼得罗巴甫洛夫斯克", "施里芬", "莫斯科"]);
  });

  it("炮弹参数也在对比表里：大和 AP 引信 0.033 s / 77 mm、转正 6°、跳弹 45–60°，HE 弹重 1360 kg", () => {
    expect(cell("AP 引信 s", "PJSB018_Yamato_1944")).toMatchObject({ v: 0.033 });
    expect(cell("AP 引信触发 mm", "PJSB018_Yamato_1944")?.v).toBe(77);
    expect(cell("AP 转正角 °", "PJSB018_Yamato_1944")?.v).toBe(6);
    expect(cell("AP 跳弹角 °", "PJSB018_Yamato_1944")).toMatchObject({ v: 45, text: "45–60" });
    expect(cell("HE 弹重 kg", "PJSB018_Yamato_1944")?.v).toBe(1360);
    expect(cell("HE 初速 m/s", "PJSB018_Yamato_1944")?.v).toBe(805);
  });

  it("特色：360° 转炮放最前，再接浩舰的特色；按项数排序", () => {
    expect(cell("特色", "PRSC310_Petropavlovsk")).toMatchObject({ sv: 1, text: "360° 转炮" });
    expect(cell("特色", "PSSC107_Asturias")).toMatchObject({ sv: 1, text: "连发射击" });
    expect(cell("特色", "PRSC110_Pr_66_Moskva")).toMatchObject({ sv: 0, text: "无" });
    const u = cell("特色", "PBSS106_Undine")!;
    expect(String(u.text).split("\n")[0]).toBe("360° 转炮");
    expect(u.sv).toBeGreaterThan(3);
  });

  it("主炮数量：大和 9 门、俾斯麦 8 门；布局按炮塔数排（俾斯麦 4 座在前），一样多再比总门数", () => {
    expect(cell("主炮数量", "PJSB018_Yamato_1944")).toMatchObject({ v: 9, text: "9 门" });
    expect(cell("主炮数量", "PGSB108_Bismarck")?.v).toBe(8);
    const secs = buildSections(5);
    const trio = ["PJSB018_Yamato_1944", "PGSB108_Bismarck", "PASB018_Iowa_1944"].map(find);
    const order = (key: string, dir: "desc" | "asc") => sortShips(trio, findRow(secs, key)!.row, dir).map((s) => s.zh);
    expect(order("主炮|布局", "desc")).toEqual(["俾斯麦", "大和", "依阿华"]); // 4×2；3×3 和 3×3 一样，保持原来的先后
    expect(order("主炮|主炮数量", "desc")).toEqual(["大和", "依阿华", "俾斯麦"]); // 9 / 9 / 8
  });

  it("文字行也能排：类型按 战列 → 巡洋 → 驱逐，国家按拼音；每一行都至少有一艘船能排序", () => {
    const secs = buildSections(Math.max(...ships.ships.map((s) => s.cons.length)));
    const four = ["PJSD012_Shimakaze_1943", "PASC020_Des_Moines_1948", "PJSB018_Yamato_1944", "PGSB108_Bismarck"].map(find);
    const order = (key: string, dir: "desc" | "asc") => sortShips(four, findRow(secs, key)!.row, dir).map((s) => s.zh);
    expect(order("基本|类型", "desc")).toEqual(["大和", "俾斯麦", "得梅因", "岛风"]);
    expect(order("基本|类型", "asc")).toEqual(["岛风", "得梅因", "大和", "俾斯麦"]);
    expect(order("基本|国家", "desc")).toEqual(["俾斯麦", "得梅因", "岛风", "大和"]); // 德国 → 美国 → 日本（原来的先后）
    for (const sec of secs) for (const row of sec.rows) {
      expect(ships.ships.some((s) => sortValue(row.get(s)) != null), `${sec.title} · ${plainLabel(row)}`).toBe(true);
    }
  });

  it("主炮前后齐射角（浩舰的值）：大和 32 / 30，黎塞留炮塔都在前面 0 / 36；越小越好", () => {
    expect(cell("前齐射角 °", "PJSB018_Yamato_1944")?.text).toBe("32");
    expect(cell("后齐射角 °", "PJSB018_Yamato_1944")?.text).toBe("30");
    expect(cell("前齐射角 °", "PFSB108_Richelieu")?.v).toBe(0);
    expect(cell("后齐射角 °", "PFSB108_Richelieu")?.v).toBe(36);
    expect(rows.find((r) => plainLabel(r) === "前齐射角 °")?.better).toBe("lo");
    const withMain = ships.ships.filter((s) => s.main);
    expect(withMain.filter((s) => s.main?.fa).length / withMain.length).toBeGreaterThan(0.95);
  });

  // 同名的行（主炮和副炮都有“前齐射角 °”）按分区找
  const secCell = (title: string, label: string, key: string) =>
    buildSections(5).find((sec) => sec.title.startsWith(title))!.rows.find((r) => plainLabel(r) === label)!.get(find(key));

  it("副炮前后齐射角（浩舰的值）：大和 50 / 32，俾斯麦 54 / 44", () => {
    expect(secCell("副炮", "前齐射角 °", "PJSB018_Yamato_1944")?.text).toBe("50");
    expect(secCell("副炮", "后齐射角 °", "PJSB018_Yamato_1944")?.text).toBe("32");
    expect(secCell("副炮", "前齐射角 °", "PGSB108_Bismarck")?.v).toBe(54);
    const withSec = ships.ships.filter((s) => s.sec);
    expect(withSec.filter((s) => s.sec?.fa).length / withSec.length).toBeGreaterThan(0.95);
  });

  it("鱼雷：Z-52 反应时间 7.6 s、上浮距离 185 m、散布角度 4.8 / 16、射界 40 / 47；总统号发射管混装", () => {
    expect(secCell("鱼雷", "反应时间 s", "PGSD110_Z_52")?.text).toBe("7.6");
    expect(secCell("鱼雷", "上浮距离 m", "PGSD110_Z_52")?.text).toBe("185");
    expect(secCell("鱼雷", "散布角度 °", "PGSD110_Z_52")?.text).toBe("4.8 / 16");
    expect(secCell("鱼雷", "前射界 °", "PGSD110_Z_52")?.v).toBe(40);
    expect(secCell("鱼雷", "后射界 °", "PGSD110_Z_52")?.v).toBe(47);
    expect(secCell("鱼雷", "发射管", "PASB520_President")).toEqual({ v: 12, text: "2×4\n+ 4×1" });
    const withTorp = ships.ships.filter((s) => s.torp);
    expect(withTorp.every((s) => s.torp?.rt && s.torp.arm && s.torp.ang)).toBe(true);
  });

  it("落角（浩舰的值）：大和 AP 10 km 6.3°、22 km 18.6°；大多数炮弹都有", () => {
    const ap = find("PJSB018_Yamato_1944").main!.shells.find((x) => x.type === "AP")!;
    expect(ap.ia).toEqual([6.3, 9.7, 13.9, 18.6]);
    const shells = ships.ships.flatMap((s) => s.main?.shells ?? []).filter((x) => ["AP", "HE", "SAP"].includes(x.type));
    expect(shells.filter((x) => x.ia).length / shells.length).toBeGreaterThan(0.95);
  });

  it("总统有弹射起步，红旗有作战指令", () => {
    expect(cell("弹射起步", "PASB520_President")?.text).toBe("推力 ×1.75");
    expect(cell("作战指令（F）", "PRSB530_Krasnoe_Znamya")?.text).toBe("即时攻击反制");
  });

  it("测试中的船：有 test 标记、类别写“测试”，搜“测试”能全部找到", () => {
    const tests = ships.ships.filter((s) => s.test);
    expect(tests.length).toBeGreaterThan(0);
    for (const s of tests) expect(s.groupZh.startsWith("测试"), s.key).toBe(true);
    expect(cell("类别", "PWSC110_Konung")?.text).toBe("测试");
    expect(ships.ships.filter((s) => matches(s, "测试")).map((s) => s.key)).toEqual(expect.arrayContaining(tests.map((s) => s.key)));
    expect(matches(find("PJSB018_Yamato_1944"), "测试")).toBe(false);
  });

  it("plates.json：每艘船都有逐块装甲", () => {
    expect(plates.version).toBe(ships.version);
    for (const s of ships.ships) expect(plates.ships[String(s.id)]?.length, s.key).toBeGreaterThan(0);
  });
});

describe("pr.json", () => {
  it("期望值对应的船大多能在 ships.json 里找到", () => {
    const ids = new Set(ships.ships.map((s) => s.id));
    const keys = Object.keys(pr.data);
    expect(keys.length).toBeGreaterThan(300);
    expect(keys.filter((k) => ids.has(Number(k))).length / keys.length).toBeGreaterThan(0.95);
    for (const v of Object.values(pr.data)) expect(v).toHaveLength(3);
  });
});
