// 页面顶部的横幅（纯装饰）。2026-12-31 主人说原来的落日椰树“太卡通、没质感”，改成海图室 / 舰桥仪表风格：
//   底子是海图（细线经纬网、等深线、边框刻度、坐标小字），上面一件线稿：
//   对比页 = 战舰侧视线稿；战绩页 = 带方位刻度的雷达仪表；关于页 = 罗盘
// 线稿都是自己画的示意图形，不对应哪一艘真船，不用游戏素材。
// 动画只改 transform / opacity；横幅滚出屏幕时暂停；系统开了“减弱动态效果”时不动（styles.css）
import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";

type Variant = "fleet" | "radar" | "compass";
type Pt = [number, number];

const f1 = (v: number) => Math.round(v * 10) / 10;
const W = 400, H = 96;

/** 海图底子：经纬网（每 24 px 一条，每 96 px 粗一点）、右侧几圈等深线、上下边框的刻度 */
function Chart({ seed }: { seed: number }) {
  const v: ReactNode[] = [], h: ReactNode[] = [];
  for (let x = 8; x < W; x += 24) v.push(<line key={x} x1={x} y1={0} x2={x} y2={H} className={(x - 8) % 96 === 0 ? "g2" : "g1"} />);
  for (let y = 12; y < H; y += 24) h.push(<line key={y} x1={0} y1={y} x2={W} y2={y} className={(y - 12) % 48 === 0 ? "g2" : "g1"} />);
  // 等深线：围着右边一个点的几圈不规则闭合曲线（角度上加两组正弦扰动）
  const contours = [18, 30, 44, 60, 78].map((r, i) => {
    const cx = 300 + seed * 14, cy = 54, pts: Pt[] = [];
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2;
      const rr = r * (1 + 0.16 * Math.sin(3 * a + seed + i * 0.7) + 0.08 * Math.sin(5 * a - seed * 2));
      pts.push([cx + Math.cos(a) * rr * 1.6, cy + Math.sin(a) * rr * 0.62]);
    }
    return <path key={r} className="ct" d={"M" + pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join("L") + "Z"} />;
  });
  const ticks: ReactNode[] = [];
  for (let x = 2; x < W; x += 6) {
    const big = (x - 2) % 48 === 0;
    ticks.push(<line key={"t" + x} x1={x} y1={0} x2={x} y2={big ? 5 : 2.5} />, <line key={"b" + x} x1={x} y1={H} x2={x} y2={H - (big ? 5 : 2.5)} />);
  }
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMaxYMid slice">
      <g className="grid">{v}{h}</g>
      <g>{contours}</g>
      <g className="ticks">{ticks}</g>
    </svg>
  );
}

/** 战舰侧视线稿（船头朝右；随手画的示意，不是哪艘真船）：船体、水线、上层建筑、炮塔、烟囱、桅杆，下面一条标尺 */
function ShipLines() {
  return (
    <svg className="art ship" viewBox="0 0 240 70">
      {/* 船体：甲板舷弧 + 船底，艏部前倾、艉部圆 */}
      <path className="hull" d="M8 40 Q60 37 120 37.5 T222 34 L232 33 L226 48 Q140 52 20 50 Q10 49 8 44 Z" />
      <path className="water" d="M2 47.5 H238" />
      {/* 上层建筑 */}
      <path d="M92 37.5 V31 H104 V25 H112 V18 H118 V25 H124 V31 H138 V37.5" />
      <path d="M150 37.5 V32 H162 V37.5" />
      <path d="M68 37.5 V33 H82 V37.5" />
      {/* 烟囱、桅杆 */}
      <path d="M128 31 L130 21 H137 L138 31" />
      <path d="M115 18 V5 M110 9 H120 M112 13 H118" />
      <path d="M156 32 V20 M153 23 H159" />
      {/* 炮塔（前两座、后一座）和炮管 */}
      <path d="M170 37.5 V33.5 Q170 32 172 32 H182 Q184 32 184 33.5 V37.5" />
      <path d="M184 34 H200" />
      <path d="M150 32 V29 Q150 28 152 28 H160" className="thin" />
      <path d="M186 37.5 V34.5 Q186 33.5 188 33.5 H196 Q198 33.5 198 34.5 V37.5" />
      <path d="M198 35.5 H212" />
      <path d="M44 37.5 V33.5 Q44 32 46 32 H56 Q58 32 58 33.5 V37.5" />
      <path d="M44 34 H28" />
      {/* 舷窗一排 */}
      <path className="dots" d="M40 42 H210" />
      {/* 标尺：两端短竖线，中间刻度 */}
      <path className="rule" d="M8 60 H232 M8 57 V63 M232 57 V63 M64 58.5 V61.5 M120 58.5 V61.5 M176 58.5 V61.5" />
    </svg>
  );
}

