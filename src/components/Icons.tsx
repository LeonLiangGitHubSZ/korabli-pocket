// 底部标签栏的图标：细线条，颜色跟着文字走；只在小三角、灯室这类小块用实心（fill="currentColor"）
// 对比 = 锚，战绩 = 瞄准镜，关于 = 灯塔
export type TabName = "compare" | "stats" | "about";

export function TabIcon({ name }: { name: TabName }) {
  return (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
      {name === "compare" && (
        <>
          <circle cx="12" cy="4.2" r="1.7" />
          <path d="M12 5.9V20.6M8.4 8.6H15.6" />
          <path d="M4.8 13.2C5.3 17.4 8.3 20.4 12 20.6C15.7 20.4 18.7 17.4 19.2 13.2" />
          {/* 锚爪：两端的小尖头 */}
          <path d="M4.8 12.2L3.6 14.9L6.4 14.4ZM19.2 12.2L20.4 14.9L17.6 14.4Z" fill="currentColor" strokeWidth="0.6" />
          <circle cx="8.2" cy="8.6" r=".55" fill="currentColor" stroke="none" />
          <circle cx="15.8" cy="8.6" r=".55" fill="currentColor" stroke="none" />
        </>
      )}
      {name === "stats" && (
        <>
          <circle cx="12" cy="12" r="7.4" />
          <circle cx="12" cy="12" r="2.4" />
          <path d="M12 2.2V6.4M12 17.6V21.8M2.2 12H6.4M17.6 12H21.8" />
          <circle cx="12" cy="12" r=".7" fill="currentColor" stroke="none" />
        </>
      )}
      {name === "about" && (
        <>
          <path d="M9.4 21L10.6 10.4H13.4L14.6 21M6.8 21H17.2M10.2 15.2H13.8" />
          <path d="M9.6 10.4H14.4M10.7 10.4V7.6H13.3V10.4M10.2 7.6L12 5.6L13.8 7.6M12 5.6V4.4" />
          <rect x="11.2" y="8.2" width="1.6" height="1.6" fill="currentColor" stroke="none" />
          <path d="M15.6 8.2L20.6 6.6M15.6 9.6L20.6 11M8.4 8.2L3.4 6.6M8.4 9.6L3.4 11" strokeWidth="1" opacity=".7" />
        </>
      )}
    </svg>
  );
}
