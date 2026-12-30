import { describe, expect, it } from "vitest";
import type { Ship } from "../data/types";
import type { Consumable } from "../data/types";
import { angText, bestIndexes, buildSections, consKey, dirText, findRow, overmatchCaliber, plainLabel, rowKey, sortHow, sortShips, turretCount, type Row } from "./rows";

describe("overmatchCaliber", () => {
  it("口径 > 厚度 × 14.3 才能碾压", () => {
    expect(overmatchCaliber(10)).toBe(144); // 143 刚好等于，不算
    expect(overmatchCaliber(19)).toBe(272);
    expect(overmatchCaliber(25)).toBe(358); // 356 打不穿 25 mm，380 可以
    expect(overmatchCaliber(32)).toBe(458); // 460 能碾压 32 mm
  });
});

describe("angText", () => {
  it("鱼雷散布角度：窄、宽一样时只写一个", () => {
    expect(angText([6, 20])).toBe("6 / 20");
    expect(angText([4.8, 16])).toBe("4.8 / 16");
    expect(angText([1, 1])).toBe("1");
  });
});

describe("bestIndexes", () => {
  it("越大越好 / 越小越好，并列都标", () => {
    expect([...bestIndexes([{ v: 1 }, { v: 3 }, { v: 3 }], "hi")]).toEqual([1, 2]);
    expect([...bestIndexes([{ v: 1 }, null, { v: 3 }], "lo")]).toEqual([0]);
  });
  it("没有比较方向、只有一个数或数值都一样时不标", () => {
    expect(bestIndexes([{ v: 1 }, { v: 2 }]).size).toBe(0);
    expect(bestIndexes([{ v: 1 }, null], "hi").size).toBe(0);
    expect(bestIndexes([{ v: 2 }, { v: 2 }], "hi").size).toBe(0);
  });
});

describe("buildSections", () => {
  it("装甲分区包含艏艉被碾压口径", () => {
    const secs = buildSections(5);
    const armor = secs.find((s) => s.title.startsWith("装甲"));
    expect(armor?.rows.some((r) => plainLabel(r) === "艏艉被碾压口径")).toBe(true);
  });
  it("消耗品行数等于最多的槽位数，最后一行是作战指令", () => {
    const cons = buildSections(6).find((s) => s.title === "消耗品");
    expect(cons?.rows).toHaveLength(7);
    expect(plainLabel(cons!.rows.at(-1)!)).toBe("作战指令（F）");
  });
  it("包含分区血量、弹射起步、核心区位置、散布公式和副炮弹道", () => {
    const labels = (title: string) => buildSections(5).find((s) => s.title.startsWith(title))?.rows.map(plainLabel) ?? [];
    expect(labels("船体")).toEqual(expect.arrayContaining(["上层建筑血量", "弹射起步", "烟中开火被发现 km"]));
    expect(labels("装甲")).toEqual(expect.arrayContaining(["核心区高度 m", "核心区长 m", "船长 m"]));
    expect(labels("主炮")).toEqual(expect.arrayContaining(["水平散布 m", "垂直系数", "5 km 散布面积 m²", "20 km 散布面积 m²", "前齐射角 °", "后齐射角 °"]));
    expect(labels("副炮")).toEqual(expect.arrayContaining(["穿深 mm", "点火 %", "初速 m/s", "水平散布 m", "垂直系数"]));
  });
});

