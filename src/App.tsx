import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { AboutPage } from "./about/AboutPage";
import { ComparePage } from "./compare/ComparePage";
import { loadShips, useAsync } from "./data/load";
import { load, save } from "./lib/storage";
import { applyUpdate, onUpdateAvailable, updateAvailable } from "./pwa";
import { StatsPage } from "./stats/StatsPage";
import { TabIcon, type TabName } from "./components/Icons";
import { Radar } from "./components/Scene";
import { FRAME_ID, lockPortraitSaved, saveLockPortrait, SCROLL_ID, scrollToTop, useOrientationLock } from "./lib/orient";

type Tab = TabName;
const TABS: [Tab, string][] = [["compare", "对比"], ["stats", "战绩"], ["about", "关于"]];

/** 把元素的实际高度（含内边距）写进 CSS 变量，尺寸变了（转屏、刘海区）跟着更新。
 *  iPhone 主屏幕打开时，Home 条 / 刘海的安全区留白有时是页面显示之后才加上的：只改了内边距、内容高度没变，
 *  默认的 ResizeObserver 不会通知（以前对比页的移除栏因此被标签栏挡住 34 px），所以要按 border-box 观察，再加上转屏 / 改尺寸时重量。 */
function useHeightVar(ref: RefObject<HTMLElement | null>, name: string) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty(name, `${el.offsetHeight}px`);
    set();
    const late = window.setTimeout(set, 600);
    window.addEventListener("resize", set);
    window.addEventListener("orientationchange", set);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(set);
    ro?.observe(el, { box: "border-box" });
    return () => {
      window.clearTimeout(late);
      window.removeEventListener("resize", set);
      window.removeEventListener("orientationchange", set);
      ro?.disconnect();
    };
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
  // 锁定竖屏：开着的时候手机横过来，整页反向转 90°（见 lib/orient.ts）
  const [lock, setLock] = useState(lockPortraitSaved);
  useOrientationLock(lock);
  const changeLock = (on: boolean) => {
    setLock(on);
    saveLockPortrait(on);
  };
  const go = (t: Tab) => {
    setTab(t);
    save("tab", t);
    scrollToTop();
  };
  const store = ships.value;
  return (
    <div id={FRAME_ID}>
    <div id={SCROLL_ID}>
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
        {store && tab === "about" && <AboutPage store={store} lock={lock} onLock={changeLock} />}
      </main>
      <nav className="tabs" ref={tabsRef}>
        {TABS.map(([k, label]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => go(k)}><TabIcon name={k} />{label}</button>
        ))}
      </nav>
    </div>
    </div>
  );
}
