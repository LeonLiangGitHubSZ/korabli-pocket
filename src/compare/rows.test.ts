import { describe, expect, it } from "vitest";
import { bestIndexes, buildSections, overmatchCaliber, plainLabel } from "./rows";

describe("overmatchCaliber", () => {
  it("口径 > 厚度 × 14.3 才能碾压", () => {
    expect(overmatchCaliber(10)).toBe(144); // 143 刚好等于，不算
    expect(overmatchCaliber(19)).toBe(272);
    expect(overmatchCaliber(25)).toBe(358); // 356 打不穿 25 mm，380 可以
    expect(overmatchCaliber(32)).toBe(458); // 460 能碾压 32 mm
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
  it("装甲分区带“新增”标记，包含艏艉被碾压口径", () => {
    const secs = buildSections(5);
    const armor = secs.find((s) => s.title.startsWith("装甲"));
    expect(armor?.badge).toBeTruthy();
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
    expect(labels("主炮")).toEqual(expect.arrayContaining(["水平散布 m", "垂直系数", "10 km 水平散布 m"]));
    expect(labels("副炮")).toEqual(expect.arrayContaining(["穿深 mm", "点火 %", "初速 m/s", "水平散布 m", "垂直系数"]));
  });
});
