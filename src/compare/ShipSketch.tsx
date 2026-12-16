// 示意图：艏艉 / 中段的甲板、侧板和主装甲带厚度（mm）
import type { Ship } from "../data/types";

export function ShipSketch({ ship }: { ship: Ship }) {
  const a = ship.armor;
  const v = (k: "deckMid" | "sideMid" | "deckEnds" | "sideEnds") => a[k]?.[0] ?? "—";
  return (
    <svg className="ship-svg" viewBox="0 0 360 120" role="img" aria-label="装甲示意图" fontSize="11" fontFamily="sans-serif">
      <path d="M10 60 Q40 30 90 30 L290 30 Q330 32 350 60 Q330 88 290 90 L90 90 Q40 90 10 60Z" fill="#1c2a38" stroke="#3a5470" />
      <rect x="95" y="38" width="190" height="44" rx="6" fill="#203a55" stroke="#3ea6ff" strokeDasharray="4 3" />
      <text x="190" y="57" fill="#e6edf5" textAnchor="middle">中段 甲板 {v("deckMid")}</text>
      <text x="190" y="73" fill="#8ea3b8" textAnchor="middle">侧板 {v("sideMid")} · 主装甲带 {a.beltMax ?? "—"}</text>
      <text x="50" y="57" fill="#e6edf5" textAnchor="middle">艏</text>
      <text x="50" y="72" fill="#8ea3b8" textAnchor="middle">{v("deckEnds")}/{v("sideEnds")}</text>
      <text x="318" y="57" fill="#e6edf5" textAnchor="middle">艉</text>
      <text x="318" y="72" fill="#8ea3b8" textAnchor="middle">{v("deckEnds")}/{v("sideEnds")}</text>
      <text x="180" y="112" fill="#8ea3b8" textAnchor="middle">艏艉：甲板 / 侧板（mm，取最薄处）</text>
    </svg>
  );
}
