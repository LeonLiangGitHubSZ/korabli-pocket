// 对比表的行定义：每行一个取值函数，better 表示数值越大（hi）还是越小（lo）越好
import type { ArmorKey, Consumable, Shell, Ship } from "../data/types";
import { num, tierLabel } from "../lib/format";

export interface Cell {
  /** 用来比较“谁最好”的数值 */
  v?: number;
  text?: string;
  /** 小字：同部位更厚的板、射程等 */
  sub?: string;
  /** 消耗品格子：同一槽位的可选项 */
  cons?: Consumable[];
}

export interface Row {
  label: string;
  get: (s: Ship) => Cell | null | undefined;
  better?: "hi" | "lo";
}

export interface Section {
  title: string;
  badge?: string;
  rows: Row[];
}

const n = (v: number | undefined, digits = 2): Cell | null => (v == null ? null : { v, text: num(v, digits) });

/** 能直接碾压（overmatch）这块板的最小口径：口径 > 厚度 × 14.3 */
export const overmatchCaliber = (mm: number) => Math.floor(mm * 14.3) + 1;

/** 装甲：同部位多块板时主数字取最薄的，小字列出更厚的 */
function armorCell(s: Ship, k: ArmorKey): Cell | null {
  const vals = s.armor[k];
  if (!vals?.length) return null;
  return { v: vals[0], text: String(vals[0]), sub: vals.length > 1 ? vals.slice(1).join(" / ") : undefined };
}

const shell = (s: Ship, type: string): Shell | undefined => s.main?.shells.find((x) => x.type === type);

export const heDpm = (s: Ship) => {
  const he = shell(s, "HE");
  return he && s.main ? (he.dmg * s.main.barrels * 60) / s.main.reload : undefined;
};

