// 单船战绩 + yuyuko 单船榜（它收录的俄服账号里按 PR 排的前 50 名）
import { useState, type ReactNode } from "react";
import { Sheet } from "../components/Sheet";
import { ShipName } from "../components/ShipName";
import type { PrExpected, Ship } from "../data/types";
import { ago, avg, int, num, pct } from "../lib/format";
import { fetchYuyukoRank, readCache, writeCache, type RankEntry } from "./api";
import { calcPR, FRAG_LABELS, kd, MAX_LABELS, prLevel, winColor, type FragKind, type MaxKind, type StatRow } from "./calc";

interface Props {
  row: StatRow;
  ship?: Ship;
  accountId: number;
  exp: Map<number, PrExpected>;
  modeLabel: string;
  onClose: () => void;
}

const RANK_TTL = 12 * 3600 * 1000;

export function ShipStatsSheet({ row: r, ship, accountId, exp, modeLabel, onClose }: Props) {
  const p = calcPR([r], exp);
  const e = exp.get(r.id);
  const frags = (Object.keys(FRAG_LABELS) as FragKind[]).filter((k) => r.fragsBy[k] > 0);
  return (
    <Sheet title={ship ? <ShipName ship={ship} ru /> : `未收录的船（${r.id}）`} onClose={onClose}>
      <p className="muted sub-title">{modeLabel} · {r.battles} 场</p>
      <section className="card">
        <div className="kpis">
          <Kpi v={<span style={{ color: winColor((r.wins / r.battles) * 100) }}>{pct(r.wins, r.battles)}</span>} l="胜率" />
          <Kpi v={p ? <span className="pr" style={{ background: prLevel(p.pr).color }}>{p.pr}</span> : "—"} l={p ? `PR · ${prLevel(p.pr).label}` : "PR（无期望值）"} />
          <Kpi v={avg(r.dmg, r.battles)} l="场均伤害" />
          <Kpi v={avg(r.frags, r.battles, 2)} l="场均击沉" />
          <Kpi v={avg(r.xp, r.battles)} l="场均基础经验" />
          <Kpi v={pct(r.surv, r.battles)} l="存活率" />
          <Kpi v={num(kd(r))} l="K/D" />
          <Kpi v={avg(r.agro, r.battles)} l="场均潜在伤害" />
          <Kpi v={avg(r.assist, r.battles)} l="场均团队伤害" />
        </div>
        {e && (
          <p className="muted">PR 期望值：场均伤害 {int(e[0])} · 击沉 {num(e[1])} · 胜率 {num(e[2], 1)}%（wows-numbers，国际服数据）</p>
        )}
      </section>

      <section className="card">
        <h2>命中与其他</h2>
        <div className="kv">
          {r.shotsMain > 0 && <Kv l="主炮命中率" v={`${pct(r.hitsMain, r.shotsMain)}（${int(r.hitsMain)} / ${int(r.shotsMain)}）`} />}
          {r.shotsTorp > 0 && <Kv l="鱼雷命中率" v={`${pct(r.hitsTorp, r.shotsTorp)}（${int(r.hitsTorp)} / ${int(r.shotsTorp)}）`} />}
          {r.shotsSec > 0 && <Kv l="副炮命中率" v={`${pct(r.hitsSec, r.shotsSec)}`} />}
          <Kv l="胜利且存活" v={pct(r.winSurv, r.battles)} />
          <Kv l="场均击落飞机" v={avg(r.planes, r.battles, 2)} />
          <Kv l="场均发现舰船" v={avg(r.spotted, r.battles, 2)} />
          {r.capture + r.defend > 0 && <Kv l="场均占点 / 拆点分" v={`${avg(r.capture, r.battles, 1)} / ${avg(r.defend, r.battles, 1)}`} />}
          <Kv l="总伤害" v={int(r.dmg)} />
          <Kv l="胜 / 负 / 平" v={`${r.wins} / ${r.losses} / ${r.battles - r.wins - r.losses}`} />
        </div>
      </section>

      {frags.length > 0 && (
        <section className="card">
          <h2>击沉方式（共 {r.frags}）</h2>
          <div className="bars">
            {frags.map((k) => (
              <div className="bar-row" key={k}>
                <span className="l">{FRAG_LABELS[k]}</span>
                <span className="bar"><span style={{ width: `${(r.fragsBy[k] / r.frags) * 100}%` }} /></span>
                <span className="v">{r.fragsBy[k]}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="card">
        <h2>最高纪录</h2>
        <div className="kv">
          {(Object.keys(MAX_LABELS) as MaxKind[]).filter((k) => r.max[k] > 0).map((k) => <Kv key={k} l={MAX_LABELS[k]} v={int(r.max[k])} />)}
        </div>
      </section>

      {ship && <Leaderboard shipId={r.id} accountId={accountId} myPr={p?.pr} myBattles={r.battles} />}
    </Sheet>
  );
}

function Leaderboard({ shipId, accountId, myPr, myBattles }: { shipId: number; accountId: number; myPr?: number; myBattles: number }) {
  const key = `yuyuko.${shipId}`;
  const cached = readCache<RankEntry[]>(key);
  const [state, setState] = useState<{ list?: RankEntry[]; at?: number; busy?: boolean; err?: string }>(
    cached && Date.now() - cached.at < RANK_TTL ? { list: cached.value, at: cached.at } : {},
  );
  const load = async () => {
    setState((s) => ({ ...s, busy: true, err: undefined }));
    try {
      const list = await fetchYuyukoRank(shipId);
      writeCache(key, list);
      setState({ list, at: Date.now() });
    } catch (e) {
      setState((s) => ({ ...s, busy: false, err: e instanceof Error ? e.message : String(e) }));
    }
  };
  const list = state.list;
  const me = list?.find((x) => x.accountId === accountId);
  const last = list?.at(-1);
  return (
    <section className="card">
      <h2>yuyuko 单船榜</h2>
      {!list && (
        <>
          <p className="muted">yuyuko 收录的俄服账号里，这艘船按 PR 排的前 50 名（不是全服排名）。数据来自 yuyuko，可能要等几秒。</p>
          <button className="btn" onClick={load} disabled={state.busy}>{state.busy ? "读取中…" : "查看前 50 名"}</button>
        </>
      )}
      {state.err && <p className="muted">读取失败：{state.err}</p>}
      {list && (
        <>
          {!list.length && <p className="muted">这艘船还没有榜单（收录的玩家太少）。</p>}
          {list.length > 0 && (
            <p className="rank-me">
              {me ? <>你排在 <b>第 {me.rank} 名</b>（PR {me.pr}）</>
                : myPr != null && last ? <>你的 PR {myPr}，第 {last.rank} 名是 {last.pr}，{myPr >= last.pr ? "已超过（可能是场次不够或还没被 yuyuko 收录）" : `还差 ${last.pr - myPr}`}</>
                : <>你这艘船没有 PR（无期望值），无法比较</>}
              {!me && <span className="muted">（你在这艘船上 {myBattles} 场；榜上最少 {Math.min(...list.map((x) => x.battles))} 场）</span>}
            </p>
          )}
          <table className="list">
            <thead><tr><th>#</th><th>玩家</th><th>场次</th><th>胜率</th><th>场均伤害</th><th>PR</th></tr></thead>
            <tbody>
              {list.map((x) => (
                <tr key={x.rank} className={x.accountId === accountId ? "me" : ""}>
                  <td className="muted">{x.rank}</td>
                  <td className="ship-cell">{x.name}</td>
                  <td>{x.battles}</td>
                  <td style={{ color: winColor(x.wins) }}>{num(x.wins, 1)}%</td>
                  <td>{int(x.damage)}</td>
                  <td><span className="pr" style={{ background: prLevel(x.pr).color }}>{x.pr}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">
            {state.at ? `取自 yuyuko，${ago(state.at)}。` : ""}榜单里的 PR 由 yuyuko 计算，和本页的 PR 口径可能略有不同。
            <button className="link" onClick={load} disabled={state.busy}>{state.busy ? "刷新中…" : "刷新"}</button>
          </p>
        </>
      )}
    </section>
  );
}

function Kpi({ v, l }: { v: ReactNode; l: string }) {
  return <div className="kpi"><div className="v">{v}</div><div className="l">{l}</div></div>;
}

function Kv({ l, v }: { l: string; v: ReactNode }) {
  return <div className="kv-row"><span className="l">{l}</span><span>{v}</span></div>;
}
