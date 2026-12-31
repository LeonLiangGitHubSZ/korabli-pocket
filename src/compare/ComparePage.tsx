// 舰船对比：选船面板可以全选批量添加（最多 100 艘）；点左边的属性名按这一行排序（数值先从高到低，再点从低到高；文字按固定规律）；
// 绿色 = 该行最好；收藏常用组合；顶部标签的 × 和表格底部吸底栏的 × 都能移除船。表格本身见 CompareTable
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { Radar, Scene } from "../components/Scene";
import { Sheet } from "../components/Sheet";
import type { ShipStore } from "../data/load";
import type { Ship } from "../data/types";
import { load, save } from "../lib/storage";
import { CompareTable, type ActiveSort } from "./CompareTable";
import { Picker } from "./Picker";
import { AREA_NOTE, buildSections, FA_NOTE, FEAT_NOTE, R360_NOTE, findRow, plainLabel, rowKey, SEC_FA_NOTE, sortHow, sortShips, sortValue, TORP_NOTE, type Section, type SortDir } from "./rows";
import { RowChooser } from "./RowChooser";
import { ShipDetail } from "./ShipDetail";
import { ShipName } from "../components/ShipName";

const MAX = 100;
/** 已选的船超过这个数时，顶部的船名标签默认收起 */
const CHIPS_FOLD = 8;
const DEFAULT_KEYS = ["PJSB018_Yamato_1944", "PASB018_Iowa_1944", "PGSB108_Bismarck"];

interface Group {
  name: string;
  ids: number[];
}

interface Sort {
  /** 行的键（见 rowKey） */
  key: string;
  dir: SortDir;
}

