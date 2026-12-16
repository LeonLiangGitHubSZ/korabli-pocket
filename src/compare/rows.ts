// 对比表的行定义：每行一个取值函数，better 表示数值越大（hi）还是越小（lo）越好
import type { ArmorKey, Consumable, Dispersion, HitLocation, SecondaryGroup, Shell, Ship } from "../data/types";
import { ellipse } from "../lib/dispersion";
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

/** 表格格子很窄（4 艘船要放得下一屏）：短公式自己分两行 */
const formulaCell = (d: Dispersion) => `${num(d.h0, 1)} +\n${num(d.hk, 2)}×km`;
const ratioCell = (d: Dispersion) => `${num(d.v[0], 3)}→${num(d.v[1], 3)}\n→${num(d.v[2], 3)}`;

/** 能直接碾压（overmatch）这块板的最小口径：口径 > 厚度 × 14.3 */
export const overmatchCaliber = (mm: number) => Math.floor(mm * 14.3) + 1;

/** 装甲：同一部位有几种厚度时显示“最薄–最厚”（游戏数据看不出哪块是主体），比较时按最薄处 */
function armorCell(s: Ship, k: ArmorKey): Cell | null {
  const vals = s.armor[k];
  if (!vals?.length) return null;
  const lo = vals[0], hi = vals[vals.length - 1];
  return { v: lo, text: lo === hi ? String(lo) : `${lo}–${hi}`, sub: vals.length > 2 ? `共 ${vals.length} 种` : undefined };
}

const shell = (s: Ship, type: string): Shell | undefined => s.main?.shells.find((x) => x.type === type);

/** 部位血量：165500 这类巨大数值表示打不满 */
export const hlText = (v: number) => (v >= 100000 ? "不封顶" : String(v));

function hlCell(s: Ship, k: HitLocation): Cell | null {
  const v = s.hull.hl?.[k];
  return v == null ? null : { v, text: hlText(v) };
}

/** 核心区顶部相对水线：水线上 4.1 / 水线下 1.6 / 齐平 */
export const citTopText = (top: number, unit = "") =>
  Math.abs(top) < 0.05 ? "齐平水线" : top > 0 ? `水线上 ${num(top, 1)}${unit}` : `水线下 ${num(-top, 1)}${unit}`;

/** 副炮按组列数值（一组一行）；各组数值都一样时才参与比较 */
function perGroup(s: Ship, f: (g: SecondaryGroup) => number | undefined, digits = 1): Cell | null {
  const vals = s.sec?.groups.map(f);
  if (!vals?.some((v) => v != null)) return null;
  const same = new Set(vals).size === 1 && vals[0] != null;
  return { v: same ? vals[0] : undefined, text: vals.map((v) => num(v, digits)).join("\n") };
}

