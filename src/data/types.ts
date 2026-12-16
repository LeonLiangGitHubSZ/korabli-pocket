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
}

export interface MainBattery {
  cal: number;
  layout: string;
  barrels: number;
  reload: number;
  range: number;
  rot180?: number;
  sigma: number;
  disp?: number;
  shells: Shell[];
}

export interface SecondaryGroup {
  cal: number;
  mounts: number;
  barrels: number;
  reload: number;
  shell?: Shell;
}

export interface Secondary {
  range: number;
  groups: SecondaryGroup[];
}

export interface Torpedo {
  name?: string;
  launchers: number;
  tubes: number;
  reload: number;
  dmg: number;
  speed: number;
  range: number;
  det: number;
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
};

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
}

export interface Ship {
  id: number;
  idx: string;
  key: string;
  zh: string;
  ru?: string;
  tier: number;
  type: ShipType;
  typeZh: string;
  nation: string;
  nationZh: string;
  group: string;
  groupZh: string;
  hull: Hull;
  armor: Armor;
  main?: MainBattery;
  sec?: Secondary;
  torp?: Torpedo;
  aa?: AA;
  cons: Consumable[][];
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