/** 分区名去掉括号里的说明：“防空（秒伤 @ 射程）”→“防空” */
const secName = (sec: Section) => sec.title.replace(/（.*）$/, "");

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
  const [sort, setSort] = useState<Sort | null>(() => load<Sort | null>("cmpSort", null));
  const [chipsOpen, setChipsOpen] = useState(false);
  // 对比表隐藏了哪些行（rowKey）；存“隐藏的”，以后新加的行默认显示
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(load<string[]>("cmpHidden", [])));
  const [chooser, setChooser] = useState(false);
  const updateHidden = (h: Set<string>) => {
    setHidden(h);
    save("cmpHidden", h.size ? [...h] : undefined);
  };

  const update = (ids: number[]) => {
    setPicked(ids);
    save("picked", ids);
  };
  const updateGroups = (g: Group[]) => {
    setGroups(g);
    save("groups", g);
  };
  useEffect(() => save("cmpSort", sort ?? undefined), [sort]);
  // 表格底部栏的 × 要用稳定的函数（表格是 memo 的），所以当前已选的船从 ref 里读
  const pickedRef = useRef(picked);
  useEffect(() => {
    pickedRef.current = picked;
  }, [picked]);
  const removeShip = useCallback((s: Ship) => {
    const next = pickedRef.current.filter((x) => x !== s.id);
    pickedRef.current = next;
    setPicked(next);
    save("picked", next);
  }, []);
  /** 第一次点 desc（数值从高到低、文字按规律正序），再点反过来 */
  const onSort = useCallback(
    (key: string) => setSort((prev) => (prev?.key === key ? { key, dir: prev.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" })),
    [],
  );

  // 顶部的已选标签马上更新；表格用“延后”的值在后台重画（几十艘船时重画要零点几秒），选船面板和排序按钮不卡
  const chips = useMemo(() => picked.map((id) => store.byId.get(id)).filter((s): s is Ship => !!s), [picked, store]);
  const tablePicked = useDeferredValue(picked);
  const tableSort = useDeferredValue(sort);
  const tableHidden = useDeferredValue(hidden);
  const stale = tablePicked !== picked || tableSort !== sort || tableHidden !== hidden;
  const ships = useMemo(() => tablePicked.map((id) => store.byId.get(id)).filter((s): s is Ship => !!s), [tablePicked, store]);
  const allSections = useMemo(() => buildSections(Math.max(0, ...ships.map((s) => s.cons.length))), [ships]);
  const sections = useMemo(
    () => allSections.map((sec) => ({ ...sec, rows: sec.rows.filter((r) => !tableHidden.has(rowKey(sec, r))) })),
    [allSections, tableHidden],
  );
  // 设置面板列出全部行：消耗品槽位按全部船里最多的算
  const chooserSections = useMemo(() => buildSections(Math.max(0, ...store.ships.map((s) => s.cons.length))), [store]);
  // 选的船都没有这项数值（比如都没有 SAP，这一行不显示）时，不按它排
  const active = useMemo((): ActiveSort | null => {
    const found = tableSort ? findRow(sections, tableSort.key) : undefined;
    return tableSort && found && ships.some((s) => sortValue(found.row.get(s)) != null) ? { ...found, key: tableSort.key, dir: tableSort.dir } : null;
  }, [tableSort, sections, ships]);
  const shown = useMemo(() => (active ? sortShips(ships, active.row, active.dir) : ships), [ships, active]);

  const saveGroup = () => {
    const def = chips.length <= 4 ? chips.map((s) => s.zh).join(" / ") : `${chips[0].zh} 等 ${chips.length} 艘`;
    const name = window.prompt("给这组船起个名字", def);
    if (!name?.trim()) return;
    updateGroups([...groups.filter((g) => g.name !== name.trim()), { name: name.trim(), ids: picked }]);
  };

  const fold = chips.length > CHIPS_FOLD;
  const chipShips = fold && !chipsOpen ? chips.slice(0, CHIPS_FOLD - 2) : chips;

  return (
    <>
      <Scene variant="sunset" title="舰船对比" tag="FLEET COMPARISON" sub={`已选 ${chips.length} 艘 · 俄服共 ${store.data.count} 艘`} />
      <section className="card">
        <div className="chips">
          {chipShips.map((s) => (
            <span className="chip" key={s.id}>
              <ShipName ship={s} />
              <button className="x" aria-label={`移除 ${s.zh}`} onClick={() => update(picked.filter((x) => x !== s.id))}>×</button>
            </span>
          ))}
          {fold && (
            <button className="chip more" onClick={() => setChipsOpen(!chipsOpen)}>{chipsOpen ? "收起" : `展开全部 ${chips.length} 艘`}</button>
          )}
          {chips.length < MAX && <button className="chip add" onClick={() => setPicker(true)}>＋ 添加船只</button>}
        </div>
        <div className="tools">
          <button className="ghost sm" onClick={() => setGroupSheet(true)}>★ 收藏组{groups.length ? `（${groups.length}）` : ""}</button>
          {chips.length > 0 && <button className="ghost sm" onClick={saveGroup}>收藏当前组合</button>}
          {chips.length > 0 && <button className="ghost sm" onClick={() => update([])}>清空</button>}
          <button className="ghost sm" onClick={() => setChooser(true)}>☰ 显示哪些属性{hidden.size ? `（已隐藏 ${hidden.size}）` : ""}</button>
        </div>
        {active && (
          <p className="sort-note">
            已按“{secName(active.sec)} · {plainLabel(active.row)}”{sortHow(active.row, active.dir)}，没有这一项的船排在最后。
            <button className="link" onClick={() => setSort(null)}>恢复原顺序</button>
          </p>
        )}
        <p className="muted hint">表格可左右滑动；点左边的属性名排序，再点一次反过来（文字类的按固定规律排）；绿色 = 同一行里最好的数值；点船名看这艘船的全部信息；“显示哪些属性”可以挑对比表显示哪些行；表格最下面一栏（吸在底部）点 × 移除这艘船。</p>
      </section>

      {ships.length ? (
        <div className={stale ? "stale" : undefined}>
          <CompareTable ships={shown} sections={sections} active={active} onSort={onSort} onDetail={setDetail} onRemove={removeShip} />
        </div>
      ) : (
        <div className="empty card"><Radar />还没选船。点上面的“＋ 添加船只”。</div>
      )}
      <p className="muted center foot">装甲写成“15–60”表示这个部位有几种厚度的板（详情里逐块列出），比较和排序按最薄处。“艏艉被碾压口径”：主炮口径大于艏艉甲板最薄处 × 14.3 时，炮弹能直接压穿。核心区高度是核心区顶部相对水线的高度（正数在水线上，负数在水线下），按游戏伤害判定盒估算，误差约 ±3%。散布是半径（和港口“最大散布”一样）；公式里 R 是距离（km），垂直系数括号里是最大射程的百分比。{AREA_NOTE}单轮伤害 = 单发伤害 × 炮管数；每分钟伤害 = 单轮 × 60 ÷ 装填，不含点火、进水；副炮每分钟伤害是所有副炮合计（实际一侧通常只有一部分能开火）。副炮几组数值不同时，排序按数值最大的那组；布局按炮塔数排序（一样多再比总门数），主炮数量、组成、发射管按炮管 / 发射管总数排序。{FA_NOTE}{R360_NOTE}{FEAT_NOTE}{SEC_FA_NOTE}{TORP_NOTE}数值为满级配件，未计舰长技能和升级品。</p>

      {picker && (
        <Picker
          ships={store.ships}
          picked={picked}
          max={MAX}
          onChange={update}
          onClose={() => setPicker(false)}
        />
      )}
      {chooser && <RowChooser sections={chooserSections} hidden={hidden} onChange={updateHidden} onClose={() => setChooser(false)} />}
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
