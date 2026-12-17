import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AboutPage } from "./about/AboutPage";
import { ComparePage } from "./compare/ComparePage";
import { loadShips, useAsync } from "./data/load";
import { load, save } from "./lib/storage";
import { applyUpdate, onUpdateAvailable, updateAvailable } from "./pwa";
import { StatsPage } from "./stats/StatsPage";

type Tab = "compare" | "stats" | "about";
const TABS: [Tab, string, string][] = [["compare", "⚓", "对比"], ["stats", "📊", "战绩"], ["about", "ℹ️", "关于"]];

export function App() {
  const [tab, setTab] = useState<Tab>(() => load<Tab>("tab", "compare"));
  const ships = useAsync(loadShips);
  const [needUpdate, setNeedUpdate] = useState(updateAvailable());
  useEffect(() => onUpdateAvailable(() => setNeedUpdate(true)), []);
  // 顶部栏的实际高度（含刘海区）写进 --top-h，对比表的船名表头吸顶时贴在它下面
  const headerRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty("--top-h", `${el.offsetHeight}px`);
    set();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const go = (t: Tab) => {
    setTab(t);
    save("tab", t);
    window.scrollTo(0, 0);
  };
  const store = ships.value;
  return (
    <>
      <header className="top" ref={headerRef}>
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
        {!store && !ships.error && <section className="card muted">正在读取舰船数据…</section>}
        {store && tab === "compare" && <ComparePage store={store} />}
        {store && tab === "stats" && <StatsPage store={store} />}
        {store && tab === "about" && <AboutPage store={store} />}
      </main>
      <nav className="tabs">
        {TABS.map(([k, icon, label]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => go(k)}><span className="i">{icon}</span>{label}</button>
        ))}
      </nav>
    </>
  );
}
