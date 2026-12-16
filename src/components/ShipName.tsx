import type { Ship } from "../data/types";
import { tierLabel } from "../lib/format";

export function ShipName({ ship, ru = false }: { ship: Ship; ru?: boolean }) {
  return (
    <>
      <span className="tier">{tierLabel(ship.tier)}</span> {ship.zh}
      {ru && ship.ru && ship.ru !== ship.zh ? <span className="muted"> {ship.ru}</span> : null}
    </>
  );
}
