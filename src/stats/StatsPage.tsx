// 战绩：账号总览（按模式）、最高纪录、各船战绩（可排序 = 我的船排名）；数据直接来自俄服官网接口
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Scene } from "../components/Scene";
import { ShipName } from "../components/ShipName";
import { loadPrExpected, useAsync, type ShipStore } from "../data/load";
import { EMPTY_FILTER, passFilter, ShipFilters, type ShipFilter } from "../components/ShipFilters";
import { ago, avg, date, int, num, pct } from "../lib/format";
import { load, save } from "../lib/storage";
import { MODES, fetchAccount, fetchShipStats, readCache, searchAccount, writeCache, type AccountInfo, type RawStats } from "./api";
import { calcPR, kd, maxVehicles, MAX_LABELS, prLevel, sumRows, toRow, winColor, type MaxKind, type StatRow } from "./calc";
import { ShipStatsSheet } from "./ShipStatsSheet";

const ENV_ID = Number(import.meta.env.VITE_KP_ACCOUNT_ID) || 0;

export function StatsPage({ store }: { store: ShipStore }) {
  const [id, setId] = useState<number>(() => ENV_ID || load<number>("accountId", 0));
  return (
    <>
      <Scene variant="radar" title="我的战绩" tag="SERVICE RECORD" sub="数据来自俄服官网" />
      {id ? (
        <AccountStats key={id} id={id} store={store} onReset={ENV_ID ? undefined : () => { save("accountId", undefined); setId(0); }} />
      ) : (
        <AccountSetup onPick={(v) => { save("accountId", v); setId(v); }} />
      )}
    </>
  );
}

function AccountSetup({ onPick }: { onPick: (id: number) => void }) {
  const [q, setQ] = useState("");
  const [state, setState] = useState<{ busy?: boolean; err?: string; list?: { id: number; name: string; hidden: boolean }[] }>({});
  const go = async () => {
    if (q.trim().length < 3) return setState({ err: "至少输入 3 个字符" });
    setState({ busy: true });
    try {
      setState({ list: await searchAccount(q.trim()) });
    } catch (e) {
      setState({ err: `查询失败：${e instanceof Error ? e.message : e}` });
    }
  };
  return (
    <section className="card">
      <h2>绑定我的俄服账号</h2>
      <div className="search-row">
        <input className="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} placeholder="输入俄服昵称" autoComplete="off" />
        <button className="btn" onClick={go} disabled={state.busy}>查询</button>
      </div>
      {state.busy && <p className="muted">查询中…</p>}
      {state.err && <p className="muted">{state.err}</p>}
      {state.list?.map((a) => (
        <button key={a.id} className="row" onClick={() => onPick(a.id)}>
          <span className="n"><b>{a.name}</b>{a.hidden && <span className="muted">战绩已隐藏</span>}</span>
          <span className="pick">›</span>
        </button>
      ))}
      {state.list && !state.list.length && <p className="muted">没找到这个昵称</p>}
      <p className="muted">只存在本机。数据来自俄服官网接口（vortex.korabli.su），手机直接请求，不经过其他服务器。</p>
    </section>
  );
}

type SortKey = "battles" | "wr" | "dmg" | "pr" | "xp" | "frags";
const SORTS: [SortKey, string][] = [["battles", "场次"], ["wr", "胜率"], ["dmg", "场均伤害"], ["pr", "PR"], ["xp", "场均经验"], ["frags", "场均击沉"]];

