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

/** “78 + 6.9 × 距离” */
export const formulaText = (d: Dispersion) => `${num(d.h0, 1)} + ${num(d.hk, 2)} × 距离`;

/** “0.2 → 0.6 → 0.8” */
export const ratioText = (d: Dispersion) => d.v.map((x) => num(x, 3)).join(" → ");

/** 表格里要列的距离：常用距离（不超过最大射程）+ 最大射程 */
export function sampleDistances(maxKm: number, steps: number[]): number[] {
  const out = steps.filter((k) => k < maxKm - 0.3);
  out.push(Number(maxKm.toFixed(2)));
  return out;
}
