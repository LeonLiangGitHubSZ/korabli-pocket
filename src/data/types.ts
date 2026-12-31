// ships.json 的结构（由 pipeline/ships.py 生成）

export type ShipType = "Battleship" | "Cruiser" | "Destroyer" | "AirCarrier" | "Submarine";

export interface Shell {
  type: "HE" | "AP" | "SAP" | string;
  dmg: number;
  v: number;
  mass: number;
  krupp: number;
  drag: number;
  cal: number;
  pen?: number;
  fire?: number;
  fuse?: number;
  fuseTh?: number;
  ric?: [number, number];
  norm?: number;
  /** 落角（度），依次对应 IA_KMS（10 / 14 / 18 / 22 km）；取自浩舰，超出射程或没有数据为 null */
  ia?: (number | null)[];
}

/** 散布公式参数（游戏算法）：水平半径 = h0 + hk × 距离(km)；垂直 = 水平 × 系数 */
export interface Dispersion {
  h0: number;
  hk: number;
  /** 垂直 / 水平系数：0 km、delim × 最大射程、最大射程时的值，中间线性变化 */
  v: [number, number, number];
  delim: number;
  /** 这个距离（km）以内游戏还会再收窄水平散布 */
  taper?: number;
}

export interface MainBattery {
  cal: number;
  layout: string;
  barrels: number;
  reload: number;
  range: number;
  rot180?: number;
  /** 能水平转一整圈（360°）的炮塔编号（从船头往船尾数）；空数组 = 一座都不能。总座数看 layout */
  r360?: number[];
  sigma: number;
  /** 一半炮弹落在散布圈多大比例的半径以内 */
  sigmaHalf?: number;
  /** 最大射程处的水平散布（m） */
  disp?: number;
  dispF?: Dispersion;
  /** 前后齐射角（度）：目标偏离船头 / 船尾至少这么多度，主炮才能全部朝它开火。取自浩舰（游戏参数里没有炮塔朝向） */
  fa?: [number, number];
  shells: Shell[];
}

export interface SecondaryGroup {
  cal: number;
  mounts: number;
  barrels: number;
  reload: number;
  shell?: Shell;
  /** 各组散布参数不同时才有，否则用 Secondary.disp */
  disp?: Dispersion;
}

export interface Secondary {
  range: number;
  sigma?: number;
  sigmaHalf?: number;
  disp?: Dispersion;
  groups: SecondaryGroup[];
  /** 前后齐射角（度）：目标偏离船头 / 船尾至少这么多度，这一侧的副炮才能全部开火。取自浩舰 */
  fa?: [number, number];
}

export interface Torpedo {
  name?: string;
  launchers: number;
  /** 每座的管数（几种发射管混装时是第一座的，要看 mix） */
  tubes: number;
  /** 几种发射管混装时的组成，比如“2×4 + 4×1” */
  mix?: string;
  /** 混装时的总管数 */
  total?: number;
  reload: number;
  dmg: number;
  speed: number;
  range: number;
  det: number;
  /** 反应时间（s）= 被发现距离 ÷ 鱼雷航速 */
  rt?: number;
  /** 上浮距离（m）：发射后要跑这么远才能引爆 */
  arm?: number;
  /** 散布角度（度）：[窄, 宽] */
  ang?: [number, number];
  /** 前后最小射界（度）：发射管的属性，只有默认鱼雷有。取自浩舰 */
  fa?: [number, number];
  /** 升级树里其他可换装的鱼雷 */
  alt?: Torpedo[];
}

export interface Aura {
  dps: number;
  range: number;
  hit: number;
}

export interface AA {
  near?: Aura;
  medium?: Aura;
  far?: Aura;
  flak?: { n: number; dmg: number; range: number };
}

export interface Consumable {
  name: string;
  type: string;
  n: number | "∞";
  cd: number;
  dur: number;
  fx?: string[];
}

export type ArmorKey =
  | "deckEnds" | "deckMid" | "sideEnds" | "sideMid" | "belt" | "armDeck" | "citSide"
  | "slope" | "bulkhead" | "bulge" | "ss" | "bridge" | "barbette" | "bottom";

export type Armor = Partial<Record<ArmorKey, number[]>> & {
  beltMax?: number;
  midFromCit?: boolean;
  turret?: { front?: number; side?: number; top?: number; rear?: number; barbette?: number };
  /** 核心区位置（m）：top 高出水线多少（负数在水线下），bottom 底部（负数），len 长度。由伤害判定盒估算，约 ±3% */
  cit?: { top: number; bottom: number; len: number };
};

/** 逐块装甲：[类别, 中文名, 各位置厚度 mm]，来自 plates.json（详情页才下载） */
export type Plate = [cat: ArmorKey | "other", label: string, mm: number[]];

export interface PlateData {
  version: string;
  ships: Record<string, Plate[]>;
}

export type HitLocation = "bow" | "st" | "cas" | "ss" | "ssc" | "cit" | "ocit";

export interface Hull {
  hp: number;
  speed: number;
  rudder: number;
  turn: number;
  det: number;
  detAir: number;
  ptz: number;
  size?: [number, number];
  regen?: [number, number];
  /** 各部位血量上限（打满后再命中这里伤害降低） */
  hl?: Partial<Record<HitLocation, number>>;
  /** 弹射起步：航速低于 until 节时推力 × k */
  boost?: { k: number; until: number };
  /** 在烟里开火的被发现距离（km） */
  detSmoke?: number;
  draft?: number;
  tonnage?: number;
}

/** 作战指令（F 键技能） */
export interface Rage {
  name: string;
  desc: string;
  /** true = 进度满了自动启用，false = 按 F */
  auto: boolean;
  dur?: number;
  /** 每场最多启用次数 */
  max?: number;
  /** 效果分几级（每启用一次升一级），fx 里对应写成 “×a / ×b / …” */
  levels?: number;
  fx?: string[];
  progress?: string[];
}

/** 特色（取自浩舰“特色”）：g 分区、n 短名（对比表用）、t 说明 */
export interface Feature {
  g: "main" | "sec" | "torp" | "hull";
  n: string;
  t?: string;
}

export interface Ship {
  id: number;
  idx: string;
  key: string;
  zh: string;
  ru?: string;
  /** 官网船图的校验码（vehicle/large/<idx>_<img>.png），见 components/ShipArt.tsx */
  img?: string;
  /** 官方商店插画的文件名（armory/images/ 下，2560×1440 jpg），只有在商店上架过的船才有 */
  art?: string[];
  /** 官网新闻插画的文件名（cdn-static.korabli.su/media/image/ 下），人工核对过的，来自 pipeline/news_art.json */
  news?: string[];
  tier: number;
  type: ShipType;
  typeZh: string;
  nation: string;
  nationZh: string;
  group: string;
  groupZh: string;
  /** 正在测试的船（数值会随测试调整） */
  test?: boolean;
  hull: Hull;
  armor: Armor;
  main?: MainBattery;
  sec?: Secondary;
  torp?: Torpedo;
  aa?: AA;
  cons: Consumable[][];
  rage?: Rage;
  /** 浩舰的特色；空数组 = 浩舰有这艘船但没有特色，没有这个键 = 没取到 */
  feat?: Feature[];
}

export interface ShipData {
  version: string;
  count: number;
  ships: Ship[];
}

export interface Meta {
  gameVersion?: string;
  count?: number;
  shipsUpdated?: string;
  prUpdated?: string;
  prChecked?: string;
}

/** PR 期望值：[场均伤害, 场均击沉, 胜率 %] */
export type PrExpected = [number, number, number];
