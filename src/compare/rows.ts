// 对比表的行定义：每行一个取值函数，better 表示数值越大（hi）还是越小（lo）越好
import type { ArmorKey, Consumable, Dispersion, Feature, HitLocation, SecondaryGroup, Shell, Ship } from "../data/types";
import { ellipseArea, ellipseExtrap, formulaText, MAIN_AREA_KMS, ratioParts, SEC_AREA_KMS } from "../lib/dispersion";
import { int, num, signed, tierLabel } from "../lib/format";
import type { Tone } from "../lib/tone";
import { TYPES } from "../components/ShipFilters";

export interface Cell {
  /** 用来比较“谁最好”的数值，也用来排序 */
  v?: number;
  /** 只用来排序的值（优先于 v）：数值（比如副炮几组数值不同时不标最好，但还要能排序），或文字（型号名、国家名，按拼音 / 字母排） */
  sv?: number | string;
  text?: string;
  /** 小字：同部位更厚的板、射程等 */
  sub?: string;
  /** 消耗品格子：同一槽位的可选项 */
  cons?: Consumable[];
  /** 标灰：推算的值（副炮超出射程的散布面积） */
  dim?: boolean;
}

export interface Row {
  /** 行名；“\n”是指定的折行位置（标签列很窄，避免折成“单轮伤 / 害”） */
  label: string;
  get: (s: Ship) => Cell | null | undefined;
  better?: "hi" | "lo";
  /** 文字类的行按固定规律排，这里写明规律：第一次点按这个顺序（正序），再点倒过来 */
  order?: string;
  /** 数值类、但按什么排不直观的行（布局、散布公式等），写明依据；照常先从高到低 */
  sortBy?: string;
}

export interface Section {
  title: string;
  /** 分区配色（见 lib/tone.ts） */
  tone: Tone;
  rows: Row[];
}

/** 去掉折行符的行名（查找、测试用） */
export const plainLabel = (r: Row) => r.label.replace("\n", "");

/** 行的唯一键：不同分区有同名的行（主炮、副炮、鱼雷都有“射程 km”） */
export const rowKey = (sec: Section, r: Row) => `${sec.title}|${plainLabel(r)}`;

/** 排序用的值：sv 优先，其次 v；文字类的行（类型、国家、型号、消耗品等）的 sv 是名次或文字 */
export const sortValue = (c: Cell | null | undefined) => c?.sv ?? c?.v;

/** 文字按拼音 / 字母排，数字部分按大小（“Type 93 mod 2” 排在 “Type 93 mod 10” 前面）；和选船面板的国家顺序一致 */
const collator = new Intl.Collator("zh", { numeric: true });
const compareValues = (a: number | string, b: number | string) =>
  typeof a === "number" && typeof b === "number" ? a - b : collator.compare(String(a), String(b));

/** 舰种顺序和选船面板一样：战列 → 巡洋 → 驱逐 → 航母 → 潜艇 */
const typeRank = (s: Ship) => { const i = TYPES.findIndex(([k]) => k === s.type); return i < 0 ? TYPES.length : i; };
const TYPE_ORDER = TYPES.map(([, l]) => l).join(" → ");

/** 类别顺序：按科研线从头到尾（初始 → 科研 → 超级战舰），再是特殊、加值，测试船最后 */
const GROUPS = ["start", "upgradeable", "superShip", "ultimate", "specialUnsellable", "special", "demoWithoutStats", "demoWithoutStatsPrem"];
const groupRank = (s: Ship) => { const i = GROUPS.indexOf(s.group); return i < 0 ? GROUPS.length : i; };
const GROUP_ORDER = "初始 → 科研 → 超级战舰 → 特殊 → 加值 → 测试";

