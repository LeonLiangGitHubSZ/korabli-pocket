// 散布计算（游戏脚本 getEllipse / getClampedCoeff 的算法，见 landaire/wows-toolkit）
import type { Dispersion } from "../data/types";
import { num } from "./format";

/** 水平散布半径（m）：只和距离有关 */
export const horizontal = (d: Dispersion, km: number) => d.h0 + d.hk * km;

/** 垂直 / 水平系数：按距离占最大射程的比例，0 → delim 段从 v[0] 线性到 v[1]，之后到最大射程线性到 v[2] */
export function verticalRatio(d: Dispersion, km: number, maxKm: number): number {
  const [r0, rd, rm] = d.v;
  const delimKm = maxKm * d.delim;
  const x = Math.min(km, maxKm);
  if (x < delimKm) return r0 + (rd - r0) * Math.min(x / delimKm, 1);
  return rd + (rm - rd) * Math.min((x - delimKm) / (maxKm - delimKm || 1), 1);
}

/** 某距离的散布椭圆半轴（m）：[水平, 垂直]，距离超过最大射程按最大射程算 */
export function ellipse(d: Dispersion, km: number, maxKm: number): [number, number] {
  const x = Math.min(km, maxKm);
  const h = horizontal(d, x);
  return [h, h * verticalRatio(d, x, maxKm)];
}

/** 水平散布公式（浩舰的写法）：“6.9×R+78”，R 是距离（km） */
export const formulaText = (d: Dispersion) => `${num(d.hk, 2)}×R+${num(d.h0, 1)}`;

/** 垂直系数（浩舰的写法）：“0.2~0.6(R=50%)~0.8”——0 km、最大射程的 50% 处、最大射程时的系数 */
export const ratioParts = (d: Dispersion) =>
  [`${num(d.v[0], 3)}~${num(d.v[1], 3)}`, `(R=${num(d.delim * 100, 0)}%)`, `~${num(d.v[2], 3)}`] as const;
export const ratioText = (d: Dispersion) => ratioParts(d).join("");

/** 表格里要列的距离：常用距离（不超过最大射程）+ 最大射程 */
export function sampleDistances(maxKm: number, steps: number[]): number[] {
  const out = steps.filter((k) => k < maxKm - 0.3);
  out.push(Number(maxKm.toFixed(2)));
  return out;
}