/** 方位刻度：外圈每 10° 一格、每 30° 长一点，四个方位写字母 */
function Bearings({ r, label = true }: { r: number; label?: boolean }) {
  const out: ReactNode[] = [];
  for (let d = 0; d < 360; d += 10) {
    const a = ((d - 90) * Math.PI) / 180, l = d % 30 === 0 ? 5 : 2.5;
    out.push(<line key={d} x1={f1(50 + Math.cos(a) * r)} y1={f1(50 + Math.sin(a) * r)} x2={f1(50 + Math.cos(a) * (r - l))} y2={f1(50 + Math.sin(a) * (r - l))} />);
  }
  return (
    <g className="brg">
      {out}
      {label && (["N", "E", "S", "W"] as const).map((t, i) => {
        const a = ((i * 90 - 90) * Math.PI) / 180;
        return <text key={t} x={f1(50 + Math.cos(a) * (r - 10))} y={f1(50 + Math.sin(a) * (r - 10) + 2.4)}>{t}</text>;
      })}
    </g>
  );
}

/** 罗盘：两圈刻度 + 十六方位星（细线） + 一根慢慢摆动的指针 */
function Compass() {
  const star = (n: number, ro: number, ri: number, off = 0) => {
    const pts: string[] = [];
    for (let k = 0; k < n * 2; k++) {
      const a = ((k * 180) / n - 90 + off) * (Math.PI / 180), r = k % 2 ? ri : ro;
      pts.push(`${f1(50 + Math.cos(a) * r)} ${f1(50 + Math.sin(a) * r)}`);
    }
    return "M" + pts.join("L") + "Z";
  };
  return (
    <svg className="art compass" viewBox="0 0 100 100">
      <circle cx="50" cy="50" r="46" />
      <circle cx="50" cy="50" r="38" className="thin" />
      <Bearings r={46} />
      <path className="thin" d={star(8, 30, 9, 22.5)} />
      <path d={star(4, 34, 7)} />
      <g className="needle"><path d="M50 18 L53 50 L50 82 L47 50 Z" /><path className="n" d="M50 18 L53 50 H47 Z" /></g>
      <circle cx="50" cy="50" r="2" className="hub" />
    </svg>
  );
}

/** 雷达：扫描线转一圈 3.6 s；亮点在扫描线扫过时闪一下（延迟 = 亮点所在角度 ÷ 360 × 3.6 s） */
const SWEEP_S = 3.6;
const BLIPS: Pt[] = [[68, 30], [30, 62], [58, 76]];
const blipStyle = ([x, y]: Pt): CSSProperties => {
  const deg = ((Math.atan2(x - 50, 50 - y) * 180) / Math.PI + 360) % 360;
  return { left: `${x}%`, top: `${y}%`, animationDelay: `${f1((deg / 360) * SWEEP_S)}s` };
};

export function Radar({ className = "", blips = true, scale = false }: { className?: string; blips?: boolean; scale?: boolean }) {
  return (
    <span className={`radar ${className}`} aria-hidden="true">
      {scale && <svg className="radar-scale" viewBox="0 0 100 100"><Bearings r={49} label={false} /></svg>}
      <i className="sweep" />
      {blips && BLIPS.map((b, i) => <i key={i} className="blip" style={blipStyle(b)} />)}
    </span>
  );
}

const ART: Record<Variant, { seed: number; coord: string; art: ReactNode }> = {
  fleet: { seed: 0, coord: "59°56′N · 30°18′E", art: <ShipLines /> },
  radar: { seed: 1.3, coord: "BRG 045 · RNG 12.0 NM", art: <Radar className="scene-radar" scale /> },
  compass: { seed: 2.1, coord: "HDG 000 · VAR 11°E", art: <Compass /> },
};

/** 横幅滚出屏幕时暂停动画，省电 */
function usePauseOffscreen(ref: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => el.classList.toggle("paused", !e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
}

export function Scene({ variant, title, tag, sub }: { variant: Variant; title: ReactNode; tag: string; sub?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  usePauseOffscreen(ref);
  const a = ART[variant];
  return (
    <div className={`scene scene-${variant}`} ref={ref}>
      <div className="scene-art" aria-hidden="true">
        <Chart seed={a.seed} />
        {a.art}
        <span className="coord">{a.coord}</span>
      </div>
      <div className="scene-text">
        <i>{tag}</i>
        <b>{title}</b>
        {sub && <span>{sub}</span>}
      </div>
    </div>
  );
}
