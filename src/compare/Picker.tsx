// 选船面板：中文 / 俄文 / 英文代号 / 类别（如“测试”）搜索 + 等级、舰种、国家筛选
import { useMemo, useState } from "react";
import { Sheet } from "../components/Sheet";
import { TestBadge } from "../components/ShipName";
import type { Ship } from "../data/types";
import { ROMAN } from "../lib/format";

export const TYPES: [string, string][] = [
  ["Battleship", "战列"], ["Cruiser", "巡洋"], ["Destroyer", "驱逐"], ["AirCarrier", "航母"], ["Submarine", "潜艇"],
];
export const TYPE_ICON: Record<string, string> = { Battleship: "🛡", Cruiser: "⚔", Destroyer: "⚡", AirCarrier: "✈", Submarine: "◒" };
const LIMIT = 150;

interface Props {
  ships: Ship[];
  picked: number[];
  max: number;
  onToggle: (id: number) => void;
  onClose: () => void;
}

function toggle<T>(set: Set<T>, v: T): Set<T> {
  const next = new Set(set);
  if (next.has(v)) next.delete(v);
  else next.add(v);
  return next;
}

export function matches(s: Ship, q: string): boolean {
  if (!q) return true;
  const t = q.toLowerCase();
  return s.zh.toLowerCase().includes(t) || (s.ru ?? "").toLowerCase().includes(t) || s.key.toLowerCase().includes(t) || s.groupZh.includes(t);
}

export function Picker({ ships, picked, max, onToggle, onClose }: Props) {
  const [q, setQ] = useState("");
  const [tiers, setTiers] = useState<Set<number>>(new Set());
  const [types, setTypes] = useState<Set<string>>(new Set());
  const [nations, setNations] = useState<Set<string>>(new Set());
  const nationList = useMemo(() => {
    const m = new Map<string, string>();
    ships.forEach((s) => m.set(s.nation, s.nationZh));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "zh"));
  }, [ships]);
  const list = useMemo(
    () => ships.filter((s) => (!tiers.size || tiers.has(s.tier)) && (!types.size || types.has(s.type)) && (!nations.size || nations.has(s.nation)) && matches(s, q.trim())),
    [ships, q, tiers, types, nations],
  );
  const full = picked.length >= max;
  return (
    <Sheet
      title={<input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜船名：中文 / 俄文 / 英文，或“测试”" autoFocus />}
      closeText="完成"
      onClose={onClose}
      head={
        <>
          <div className="filters">
            {Array.from({ length: 11 }, (_, i) => i + 1).map((t) => (
              <button key={t} className={tiers.has(t) ? "on" : ""} onClick={() => setTiers(toggle(tiers, t))}>{ROMAN[t]}</button>
            ))}
          </div>
          <div className="filters">
            {TYPES.map(([k, l]) => (
              <button key={k} className={types.has(k) ? "on" : ""} onClick={() => setTypes(toggle(types, k))}>{TYPE_ICON[k]} {l}</button>
            ))}
          </div>
          <div className="filters scroll">
            {nationList.map(([k, l]) => (
              <button key={k} className={nations.has(k) ? "on" : ""} onClick={() => setNations(toggle(nations, k))}>{l}</button>
            ))}
          </div>
          <div className="muted pick-hint">{full ? `已选满 ${max} 艘，点已选的船可以取消` : `已选 ${picked.length} / ${max}`} · 共 {list.length} 艘</div>
        </>
      }
    >
      {list.slice(0, LIMIT).map((s) => {
        const sel = picked.includes(s.id);
        return (
          <button key={s.id} className={"row" + (sel ? " sel" : "")} onClick={() => (sel || !full) && onToggle(s.id)} disabled={!sel && full}>
            <span className="t tier">{ROMAN[s.tier]}</span>
            <span className="n">
              <b>{TYPE_ICON[s.type]} {s.zh}<TestBadge ship={s} /></b>
              <span className="muted">{[s.ru, s.nationZh, s.groupZh].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="pick">{sel ? "✓" : "＋"}</span>
          </button>
        );
      })}
      {list.length > LIMIT && <p className="muted center">还有 {list.length - LIMIT} 艘，换个关键词或加筛选条件</p>}
      {!list.length && <p className="muted center">没有符合条件的船</p>}
    </Sheet>
  );
}