function useCachedFetch<T>(key: string, fetcher: () => Promise<T>) {
  const [data, setData] = useState(() => readCache<T>(key));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const refresh = useCallback(async () => {
    setBusy(true);
    setError(undefined);
    try {
      const v = await fetcher();
      writeCache(key, v);
      setData({ value: v, at: Date.now() });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    setData(readCache<T>(key));
    void refresh();
  }, [key, refresh]);
  return { data, busy, error, refresh };
}

function AccountStats({ id, store, onReset }: { id: number; store: ShipStore; onReset?: () => void }) {
  const acc = useCachedFetch<AccountInfo>(`account.${id}`, () => fetchAccount(id));
  const [mode, setMode] = useState(() => load<string>("statMode", "pvp"));
  const ships = useCachedFetch<Record<string, RawStats>>(`ships.${id}.${mode}`, () => fetchShipStats(id, mode));
  const pr = useAsync(loadPrExpected);
  const exp = pr.value ?? new Map();
  const [sort, setSort] = useState<SortKey>(() => load<SortKey>("statSort", "battles"));
  const [filter, setFilter] = useState<ShipFilter>(EMPTY_FILTER);
  const [minBattles, setMinBattles] = useState(() => load<number>("statMin", 0));
  const [open, setOpen] = useState<StatRow | null>(null);

  const info = acc.data?.value;
  const modes = MODES.filter((m) => (info?.stats[m.key]?.battles_count ?? 0) > 0 || m.key === "pvp");
  const rows = useMemo(() => Object.entries(ships.data?.value ?? {}).map(([sid, s]) => toRow(Number(sid), s)), [ships.data]);
  // 筛选里的国家只列自己玩过的船的国家
  const myShips = useMemo(() => rows.map((r) => store.byId.get(r.id)).filter((s) => s != null), [rows, store]);
  const total = useMemo(() => sumRows(rows), [rows]);
  const totalPr = calcPR(rows, exp);
  const accModeStats = info?.stats[mode];
  const records = accModeStats ? toRow(0, accModeStats).max : total.max;
  const recordShips = accModeStats ? maxVehicles(accModeStats) : {};

  const list = useMemo(() => {
    const key = (r: StatRow): number => {
      switch (sort) {
        case "battles": return r.battles;
        case "wr": return r.wins / r.battles;
        case "dmg": return r.dmg / r.battles;
        case "pr": return calcPR([r], exp)?.pr ?? -1;
        case "xp": return r.xp / r.battles;
        case "frags": return r.frags / r.battles;
      }
    };
    return rows
      .filter((r) => r.battles >= minBattles && passFilter(filter, store.byId.get(r.id)))
      .sort((a, b) => key(b) - key(a) || b.battles - a.battles);
  }, [rows, sort, filter, minBattles, exp, store]);

  const setModeSaved = (m: string) => { setMode(m); save("statMode", m); };
  const busy = acc.busy || ships.busy;
  const error = acc.error || ships.error;

  return (
    <>
      <section className="card">
        <div className="acc-head">
          <div>
            <h2>{info?.name ?? "读取中…"}</h2>
            <p className="muted">
              {info?.lastBattle ? `最后一场 ${ago(info.lastBattle * 1000)}` : ""}
              {info?.createdAt ? ` · 注册于 ${date(info.createdAt)}` : ""}
            </p>
          </div>
          <button className="ghost sm" onClick={() => { void acc.refresh(); void ships.refresh(); }} disabled={busy}>{busy ? "更新中…" : "刷新"}</button>
        </div>
        <p className="muted">
          {ships.data ? `数据更新于 ${ago(ships.data.at)}` : busy ? "正在读取俄服官网数据，可能要 10 秒左右…" : ""}
          {error ? `（读取失败：${error}${ships.data ? "，显示的是上次的数据" : ""}）` : ""}
        </p>
        {info?.hidden && <p className="warnbox">这个账号的战绩设成了隐藏，官网接口拿不到数据。</p>}
        {onReset && <button className="link" onClick={onReset}>换一个账号</button>}
      </section>

      <div className="seg scroll">
        {modes.map((m) => (
          <button key={m.key} className={m.key === mode ? "on" : ""} onClick={() => setModeSaved(m.key)}>{m.label}</button>
        ))}
      </div>

      {rows.length ? (
        <>
          <section className="card">
            <h2>总览 · {MODES.find((m) => m.key === mode)?.label}</h2>
            <div className="kpis">
              <Kpi v={int(total.battles)} l="场次" />
              <Kpi v={<span style={{ color: winColor((total.wins / total.battles) * 100) }}>{pct(total.wins, total.battles)}</span>} l="胜率" />
              <Kpi v={totalPr ? <span className="pr" style={{ background: prLevel(totalPr.pr).color }}>{totalPr.pr}</span> : "—"} l={totalPr ? `PR · ${prLevel(totalPr.pr).label}` : "PR"} />
              <Kpi v={avg(total.dmg, total.battles)} l="场均伤害" />
              <Kpi v={avg(total.frags, total.battles, 2)} l="场均击沉" />
              <Kpi v={avg(total.xp, total.battles)} l="场均基础经验" />
              <Kpi v={pct(total.surv, total.battles)} l="存活率" />
              <Kpi v={num(kd(total))} l="K/D" />
              <Kpi v={pct(total.hitsMain, total.shotsMain)} l="主炮命中率" />
              <Kpi v={avg(total.agro, total.battles)} l="场均潜在伤害" />
              <Kpi v={avg(total.assist, total.battles)} l="场均团队伤害" />
              <Kpi v={avg(total.planes, total.battles, 2)} l="场均击落飞机" />
            </div>
            {totalPr && totalPr.coverage < 0.999 && (
              <p className="muted">PR 只按有期望值的船计算（占场次 {(totalPr.coverage * 100).toFixed(0)}%）；俄服独有的船没有公开期望值。</p>
            )}
          </section>

          <section className="card">
            <h2>最高纪录</h2>
            <div className="kv">
              {(Object.keys(MAX_LABELS) as MaxKind[]).filter((k) => records[k] > 0).map((k) => {
                const s = recordShips[k] ? store.byId.get(recordShips[k]!) : undefined;
                return (
                  <div className="kv-row" key={k}>
                    <span className="l">{MAX_LABELS[k]}</span>
                    <span>{int(records[k])}{s ? <span className="muted"> · {s.zh}</span> : null}</span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="card">
            <h2>各船战绩 · 我的船排名（{list.length} 艘）</h2>
            {/* 和选船面板一样：等级、舰种、国家各一行（可多选），再是场次、排序 */}
            <ShipFilters ships={myShips} value={filter} onChange={setFilter} />
            <div className="filters">
              {[0, 10, 30].map((n) => (
                <button key={n} className={minBattles === n ? "on" : ""} onClick={() => { setMinBattles(n); save("statMin", n); }}>{n ? `≥${n} 场` : "不限场次"}</button>
              ))}
            </div>
            <div className="filters">
              {SORTS.map(([k, l]) => (
                <button key={k} className={sort === k ? "on" : ""} onClick={() => { setSort(k); save("statSort", k); }}>按{l}</button>
              ))}
            </div>
            <table className="list">
              <thead>
                <tr><th>#</th><th>船</th><th>场次</th><th>胜率</th><th>场均伤害</th><th>PR</th></tr>
              </thead>
              <tbody>
                {list.map((r, i) => {
                  const s = store.byId.get(r.id);
                  const p = calcPR([r], exp);
                  const wr = (r.wins / r.battles) * 100;
                  return (
                    <tr key={r.id} onClick={() => setOpen(r)} className="tap">
                      <td className="muted">{i + 1}</td>
                      <td className="ship-cell">{s ? <ShipName ship={s} /> : <span className="muted">已下架 / 未收录</span>}</td>
                      <td>{r.battles}</td>
                      <td style={{ color: winColor(wr) }}>{wr.toFixed(1)}%</td>
                      <td>{avg(r.dmg, r.battles)}</td>
                      <td>{p ? <span className="pr" style={{ background: prLevel(p.pr).color }}>{p.pr}</span> : <span className="muted">—</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="muted">点一艘船看详细数据和 yuyuko 单船榜。“—”= 这艘船没有 PR 期望值。</p>
          </section>
        </>
      ) : (
        <section className="card muted">{busy ? "读取中…" : error ? `读取失败：${error}` : "这个模式下没有战斗记录。"}</section>
      )}

      {open && <ShipStatsSheet row={open} ship={store.byId.get(open.id)} accountId={id} exp={exp} modeLabel={MODES.find((m) => m.key === mode)?.label ?? mode} onClose={() => setOpen(null)} />}
    </>
  );
}

function Kpi({ v, l }: { v: ReactNode; l: string }) {
  return (
    <div className="kpi"><div className="v">{v}</div><div className="l">{l}</div></div>
  );
}
