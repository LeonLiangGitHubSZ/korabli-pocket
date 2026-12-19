// 页面顶部的海景横幅（纯装饰，12-19 主人要的“海军氛围”）：
//   对比页 = 海面落日 + 椰树剪影 + 远处的战舰；战绩页 = 夜海 + 雷达扫描；关于页 = 月夜灯塔
// 动画只改 transform / opacity（交给显卡，不占主线程）；横幅滚出屏幕时暂停；系统开了“减弱动态效果”时不动（styles.css）
// 画面都是自己用路径画的示意图形，不用游戏素材
import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";

type Variant = "sunset" | "radar" | "lighthouse";
type Pt = [number, number];

const f1 = (v: number) => Math.round(v * 10) / 10;
/** 二次贝塞尔曲线上 t 处的点、切线方向（单位向量） */
const qb = (p0: Pt, c: Pt, p1: Pt, t: number): Pt => [
  (1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * c[0] + t * t * p1[0],
  (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * c[1] + t * t * p1[1],
];
const qd = (p0: Pt, c: Pt, p1: Pt, t: number): Pt => {
  const x = 2 * (1 - t) * (c[0] - p0[0]) + 2 * t * (p1[0] - c[0]);
  const y = 2 * (1 - t) * (c[1] - p0[1]) + 2 * t * (p1[1] - c[1]);
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
};

/** 椰树树干：沿一条弯曲的线，从根部（粗）到树冠（细） */
function trunkPath(base: Pt, ctrl: Pt, crown: Pt, wb: number, wc: number): string {
  const left: Pt[] = [], right: Pt[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12, [x, y] = qb(base, ctrl, crown, t), [tx, ty] = qd(base, ctrl, crown, t), w = (wb + (wc - wb) * t) / 2;
    left.push([x - ty * w, y + tx * w]);
    right.push([x + ty * w, y - tx * w]);
  }
  return "M" + [...left, ...right.reverse()].map(([x, y]) => `${f1(x)} ${f1(y)}`).join("L") + "Z";
}

/** 一片椰树叶：叶柄是一条往下耷拉的弧线，两边一排斜向叶尖、往下垂的小叶（越靠叶尖越短） */
function frondPath(c: Pt, deg: number, len: number, droop: number, leaf: number): string {
  const a = (deg * Math.PI) / 180;
  const end: Pt = [c[0] + Math.cos(a) * len, c[1] + Math.sin(a) * len + droop];
  const ctrl: Pt = [c[0] + Math.cos(a) * len * 0.6, c[1] + Math.sin(a) * len * 0.6 - droop * 0.3];
  let d = `M${f1(c[0])} ${f1(c[1])}Q${f1(ctrl[0])} ${f1(ctrl[1])} ${f1(end[0])} ${f1(end[1])}`;
  for (let i = 2; i <= 10; i++) {
    const t = i / 10, [x, y] = qb(c, ctrl, end, t), [tx, ty] = qd(c, ctrl, end, t), dir = Math.atan2(ty, tx);
    const l = leaf * (1.1 - t * 0.6);
    for (const side of [-1, 1]) {
      const b = dir + side * 0.85;
      d += `M${f1(x)} ${f1(y)}L${f1(x + Math.cos(b) * l)} ${f1(y + Math.sin(b) * l + l * 0.55)}`;
    }
  }
  return d;
}

interface PalmSpec {
  vb: Pt;
  base: Pt;
  ctrl: Pt;
  crown: Pt;
  wb: number;
  wc: number;
  /** 每片叶子：[方向（度，0 = 向右，-90 = 向上），长度，下垂多少] */
  fronds: [number, number, number][];
}

const PALMS: Record<"a" | "b", PalmSpec> = {
  a: {
    vb: [72, 84], base: [46, 84], ctrl: [50, 50], crown: [34, 22], wb: 5, wc: 2.4,
    fronds: [[-172, 26, 12], [-140, 24, 10], [-108, 20, 12], [-72, 22, 10], [-36, 26, 12], [-4, 26, 14], [150, 22, 15], [24, 20, 16]],
  },
  b: {
    vb: [72, 100], base: [38, 100], ctrl: [28, 56], crown: [42, 18], wb: 5.6, wc: 2.6,
    fronds: [[-176, 30, 12], [-146, 28, 9], [-112, 22, 12], [-76, 24, 10], [-40, 30, 12], [-6, 30, 15], [154, 26, 16], [26, 24, 18]],
  },
};

/** 路径只算一次 */
const PALM_PATHS = Object.fromEntries(
  Object.entries(PALMS).map(([k, p]) => [k, {
    trunk: trunkPath(p.base, p.ctrl, p.crown, p.wb, p.wc),
    fronds: p.fronds.map(([deg, len, droop]) => frondPath(p.crown, deg, len, droop, 5.5)).join(""),
  }]),
) as Record<"a" | "b", { trunk: string; fronds: string }>;

function Palm({ k }: { k: "a" | "b" }) {
  const p = PALMS[k], d = PALM_PATHS[k], [cx, cy] = p.crown;
  return (
    <svg className={`palm p${k}`} viewBox={`0 0 ${p.vb[0]} ${p.vb[1]}`}>
      <path d={d.trunk} />
      <path className="fronds" d={d.fronds} />
      <circle cx={cx - 2} cy={cy + 3} r={1.7} />
      <circle cx={cx + 1.6} cy={cy + 3.4} r={1.7} />
      <circle cx={cx} cy={cy + 1.4} r={1.5} />
    </svg>
  );
}

/** 远处的战舰剪影（随手画的示意，船头朝右）；桅杆顶上一盏灯，只在夜里亮 */
function Warship() {
  return (
    <svg className="warship" viewBox="0 0 100 20">
      <path d="M3 11L95 10L99 10.5L93 15L7 15Q4 14 3 11Z" />
      <path d="M52 10V5H55V3H57V5H60V10ZM44 10L45 5.5H49L49.5 10ZM30 10V7H38V10ZM70 10V8H76L77 10ZM63 9V6.5H69L70 9ZM18 10V8H24L25 10Z" />
      <path className="guns" d="M76 8.6L84 8.2M69 7.2L77 6.8M18 8.6L11 8.3M56 3V0.6" />
      <circle className="light" cx="56" cy="0.6" r="1.3" />
    </svg>
  );
}

/** 水面上的倒影：一排长短不一的横线，越往下越宽越淡 */
const GLINT: [number, number, number][] = [[3, 18, 1.6], [7, 30, 1.7], [11, 24, 1.6], [15, 40, 1.9], [20, 32, 1.8], [25, 50, 2], [31, 42, 1.9], [37, 60, 2.1]];
function Glint() {
  return (
    <svg className="glint" viewBox="0 0 80 40">
      {GLINT.map(([y, w, sw], i) => (
        <path key={i} d={`M${40 - w / 2} ${y}H${40 + w / 2}`} strokeWidth={sw} strokeOpacity={1 - i * 0.08} />
      ))}
    </svg>
  );
}

/** 一条海浪：SVG 平铺成一长条，横向平移一个周期循环（周期只能是 120 / 160 / 200，对应 styles.css 里的动画） */
function Wave({ fill, crest, period, h, amp, bottom, dur, rev }: {
  fill: string; crest: string; period: 120 | 160 | 200; h: number; amp: number; bottom: number; dur: number; rev?: boolean;
}) {
  const top = `M0 ${amp}Q${period / 4} 0 ${period / 2} ${amp}T${period} ${amp}`;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${period}' height='${h}' viewBox='0 0 ${period} ${h}' preserveAspectRatio='none'>`
    + `<path d='${top}V${h}H0Z' fill='${fill}'/><path d='${top}' fill='none' stroke='${crest}' stroke-opacity='.55' stroke-width='1'/></svg>`;
  const style: CSSProperties = {
    height: h, bottom, animationDuration: `${dur}s`,
    backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")`, backgroundSize: `${period}px ${h}px`,
  };
  return <i className={`wave p${period}${rev ? " rev" : ""}`} style={style} />;
}

/** 雷达：扫描线转一圈 3.6 s；亮点在扫描线扫过时闪一下（延迟 = 亮点所在角度 ÷ 360 × 3.6 s） */
const SWEEP_S = 3.6;
const BLIPS: Pt[] = [[68, 30], [30, 62], [58, 76]];
const blipStyle = ([x, y]: Pt): CSSProperties => {
  const deg = ((Math.atan2(x - 50, 50 - y) * 180) / Math.PI + 360) % 360;
  return { left: `${x}%`, top: `${y}%`, animationDelay: `${f1((deg / 360) * SWEEP_S)}s` };
};

export function Radar({ className = "", blips = true }: { className?: string; blips?: boolean }) {
  return (
    <span className={`radar ${className}`} aria-hidden="true">
      <i className="sweep" />
      {blips && BLIPS.map((b, i) => <i key={i} className="blip" style={blipStyle(b)} />)}
    </span>
  );
}

const ART: Record<Variant, ReactNode> = {
  sunset: (
    <>
      <i className="sky" />
      <i className="cloud c1" />
      <i className="cloud c2" />
      <i className="cloud c3" />
      <i className="sun" />
      <Warship />
      <i className="sea" />
      <Glint />
      <svg className="gull g1" viewBox="0 0 10 4"><path d="M0.5 3Q2.8 0 5 3Q7.2 0 9.5 3" /></svg>
      <svg className="gull g2" viewBox="0 0 10 4"><path d="M0.5 3Q2.8 0 5 3Q7.2 0 9.5 3" /></svg>
      <Wave fill="#5b3c78" crest="#ffc08f" period={120} h={9} amp={3} bottom={27} dur={16} />
      <svg className="island" viewBox="0 0 160 24" preserveAspectRatio="none"><path d="M0 24C30 10 70 4 112 6C132 7 150 10 160 12V24Z" /></svg>
      <Palm k="a" />
      <Palm k="b" />
      <Wave fill="#1d1f48" crest="#ffae84" period={160} h={12} amp={4} bottom={11} dur={13} rev />
      <Wave fill="#0f1531" crest="#f39a7b" period={200} h={14} amp={5} bottom={-1} dur={9} />
    </>
  ),
  radar: (
    <>
      <i className="sky" />
      <i className="stars" />
      <i className="stars s2" />
      <Warship />
      <i className="sea" />
      <Wave fill="#1a3a63" crest="#7fd8ff" period={120} h={9} amp={3} bottom={27} dur={16} />
      <Wave fill="#0c1d38" crest="#5effd6" period={160} h={12} amp={4} bottom={11} dur={12} rev />
      <Wave fill="#07111f" crest="#3fa9d8" period={200} h={14} amp={5} bottom={-1} dur={9} />
      <Radar />
    </>
  ),
  lighthouse: (
    <>
      <i className="sky" />
      <i className="stars" />
      <i className="stars s2" />
      <i className="moon" />
      <i className="sea" />
      <Glint />
      <i className="beam" />
      <Wave fill="#334a7e" crest="#cfd8ff" period={120} h={9} amp={3} bottom={27} dur={17} />
      <Wave fill="#16244b" crest="#a9b9ee" period={160} h={12} amp={4} bottom={11} dur={13} rev />
      <svg className="lighthouse" viewBox="0 0 60 100">
        <path className="rock" d="M0 100L3 90L12 84L22 86L30 80L42 83L52 79L60 86V100Z" />
        <path className="tower" d="M24.5 82L27 36H35L37.5 82Z" />
        <path className="band" d="M25.6 62H36.4L36.8 70H25.2ZM26.5 44H35.5L35.8 51H26.2Z" />
        <path className="deck" d="M23 36H39V33.5H23ZM25 25L31 19L37 25ZM30.4 19V16H31.6V19Z" />
        <path className="lamp" d="M26.5 33.5V25H35.5V33.5Z" />
      </svg>
      <i className="lamp-glow" />
      <Wave fill="#0b142b" crest="#7f93cf" period={200} h={14} amp={5} bottom={-1} dur={10} />
    </>
  ),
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
  return (
    <div className={`scene scene-${variant}`} ref={ref}>
      <div className="scene-art" aria-hidden="true">{ART[variant]}</div>
      <div className="scene-text">
        <b>{title}</b>
        <i>{tag}</i>
        {sub && <span>{sub}</span>}
      </div>
    </div>
  );
}