/** 消耗品按种类排（同一种排在一起），同一种再按次数多到少、冷却短到长 */
const CONS_TYPES = ["crashCrew", "regenCrew", "speedBoosters", "smokeGenerator", "sonar", "rls", "airDefenseDisp", "fighter", "scout", "artilleryBoosters", "torpedoReloader", "fastRudders", "massHeal", "subsEnergyFreeze", "vampireDamage"];
const CONS_ORDER = "按种类：伤害控制 → 维修 → 引擎增压 → 发烟 → 对海搜索 → 监视雷达 → 防空火力 → 战斗机 → 侦察机 → 其它，同一种按次数多到少、冷却短到长";
const pad = (v: number, len: number) => String(Math.max(0, Math.round(v))).padStart(len, "0");
export const consKey = (slot: Consumable[]) =>
  slot.map((c) => {
    const rank = CONS_TYPES.indexOf(c.type);
    const n = c.n === "∞" ? 99 : c.n;
    return `${pad(rank < 0 ? 99 : rank, 2)} ${c.name} ${pad(99 - n, 2)} ${pad(c.cd, 4)}`;
  }).join(" | ");

/** 主炮布局“3×3”“2×3 + 1×2”里的炮塔数 */
export const turretCount = (layout: string) => [...layout.matchAll(/(\d+)×\d+/g)].reduce((a, m) => a + Number(m[1]), 0);

/** 炮塔编号写法：“2、3 号” */
export const turretNos = (nos: number[]) => `${nos.join("、")} 号`;

/** 360° 转炮：能转一整圈的炮塔 / 总炮塔，比如“全部 3/3”“1/4（4 号）”“无” */
export const turn360 = (s: Ship): Cell | null => {
  if (!s.main || !Array.isArray(s.main.r360)) return null;
  const nos = s.main.r360, k = nos.length, t = turretCount(s.main.layout);
  if (!t) return null;
  // 先比能转的比例，一样再比座数
  return {
    v: k / t, sv: (k / t) * 1000 + k,
    text: k === 0 ? "无" : k >= t ? `全部 ${k}/${t}` : `${k}/${t}`,
    sub: k > 0 && k < t ? turretNos(nos) : undefined,
  };
};

/** 详情页的写法：“全部 3 座都能”“4 座中 1 座能”“不能” */
export const turn360Text = (s: Ship): string | null => {
  if (!s.main || !Array.isArray(s.main.r360)) return null;
  const nos = s.main.r360, k = nos.length, t = turretCount(s.main.layout);
  if (!t) return null;
  return k === 0 ? "不能" : k >= t ? (t === 1 ? "能（只有 1 座主炮）" : `全部 ${t} 座都能`) : `${t} 座中 ${k} 座能（${turretNos(nos)}）`;
};

export const FEAT_GROUP: Record<Feature["g"], string> = { main: "主炮", sec: "副炮", torp: "鱼雷", hull: "船体" };

/** 特色：360° 转炮（自己算的）放最前，后面是浩舰的特色 */
export const features = (s: Ship): Feature[] | null => {
  if (!s.feat && !Array.isArray(s.main?.r360)) return null;
  const out: Feature[] = [];
  const t360 = turn360Text(s);
  if (s.main?.r360?.length && t360) out.push({ g: "main", n: "360° 转炮", t: t360 });
  return [...out, ...(s.feat ?? [])];
};

export const FEAT_NOTE = "特色取自浩舰（360° 转炮按游戏参数算，和浩舰一致）。";

export const R360_NOTE = "360° 转炮：炮塔能水平转一整圈，不用从另一侧绕回来；转到被船体挡住的角度时只是不能开火（取自游戏参数）。";

const n = (v: number | undefined, digits = 2): Cell | null => (v == null ? null : { v, text: num(v, digits) });

/** 散布公式按浩舰的写法；表格格子很窄（一屏要放得下 3–4 艘船），水平公式分两行、垂直系数分三行 */
const formulaCell = (d: Dispersion) => formulaText(d).replace("+", "\n+");
const ratioCell = (d: Dispersion) => ratioParts(d).join("\n");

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

/** 副炮按组列数值（一组一行）；各组数值都一样时才参与比较，排序按数值最大的那组 */
function perGroup(s: Ship, f: (g: SecondaryGroup) => number | undefined, digits = 1): Cell | null {
  const vals = s.sec?.groups.map(f);
  const defined = vals?.filter((v): v is number => v != null) ?? [];
  if (!vals || !defined.length) return null;
  const same = new Set(vals).size === 1 && vals[0] != null;
  return { v: same ? vals[0] : undefined, sv: Math.max(...defined), text: vals.map((v) => num(v, digits)).join("\n") };
}

