// 舰船对比：最多 4 艘同屏，绿色 = 该行最好；收藏常用组合
import { Fragment, useMemo, useState } from "react";
import { Sheet } from "../components/Sheet";
import type { ShipStore } from "../data/load";
import type { Ship } from "../data/types";
import { load, save } from "../lib/storage";
import { ConsSlot } from "./Consumables";
import { Picker } from "./Picker";
import { bestIndexes, buildSections } from "./rows";
import { ShipDetail } from "./ShipDetail";
import { ShipName, TestBadge } from "../components/ShipName";

const MAX = 4;
const DEFAULT_KEYS = ["PJSB018_Yamato_1944", "PASB018_Iowa_1944", "PGSB108_Bismarck"];

interface Group {
  name: string;
  ids: number[];
}

export function ComparePage({ store }: { store: ShipStore }) {
  const [picked, setPicked] = useState<number[]>(() => {
    const saved = load<number[] | null>("picked", null);
    const ids = saved ?? DEFAULT_KEYS.map((k) => store.byKey.get(k)?.id).filter((x): x is number => x != null);
    return ids.filter((id) => store.byId.has(id)).slice(0, MAX);
  });
  const [picker, setPicker] = useState(false);
  const [detail, setDetail] = useState<Ship | null>(null);
  const [groups, setGroups] = useState<Group[]>(() => load<Group[]>("groups", []));
  const [groupSheet, setGroupSheet] = useState(false);

  const update = (ids: number[]) => {
    setPicked(ids);
    save("picked", ids);
  };
  const updateGroups = (g: Group[]) => {
    setGroups(g);
    save("groups", g);
  };
  const ships = picked.map((id) => store.byId.get(id)).filter((s): s is Ship => !!s);
  const sections = useMemo(() => buildSections(Math.max(0, ...ships.map((s) => s.cons.length))), [ships]);

  const saveGroup = () => {
    const name = window.prompt("给这组船起个名字", ships.map((s) => s.zh).join(" / "));
    if (!name?.trim()) return;
    updateGroups([...groups.filter((g) => g.name !== name.trim()), { name: name.trim(), ids: picked }]);
  };

  return (
    <>
      <section className="card">
        <div className="chips">
          {ships.map((s) => (
            <span className="chip" key={s.id}>
              <ShipName ship={s} />
              <button className="x" aria-label={`移除 ${s.zh}`} onClick={() => update(picked.filter((x) => x !== s.id))}>×</button>
            </span>
          ))}
          {ships.length < MAX && <button className="chip add" onClick={() => setPicker(true)}>＋ 添加船只</button>}
        </div>
        <div className="tools">
          <button className="ghost sm" onClick={() => setGroupSheet(true)}>★ 收藏组{groups.length ? `（${groups.length}）` : ""}</button>
          {ships.length > 0 && <button className="ghost sm" onClick={saveGroup}>收藏当前组合</button>}
          {ships.length > 0 && <button className="ghost sm" onClick={() => update([])}>清空</button>}
        </div>
        <p className="muted hint">表格可左右滑动；绿色 = 同一行里最好的数值；点船名看完整装甲和消耗品。</p>
      </section>

      {ships.length ? (
        <div className="cmp-wrap">
          <table className="cmp">
            <thead>
              <tr>
                <th className="k" />
                {ships.map((s) => (
                  <th key={s.id}>
                    <button className="th-btn" onClick={() => setDetail(s)}>
                      <span className="nm">{s.zh} ›</span>
                      {s.test && <span className="ru"><TestBadge ship={s} /></span>}
                      <span className="ru">{s.ru}</span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sections.map((sec) => {
                const rows = sec.rows
                  .map((row) => ({ row, cells: ships.map((s) => row.get(s)) }))
                  .filter(({ cells }) => cells.some((c) => c != null));
                if (!rows.length) return null;
                return (
                  <Fragment key={sec.title}>
                    <tr className="sec">
                      <td colSpan={ships.length + 1}><span>{sec.title}{sec.badge && <span className="new">{sec.badge}</span>}</span></td>
                    </tr>
                    {rows.map(({ row, cells }) => {
                      const best = bestIndexes(cells, row.better);
                      return (
                        <tr key={row.label}>
                          <td className="k">{row.label}</td>
                          {cells.map((c, i) => (
                            <td key={i} className={(best.has(i) ? "best " : "") + (c?.cons ? "cons-cell" : "")}>
                              {c == null ? "—" : c.cons ? <ConsSlot items={c.cons} /> : (
                                <>
                                  <span className="pre">{c.text}</span>
                                  {c.sub && <span className="sm">{c.sub}</span>}
                                </>
                              )}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty card">还没选船。点上面的“＋ 添加船只”。</div>
      )}
      <p className="muted center foot">装甲写成“15–60”表示这个部位有几种厚度的板（详情里逐块列出）。“艏艉被碾压口径”：主炮口径大于艏艉甲板最薄处 × 14.3 时，炮弹能直接压穿。核心区高度是核心区顶部相对水线的高度（正数在水线上，负数在水线下），按游戏伤害判定盒估算，误差约 ±3%。散布是半径（和港口“最大散布”一样）；公式里 R 是距离（km），垂直系数括号里是最大射程的百分比。单轮伤害 = 单发伤害 × 炮管数；每分钟伤害 = 单轮 × 60 ÷ 装填，不含点火、进水；副炮每分钟伤害是所有副炮合计（实际一侧通常只有一部分能开火）。数值为满级配件，未计舰长技能和升级品。</p>

      {picker && (
        <Picker
          ships={store.ships}
          picked={picked}
          max={MAX}
          onToggle={(id) => update(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])}
          onClose={() => setPicker(false)}
        />
      )}
      {detail && <ShipDetail ship={detail} onClose={() => setDetail(null)} />}
      {groupSheet && (
        <Sheet title="收藏组" onClose={() => setGroupSheet(false)}>
          {groups.length ? groups.map((g) => (
            <div className="group-row" key={g.name}>
              <div className="n">
                <b>{g.name}</b>
                <span className="muted">{g.ids.map((id) => store.byId.get(id)?.zh ?? "已下架").join("、")}</span>
              </div>
              <button className="ghost sm" onClick={() => { update(g.ids.filter((id) => store.byId.has(id)).slice(0, MAX)); setGroupSheet(false); }}>载入</button>
              <button className="ghost sm" onClick={() => {
                const name = window.prompt("新名字", g.name)?.trim();
                if (name) updateGroups(groups.map((x) => (x === g ? { ...x, name } : x)));
              }}>改名</button>
              <button className="ghost sm danger" onClick={() => window.confirm(`删除“${g.name}”？`) && updateGroups(groups.filter((x) => x !== g))}>删除</button>
            </div>
          )) : <p className="muted center">还没有收藏。选好船后点“收藏当前组合”。</p>}
        </Sheet>
      )}
    </>
  );
}
