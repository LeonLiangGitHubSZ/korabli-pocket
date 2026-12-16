// 单船详情：分区装甲、船体、武器、消耗品
import type { ReactNode } from "react";
import { Sheet } from "../components/Sheet";
import { ShipName } from "../components/ShipName";
import type { ArmorKey, Shell, Ship } from "../data/types";
import { num } from "../lib/format";
import { ConsSlot } from "./Consumables";
import { heDpm, overmatchCaliber } from "./rows";
import { ShipSketch } from "./ShipSketch";

export const ARMOR_LABELS: [ArmorKey, string][] = [
  ["deckEnds", "艏艉甲板"], ["deckMid", "中段甲板"], ["sideEnds", "艏艉侧板"], ["sideMid", "中段侧板"],
  ["belt", "主装甲带（核心区）"], ["armDeck", "装甲甲板"], ["citSide", "核心区侧壁"], ["slope", "倾斜装甲"],
  ["bulkhead", "横向隔壁"], ["bulge", "防雷带"], ["ss", "上层建筑"], ["bridge", "舰桥 / 司令塔"],
  ["barbette", "炮座"], ["bottom", "舰底"],
];

function Grid({ items }: { items: [string, ReactNode][] }) {
  const shown = items.filter(([, v]) => v != null && v !== "");
  if (!shown.length) return null;
  return (
    <div className="kv">
      {shown.map(([k, v]) => (
        <div className="kv-row" key={k}><span className="l">{k}</span><span>{v}</span></div>
      ))}
    </div>
  );
}

function shellLines(x: Shell): string[] {
  const out = [`伤害 ${x.dmg}`, `初速 ${x.v} m/s`, `弹重 ${num(x.mass, 1)} kg`];
  if (x.pen) out.push(`穿深 ${x.pen} mm`);
  if (x.fire) out.push(`点火 ${num(x.fire, 1)}%`);
  if (x.type === "AP") {
    out.push(`Krupp ${x.krupp}`);
    if (x.fuse != null) out.push(`引信 ${x.fuse}s / ${x.fuseTh} mm`);
    if (x.norm != null) out.push(`转正 ${x.norm}°`);
  }
  if (x.ric) out.push(`跳弹 ${x.ric[0]}°–${x.ric[1]}°`);
  out.push(`空阻 ${x.drag}`);
  return out;
}