/** 散布公式的排序依据：水平按 ×R 前面的系数，垂直按最大射程处的系数（一样再比中间那个） */
const SLOPE_SORT = "按公式里 ×R 前面的系数，也就是散布随距离变大得多快";
const RATIO_SORT = "按最大射程处的系数（最后一个数）";
const ratioSort = (d: Dispersion) => d.v[2] + d.v[1] / 1000;

/** 副炮散布：各组相同时只写一行；排序按第一组 */
/** 某距离的散布面积格子；小字写水平 × 垂直半径。超出射程：主炮不给（显示“—”），副炮（extrap）按公式外推、标灰 */
function areaCell(d: Dispersion, km: number, maxKm: number, extrap = false): Cell | null {
  const out = km > maxKm + 1e-6;
  if (out && !extrap) return null;
  const [h, v] = ellipseExtrap(d, km, maxKm);
  const a = ellipseArea(h, v);
  return { v: a, text: int(a), sub: `半径 ${Math.round(h)}×${Math.round(v)}${out ? "\n外推" : ""}`, dim: out || undefined };
}

export const AREA_NOTE = "散布面积 = π × 水平半径 × 垂直半径（m²）。副炮超出射程的距离按公式外推（标灰）：要装加射程的升级品、点舰长技能才打得到，这些加成还会改散布，只能参考。";

function secDisp(s: Ship, f: (d: Dispersion) => string, sortOf: (d: Dispersion) => number): Cell | null {
  if (!s.sec) return null;
  if (s.sec.disp) return { sv: sortOf(s.sec.disp), text: f(s.sec.disp) };
  const lines = s.sec.groups.map((g) => {
    if (!g.disp) return null;
    const t = f(g.disp);
    return t.includes("\n") ? `${g.cal}:\n${t}` : `${g.cal}: ${t}`;
  }).filter(Boolean);
  const first = s.sec.groups.find((g) => g.disp)?.disp;
  return lines.length && first ? { sv: sortOf(first), text: lines.join("\n") } : null;
}

/** 齐射角的说明（详情页、对比页脚注共用） */
export const FA_NOTE =
  "前齐射角：目标偏离船头至少这么多度，主炮才能全部朝它开火（两翼炮塔只算朝向这一侧的）；后齐射角按船尾算，都是越小越好。数值取自浩舰。";
export const SEC_FA_NOTE = "副炮前后齐射角：目标偏离船头 / 船尾至少这么多度，这一侧的副炮才能全部朝它开火，越小越好。数值取自浩舰。";
export const TORP_NOTE =
  "鱼雷反应时间 = 被发现距离 ÷ 鱼雷航速，就是敌人看到鱼雷以后还有几秒能躲，越短越难躲；上浮距离：鱼雷发射后要跑这么远才能引爆，目标比这还近就打不响；散布角度分窄、宽两档；前 / 后射界：目标偏离船头 / 船尾至少这么多度，鱼雷管才能转过去发射（取自浩舰）。";
/** 落角对应的距离（km），和管线的 IA_KMS 一致 */
export const IA_KMS = [10, 14, 18, 22];
export const IA_NOTE = "落角：炮弹落到海面时和水平面的夹角，越大炮弹越陡：打甲板更容易打穿，打装甲带更难。数值取自浩舰，只有这四个距离，超出射程的不列。";

/** 鱼雷散布角度：窄、宽一样时只写一个 */
export const angText = (a: [number, number]) => (a[0] === a[1] ? num(a[0], 1) : `${num(a[0], 1)} / ${num(a[1], 1)}`);

/** 主炮某弹种的单轮伤害：全部炮管齐射一轮 */
export const mainSalvo = (s: Ship, type: string) => {
  const sh = shell(s, type);
  return sh && s.main ? sh.dmg * s.main.barrels : undefined;
};

/** 主炮某弹种的每分钟伤害 = 单轮 × 60 ÷ 装填（不算点火、进水） */
export const mainDpm = (s: Ship, type: string) => {
  const v = mainSalvo(s, type);
  return v != null && s.main?.reload ? (v * 60) / s.main.reload : undefined;
};

