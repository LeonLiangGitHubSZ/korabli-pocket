import type { Ship } from "../data/types";
import { tierLabel } from "../lib/format";

/** 测试中的船标“测试”；名字里已经写了“（测试）”的不重复标 */
export function TestBadge({ ship }: { ship: Ship }) {
  return ship.test && !ship.zh.includes("测试") ? <span className="badge test">测试</span> : null;
}

export function ShipName({ ship, ru = false }: { ship: Ship; ru?: boolean }) {
  return (
    <>
      <span className="tier">{tierLabel(ship.tier)}</span> {ship.zh}
      <TestBadge ship={ship} />
      {ru && ship.ru && ship.ru !== ship.zh ? <span className="muted"> {ship.ru}</span> : null}
    </>
  );
}
