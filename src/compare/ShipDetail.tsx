// 单船详情：船体（分区血量、弹射起步）、装甲（核心区位置、逐块厚度）、武器（散布公式、弹道）、作战指令、消耗品
import type { ReactNode } from "react";
import { Sheet } from "../components/Sheet";
import { ShipArt } from "../components/ShipArt";
import { ShipName } from "../components/ShipName";
import { loadPlates, useAsync } from "../data/load";
import type { ArmorKey, Dispersion, HitLocation, MainBattery, Plate, Rage, Shell, Ship } from "../data/types";
import { apPen, distanceColumns, hasBallistics } from "../lib/ballistics";
import { ellipseArea, ellipseExtrap, formulaText, MAIN_AREA_KMS, ratioText, sampleDistances, SEC_AREA_KMS } from "../lib/dispersion";
import { int, num, signed } from "../lib/format";
import { TONE_TAG, type Tone } from "../lib/tone";
import { ConsSlot } from "./Consumables";
import { angText, FA_NOTE, FEAT_GROUP, FEAT_NOTE, features, R360_NOTE, turn360Text, groupDpm, hlText, IA_KMS, IA_NOTE, overmatchCaliber, SEC_FA_NOTE, secDpm, TORP_NOTE } from "./rows";

export const ARMOR_LABELS: [ArmorKey, string][] = [
  ["deckEnds", "艏艉甲板"], ["deckMid", "中段甲板"], ["sideEnds", "艏艉侧板"], ["sideMid", "中段侧板"],
  ["belt", "核心区装甲带"], ["armDeck", "装甲甲板"], ["citSide", "核心区侧壁"], ["slope", "倾斜装甲"],
  ["bulkhead", "横向隔壁"], ["bulge", "防雷带"], ["ss", "上层建筑"], ["bridge", "舰桥 / 司令塔"],
  ["barbette", "炮座"], ["bottom", "舰底"],
];
const CAT_LABEL = new Map<string, string>([...ARMOR_LABELS, ["other", "其他（炮座顶、舵等）"]]);

