// 选船面板：中文 / 俄文 / 英文代号 / 类别（如“测试”）搜索 + 等级、舰种、国家筛选
import { useMemo, useState } from "react";
import { Sheet } from "../components/Sheet";
import { EMPTY_FILTER, passFilter, ShipFilters, TYPE_ICON, type ShipFilter } from "../components/ShipFilters";
import { TestBadge } from "../components/ShipName";
import type { Ship } from "../data/types";
import { ROMAN } from "../lib/format";

const LIMIT = 150;

interface Props {
  ships: Ship[];
  picked: number[];
  max: number;
  onToggle: (id: number) => void;
  onClose: () => void;
}

export function matches(s: Ship, q: string): boolean {
  if (!q) return true;
  const t = q.toLowerCase();
  return s.zh.toLowerCase().includes(t) || (s.ru ?? "").toLowerCase().includes(t) || s.key.toLowerCase().includes(t) || s.groupZh.includes(t);
}

export function Picker({ ships, picked, max, onToggle, onClose }: Props) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<ShipFilter>(EMPTY_FILTER);
  const list = useMemo(() => ships.filter((s) => passFilter(filter, s) && matches(s, q.trim())), [ships, q, filter]);
  const full = picked.length >= max;
  return (
    <Sheet
      title={<input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜船名：中文 / 俄文 / 英文，或“测试”" autoFocus />}
      closeText="完成"
      onClose={onClose}
      head={
        <>
          <ShipFilters ships={ships} value={filter} onChange={setFilter} />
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
