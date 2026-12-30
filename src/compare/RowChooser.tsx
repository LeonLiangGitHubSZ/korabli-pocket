// 对比表显示哪些属性：按分区列出每一行，勾掉的行对比表里不显示（详情页不受影响，始终显示全部）。
// 改了马上生效、存在本机（kp.cmpHidden，存的是“隐藏了哪些行”，以后新加的行默认显示）。
// 每个分区前面一个开关（整个分区显示 / 隐藏），点分区名展开逐行勾选，默认收起。
import { useState } from "react";
import { Sheet } from "../components/Sheet";
import { plainLabel, rowKey, type Section } from "./rows";

interface Props {
  sections: Section[];
  hidden: Set<string>;
  onChange: (hidden: Set<string>) => void;
  onClose: () => void;
}

export function RowChooser({ sections, hidden, onChange, onClose }: Props) {
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggleOpen = (t: string) => {
    const next = new Set(open);
    if (next.has(t)) next.delete(t);
    else next.add(t);
    setOpen(next);
  };
  const setRows = (keys: string[], show: boolean) => {
    const next = new Set(hidden);
    for (const k of keys) {
      if (show) next.delete(k);
      else next.add(k);
    }
    onChange(next);
  };

  return (
    <Sheet
      title="对比表显示哪些属性"
      onClose={onClose}
      closeText="完成"
      head={
        <div className="tools">
          <span className="muted">已隐藏 {hidden.size} 项</span>
          {hidden.size > 0 && <button className="ghost sm" onClick={() => onChange(new Set())}>全部显示</button>}
        </div>
      }
    >
      <p className="muted chooser-note">勾掉的属性在对比表里不显示，改了马上生效、本机记住。点船名打开的详情页不受影响，始终显示全部信息。</p>
      {sections.map((sec) => {
        const keys = sec.rows.map((r) => rowKey(sec, r));
        const shown = keys.filter((k) => !hidden.has(k)).length;
        const isOpen = open.has(sec.title);
        return (
          <div className={`chooser-sec t-${sec.tone}`} key={sec.title}>
            <div className="chooser-head">
              <label className="switch" aria-label={`显示${sec.title}分区`}>
                <input type="checkbox" checked={shown > 0} onChange={(e) => setRows(keys, e.target.checked)} />
                <span />
              </label>
              <button className="chooser-name" onClick={() => toggleOpen(sec.title)} aria-expanded={isOpen}>
                <b>{sec.title}</b>
                <span className="muted">{shown === keys.length ? `全部 ${keys.length} 项` : `${shown} / ${keys.length} 项`}</span>
                <span className="chev">{isOpen ? "收起 ▴" : "逐项选 ▾"}</span>
              </button>
            </div>
            {isOpen && (
              <div className="chooser-rows">
                {sec.rows.map((r) => {
                  const k = rowKey(sec, r);
                  return (
                    <label key={k} className="chooser-row">
                      <input type="checkbox" checked={!hidden.has(k)} onChange={(e) => setRows([k], e.target.checked)} />
                      <span>{plainLabel(r)}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </Sheet>
  );
}