export function ShipDetail({ ship: s, onClose }: { ship: Ship; onClose: () => void }) {
  const a = s.armor;
  const t = a.turret;
  const d = a.deckEnds?.[0];
  return (
    <Sheet title={<ShipName ship={s} ru />} onClose={onClose}>
      <p className="muted sub-title">{s.typeZh} · {s.nationZh} · {s.groupZh} · 满级配件</p>
      <ShipSketch ship={s} />

      <section className="card">
        <h2>装甲（mm）</h2>
        <Grid items={ARMOR_LABELS.map(([k, l]) => [l, a[k]?.length ? a[k]!.join(" / ") : null])} />
        <Grid items={[
          ["主装甲带最厚处", a.beltMax],
          ["主炮塔", t && Object.keys(t).length ? `正面 ${t.front ?? "—"} · 侧面 ${t.side ?? "—"} · 顶部 ${t.top ?? "—"} · 背面 ${t.rear ?? "—"}` : null],
          ["艏艉被碾压口径", d ? `≥ ${overmatchCaliber(d)} mm` : null],
        ]} />
        <p className="muted">同一部位有几块不同厚度的板时全部列出（从薄到厚）。艏艉被碾压口径：主炮口径大于艏艉甲板厚度的 14.3 倍时，炮弹能直接压穿，不会跳弹。</p>
        {a.midFromCit && <p className="muted">这艘船没有单独的中段区域，中段甲板 / 侧板取核心区的数值。</p>}
      </section>

      <section className="card">
        <h2>船体</h2>
        <Grid items={[
          ["血量", s.hull.hp],
          ["航速", `${num(s.hull.speed, 1)} 节`],
          ["转舵时间", `${num(s.hull.rudder)} s`],
          ["转弯半径", `${s.hull.turn} m`],
          ["水面 / 空中隐蔽", `${num(s.hull.det)} / ${num(s.hull.detAir)} km`],
          ["鱼雷防护", `${s.hull.ptz}%`],
          ["长 × 宽", s.hull.size ? `${num(s.hull.size[0], 1)} × ${num(s.hull.size[1], 1)} m` : null],
          ["维修可修复", s.hull.regen ? `非核心区 ${num(s.hull.regen[0] * 100, 1)}% · 核心区 ${num(s.hull.regen[1] * 100, 1)}%` : null],
        ]} />
      </section>

      {s.main && (
        <section className="card">
          <h2>主炮</h2>
          <Grid items={[
            ["配置", `${s.main.cal} mm · ${s.main.layout}`],
            ["装填", `${num(s.main.reload)} s`],
            ["射程", `${num(s.main.range)} km`],
            ["180° 转向", s.main.rot180 != null ? `${num(s.main.rot180, 1)} s` : null],
            ["Sigma", num(s.main.sigma)],
            ["最大射程散布", s.main.disp != null ? `${s.main.disp} m` : null],
            ["HE 每分钟伤害", heDpm(s) ? Math.round(heDpm(s)!) : null],
          ]} />
          {s.main.shells.map((x, i) => (
            <div className="shell" key={i}><b>{x.type}</b> <span className="muted">{shellLines(x).join(" · ")}</span></div>
          ))}
        </section>
      )}

      {s.sec && (
        <section className="card">
          <h2>副炮（射程 {num(s.sec.range)} km）</h2>
          {s.sec.groups.map((g, i) => (
            <div className="shell" key={i}>
              <b>{g.cal} mm × {g.barrels}</b> <span className="muted">{g.mounts} 座 · 装填 {num(g.reload)} s{g.shell ? ` · ${g.shell.type} 伤害 ${g.shell.dmg}${g.shell.pen ? ` · 穿深 ${g.shell.pen}` : ""}${g.shell.fire ? ` · 点火 ${num(g.shell.fire, 1)}%` : ""}` : ""}</span>
            </div>
          ))}
        </section>
      )}

      {s.torp && (
        <section className="card">
          <h2>鱼雷{s.torp.alt?.length ? `（可换 ${s.torp.alt.length + 1} 种）` : ""}</h2>
          {[s.torp, ...(s.torp.alt ?? [])].map((t, i) => (
            <Grid key={i} items={[
              ["型号", i === 0 && s.torp?.alt?.length ? <>{t.name} <span className="muted">（满级默认）</span></> : t.name],
              ["发射管", `${t.launchers} 座 × ${t.tubes} 管`],
              ["装填", `${num(t.reload, 1)} s`],
              ["伤害", t.dmg],
              ["航速", `${num(t.speed, 1)} 节`],
              ["射程", `${num(t.range)} km`],
              ["被发现距离", `${num(t.det)} km`],
            ]} />
          ))}
        </section>
      )}

      {s.aa && (
        <section className="card">
          <h2>防空</h2>
          <Grid items={[
            ...(["far", "medium", "near"] as const).map((k): [string, ReactNode] => {
              const x = s.aa?.[k];
              return [{ far: "远程", medium: "中程", near: "近程" }[k], x ? `秒伤 ${x.dps} · 射程 ${num(x.range, 1)} km · 命中 ${x.hit}%` : null];
            }),
            ["黑云", s.aa.flak ? `${s.aa.flak.n} 个 × ${s.aa.flak.dmg} · 射程 ${num(s.aa.flak.range, 1)} km` : null],
          ]} />
        </section>
      )}

      <section className="card">
        <h2>消耗品</h2>
        {s.cons.map((slot, i) => (
          <div className="slot" key={i}><span className="l">{i + 1} 号槽</span><div><ConsSlot items={slot} /></div></div>
        ))}
      </section>
      <p className="muted center">数值为满级配件、未计舰长技能和升级品。</p>
    </Sheet>
  );
}