/** 一组副炮的每分钟伤害 */
export const groupDpm = (g: SecondaryGroup) => (g.shell && g.reload ? (g.shell.dmg * g.barrels * 60) / g.reload : undefined);

/** 副炮每分钟伤害：所有副炮合计（实际一侧通常只有一部分能开火） */
export const secDpm = (s: Ship) => {
  const v = (s.sec?.groups ?? []).map(groupDpm).filter((x): x is number => x != null);
  return v.length ? v.reduce((a, b) => a + b, 0) : undefined;
};

/** 主炮每个弹种：单发伤害、单轮伤害、每分钟伤害，再接这个弹种特有的行 */
const shellRows = (type: string, extra: Row[]): Row[] => [
  { label: `${type} 伤害`, get: (s) => n(shell(s, type)?.dmg, 0), better: "hi" },
  { label: `${type} 单轮\n伤害`, get: (s) => n(mainSalvo(s, type), 0), better: "hi" },
  { label: `${type} 每分钟\n伤害`, get: (s) => n(mainDpm(s, type), 0), better: "hi" },
  ...extra,
];

/** 炮弹的初速、弹重（详情页每种炮弹都写了，对比表也能比） */
const shellBasics = (type: string): Row[] => [
  { label: `${type} 初速 m/s`, get: (s) => n(shell(s, type)?.v, 0), better: "hi" },
  { label: `${type} 弹重 kg`, get: (s) => n(shell(s, type)?.mass, 1) },
];

/** 跳弹角“45–60”：落角（相对装甲法线）超过前一个可能跳弹，超过后一个一定跳弹；越大越不容易跳，按开始跳弹的角度比 */
const ricRow = (type: string): Row => ({
  label: `${type} 跳弹角 °`,
  get: (s) => { const r = shell(s, type)?.ric; return r ? { v: r[0], text: `${num(r[0], 1)}–${num(r[1], 1)}` } : null; },
  better: "hi",
});

