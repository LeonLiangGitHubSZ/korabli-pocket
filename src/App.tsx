import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { AboutPage } from "./about/AboutPage";
import { ComparePage } from "./compare/ComparePage";
import { loadShips, useAsync } from "./data/load";
import { load, save } from "./lib/storage";
import { applyUpdate, onUpdateAvailable, updateAvailable } from "./pwa";
import { StatsPage } from "./stats/StatsPage";
import { TabIcon, type TabName } from "./components/Icons";
import { Radar } from "./components/Scene";

type Tab = TabName;
const TABS: [Tab, string][] = [["compare", "对比"], ["stats", "战绩"], ["about", "关于"]];

/** 把元素的实际高度写进 CSS 变量，尺寸变了（转屏、刘海区）跟着更新 */
function useHeightVar(ref: RefObject<HTMLElement | null>, name: string) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty(name, `${el.offsetHeight}px`);
    set();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, name]);
}

export function App() {
  const [tab, setTab] = useState<Tab>(() => load<Tab>("tab", "compare"));
  const ships = useAsync(loadShips);
  const [needUpdate, setNeedUpdate] = useState(updateAvailable());
  useEffect(() => onUpdateAvailable(() => setNeedUpdate(true)), []);
  // 顶部栏的高度（含刘海区）写进 --top-h：对比表的船名表头吸顶时贴在它下面；
  // 底部标签栏的高度（含 Home 条）写进 --tabs-h：对比表的“移除”栏吸底时贴在它上面
  const headerRef = useRef<HTMLElement>(null);
  const tabsRef = useRef<HTMLElement>(null);
  useHeightVar(headerRef, "--top-h");
  useHeightVar(tabsRef, "--tabs-h");
  const go = (t: Tab) => {
    setTab(t);
    save("tab", t);
    window.scrollTo(0, 0);
  };
  const store = ships.value;
  return (
    <>
      <header className="top" ref={headerRef}>
        <Radar className="logo" blips={false} />
        <b>Korabli Pocket</b>
        {store && <span className="ver">俄服 {store.data.version.replace("Live ", "")} · {store.data.count} 艘</span>}
      </header>
      {needUpdate && (
        <button className="update-bar" onClick={() => void applyUpdate()}>
          <span>有新版本（数据或功能更新）</span>
          <span className="btn lg">点这里更新</span>
        </button>
      )}
      <main>
        {ships.error && <section className="card">舰船数据读取失败：{ships.error}<br /><button className="ghost sm" onClick={() => location.reload()}>重试</button></section>}
        {!store && !ships.error && <section className="card loading"><Radar /><span>正在读取舰船数据…</span></section>}
        {store && tab === "compare" && <ComparePage store={store} />}
        {store && tab === "stats" && <StatsPage store={store} />}
        {store && tab === "about" && <AboutPage store={store} />}
      </main>
      <nav className="tabs" ref={tabsRef}>
        {TABS.map(([k, label]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => go(k)}><TabIcon name={k} />{label}</button>
        ))}
      </nav>
    </>
  );
}
