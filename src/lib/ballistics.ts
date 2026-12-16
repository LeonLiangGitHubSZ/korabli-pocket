// 主炮弹道：标准大气 + 二次空气阻力，前向欧拉积分，步长 0.02 s（jcw780/wows_shell 的模型，浩舰的穿深也是这个公式）
// · 穿深 = 1e-7 × Krupp × 弹重^0.69 × 口径(m)^-1.07 × 速度^1.38；对竖直装甲按“落角 − 转正角”打折
// · 游戏里显示的飞行时间 = 物理时间 ÷ 2.75
import type { Shell } from "../data/types";

const G = 9.8;
const T0 = 288.15; // 海平面温度 K
const LAPSE = 0.0065; // 气温递减率 K/m
const P0 = 101325; // 海平面气压 Pa
const R_GAS = 8.31447;
const M_AIR = 0.0289644;
const GMRL = (G * M_AIR) / (R_GAS * LAPSE);
const DT = 0.02; // 积分步长 s
const MAX_ANGLE = 45; // 发射角上限 °
const TIME_MULT = 2.75;

export interface Impact {
  /** 落点距离 km */
  km: number;
  /** 游戏里显示的飞行时间 s */
  time: number;
  /** 落速 m/s */
  v: number;
  /** 落角：和水平面的夹角 ° */
  angle: number;
}

/** 只有这三种炮弹能算弹道（潜艇的声呐弹等不算） */
export const hasBallistics = (sh: Shell) =>
  (sh.type === "HE" || sh.type === "AP" || sh.type === "SAP") && sh.v > 0 && sh.mass > 0 && sh.cal > 0 && sh.drag > 0;

/** 空气阻力系数里和炮弹有关的部分：0.5 × Cd × 截面积 / 弹重 */
const dragK = (sh: Shell) => (0.5 * sh.drag * Math.PI * (sh.cal / 2000) ** 2) / sh.mass;

// 空气密度按高度查表（每 10 m 一格，线性插值），省掉每一步的乘方运算
const RHO_STEP = 10;
let rhoTable: Float64Array | undefined;
function rho(y: number): number {
  if (!rhoTable) {
    rhoTable = new Float64Array(4001);
    for (let i = 0; i < rhoTable.length; i++) {
      const temp = T0 - LAPSE * i * RHO_STEP;
      rhoTable[i] = (P0 * (temp / T0) ** GMRL * M_AIR) / (R_GAS * temp);
    }
  }
  const f = Math.min(Math.max(y, 0) / RHO_STEP, rhoTable.length - 1.001);
  const i = Math.floor(f);
  return rhoTable[i] + (f - i) * (rhoTable[i + 1] - rhoTable[i]);
}

/** 以某个发射角射出后的落点；落水那一步按线性插值到水面 */
function fly(v0: number, k: number, angleDeg: number): Impact {
  const a = (angleDeg * Math.PI) / 180;
  let x = 0, y = 0, t = 0;
  let vx = v0 * Math.cos(a), vy = v0 * Math.sin(a);
  for (;;) {
    const dx = DT * vx, dy = DT * vy, ny = y + dy;
    const kr = k * rho(ny) * Math.sqrt(vx * vx + vy * vy);
    const nvx = vx - DT * kr * vx;
    const nvy = vy - DT * (G + kr * vy);
    if (ny < 0) {
      const f = y / (y - ny);
      const ivx = vx + f * (nvx - vx), ivy = vy + f * (nvy - vy);
      return {
        km: (x + f * dx) / 1000,
        time: (t + f * DT) / TIME_MULT,
        v: Math.sqrt(ivx * ivx + ivy * ivy),
        angle: (Math.atan(-ivy / ivx) * 180) / Math.PI,
      };
    }
    x += dx; y = ny; t += DT;
    vx = nvx; vy = nvy;
  }
}

/** 打到 km 处的落点：先倍增发射角找到区间，再用 Illinois 试位法求发射角；打不到返回 undefined */
export function impactAt(sh: Shell, km: number): Impact | undefined {
  const k = dragK(sh);
  let a = 0, pa = fly(sh.v, k, 0);
  if (pa.km >= km) return { ...pa, km };
  let b = 1, pb = fly(sh.v, k, b);
  while (pb.km < km) {
    if (b >= MAX_ANGLE || pb.km <= pa.km) return undefined; // 过了最远射程的发射角也打不到
    a = b; pa = pb;
    b = Math.min(b * 2, MAX_ANGLE);
    pb = fly(sh.v, k, b);
  }
  let ga = pa.km - km, gb = pb.km - km, side = 0;
  for (let i = 0; i < 60; i++) {
    const c = (a * gb - b * ga) / (gb - ga);
    const pc = fly(sh.v, k, c), gc = pc.km - km;
    if (Math.abs(gc) < 1e-4 || b - a < 1e-7) return { ...pc, km };
    if (gc > 0) {
      b = c; gb = gc;
      if (side === -1) ga /= 2;
      side = -1;
    } else {
      a = c; ga = gc;
      if (side === 1) gb /= 2;
      side = 1;
    }
  }
  return undefined;
}

/** 穿甲弹在某个速度下的穿深 mm（垂直命中）；用初速算就是出膛穿深 */
export const apPen = (sh: Shell, v: number) =>
  1e-7 * sh.krupp * sh.mass ** 0.69 * (sh.cal / 1000) ** -1.07 * v ** 1.38;

/** 穿甲弹打竖直装甲（装甲带）的穿深 mm：落角先减去转正角 */
export function beltPen(sh: Shell, imp: Impact): number {
  const a = Math.max(0, imp.angle - (sh.norm ?? 0));
  return apPen(sh, imp.v) * Math.cos((a * Math.PI) / 180);
}

/** 弹道相同（初速、弹重、空阻、口径都一样）的炮弹算一组，落弹时间只列一列 */
export const ballisticKey = (sh: Shell) => `${sh.v}|${sh.mass}|${sh.drag}|${sh.cal}`;

export interface DistanceColumn {
  /** 表头：“落弹”“HE 落弹”“AP 穿深” */
  head: string;
  unit: "s" | "mm";
  /** 和距离一一对应；打不到的距离为 undefined */
  vals: (number | undefined)[];
}

/**
 * 主炮距离表要加的列：每组弹道一列落弹时间（只有一组时不写弹种），穿甲弹再加一列穿深。
 * HE / SAP 的穿深不随距离变化，不单列。
 */
export function distanceColumns(shells: Shell[], kms: number[]): DistanceColumn[] {
  const groups = new Map<string, Shell[]>();
  for (const sh of shells.filter(hasBallistics)) {
    const k = ballisticKey(sh);
    groups.set(k, [...(groups.get(k) ?? []), sh]);
  }
  const cols: DistanceColumn[] = [];
  let apCol: DistanceColumn | undefined;
  for (const g of groups.values()) {
    const hits = kms.map((km) => impactAt(g[0], km));
    cols.push({ head: groups.size === 1 ? "落弹" : `${g.map((x) => x.type).join("/")} 落弹`, unit: "s", vals: hits.map((p) => p?.time) });
    const ap = g.find((x) => x.type === "AP" && x.krupp > 0);
    if (ap && !apCol) apCol = { head: "AP 穿深", unit: "mm", vals: hits.map((p) => (p ? beltPen(ap, p) : undefined)) };
  }
  if (apCol) cols.push(apCol);
  return cols;
}
