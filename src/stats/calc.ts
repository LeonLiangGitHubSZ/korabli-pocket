// 战绩计算：把官网字段整理成好用的数，算场均、命中率、PR
import type { PrExpected } from "../data/types";
import type { RawStats } from "./api";

export interface StatRow {
  id: number;
  battles: number;
  wins: number;
  losses: number;
  dmg: number;
  frags: number;
  /** 基础经验（不含高级账号加成） */
  xp: number;
  surv: number;
  winSurv: number;
  hitsMain: number;
  shotsMain: number;
  hitsTorp: number;
  shotsTorp: number;
  hitsSec: number;
  shotsSec: number;
  planes: number;
  spotted: number;
  /** 潜在伤害（炮击 + 鱼雷） */
  agro: number;
  /** 团队伤害（官网叫 Командный урон） */
  assist: number;
  capture: number;
  defend: number;
  fragsBy: Record<FragKind, number>;
  max: Record<MaxKind, number>;
}

export type FragKind = "main" | "sec" | "torp" | "planes" | "ram" | "dbomb" | "mines";
export type MaxKind = "dmg" | "frags" | "xp" | "planes" | "assist" | "agro" | "spotted";

export const FRAG_LABELS: Record<FragKind, string> = {
  main: "主炮", sec: "副炮", torp: "鱼雷", planes: "飞机", ram: "撞击", dbomb: "深水炸弹", mines: "水雷",
};
export const MAX_LABELS: Record<MaxKind, string> = {
  dmg: "最高伤害", frags: "最多击沉", xp: "最高基础经验", planes: "最多击落飞机", assist: "最高团队伤害",
  agro: "最高潜在伤害", spotted: "最多发现舰船",
};
const MAX_FIELDS: Record<MaxKind, string> = {
  dmg: "max_damage_dealt", frags: "max_frags", xp: "max_exp", planes: "max_planes_killed",
  assist: "max_assist_damage", agro: "max_total_agro", spotted: "max_ships_spotted",
};
const FRAG_FIELDS: Record<FragKind, string> = {
  main: "frags_by_main", sec: "frags_by_atba", torp: "frags_by_tpd", planes: "frags_by_planes",
  ram: "frags_by_ram", dbomb: "frags_by_dbomb", mines: "frags_by_mines",
};

const f = (s: RawStats, k: string) => Number(s[k] ?? 0) || 0;

export function toRow(id: number, s: RawStats): StatRow {
  return {
    id,
    battles: f(s, "battles_count"),
    wins: f(s, "wins"),
    losses: f(s, "losses"),
    dmg: f(s, "damage_dealt"),
    frags: f(s, "frags"),
    xp: f(s, "original_exp"),
    surv: f(s, "survived"),
    winSurv: f(s, "win_and_survived"),
    hitsMain: f(s, "hits_by_main"),
    shotsMain: f(s, "shots_by_main"),
    hitsTorp: f(s, "hits_by_tpd"),
    shotsTorp: f(s, "shots_by_tpd"),
    hitsSec: f(s, "hits_by_atba"),
    shotsSec: f(s, "shots_by_atba"),
    planes: f(s, "planes_killed"),
    spotted: f(s, "ships_spotted"),
    agro: f(s, "art_agro") + f(s, "tpd_agro"),
    assist: f(s, "assist_damage"),
    capture: f(s, "control_captured_points"),
    defend: f(s, "control_dropped_points"),
    fragsBy: Object.fromEntries(Object.entries(FRAG_FIELDS).map(([k, v]) => [k, f(s, v)])) as Record<FragKind, number>,
    max: Object.fromEntries(Object.entries(MAX_FIELDS).map(([k, v]) => [k, f(s, v)])) as Record<MaxKind, number>,
  };
}

/** 账号某模式下“最高纪录是哪艘船打的” */
export function maxVehicles(s: RawStats): Partial<Record<MaxKind, number>> {
  const out: Partial<Record<MaxKind, number>> = {};
  for (const [k, field] of Object.entries(MAX_FIELDS) as [MaxKind, string][]) {
    const v = s[field + "_vehicle"];
    if (v) out[k] = Number(v);
  }
  return out;
}

export function sumRows(rows: StatRow[]): StatRow {
  const t = toRow(0, {});
  const tn = t as unknown as Record<string, number>;
  for (const r of rows) {
    const rn = r as unknown as Record<string, number>;
    for (const k of Object.keys(t)) {
      if (typeof tn[k] === "number" && k !== "id") tn[k] += rn[k];
    }
    for (const k of Object.keys(t.fragsBy) as FragKind[]) t.fragsBy[k] += r.fragsBy[k];
    for (const k of Object.keys(t.max) as MaxKind[]) t.max[k] = Math.max(t.max[k], r.max[k]);
  }
  return t;
}

/** K/D：击沉数 / 战沉场次 */
export const kd = (r: StatRow) => (r.battles - r.surv > 0 ? r.frags / (r.battles - r.surv) : r.frags);

export interface PrResult {
  pr: number;
  /** 参与计算的场次占比（有期望值的船） */
  coverage: number;
}

/**
 * PR（wows-numbers 的个人评分）：按场次加权的实际值 / 期望值，
 * nDmg = max(0, (rDmg − 0.4) / 0.6)，nFrags = max(0, (rFrags − 0.1) / 0.9)，nWins = max(0, (rWins − 0.7) / 0.3)，
 * PR = 700·nDmg + 300·nFrags + 150·nWins。没有期望值的船不参与。
 */
export function calcPR(rows: StatRow[], exp: Map<number, PrExpected>): PrResult | null {
  let aD = 0, aF = 0, aW = 0, eD = 0, eF = 0, eW = 0, n = 0, all = 0;
  for (const r of rows) {
    all += r.battles;
    const e = exp.get(r.id);
    if (!e || !r.battles) continue;
    aD += r.dmg; aF += r.frags; aW += r.wins;
    eD += e[0] * r.battles; eF += e[1] * r.battles; eW += (e[2] / 100) * r.battles;
    n += r.battles;
  }
  if (!n || !eD || !eF || !eW) return null;
  const nD = Math.max(0, (aD / eD - 0.4) / 0.6);
  const nF = Math.max(0, (aF / eF - 0.1) / 0.9);
  const nW = Math.max(0, (aW / eW - 0.7) / 0.3);
  return { pr: Math.round(700 * nD + 300 * nF + 150 * nW), coverage: n / all };
}

const LEVELS: [number, string, string][] = [
  [750, "#fe0e00", "还需努力"], [1100, "#fe7903", "低于平均"], [1350, "#ffc71f", "平均水平"], [1550, "#44b300", "好"],
  [1750, "#318000", "很好"], [2100, "#02c9b3", "非常好"], [2450, "#d042f3", "大佬水平"], [Infinity, "#a00dc5", "神佬水平"],
];

export function prLevel(pr: number): { color: string; label: string } {
  const [, color, label] = LEVELS.find(([max]) => pr < max)!;
  return { color, label };
}

/** 胜率颜色（同 PR 配色的常见分档） */
export function winColor(wr: number): string {
  return wr < 47 ? "#fe7903" : wr < 50 ? "#ffc71f" : wr < 53 ? "#44b300" : wr < 56 ? "#318000" : wr < 60 ? "#02c9b3" : wr < 65 ? "#d042f3" : "#a00dc5";
}