const HL_LABELS: [HitLocation, string][] = [
  ["bow", "艏部"], ["cas", "舯部"], ["st", "艉部"], ["ss", "上层建筑"], ["ssc", "舯部上层建筑"], ["cit", "核心区"], ["ocit", "外层核心区"],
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

/** 炮弹参数一行；withDmg = false 时不写伤害（主炮伤害在伤害表里，副炮单独写） */
function shellLines(x: Shell, withDmg = true): string[] {
  const out = [...(withDmg ? [`伤害 ${x.dmg}`] : []), `初速 ${x.v} m/s`, `弹重 ${num(x.mass, 1)} kg`];
  if (x.pen) out.push(`穿深 ${x.pen} mm`);
  if (x.type === "AP" && x.krupp > 0 && hasBallistics(x)) out.push(`出膛穿深 ${Math.round(apPen(x, x.v))} mm`);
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

/** 主炮每个弹种的单发 / 单轮 / 每分钟伤害 */
function DamageTable({ m }: { m: MainBattery }) {
  const list = m.shells.filter((x) => x.dmg > 0);
  if (!list.length) return null;
  return (
    <>
      <table className="mini">
        <thead><tr><th>弹种</th><th>单发<br />伤害</th><th>单轮<br />伤害</th><th>每分钟<br />伤害</th></tr></thead>
        <tbody>
          {list.map((x, i) => (
            <tr key={i}>
              <td>{x.type}</td><td>{x.dmg}</td><td>{x.dmg * m.barrels}</td>
              <td>{m.reload ? Math.round((x.dmg * m.barrels * 60) / m.reload) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">单轮 = {m.barrels} 门炮齐射一轮；每分钟 = 单轮 × 60 ÷ 装填 {num(m.reload)} s，不含点火、进水。</p>
    </>
  );
}

/** 卡片标题：分区配色 + 英文小字 */
function Title({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <h2>{children}<i className="tag">{TONE_TAG[tone]}</i></h2>;
}

/** 装甲类别：这一类所有板的厚度，从薄到厚 */
const armorText = (v: number[]) => v.join(" / ");

/** 散布公式 + 几个距离的散布表；主炮（传了 shells）再按距离列出落弹时间和穿甲弹穿深 */
function DispersionBlock({ d, maxKm, steps, sigma, sigmaHalf, shells, extrap }: {
  d: Dispersion; maxKm: number; steps: number[]; sigma?: number; sigmaHalf?: number; shells?: Shell[];
  /** 副炮：超出射程的距离也列出来，按公式外推、标灰 */
  extrap?: boolean;
}) {
  const kms = [...sampleDistances(maxKm, steps), ...(extrap ? steps.filter((k) => k > maxKm + 1e-6) : [])];
  const cols = shells ? distanceColumns(shells, kms) : [];
  const pct = num(d.delim * 100, 0);
  return (
    <>
      <Grid items={[
        ["水平散布", `${formulaText(d)} m（R 为距离 km）`],
        ["垂直系数", `${ratioText(d)}（0 km → 最大射程的 ${pct}% 处 → 最大射程；垂直散布 = 水平 × 系数）`],
        ["Sigma", sigma != null ? `${num(sigma)}${sigmaHalf ? `：一半炮弹落在散布圈 ${num(sigmaHalf * 100, 0)}% 半径以内` : ""}` : null],
      ]} />
      <table className={cols.length > 1 ? "mini wide" : "mini"}>
        <thead>
          <tr>
            <th>距离<br />km</th><th>面积<br />m²</th><th>水平<br />m</th><th>垂直<br />m</th>
            {cols.map((c) => <th key={c.head}>{c.head}<br />{c.unit}</th>)}
          </tr>
        </thead>
        <tbody>
          {kms.map((km, i) => {
            const [h, v] = ellipseExtrap(d, km, maxKm);
            const out = km > maxKm + 1e-6;
            return (
              <tr key={km} className={out ? "dim" : undefined}>
                <td>{num(km, 1)}{out ? "*" : ""}</td><td>{int(ellipseArea(h, v))}</td><td>{Math.round(h)}</td><td>{Math.round(v)}</td>
                {cols.map((c) => {
                  const x = c.vals[i];
                  return <td key={c.head}>{x == null ? "—" : c.unit === "s" ? x.toFixed(1) : Math.round(x)}</td>;
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      {extrap && kms.some((k) => k > maxKm + 1e-6) ? <p className="muted">带 * 的距离超出射程（{num(maxKm, 1)} km），按公式外推：要装加射程的升级品、点舰长技能才打得到，这些加成还会改散布，只能参考。</p> : null}
      {d.taper ? <p className="muted">{num(d.taper, 1)} km 以内游戏还会再收窄水平散布，实际比公式小。</p> : null}
      {cols.length ? (
        <p className="muted">
          落弹时间是游戏里显示的炮弹飞行时间。AP 穿深是打竖直装甲（装甲带）的穿深，已减去转正角；HE、SAP 的穿深不随距离变化，见下面的炮弹参数。按公开的弹道模型计算，仅供参考。
        </p>
      ) : null}
    </>
  );
}

/** 主炮落角（浩舰的值，只有 IA_KMS 这几个距离）：每个弹种一行，超出射程的距离不列 */
function ImpactAngles({ shells, maxKm }: { shells: Shell[]; maxKm: number }) {
  const list = shells.filter((x) => x.ia?.some((a) => a != null));
  const cols = IA_KMS.map((km, j) => ({ km, j })).filter(({ km }) => km <= maxKm + 0.05);
  if (!list.length || !cols.length) return null;
  return (
    <>
      <h3>落角（°）</h3>
      <table className="mini">
        <thead><tr><th>弹种</th>{cols.map(({ km }) => <th key={km}>{km}<br />km</th>)}</tr></thead>
        <tbody>
          {list.map((x, i) => (
            <tr key={i}>
              <td>{x.type}</td>
              {cols.map(({ km, j }) => {
                const a = x.ia?.[j];
                return <td key={km}>{a == null ? "—" : num(a, 1)}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">{IA_NOTE}</p>
    </>
  );
}

/** 逐块装甲：plates.json 第一次打开详情时下载 */
function Plates({ id }: { id: number }) {
  const { value, error } = useAsync(loadPlates, []);
  if (error) return <p className="muted">逐块装甲加载失败：{error}</p>;
  if (!value) return <p className="muted">正在加载逐块装甲…</p>;
  const list = value.get(id);
  if (!list?.length) return null;
  const groups = new Map<string, Plate[]>();
  for (const p of list) groups.set(p[0], [...(groups.get(p[0]) ?? []), p]);
  return (
    <details className="plates">
      <summary>逐块装甲（{list.length} 种板，点开查看）</summary>
      <p className="muted">同一种板在船上分几块、厚度不同时全部列出（从薄到厚）。“未标区域”是游戏数据里没写具体区域的板。</p>
      {[...groups].map(([cat, ps]) => (
        <div key={cat}>
          <div className="plate-cat">{CAT_LABEL.get(cat) ?? cat}</div>
          <div className="kv">
            {ps.map(([, label, mm], i) => (
              <div className="kv-row" key={i}><span className="l">{label}</span><span>{mm.join(" / ")}</span></div>
            ))}
          </div>
        </div>
      ))}
    </details>
  );
}

function RageCard({ r }: { r: Rage }) {
  return (
    <section className="card toned t-rage">
      <Title tone="rage">作战指令（F）</Title>
      <Grid items={[
        ["名称", r.name],
        ["启用方式", r.auto ? "进度满了自动启用" : "进度满了按 F 启用"],
        ["持续时间", r.dur ? `${num(r.dur, 1)} s` : null],
        ["每场最多", r.max ? `${r.max} 次` : null],
      ]} />
      {r.desc && <p className="pre text">{r.desc}</p>}
      {r.fx?.length ? (
        <>
          <h3>效果{r.levels ? `（每启用一次升一级，数值依次为 1–${r.levels} 级）` : ""}</h3>
          <ul className="list">{r.fx.map((f, i) => <li key={i}>{f}</li>)}</ul>
        </>
      ) : null}
      {r.progress?.length ? (
        <>
          <h3>准备进度</h3>
          <ul className="list">{r.progress.map((f, i) => <li key={i}>{f}</li>)}</ul>
        </>
      ) : null}
    </section>
  );
}

function FeatureCard({ s }: { s: Ship }) {
  const f = features(s);
  if (!f?.length) return null;
  return (
    <section className="card toned t-base">
      <Title tone="base">特色</Title>
      <div className="kv">
        {f.map((x, i) => (
          <div className="kv-row" key={i}>
            <span className="l">{FEAT_GROUP[x.g]}</span>
            <span><b>{x.n}</b>{x.t && <span className="sm feat-t">{x.t}</span>}</span>
          </div>
        ))}
      </div>
      <p className="muted">{FEAT_NOTE}</p>
    </section>
  );
}

export function ShipDetail({ ship: s, onClose }: { ship: Ship; onClose: () => void }) {
  const a = s.armor;
  const t = a.turret;
  const d = a.deckEnds?.[0];
  const h = s.hull;
  return (
    <Sheet title={<ShipName ship={s} ru />} onClose={onClose}>
      <ShipArt ship={s} name={s.zh} />
      <div className="meta-tags">
        {[s.typeZh, s.nationZh, s.groupZh, "满级配件"].map((x) => <span key={x}>{x}</span>)}
      </div>
      {s.test && <p className="muted test-note">这艘船还在测试中，数值会随测试调整，正式上线时可能不一样。</p>}
      <FeatureCard s={s} />

      <section className="card toned t-hull">
        <Title tone="hull">船体</Title>
        <Grid items={[
          ["血量", h.hp],
          ["航速", `${num(h.speed, 1)} 节`],
          ["弹射起步", h.boost ? `有：${num(h.boost.until, 1)} 节以下推力 ×${num(h.boost.k)}，起步加速快` : "无"],
          ["转舵时间", `${num(h.rudder)} s`],
          ["转弯半径", `${h.turn} m`],
          ["水面 / 空中隐蔽", `${num(h.det)} / ${num(h.detAir)} km`],
          ["烟中开火被发现", h.detSmoke ? `${num(h.detSmoke)} km` : null],
          ["鱼雷防护", `${h.ptz}%`],
          ["维修可修复", h.regen ? `非核心区 ${num(h.regen[0] * 100, 1)}% · 核心区 ${num(h.regen[1] * 100, 1)}%` : null],
          ["长 × 宽", h.size ? `${num(h.size[0], 1)} × ${num(h.size[1], 1)} m` : null],
          ["吃水", h.draft ? `${num(h.draft, 1)} m` : null],
          ["排水量", h.tonnage ? `${int(h.tonnage)} t` : null],
        ]} />
        {h.hl && (
          <>
            <h3>各部位血量上限</h3>
            <Grid items={HL_LABELS.map(([k, l]) => [l, h.hl?.[k] != null ? hlText(h.hl[k]!) : null])} />
            <p className="muted">某个部位累计受到这么多伤害后（“打满”），再命中这里伤害会降低；“不封顶”表示打不满。</p>
          </>
        )}
      </section>

      <section className="card toned t-armor">
        <Title tone="armor">装甲（mm）</Title>
        <Grid items={ARMOR_LABELS.map(([k, l]) => [l, a[k]?.length ? armorText(a[k]!) : null])} />
        <Grid items={[
          ["主装甲带最厚处", a.beltMax],
          ["主炮塔", t && Object.keys(t).length ? `正面 ${t.front ?? "—"} · 侧面 ${t.side ?? "—"} · 顶部 ${t.top ?? "—"} · 背面 ${t.rear ?? "—"}` : null],
          ["艏艉被碾压口径", d ? `≥ ${overmatchCaliber(d)} mm` : null],
        ]} />
        {a.cit && (
          <Grid items={[
            ["核心区高度", `${signed(a.cit.top)} m`],
            ["核心区底部", `${signed(a.cit.bottom)} m`],
            ["核心区长度", `${a.cit.len} m${h.size ? `（船长 ${num(h.size[0], 1)} m）` : ""}`],
          ]} />
        )}
        <p className="muted">
          同一部位有几种厚度的板时全部列出（从薄到厚）。游戏数据里没有每块板的面积，看不出哪块是主体，每块板的名称见下面的逐块装甲。
          {a.cit ? "核心区高度（顶部）、底部都相对水线：正数在水线上，负数在水线下；按游戏的伤害判定盒估算，误差约 ±3%。" : ""}
          艏艉被碾压口径：主炮口径大于艏艉甲板最薄处的 14.3 倍时，炮弹能直接压穿，不会跳弹。
        </p>
        {a.midFromCit && <p className="muted">这艘船没有单独的中段区域，中段甲板 / 侧板取核心区的数值。</p>}
        <Plates id={s.id} />
      </section>

      {s.main && (
        <section className="card toned t-main">
          <Title tone="main">主炮</Title>
          <Grid items={[
            ["配置", `${s.main.cal} mm · ${s.main.layout}（共 ${s.main.barrels} 门）`],
            ["装填", `${num(s.main.reload)} s`],
            ["射程", `${num(s.main.range)} km`],
            ["180° 转向", s.main.rot180 != null ? `${num(s.main.rot180, 1)} s` : null],
            ["360° 转炮", turn360Text(s)],
            ["前后齐射角", s.main.fa ? `前 ${s.main.fa[0]}° · 后 ${s.main.fa[1]}°` : null],
            ["最大射程散布", s.main.disp != null ? `${s.main.disp} m` : null],
          ]} />
          {s.main.fa && <p className="muted">{FA_NOTE}</p>}
          {!!s.main.r360 && <p className="muted">{R360_NOTE}</p>}
          {s.main.dispF ? (
            <>
              <h3>散布</h3>
              <DispersionBlock d={s.main.dispF} maxKm={s.main.range} steps={MAIN_AREA_KMS} sigma={s.main.sigma} sigmaHalf={s.main.sigmaHalf} shells={s.main.shells} />
            </>
          ) : <Grid items={[["Sigma", num(s.main.sigma)]]} />}
          <ImpactAngles shells={s.main.shells} maxKm={s.main.range} />
          <h3>炮弹</h3>
          <DamageTable m={s.main} />
          {s.main.shells.map((x, i) => (
            <div className="shell" key={i}><b>{x.type}</b> <span className="muted">{shellLines(x, false).join(" · ")}</span></div>
          ))}
        </section>
      )}

      {s.sec && (
        <section className="card toned t-sec">
          <Title tone="sec">副炮（射程 {num(s.sec.range)} km）</Title>
          <Grid items={[
            ["每分钟伤害", secDpm(s) ? `${Math.round(secDpm(s)!)}（所有副炮合计，实际一侧通常只有一部分能开火）` : null],
            ["前后齐射角", s.sec.fa ? `前 ${s.sec.fa[0]}° · 后 ${s.sec.fa[1]}°` : null],
          ]} />
          {s.sec.fa && <p className="muted">{SEC_FA_NOTE}</p>}
          {s.sec.groups.map((g, i) => (
            <div className="shell" key={i}>
              <b>{g.cal} mm × {g.barrels}</b>{" "}
              <span className="muted">
                {[
                  `${g.mounts} 座`, `装填 ${num(g.reload)} s`,
                  ...(g.shell ? [`${g.shell.type} 伤害 ${g.shell.dmg}`, `每分钟伤害 ${Math.round(groupDpm(g) ?? 0)}`, ...shellLines(g.shell, false)] : []),
                ].join(" · ")}
              </span>
            </div>
          ))}
          {s.sec.disp ? (
            <>
              <h3>散布（各组相同）</h3>
              <DispersionBlock d={s.sec.disp} maxKm={s.sec.range} steps={SEC_AREA_KMS} extrap sigma={s.sec.sigma} sigmaHalf={s.sec.sigmaHalf} />
            </>
          ) : s.sec.groups.map((g, i) => g.disp && (
            <div key={i}>
              <h3>{g.cal} mm 散布</h3>
              <DispersionBlock d={g.disp} maxKm={s.sec!.range} steps={SEC_AREA_KMS} extrap sigma={i === 0 ? s.sec!.sigma : undefined} sigmaHalf={i === 0 ? s.sec!.sigmaHalf : undefined} />
            </div>
          ))}
          <p className="muted">副炮散布是游戏的基础值；对优先目标、高级别船的修正和舰长技能没算进去。</p>
        </section>
      )}

      {s.torp && (
        <section className="card toned t-torp">
          <Title tone="torp">鱼雷{s.torp.alt?.length ? `（可换 ${s.torp.alt.length + 1} 种）` : ""}</Title>
          {[s.torp, ...(s.torp.alt ?? [])].map((x, i) => (
            <Grid key={i} items={[
              ["型号", i === 0 && s.torp?.alt?.length ? <>{x.name} <span className="muted">（满级默认）</span></> : x.name],
              ["发射管", x.mix ? `${x.mix}（共 ${x.total} 管）` : `${x.launchers} 座 × ${x.tubes} 管`],
              ["装填", `${num(x.reload, 1)} s`],
              ["伤害", x.dmg],
              ["航速", `${num(x.speed, 1)} 节`],
              ["射程", `${num(x.range)} km`],
              ["被发现距离", `${num(x.det)} km`],
              ["反应时间", x.rt != null ? `${num(x.rt, 1)} s` : null],
              ["上浮距离", x.arm != null ? `${x.arm} m` : null],
              ["散布角度", x.ang ? (x.ang[0] === x.ang[1] ? `${angText(x.ang)}°` : `窄 ${num(x.ang[0], 1)}° · 宽 ${num(x.ang[1], 1)}°`) : null],
              ["前后最小射界", x.fa ? `前 ${x.fa[0]}° · 后 ${x.fa[1]}°` : null],
            ]} />
          ))}
          <p className="muted">{TORP_NOTE}</p>
        </section>
      )}

      {s.aa && (
        <section className="card toned t-aa">
          <Title tone="aa">防空</Title>
          <Grid items={[
            ...(["far", "medium", "near"] as const).map((k): [string, ReactNode] => {
              const x = s.aa?.[k];
              return [{ far: "远程", medium: "中程", near: "近程" }[k], x ? `秒伤 ${x.dps} · 射程 ${num(x.range, 1)} km · 命中 ${x.hit}%` : null];
            }),
            ["黑云", s.aa.flak ? `${s.aa.flak.n} 个 × ${s.aa.flak.dmg} · 射程 ${num(s.aa.flak.range, 1)} km` : null],
          ]} />
        </section>
      )}

      {s.rage && <RageCard r={s.rage} />}

      <section className="card toned t-cons">
        <Title tone="cons">消耗品</Title>
        {s.cons.map((slot, i) => (
          <div className="slot" key={i}><span className="l">{i + 1} 号槽</span><div><ConsSlot items={slot} /></div></div>
        ))}
      </section>
      <p className="muted center">数值为满级配件、未计舰长技能和升级品。</p>
    </Sheet>
  );
}
