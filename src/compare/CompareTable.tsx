// 对比表：船名表头单独一张表、吸顶（贴在顶部栏下面）；底部的“移除”栏也单独一张表、吸底（贴在标签栏上面）；
// 两张都跟着中间的表格横向滚动。点左边的属性名排序，点船名看详情，点底部栏的 × 把这艘船移出对比。
// 用 memo 包起来：打开详情、收藏组、展开已选标签时不重画整张表（几十艘船时一张表上万个节点）
import { memo, useLayoutEffect, useRef } from "react";
import { TestBadge } from "../components/ShipName";
import type { Ship } from "../data/types";
import { tierLabel } from "../lib/format";
import { TONE_TAG } from "../lib/tone";
import { ConsSlot } from "./Consumables";
import { bestIndexes, rowKey, sortValue, type Row, type Section, type SortDir } from "./rows";

/** 列宽：属性名一列固定，船的列至少这么宽。表头、表格、底部栏是三张表，靠同样的列宽对齐 */
const K_W = 78;
const COL_W = 88;

export const DIR_TEXT: Record<SortDir, string> = { desc: "↓ 高到低", asc: "↑ 低到高" };

export interface ActiveSort {
  key: string;
  dir: SortDir;
  sec: Section;
  row: Row;
}

interface Props {
  /** 已经按排序排好的船 */
  ships: Ship[];
  sections: Section[];
  active: ActiveSort | null;
  onSort: (key: string) => void;
  onDetail: (s: Ship) => void;
  /** 底部栏的 ×：把这艘船移出对比（要传稳定的函数，否则 memo 失效、整张表重画） */
  onRemove: (s: Ship) => void;
}

export const CompareTable = memo(function CompareTable({ ships, sections, active, onSort, onDetail, onRemove }: Props) {
  const headRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const footRef = useRef<HTMLDivElement>(null);
  /** 表头和底部栏跟着中间的表格横向滚动 */
  const syncCols = () => {
    const x = wrapRef.current?.scrollLeft ?? 0;
    if (headRef.current) headRef.current.scrollLeft = x;
    if (footRef.current) footRef.current.scrollLeft = x;
  };
  // 换了排序就回到最左边，从第一名看起
  useLayoutEffect(() => {
    if (wrapRef.current) wrapRef.current.scrollLeft = 0;
  }, [active?.key, active?.dir]);
  // 船变了表格宽度会变，表头和底部栏的横向位置要重新对上
  useLayoutEffect(syncCols);

  const tableStyle = { width: `max(100%, ${K_W + ships.length * COL_W}px)` };
  const cols = (
    <colgroup>
      <col style={{ width: K_W }} />
      {ships.map((s) => <col key={s.id} />)}
    </colgroup>
  );

  return (
    <div className="cmp-box">
      {/* 外面这层是页面底色：表头吸顶时挡住圆角外面露出来的表格内容 */}
      <div className="cmp-sticky">
        <div className="cmp-head" ref={headRef}>
          <table className="cmp" style={tableStyle}>
            {cols}
            <thead>
              <tr>
                <th className="k corner">
                  {active ? <><b>{DIR_TEXT[active.dir]}</b>{active.row.label}</> : "点属性名\n排序"}
                </th>
                {ships.map((s) => (
                  <th key={s.id}>
                    <button className="th-btn" onClick={() => onDetail(s)}>
                      <span className="nm"><span className="tier">{tierLabel(s.tier)}</span> {s.zh} ›</span>
                      {s.test && <span className="ru"><TestBadge ship={s} /></span>}
                      <span className="ru">{s.ru}</span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
          </table>
        </div>
      </div>
      <div className="cmp-wrap" ref={wrapRef} onScroll={syncCols}>
        <table className="cmp" style={tableStyle}>
          {cols}
          {/* 每个分区一个 tbody：分区颜色（.t-xxx）挂在 tbody 上，标签列左边的色条一直连到分区末尾 */}
          {sections.map((sec) => {
            const rows = sec.rows
              .map((row) => ({ row, cells: ships.map((s) => row.get(s)) }))
              .filter(({ cells }) => cells.some((c) => c != null));
            if (!rows.length) return null;
            return (
              <tbody key={sec.title} className={`t-${sec.tone}`}>
                <tr className="sec">
                  <td colSpan={ships.length + 1}><span className="sec-in">{sec.title}<i className="tag">{TONE_TAG[sec.tone]}</i></span></td>
                </tr>
                {rows.map(({ row, cells }) => {
                  const key = rowKey(sec, row);
                  const on = active?.key === key;
                  const best = bestIndexes(cells, row.better);
                  return (
                    <tr key={row.label} className={on ? "sorted" : undefined}>
                      <td className="k">
                        {cells.some((c) => sortValue(c) != null) ? (
                          <button className="k-btn" onClick={() => onSort(key)}>
                            <span className="lbl">{row.label}</span>
                            {on && <span className="dir">{DIR_TEXT[active.dir]}</span>}
                          </button>
                        ) : row.label}
                      </td>
                      {/* 格子里直接放文字（td 是 pre-line），少一层元素：几十艘船时能省几千个节点 */}
                      {cells.map((c, i) => (
                        <td key={i} className={c?.cons ? "cons-cell" : best.has(i) ? "best" : undefined}>
                          {c == null ? "—" : c.cons ? <ConsSlot items={c.cons} /> : <>{c.text}{c.sub && <span className="sm">{c.sub}</span>}</>}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            );
          })}
        </table>
      </div>
      {/* 移除按钮单独放在底部栏，不和船名（点开详情）挤在一起，不容易误点，所以不做撤销 */}
      <div className="cmp-foot-sticky">
        <div className="cmp-foot" ref={footRef}>
          <table className="cmp" style={tableStyle}>
            {cols}
            <tfoot>
              <tr>
                <th className="k corner">{"移出\n对比"}</th>
                {ships.map((s) => (
                  <td key={s.id}>
                    <button className="rm" aria-label={`移除 ${s.zh}`} onClick={() => onRemove(s)}>
                      <b>×</b>
                      <span>{s.zh}</span>
                    </button>
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
});