describe("sortShips", () => {
  const ships = [1, 2, 3, 4, 5].map((id) => ({ id }) as Ship);
  const vals: Record<number, number | undefined> = { 1: 10, 2: undefined, 3: 30, 4: 10, 5: 20 };
  const row: Row = { label: "x", get: (s) => (vals[s.id] == null ? null : { v: vals[s.id] }) };
  const ids = (list: Ship[]) => list.map((s) => s.id);

  it("从高到低 / 从低到高；没有数值的排最后，数值相同的保持原来的先后", () => {
    expect(ids(sortShips(ships, row, "desc"))).toEqual([3, 5, 1, 4, 2]);
    expect(ids(sortShips(ships, row, "asc"))).toEqual([1, 4, 5, 3, 2]);
  });
  it("sv（只用来排序的数值）优先于 v", () => {
    const r: Row = { label: "y", get: (s) => ({ v: s.id, sv: -s.id }) };
    expect(ids(sortShips(ships, r, "desc"))).toEqual([1, 2, 3, 4, 5]);
  });

  it("文字行（有 order）：第一次点按规律正着排（名次小的、拼音 / 字母靠前的在前），再点倒过来", () => {
    const rank: Record<number, number> = { 1: 2, 2: 0, 3: 1, 4: 0, 5: 3 };
    const r: Row = { label: "类型", order: "战列 → 巡洋", get: (s) => ({ sv: rank[s.id] }) };
    expect(ids(sortShips(ships, r, "desc"))).toEqual([2, 4, 3, 1, 5]);
    expect(ids(sortShips(ships, r, "asc"))).toEqual([5, 1, 3, 2, 4]);
    const names: Record<number, string> = { 1: "日本", 2: "德国", 3: "美国", 4: "Type 93 mod 10", 5: "Type 93 mod 2" };
    const t: Row = { label: "国家", order: "拼音", get: (s) => ({ sv: names[s.id] }) };
    // 中文按拼音：德（de）→ 美（mei）→ 日（ri），排在字母前面；数字按大小：mod 2 在 mod 10 前面
    expect(ids(sortShips(ships, t, "desc"))).toEqual([2, 3, 1, 5, 4]);
  });
});

describe("排序说明", () => {
  const num: Row = { label: "x", get: () => null };
  const text: Row = { label: "类型", get: () => null, order: "战列 → 巡洋 → 驱逐" };
  const by: Row = { label: "布局", get: () => null, sortBy: "按炮塔数" };
  it("方向：数值行高到低 / 低到高，文字行正序 / 倒序", () => {
    expect(dirText(num, "desc")).toBe("↓ 高到低");
    expect(dirText(num, "asc")).toBe("↑ 低到高");
    expect(dirText(text, "desc")).toBe("↓ 正序");
    expect(dirText(text, "asc")).toBe("↑ 倒序");
  });
  it("提示里写明规律或依据", () => {
    expect(sortHow(num, "desc")).toBe("从高到低排序");
    expect(sortHow(by, "asc")).toBe("从低到高排序（按炮塔数）");
    expect(sortHow(text, "desc")).toBe("排序（战列 → 巡洋 → 驱逐）");
    expect(sortHow(text, "asc")).toBe("倒序排序（战列 → 巡洋 → 驱逐，倒过来）");
  });
});

describe("consKey / turretCount", () => {
  const c = (type: string, name: string, n: number | "∞", cd: number): Consumable => ({ type, name, n, cd, dur: 5 });
  it("消耗品按种类排，同一种按次数多到少、冷却短到长", () => {
    const keys = [
      consKey([c("regenCrew", "维修小组", 3, 80)]),
      consKey([c("crashCrew", "伤害控制小组", 3, 80)]),
      consKey([c("crashCrew", "伤害控制小组", "∞", 120)]),
      consKey([c("crashCrew", "伤害控制小组", 3, 60)]),
      consKey([c("unknownThing", "新消耗品", 1, 10)]),
    ];
    const sorted = [...keys].sort((a, b) => a.localeCompare(b, "zh", { numeric: true }));
    expect(sorted).toEqual([keys[2], keys[3], keys[1], keys[0], keys[4]]);
  });
  it("炮塔数", () => {
    expect(turretCount("3×3")).toBe(3);
    expect(turretCount("2×3 + 1×2")).toBe(3);
  });
});

describe("rowKey / findRow", () => {
  it("所有行的键都不重复（同名的行靠分区区分），能按键找回来", () => {
    const secs = buildSections(6);
    const keys = secs.flatMap((sec) => sec.rows.map((r) => rowKey(sec, r)));
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(expect.arrayContaining(["主炮|射程 km", "副炮|射程 km", "鱼雷|射程 km"]));
    expect(findRow(secs, "副炮|每分钟伤害")?.sec.title).toBe("副炮");
    expect(findRow(secs, "没有这行")).toBeUndefined();
  });
});
