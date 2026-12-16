import { describe, expect, it } from "vitest";
import type { Shell } from "../data/types";
import { apPen, beltPen, distanceColumns, impactAt } from "./ballistics";

// 参考值来自浩舰（iwarship.net）的穿深表：出膛穿深、10 / 14 / 18 / 22 km 穿深和落弹时间
const yamatoAP: Shell = { type: "AP", dmg: 14800, v: 780, mass: 1460, krupp: 2574, drag: 0.292, cal: 460, norm: 6 };
const yamatoHE: Shell = { type: "HE", dmg: 7300, v: 805, mass: 1360, krupp: 240, drag: 0.543, cal: 460, pen: 77 };
const desMoinesAP: Shell = { type: "AP", dmg: 5000, v: 762, mass: 152, krupp: 2919, drag: 0.356, cal: 203, norm: 7 };
const moonsundAP: Shell = { type: "AP", dmg: 6400, v: 900, mass: 285, krupp: 2700, drag: 0.2, cal: 254, norm: 6 };
const moonsundHE: Shell = { ...moonsundAP, type: "HE", dmg: 3550, krupp: 560, pen: 45, norm: undefined };

const at = (sh: Shell, km: number) => {
  const p = impactAt(sh, km);
  if (!p) throw new Error(`${km} km 打不到`);
  return p;
};

describe("ballistics", () => {
  it("出膛穿深和浩舰一致", () => {
    expect(apPen(yamatoAP, 780)).toBeCloseTo(883, 0);
    expect(apPen(desMoinesAP, 762)).toBeCloseTo(488.4, 0);
    expect(apPen(moonsundAP, 900)).toBeCloseTo(690.1, 0);
  });
  it("远距离穿深（竖直装甲，已算转正）和浩舰相差 2 mm 以内", () => {
    expect(Math.abs(beltPen(yamatoAP, at(yamatoAP, 10)) - 671.2)).toBeLessThan(2);
    expect(Math.abs(beltPen(yamatoAP, at(yamatoAP, 22)) - 504.6)).toBeLessThan(2);
    expect(Math.abs(beltPen(desMoinesAP, at(desMoinesAP, 14)) - 210.0)).toBeLessThan(2);
    expect(Math.abs(beltPen(moonsundAP, at(moonsundAP, 18)) - 413.0)).toBeLessThan(2);
  });
  it("落弹时间（游戏内显示）和浩舰相差 0.15 s 以内", () => {
    expect(Math.abs(at(yamatoAP, 10).time - 5.18)).toBeLessThan(0.15);
    expect(Math.abs(at(yamatoAP, 22).time - 13.02)).toBeLessThan(0.15);
    expect(Math.abs(at(yamatoHE, 22).time - 15.91)).toBeLessThan(0.15);
    expect(Math.abs(at(desMoinesAP, 14).time - 9.38)).toBeLessThan(0.15);
  });
  it("落点距离就是要求的距离，越远越慢、落角越大；打不到的距离返回 undefined", () => {
    const a = at(yamatoAP, 10), b = at(yamatoAP, 20);
    expect(a.km).toBe(10);
    expect(b.time).toBeGreaterThan(a.time);
    expect(b.v).toBeLessThan(a.v);
    expect(b.angle).toBeGreaterThan(a.angle);
    expect(impactAt(yamatoAP, 200)).toBeUndefined();
  });
  it("距离表的列：弹道相同的炮弹合并成一列落弹时间，AP 再加穿深", () => {
    const same = distanceColumns([moonsundHE, moonsundAP], [10, 18.2]);
    expect(same.map((c) => c.head)).toEqual(["落弹", "AP 穿深"]);
    const diff = distanceColumns([yamatoHE, yamatoAP], [10, 26.63]);
    expect(diff.map((c) => c.head)).toEqual(["HE 落弹", "AP 落弹", "AP 穿深"]);
    expect(diff[2].vals[0]).toBeCloseTo(beltPen(yamatoAP, at(yamatoAP, 10)), 6);
    expect(distanceColumns([{ ...yamatoHE, type: "SS" }], [5])).toEqual([]);
  });
});
