// 舰船筛选：等级、舰种、国家各占一行，都能多选，什么都不选 = 全部（选船面板和战绩页共用）
import { useMemo } from "react";
import type { Ship } from "../data/types";
import { ROMAN } from "../lib/format";

export const TYPES: [string, string][] = [
  ["Battleship", "战列"], ["Cruiser", "巡洋"], ["Destroyer", "驱逐"], ["AirCarrier", "航母"], ["Submarine", "潜艇"],
];
// 舰种图标：扁平的俯视船形，船头朝右，自己画的（主人要求参考游戏里扁平化的舰种标识，不用游戏素材）。
// 缩到 15 px 也要分得清，所以按轮廓区分：驱逐 = 窄箭头；巡洋 = 尾部带缺口的船形；战列 = 平尾宽船形；航母 = 平直甲板 + 一道甲板线；潜艇 = 胶囊形
const TYPE_PATH: Record<string, string> = {
  Destroyer: "M2 2.4L13 5L2 7.6L4.6 5Z",
  Cruiser: "M1.4 1.9H7L13 5L7 8.1H1.4L3.8 5Z",
  Battleship: "M1 1.1H7.6L13 5L7.6 8.9H1Z",
  AirCarrier: "M1 2H10.4L13 3.6V6.4L10.4 8H1ZM2.6 4.4V5.6H10V4.4Z",
  Submarine: "M1.4 5C1.4 3.3 3.6 2.6 7 2.6S13 3.6 13 5S10.6 7.4 7 7.4S1.4 6.7 1.4 5Z",
};
export function TypeIcon({ type }: { type: string }) {
  const d = TYPE_PATH[type];
  return d ? <svg className="ticon" viewBox="0 0 14 10" aria-hidden="true"><path d={d} fillRule="evenodd" /></svg> : null;
}

export interface ShipFilter {
  tiers: Set<number>;
  types: Set<string>;
  nations: Set<string>;
}

export const EMPTY_FILTER: ShipFilter = { tiers: new Set(), types: new Set(), nations: new Set() };

const isEmpty = (f: ShipFilter) => !f.tiers.size && !f.types.size && !f.nations.size;

/** 船是否符合筛选；有筛选条件时，没收录的船（undefined）不显示 */
export function passFilter(f: ShipFilter, s: Ship | undefined): boolean {
  if (isEmpty(f)) return true;
  return !!s && (!f.tiers.size || f.tiers.has(s.tier)) && (!f.types.size || f.types.has(s.type)) && (!f.nations.size || f.nations.has(s.nation));
}

function toggle<T>(set: Set<T>, v: T): Set<T> {
  const next = new Set(set);
  if (next.has(v)) next.delete(v);
  else next.add(v);
  return next;
}

/** ships 决定国家那一行列出哪些国家 */
export function ShipFilters({ ships, value, onChange }: { ships: Ship[]; value: ShipFilter; onChange: (f: ShipFilter) => void }) {
  const nations = useMemo(() => {
    const m = new Map<string, string>();
    ships.forEach((s) => m.set(s.nation, s.nationZh));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "zh"));
  }, [ships]);
  return (
    <>
      <div className="filters">
        {Array.from({ length: 11 }, (_, i) => i + 1).map((t) => (
          <button key={t} className={value.tiers.has(t) ? "on" : ""} onClick={() => onChange({ ...value, tiers: toggle(value.tiers, t) })}>{ROMAN[t]}</button>
        ))}
      </div>
      <div className="filters">
        {TYPES.map(([k, l]) => (
          <button key={k} className={value.types.has(k) ? "on" : ""} onClick={() => onChange({ ...value, types: toggle(value.types, k) })}><TypeIcon type={k} />{l}</button>
        ))}
      </div>
      <div className="filters scroll">
        {nations.map(([k, l]) => (
          <button key={k} className={value.nations.has(k) ? "on" : ""} onClick={() => onChange({ ...value, nations: toggle(value.nations, k) })}>{l}</button>
        ))}
      </div>
    </>
  );
}
