import { describe, expect, it } from "vitest";
import type { PrExpected } from "../data/types";
import { calcPR, kd, maxVehicles, prLevel, sumRows, toRow } from "./calc";

const raw = (o: Record<string, number>) => o;

describe("toRow", () => {
  it("把官网字段换成短名，缺的字段当 0", () => {
    const r = toRow(1, raw({ battles_count: 10, wins: 6, damage_dealt: 50000, art_agro: 300000, tpd_agro: 20000, frags_by_tpd: 2, max_frags: 4 }));
    expect(r).toMatchObject({ id: 1, battles: 10, wins: 6, dmg: 50000, agro: 320000, losses: 0 });
    expect(r.fragsBy.torp).toBe(2);
    expect(r.fragsBy.main).toBe(0);
    expect(r.max.frags).toBe(4);
  });
});

describe("sumRows", () => {
  it("计数相加、最高纪录取最大", () => {
    const a = toRow(1, raw({ battles_count: 10, wins: 6, damage_dealt: 1000, frags_by_main: 3, max_damage_dealt: 900 }));
    const b = toRow(2, raw({ battles_count: 5, wins: 1, damage_dealt: 500, frags_by_main: 1, max_damage_dealt: 1200 }));
    const t = sumRows([a, b]);
    expect(t).toMatchObject({ id: 0, battles: 15, wins: 7, dmg: 1500 });
    expect(t.fragsBy.main).toBe(4);
    expect(t.max.dmg).toBe(1200);
    expect(a.battles).toBe(10); // 不改原数据
  });
});

describe("kd", () => {
  it("击沉 / 战沉场次；从没沉过时等于击沉数", () => {
    expect(kd(toRow(1, raw({ battles_count: 10, survived: 6, frags: 8 })))).toBe(2);
    expect(kd(toRow(1, raw({ battles_count: 3, survived: 3, frags: 5 })))).toBe(5);
  });
});

describe("maxVehicles", () => {
  it("取出最高纪录对应的船", () => {
    expect(maxVehicles(raw({ max_damage_dealt_vehicle: 4179506160, max_frags_vehicle: 0 }))).toEqual({ dmg: 4179506160 });
  });
});

describe("calcPR", () => {
  const exp = new Map<number, PrExpected>([[1, [50000, 1, 50]], [2, [20000, 0.5, 50]]]);

  it("刚好打出期望值时 PR = 700 + 300 + 150 = 1150", () => {
    const rows = [toRow(1, raw({ battles_count: 10, damage_dealt: 500000, frags: 10, wins: 5 }))];
    expect(calcPR(rows, exp)).toEqual({ pr: 1150, coverage: 1 });
  });

  it("低于下限的项按 0 算，不会扣成负数", () => {
    const rows = [toRow(1, raw({ battles_count: 10, damage_dealt: 100000, frags: 0, wins: 0 }))];
    expect(calcPR(rows, exp)?.pr).toBe(0);
  });

  it("按场次加权；没有期望值的船只影响覆盖率", () => {
    const rows = [
      toRow(1, raw({ battles_count: 10, damage_dealt: 600000, frags: 10, wins: 5 })),
      toRow(2, raw({ battles_count: 10, damage_dealt: 200000, frags: 5, wins: 5 })),
      toRow(3, raw({ battles_count: 20, damage_dealt: 9e9, frags: 999, wins: 20 })),
    ];
    // 伤害：80 万 / 70 万 → (8/7 − 0.4) / 0.6；击沉、胜率都刚好等于期望
    const nD = (800000 / 700000 - 0.4) / 0.6;
    expect(calcPR(rows, exp)).toEqual({ pr: Math.round(700 * nD + 300 + 150), coverage: 0.5 });
  });

  it("一艘有期望值的船都没有时返回 null", () => {
    expect(calcPR([toRow(9, raw({ battles_count: 3, damage_dealt: 1 }))], exp)).toBeNull();
    expect(calcPR([], exp)).toBeNull();
  });
});

describe("prLevel", () => {
  it("分档边界", () => {
    expect(prLevel(0).label).toBe("还需努力");
    expect(prLevel(749).label).toBe("还需努力");
    expect(prLevel(750).label).toBe("低于平均");
    expect(prLevel(1349).label).toBe("平均水平");
    expect(prLevel(2449).label).toBe("大佬水平");
    expect(prLevel(2450)).toEqual({ color: "#a00dc5", label: "神佬水平" });
  });
});
