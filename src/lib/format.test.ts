import { describe, expect, it } from "vitest";
import { ago, avg, int, num, pct, signed, tierLabel } from "./format";

describe("format", () => {
  it("num 去掉多余的小数", () => {
    expect(num(1.5)).toBe("1.5");
    expect(num(2)).toBe("2");
    expect(num(1.236)).toBe("1.24");
    expect(num(undefined)).toBe("—");
    expect(num(Number.NaN)).toBe("—");
  });
  it("signed 带正负号，接近 0 时写 0", () => {
    expect(signed(4.1)).toBe("+4.1");
    expect(signed(-1.6)).toBe("−1.6");
    expect(signed(-0.04)).toBe("0");
    expect(signed(0)).toBe("0");
  });
  it("int 千位分隔", () => {
    expect(int(122306207)).toBe("122,306,207");
    expect(int(null)).toBe("—");
  });
  it("pct / avg 分母为 0 时显示 —", () => {
    expect(pct(1, 4)).toBe("25.00%");
    expect(pct(1, 0)).toBe("—");
    expect(avg(10, 4)).toBe("3");
    expect(avg(10, 4, 1)).toBe("2.5");
    expect(avg(1, 0)).toBe("—");
  });
  it("tierLabel 罗马数字，11 级是 ★", () => {
    expect(tierLabel(10)).toBe("X");
    expect(tierLabel(11)).toBe("★");
  });
  it("ago 相对时间", () => {
    const now = 1_800_000_000_000;
    expect(ago(now - 30_000, now)).toBe("刚刚");
    expect(ago(now - 5 * 60_000, now)).toBe("5 分钟前");
    expect(ago(now - 3 * 3600_000, now)).toBe("3 小时前");
    expect(ago(now - 2 * 86400_000, now)).toBe("2 天前");
  });
});
