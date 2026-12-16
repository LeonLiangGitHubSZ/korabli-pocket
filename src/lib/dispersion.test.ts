import { describe, expect, it } from "vitest";
import type { Dispersion } from "../data/types";
import { ellipse, formulaText, horizontal, ratioText, sampleDistances, verticalRatio } from "./dispersion";

// 大和：minRadius 2.6、idealRadius 9.5、idealDistance 1000 → h0 = 78、hk = 6.9
const yamato: Dispersion = { h0: 78, hk: 6.9, v: [0.2, 0.6, 0.8], delim: 0.5, taper: 5 };

describe("dispersion", () => {
  it("最大射程处的水平散布和港口显示一致（大和 26.63 km → 262 m）", () => {
    expect(Math.round(horizontal(yamato, 26.63))).toBe(262);
  });
  it("垂直系数分两段线性变化", () => {
    expect(verticalRatio(yamato, 0, 26.63)).toBeCloseTo(0.2);
    expect(verticalRatio(yamato, 26.63 / 2, 26.63)).toBeCloseTo(0.6);
    expect(verticalRatio(yamato, 26.63 * 0.75, 26.63)).toBeCloseTo(0.7);
    expect(verticalRatio(yamato, 26.63, 26.63)).toBeCloseTo(0.8);
  });
  it("超过最大射程按最大射程算", () => {
    expect(ellipse(yamato, 40, 26.63)).toEqual(ellipse(yamato, 26.63, 26.63));
    const [h, v] = ellipse(yamato, 10, 26.63);
    expect(h).toBeCloseTo(147);
    expect(v).toBeCloseTo(147 * (0.2 + 0.4 * (10 / 13.315)));
  });
  it("文字和取样距离", () => {
    // 和浩舰的写法一致：6.9xR+78、0.2~0.6(R=50%)~0.8
    expect(formulaText(yamato)).toBe("6.9×R+78");
    expect(ratioText(yamato)).toBe("0.2~0.6(R=50%)~0.8");
    expect(sampleDistances(26.63, [5, 10, 15, 20])).toEqual([5, 10, 15, 20, 26.63]);
    expect(sampleDistances(15.2, [5, 10, 15, 20])).toEqual([5, 10, 15.2]);
  });
});