export function buildSections(maxSlots: number): Section[] {
  return [
    {
      title: "基本",
      rows: [
        { label: "等级", get: (s) => ({ text: tierLabel(s.tier) }) },
        { label: "类型", get: (s) => ({ text: s.typeZh }) },
        { label: "国家", get: (s) => ({ text: s.nationZh }) },
        { label: "类别", get: (s) => ({ text: s.groupZh }) },
      ],
    },
    {
      title: "船体",
      rows: [
        { label: "血量", get: (s) => n(s.hull.hp, 0), better: "hi" },
        { label: "航速 节", get: (s) => n(s.hull.speed, 1), better: "hi" },
        { label: "转舵 s", get: (s) => n(s.hull.rudder), better: "lo" },
        { label: "转弯半径 m", get: (s) => n(s.hull.turn, 0), better: "lo" },
        { label: "水面隐蔽 km", get: (s) => n(s.hull.det), better: "lo" },
        { label: "空中隐蔽 km", get: (s) => n(s.hull.detAir), better: "lo" },
        { label: "鱼雷防护 %", get: (s) => n(s.hull.ptz, 0), better: "hi" },
        { label: "长 × 宽 m", get: (s) => (s.hull.size ? { text: `${num(s.hull.size[0], 1)} × ${num(s.hull.size[1], 1)}` } : null) },
      ],
    },
    {
      title: "装甲 mm",
      badge: "新增",
      rows: [
        { label: "艏艉甲板", get: (s) => armorCell(s, "deckEnds"), better: "hi" },
        { label: "中段甲板", get: (s) => armorCell(s, "deckMid"), better: "hi" },
        { label: "艏艉侧板", get: (s) => armorCell(s, "sideEnds"), better: "hi" },
        { label: "中段侧板", get: (s) => armorCell(s, "sideMid"), better: "hi" },
        { label: "主装甲带", get: (s) => n(s.armor.beltMax, 0), better: "hi" },
        { label: "装甲甲板", get: (s) => { const v = s.armor.armDeck; return v?.length ? { v: Math.max(...v), text: String(Math.max(...v)) } : null; }, better: "hi" },
        { label: "上层建筑", get: (s) => armorCell(s, "ss"), better: "hi" },
        { label: "炮塔正面", get: (s) => n(s.armor.turret?.front, 0), better: "hi" },
        { label: "炮座", get: (s) => n(s.armor.turret?.barbette ?? s.armor.barbette?.at(-1), 0), better: "hi" },
        {
          label: "艏艉被碾压口径",
          get: (s) => { const d = s.armor.deckEnds?.[0]; return d ? { v: overmatchCaliber(d), text: `≥${overmatchCaliber(d)}` } : null; },
          better: "hi",
        },
      ],
    },
    {
      title: "主炮",
      rows: [
        { label: "口径 mm", get: (s) => n(s.main?.cal, 0), better: "hi" },
        { label: "布局", get: (s) => (s.main ? { text: s.main.layout } : null) },
        { label: "装填 s", get: (s) => n(s.main?.reload), better: "lo" },
        { label: "射程 km", get: (s) => n(s.main?.range), better: "hi" },
        { label: "180° 转向 s", get: (s) => n(s.main?.rot180, 1), better: "lo" },
        { label: "Sigma", get: (s) => n(s.main?.sigma), better: "hi" },
        { label: "最大射程散布 m", get: (s) => n(s.main?.disp, 0), better: "lo" },
        { label: "HE 伤害", get: (s) => n(shell(s, "HE")?.dmg, 0), better: "hi" },
        { label: "HE 穿深 mm", get: (s) => n(shell(s, "HE")?.pen, 0), better: "hi" },
        { label: "HE 点火 %", get: (s) => n(shell(s, "HE")?.fire, 1), better: "hi" },
        { label: "HE 每分钟伤害", get: (s) => n(heDpm(s), 0), better: "hi" },
        { label: "AP 伤害", get: (s) => n(shell(s, "AP")?.dmg, 0), better: "hi" },
        { label: "AP 初速 m/s", get: (s) => n(shell(s, "AP")?.v, 0), better: "hi" },
        { label: "SAP 伤害", get: (s) => n(shell(s, "SAP")?.dmg, 0), better: "hi" },
        { label: "SAP 穿深 mm", get: (s) => n(shell(s, "SAP")?.pen, 0), better: "hi" },
      ],
    },
    {
      title: "副炮",
      rows: [
        { label: "射程 km", get: (s) => n(s.sec?.range), better: "hi" },
        {
          label: "组成",
          get: (s) => (s.sec ? { text: s.sec.groups.map((g) => `${g.cal}×${g.barrels}`).join("\n") } : null),
        },
      ],
    },
    {
      title: "鱼雷",
      rows: [
        { label: "型号", get: (s) => (s.torp ? { text: s.torp.name ?? "—", sub: s.torp.alt?.length ? `另有 ${s.torp.alt.length} 种可换` : undefined } : null) },
        { label: "发射管", get: (s) => (s.torp ? { text: `${s.torp.launchers}×${s.torp.tubes}` } : null) },
        { label: "装填 s", get: (s) => n(s.torp?.reload, 1), better: "lo" },
        { label: "伤害", get: (s) => n(s.torp?.dmg, 0), better: "hi" },
        { label: "航速 节", get: (s) => n(s.torp?.speed, 1), better: "hi" },
        { label: "射程 km", get: (s) => n(s.torp?.range), better: "hi" },
        { label: "被发现 km", get: (s) => n(s.torp?.det), better: "lo" },
        {
          label: "可换鱼雷",
          get: (s) => (s.torp?.alt?.length ? { text: s.torp.alt.map((t) => `${t.name ?? "?"}\n${num(t.range)} km / ${num(t.speed, 1)} 节\n伤害 ${t.dmg}`).join("\n") } : null),
        },
      ],
    },
    {
      title: "防空（秒伤 @ 射程）",
      rows: (["far", "medium", "near"] as const).map((k): Row => ({
        label: { far: "远程", medium: "中程", near: "近程" }[k],
        better: "hi",
        get: (s: Ship) => { const a = s.aa?.[k]; return a ? { v: a.dps, text: String(a.dps), sub: `@${num(a.range, 1)} km` } : null; },
      })).concat([
        { label: "黑云（个 × 伤害）", better: "hi", get: (s: Ship) => { const f = s.aa?.flak; return f ? { v: f.n * f.dmg, text: `${f.n}×${f.dmg}` } : null; } },
      ]),
    },
    {
      title: "消耗品",
      rows: Array.from({ length: maxSlots }, (_, i) => ({
        label: `${i + 1} 号槽`,
        get: (s: Ship) => (s.cons[i] ? { cons: s.cons[i] } : null),
      })),
    },
  ];
}

/** 一行里哪些格子是最好的（至少两个不同数值时才标） */
export function bestIndexes(cells: (Cell | null | undefined)[], better?: "hi" | "lo"): Set<number> {
  const out = new Set<number>();
  if (!better) return out;
  const vals = cells.map((c) => c?.v).filter((v): v is number => v != null);
  if (vals.length < 2 || new Set(vals).size < 2) return out;
  const best = better === "hi" ? Math.max(...vals) : Math.min(...vals);
  cells.forEach((c, i) => c?.v === best && out.add(i));
  return out;
}
