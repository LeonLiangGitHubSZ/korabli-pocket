// 底部标签栏的图标：线条画，颜色跟着文字走（当前标签发光，见 styles.css 的 nav.tabs）
// 对比 = 锚，战绩 = 瞄准镜，关于 = 灯塔
export type TabName = "compare" | "stats" | "about";

const PATHS: Record<TabName, string[]> = {
  compare: ["M12 6.7V21", "M8 9.8h8", "M4.6 13.4c.4 4.2 3.6 7.4 7.4 7.6 3.8-.2 7-3.4 7.4-7.6", "M3 15.2l1.6-1.8 1.9 1.4M21 15.2l-1.6-1.8-1.9 1.4"],
  stats: ["M12 2v4.2M12 17.8V22M2 12h4.2M17.8 12H22"],
  about: ["M9.2 21l1.3-10.5h3l1.3 10.5", "M6.5 21h11", "M10 10.5V7.8h4v2.7", "M9.4 7.8L12 5.2l2.6 2.6", "M16.2 7.2l3.6-1.6M16.2 9.6l3.6 1.4M7.8 7.2L4.2 5.6M7.8 9.6l-3.6 1.4"],
};

export function TabIcon({ name }: { name: TabName }) {
  return (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
      {name === "compare" && <circle cx="12" cy="4.6" r="2.1" />}
      {name === "stats" && <><circle cx="12" cy="12" r="7.6" /><circle cx="12" cy="12" r="2.8" /></>}
      {PATHS[name].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
