import type { Consumable } from "../data/types";
import { num } from "../lib/format";

/** 一个槽位里的消耗品（可能有几个可选项） */
export function ConsSlot({ items }: { items: Consumable[] }) {
  return (
    <>
      {items.map((c, i) => (
        <div className="cons" key={i}>
          <b>{c.name}</b>
          <span className="sm">{c.n === "∞" ? "∞ 次" : `${c.n} 次`} · 冷却 {num(c.cd, 1)}s · 持续 {num(c.dur, 1)}s</span>
          {c.fx?.map((f, j) => <span className="sm fx" key={j}>{f}</span>)}
        </div>
      ))}
    </>
  );
}