export function buildSections(maxSlots: number): Section[] {
  return [
    {
      title: "基本",
      tone: "base",
      rows: [
        { label: "等级", get: (s) => ({ v: s.tier, text: tierLabel(s.tier) }) },
        { label: "类型", get: (s) => ({ sv: typeRank(s), text: s.typeZh }), order: TYPE_ORDER },
        { label: "国家", get: (s) => ({ sv: s.nationZh, text: s.nationZh }), order: "按国家名的拼音（和选船面板的国家顺序一样）" },
        { label: "类别", get: (s) => ({ sv: groupRank(s), text: s.groupZh }), order: GROUP_ORDER },
        {
          label: "特色",
          get: (s) => { const f = features(s); return f ? { sv: f.length, text: f.length ? f.map((x) => x.n).join("\n") : "无" } : null; },
          sortBy: "按特色的项数",
        },
      ],
    },
    {
      title: "船体",
      tone: "hull",
      rows: [
        { label: "血量", get: (s) => n(s.hull.hp, 0), better: "hi" },
        { label: "上层建筑\n血量", get: (s) => hlCell(s, "ss") },
        { label: "舯部血量", get: (s) => hlCell(s, "cas") },
        { label: "艏部血量", get: (s) => hlCell(s, "bow") },
        { label: "艉部血量", get: (s) => hlCell(s, "st") },
        { label: "航速 节", get: (s) => n(s.hull.speed, 1), better: "hi" },
        {
          label: "弹射起步",
          get: (s) => (s.hull.boost ? { sv: s.hull.boost.k, text: `推力 ×${num(s.hull.boost.k)}`, sub: `${num(s.hull.boost.until, 1)} 节以下` } : { sv: 0, text: "无" }),
          sortBy: "按推力倍数，没有的算 0",
        },
        { label: "转舵 s", get: (s) => n(s.hull.rudder), better: "lo" },
        { label: "转弯半径 m", get: (s) => n(s.hull.turn, 0), better: "lo" },
        { label: "水面隐蔽 km", get: (s) => n(s.hull.det), better: "lo" },
        { label: "空中隐蔽 km", get: (s) => n(s.hull.detAir), better: "lo" },
        { label: "烟中开火\n被发现 km", get: (s) => n(s.hull.detSmoke), better: "lo" },
        { label: "鱼雷防护 %", get: (s) => n(s.hull.ptz, 0), better: "hi" },
      ],
    },
    {
      title: "装甲 mm",
      tone: "armor",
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
          label: "核心区\n高度 m",
          get: (s) => { const c = s.armor.cit; return c ? { v: c.top, text: signed(c.top) } : null; },
          better: "lo",
        },
        { label: "核心区长 m", get: (s) => n(s.armor.cit?.len, 0) },
        { label: "船长 m", get: (s) => (s.hull.size ? { v: s.hull.size[0], text: num(s.hull.size[0], 1), sub: `宽 ${num(s.hull.size[1], 1)}` } : null) },
        {
          label: "艏艉被碾压\n口径",
          get: (s) => { const d = s.armor.deckEnds?.[0]; return d ? { v: overmatchCaliber(d), text: `≥${overmatchCaliber(d)}` } : null; },
          better: "hi",
        },
      ],
    },
    {
      title: "主炮",
      tone: "main",
      rows: [
        { label: "口径 mm", get: (s) => n(s.main?.cal, 0), better: "hi" },
        {
          label: "布局",
          get: (s) => (s.main ? { sv: turretCount(s.main.layout) * 1000 + s.main.barrels, text: s.main.layout } : null),
          sortBy: "按炮塔数，一样多再比总门数",
        },
        { label: "主炮数量", get: (s) => (s.main ? { v: s.main.barrels, text: `${s.main.barrels} 门` } : null) },
        { label: "装填 s", get: (s) => n(s.main?.reload), better: "lo" },
        { label: "射程 km", get: (s) => n(s.main?.range), better: "hi" },
        { label: "180° 转向 s", get: (s) => n(s.main?.rot180, 1), better: "lo" },
        { label: "360° 转炮", get: turn360, better: "hi", sortBy: "按能 360° 转的炮塔占比，一样再比座数" },
        // 齐射角越小越好：船头 / 船尾对着目标、只偏开一点就能全部主炮开火
        { label: "前齐射角 °", get: (s) => n(s.main?.fa?.[0], 0), better: "lo" },
        { label: "后齐射角 °", get: (s) => n(s.main?.fa?.[1], 0), better: "lo" },
        {
          label: "Sigma",
          get: (s) => (s.main ? { v: s.main.sigma, text: num(s.main.sigma), sub: s.main.sigmaHalf ? `半数落在 ${num(s.main.sigmaHalf * 100, 0)}% 内` : undefined } : null),
          better: "hi",
        },
        { label: "最大射程\n散布 m", get: (s) => n(s.main?.disp, 0), better: "lo" },
        {
          label: "水平散布 m",
          get: (s) => { const d = s.main?.dispF; return d ? { sv: d.hk, text: formulaCell(d) } : null; },
          sortBy: SLOPE_SORT,
        },
        {
          label: "垂直系数",
          get: (s) => { const d = s.main?.dispF; return d ? { sv: ratioSort(d), text: ratioCell(d) } : null; },
          sortBy: RATIO_SORT,
        },
        ...MAIN_AREA_KMS.map((km): Row => ({
          label: `${km} km 散布\n面积 m²`,
          get: (s) => (s.main?.dispF ? areaCell(s.main.dispF, km, s.main.range) : null),
          better: "lo",
        })),
        ...shellRows("HE", [
          { label: "HE 穿深 mm", get: (s) => n(shell(s, "HE")?.pen, 0), better: "hi" },
          { label: "HE 点火 %", get: (s) => n(shell(s, "HE")?.fire, 1), better: "hi" },
          ...shellBasics("HE"),
        ]),
        ...shellRows("AP", [
          ...shellBasics("AP"),
          { label: "AP 引信 s", get: (s) => n(shell(s, "AP")?.fuse, 3) },
          { label: "AP 引信\n触发 mm", get: (s) => n(shell(s, "AP")?.fuseTh, 0) },
          { label: "AP 转正角 °", get: (s) => n(shell(s, "AP")?.norm, 1), better: "hi" },
          ricRow("AP"),
        ]),
        ...shellRows("SAP", [
          { label: "SAP 穿深 mm", get: (s) => n(shell(s, "SAP")?.pen, 0), better: "hi" },
          ...shellBasics("SAP"),
          ricRow("SAP"),
        ]),
      ],
    },
    {
      title: "副炮",
      tone: "sec",
      rows: [
        { label: "射程 km", get: (s) => n(s.sec?.range), better: "hi" },
        {
          label: "组成",
          get: (s) => (s.sec ? { v: s.sec.groups.reduce((a, g) => a + g.barrels, 0), text: s.sec.groups.map((g) => `${g.cal}×${g.barrels}`).join("\n") } : null),
        },
        { label: "前齐射角 °", get: (s) => n(s.sec?.fa?.[0], 0), better: "lo" },
        { label: "后齐射角 °", get: (s) => n(s.sec?.fa?.[1], 0), better: "lo" },
        { label: "装填 s", get: (s) => perGroup(s, (g) => g.reload, 2), better: "lo" },
        { label: "伤害", get: (s) => perGroup(s, (g) => g.shell?.dmg, 0), better: "hi" },
        { label: "每分钟伤害", get: (s) => n(secDpm(s), 0), better: "hi" },
        { label: "穿深 mm", get: (s) => perGroup(s, (g) => g.shell?.pen, 0), better: "hi" },
        { label: "点火 %", get: (s) => perGroup(s, (g) => g.shell?.fire, 1), better: "hi" },
        { label: "初速 m/s", get: (s) => perGroup(s, (g) => g.shell?.v, 0), better: "hi" },
        { label: "Sigma", get: (s) => n(s.sec?.sigma), better: "hi" },
        { label: "水平散布 m", get: (s) => secDisp(s, formulaCell, (d) => d.hk), sortBy: `${SLOPE_SORT}；几组不同时按第一组` },
        { label: "垂直系数", get: (s) => secDisp(s, ratioCell, ratioSort), sortBy: `${RATIO_SORT}；几组不同时按第一组` },
        ...SEC_AREA_KMS.map((km): Row => ({
          label: `${km} km 散布\n面积 m²`,
          get: (s) => {
            const sec = s.sec, g = sec && !sec.disp ? sec.groups.find((x) => x.disp) : undefined;
            const d = sec?.disp ?? g?.disp;
            if (!sec || !d) return null;
            const c = areaCell(d, km, sec.range, true);
            return c && g ? { ...c, sub: `${c.sub}（${g.cal} mm）` } : c;
          },
          better: "lo",
        })),
      ],
    },
    {
      title: "鱼雷",
      tone: "torp",
      rows: [
        {
          label: "型号",
          get: (s) => (s.torp ? { sv: s.torp.name ?? "", text: s.torp.name ?? "—", sub: s.torp.alt?.length ? `另有 ${s.torp.alt.length} 种可换` : undefined } : null),
          order: "按型号名称（字母顺序，数字按大小）",
        },
        {
          label: "发射管",
          get: (s) => {
            const t = s.torp;
            if (!t) return null;
            // 几种发射管混装：“2×4 + 4×1”在“+”前折行
            return t.mix ? { v: t.total, text: t.mix.replaceAll(" + ", "\n+ ") } : { v: t.launchers * t.tubes, text: `${t.launchers}×${t.tubes}` };
          },
        },
        { label: "装填 s", get: (s) => n(s.torp?.reload, 1), better: "lo" },
        { label: "伤害", get: (s) => n(s.torp?.dmg, 0), better: "hi" },
        { label: "航速 节", get: (s) => n(s.torp?.speed, 1), better: "hi" },
        { label: "射程 km", get: (s) => n(s.torp?.range), better: "hi" },
        { label: "被发现 km", get: (s) => n(s.torp?.det), better: "lo" },
        { label: "反应时间 s", get: (s) => n(s.torp?.rt, 1), better: "lo" },
        { label: "上浮距离 m", get: (s) => n(s.torp?.arm, 0), better: "lo" },
        {
          label: "散布角度 °",
          get: (s) => (s.torp?.ang ? { sv: s.torp.ang[0] + s.torp.ang[1] / 1000, text: angText(s.torp.ang) } : null),
          sortBy: "按窄角度（第一个数），一样再比宽角度",
        },
        { label: "前射界 °", get: (s) => n(s.torp?.fa?.[0], 0), better: "lo" },
        { label: "后射界 °", get: (s) => n(s.torp?.fa?.[1], 0), better: "lo" },
        {
          label: "可换鱼雷",
          get: (s) => (s.torp?.alt?.length ? { sv: s.torp.alt.length, text: s.torp.alt.map((t) => `${t.name ?? "?"}\n${num(t.range)} km / ${num(t.speed, 1)} 节\n伤害 ${t.dmg}`).join("\n") } : null),
          sortBy: "按可换型号的数量",
        },
      ],
    },
    {
      title: "防空（秒伤 @ 射程）",
      tone: "aa",
      rows: (["far", "medium", "near"] as const).map((k): Row => ({
        label: { far: "远程", medium: "中程", near: "近程" }[k],
        better: "hi",
        get: (s: Ship) => { const a = s.aa?.[k]; return a ? { v: a.dps, text: String(a.dps), sub: `@${num(a.range, 1)} km` } : null; },
      })).concat([
        { label: "黑云\n（个 × 伤害）", better: "hi", get: (s: Ship) => { const f = s.aa?.flak; return f ? { v: f.n * f.dmg, text: `${f.n}×${f.dmg}` } : null; } },
      ]),
    },
    {
      title: "消耗品",
      tone: "cons",
      rows: Array.from({ length: maxSlots }, (_, i): Row => ({
        label: `${i + 1} 号槽`,
        get: (s: Ship) => (s.cons[i] ? { sv: consKey(s.cons[i]), cons: s.cons[i] } : null),
        order: CONS_ORDER,
      })).concat([
        {
          label: "作战指令\n（F）",
          get: (s: Ship) => (s.rage ? { sv: s.rage.name, text: s.rage.name, sub: s.rage.auto ? "自动启用" : "按 F 启用" } : null),
          order: "按作战指令名称的拼音",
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

export type SortDir = "desc" | "asc";

/** 排序方向的短说明（表头左上角、属性名下面）：数值行“高到低 / 低到高”，文字行“正序 / 倒序” */
export const dirText = (row: Row, dir: SortDir) =>
  row.order ? (dir === "desc" ? "↓ 正序" : "↑ 倒序") : dir === "desc" ? "↓ 高到低" : "↑ 低到高";

/** 排序提示里“怎么排的”那一段 */
export function sortHow(row: Row, dir: SortDir): string {
  if (row.order) return dir === "desc" ? `排序（${row.order}）` : `倒序排序（${row.order}，倒过来）`;
  return `${dir === "desc" ? "从高到低" : "从低到高"}排序${row.sortBy ? `（${row.sortBy}）` : ""}`;
}

/** 按键找行（排序状态存的是键） */
export function findRow(sections: Section[], key: string): { sec: Section; row: Row } | undefined {
  for (const sec of sections) for (const row of sec.rows) if (rowKey(sec, row) === key) return { sec, row };
  return undefined;
}

/**
 * 按某一行给船排序。数值行：desc 从高到低、asc 从低到高；文字行（有 order）：desc 按规律正着排、asc 倒过来。
 * 都是第一次点 desc。没有这一项的船排最后，相同的保持原来的先后。
 */
export function sortShips(ships: Ship[], row: Row, dir: SortDir): Ship[] {
  const sign = (dir === "desc") !== !!row.order ? -1 : 1;
  return ships
    .map((s, i) => ({ s, i, v: sortValue(row.get(s)) }))
    .sort((a, b) => {
      if (a.v == null || b.v == null) return (a.v == null ? 1 : 0) - (b.v == null ? 1 : 0) || a.i - b.i;
      return sign * compareValues(a.v, b.v) || a.i - b.i;
    })
    .map((x) => x.s);
}
