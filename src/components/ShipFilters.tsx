// 舰船筛选：等级、舰种、国家各占一行，都能多选，什么都不选 = 全部（选船面板和战绩页共用）
import { useMemo } from "react";
import type { Ship } from "../data/types";
import { ROMAN } from "../lib/format";

export const TYPES: [string, string][] = [
  ["Battleship", "战列"], ["Cruiser", "巡洋"], ["Destroyer", "驱逐"], ["AirCarrier", "航母"], ["Submarine", "潜艇"],
];
export const TYPE_ICON: Record<string, string> = { Battleship: "🛡", Cruiser: "⚔", Destroyer: "⚡", AirCarrier: "✈", Submarine: "◒" };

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
          <button key={k} className={value.types.has(k) ? "on" : ""} onClick={() => onChange({ ...value, types: toggle(value.types, k) })}>{TYPE_ICON[k]} {l}</button>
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