/** 副炮散布：各组相同时只写一行 */
function secDisp(s: Ship, f: (d: Dispersion) => string): Cell | null {
  if (!s.sec) return null;
  if (s.sec.disp) return { text: f(s.sec.disp) };
  const lines = s.sec.groups.map((g) => (g.disp ? `${g.cal}: ${f(g.disp)}` : null)).filter(Boolean);
  return lines.length ? { text: lines.join("\n") } : null;
}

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
        { label: "上层建筑血量", get: (s) => hlCell(s, "ss") },
        { label: "舯部血量", get: (s) => hlCell(s, "cas") },
        { label: "艏部血量", get: (s) => hlCell(s, "bow") },
        { label: "艉部血量", get: (s) => hlCell(s, "st") },
        { label: "航速 节", get: (s) => n(s.hull.speed, 1), better: "hi" },
        {
          label: "弹射起步",
          get: (s) => (s.hull.boost ? { text: `推力 ×${num(s.hull.boost.k)}`, sub: `${num(s.hull.boost.until, 1)} 节以下` } : { text: "无" }),
        },
        { label: "转舵 s", get: (s) => n(s.hull.rudder), better: "lo" },
        { label: "转弯半径 m", get: (s) => n(s.hull.turn, 0), better: "lo" },
        { label: "水面隐蔽 km", get: (s) => n(s.hull.det), better: "lo" },
        { label: "空中隐蔽 km", get: (s) => n(s.hull.detAir), better: "lo" },
        { label: "烟中开火被发现 km", get: (s) => n(s.hull.detSmoke), better: "lo" },
        { label: "鱼雷防护 %", get: (s) => n(s.hull.ptz, 0), better: "hi" },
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
        { label: "装甲甲板", get: (s) => { const v = s.armor.armDeck; return v?.length ? { v: Math.max(...v), text: String(Math.max(...v)), sub: "最厚处" } : null; }, better: "hi" },
        { label: "上层建筑", get: (s) => armorCell(s, "ss"), better: "hi" },
        { label: "炮塔正面", get: (s) => n(s.armor.turret?.front, 0), better: "hi" },
        { label: "炮座", get: (s) => n(s.armor.turret?.barbette ?? s.armor.barbette?.at(-1), 0), better: "hi" },
        {
          label: "核心区顶 m",
          get: (s) => { const c = s.armor.cit; return c ? { v: c.top, text: citTopText(c.top) } : null; },
          better: "lo",
        },
        { label: "核心区长 m", get: (s) => n(s.armor.cit?.len, 0) },
        { label: "船长 m", get: (s) => (s.hull.size ? { v: s.hull.size[0], text: num(s.hull.size[0], 1), sub: `宽 ${num(s.hull.size[1], 1)}` } : null) },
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
        {
          label: "Sigma",
          get: (s) => (s.main ? { v: s.main.sigma, text: num(s.main.sigma), sub: s.main.sigmaHalf ? `半数落在 ${num(s.main.sigmaHalf * 100, 0)}% 内` : undefined } : null),
          better: "hi",
        },
        { label: "最大射程散布 m", get: (s) => n(s.main?.disp, 0), better: "lo" },
        {
          label: "水平散布 m",
          get: (s) => { const d = s.main?.dispF; return d ? { text: formulaCell(d) } : null; },
        },
        {
          label: "垂直系数",
          get: (s) => { const d = s.main?.dispF; return d ? { text: ratioCell(d), sub: `转折在 ${num(d.delim * 100, 0)}% 射程` } : null; },
        },
        {
          label: "10 km 水平散布 m",
          get: (s) => {
            const m = s.main, d = m?.dispF;
            if (!m || !d || m.range < 10) return null;
            const [h, v] = ellipse(d, 10, m.range);
            return { v: h, text: String(Math.round(h)), sub: `垂直 ${Math.round(v)}` };
          },
          better: "lo",
        },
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
        { label: "装填 s", get: (s) => perGroup(s, (g) => g.reload, 2), better: "lo" },
        { label: "伤害", get: (s) => perGroup(s, (g) => g.shell?.dmg, 0), better: "hi" },
        { label: "穿深 mm", get: (s) => perGroup(s, (g) => g.shell?.pen, 0), better: "hi" },
        { label: "点火 %", get: (s) => perGroup(s, (g) => g.shell?.fire, 1), better: "hi" },
        { label: "初速 m/s", get: (s) => perGroup(s, (g) => g.shell?.v, 0), better: "hi" },
        { label: "Sigma", get: (s) => n(s.sec?.sigma), better: "hi" },
        { label: "水平散布 m", get: (s) => secDisp(s, formulaCell) },
        { label: "垂直系数", get: (s) => secDisp(s, ratioCell) },
        {
          label: "5 km 水平散布 m",
          get: (s) => {
            const sec = s.sec, d = sec?.disp ?? sec?.groups[0]?.disp;
            if (!sec || !d || sec.range < 5) return null;
            const [h, v] = ellipse(d, 5, sec.range);
            return { v: h, text: String(Math.round(h)), sub: `垂直 ${Math.round(v)}${sec.disp ? "" : `（${sec.groups[0].cal} mm）`}` };
          },
          better: "lo",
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
      rows: Array.from({ length: maxSlots }, (_, i): Row => ({
        label: `${i + 1} 号槽`,
        get: (s: Ship) => (s.cons[i] ? { cons: s.cons[i] } : null),
      })).concat([
        {
          label: "作战指令（F）",
          get: (s: Ship) => (s.rage ? { text: s.rage.name, sub: s.rage.auto ? "自动启用" : "按 F 启用" } : null),
        },
      ]),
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
