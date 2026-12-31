// 页面顶部的横幅（纯装饰），三张写实风格的海景插画，全部自己用路径和渐变画，不用游戏素材：
//   对比页 sunset = 海上落日：分层晚霞、太阳光晕、按透视排列的波纹和阳光反光、海平线上的战舰剪影、右边两棵椰树（逆光轮廓）
//   战绩页 night  = 夜海：星空、月亮和月光反光、远处亮着灯的船，右边一台雷达
//   关于页 lighthouse = 蓝调时刻的灯塔：岬角礁石、灯塔（受光面 + 红色环带）、旋转的光束、拍岸的浪
// 2026-12-31 主人说之前那版“做出的感觉卡通”（元素没问题，是画得粗糙），所以这版重在细节：
//   多段渐变、柔光（径向渐变，不用模糊滤镜）、按透视变化的间距和大小、逆光轮廓、一层很淡的颗粒。
// 椰树叶片、星星、波纹、反光都用固定种子的随机数生成，每次渲染一样。
// 动画只改 transform / opacity；横幅滚出屏幕时暂停；系统开了“减弱动态效果”时不动（styles.css）
import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";

type Variant = "sunset" | "night" | "lighthouse";
type Pt = [number, number];

const W = 400, H = 96, HY = 62; // 画布 400×96，海平线 y = 62
const f1 = (v: number) => Math.round(v * 10) / 10;

/** 固定种子的随机数（mulberry32） */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 海面波纹（暗的波谷 + 亮的波峰）：离海平线越远间距越大、线越长 */
function waves(seed: number, crest: string, trough: string) {
  const r = rng(seed);
  let dark = "", light = "";
  for (let j = 0; j < 26; j++) {
    const t = (j + 0.5) / 26, y = HY + 1 + (H - HY) * Math.pow(t, 1.5);
    const n = 5 + Math.floor(r() * 4);
    for (let k = 0; k < n; k++) {
      const x = r() * W, len = (3 + r() * 14) * (0.4 + t * 1.8), seg = `M${f1(x)} ${f1(y)}h${f1(len)}`;
      if (r() < 0.55) dark += seg; else light += seg;
    }
  }
  return (
    <g>
      <path d={dark} stroke={trough} strokeWidth={0.8} />
      <path d={light} stroke={crest} strokeWidth={0.5} />
    </g>
  );
}

/** 太阳 / 月亮在海面上的反光：一条竖直的碎光带，越近越宽、碎片越大；分两组交替闪烁 */
function glitter(seed: number, cx: number, color: string, spread0: number, spread1: number, alpha = 0.75) {
  const r = rng(seed);
  const groups = ["", ""];
  for (let j = 0; j < 30; j++) {
    const t = j / 29, y = HY + 0.8 + (H - HY) * Math.pow(t, 1.4);
    const spread = spread0 + (spread1 - spread0) * t, n = 2 + Math.floor(t * 7 + r() * 2);
    for (let k = 0; k < n; k++) {
      const g = (r() + r() + r() - 1.5) / 1.5; // 近似正态，集中在中间
      const x = cx + g * spread, w = (0.8 + r() * 3.4) * (0.5 + t * 1.6);
      groups[k % 2] += `M${f1(x - w / 2)} ${f1(y)}h${f1(w)}`;
    }
  }
  return (
    <g stroke={color} strokeLinecap="round" opacity={alpha}>
      <path className="tw a" d={groups[0]} strokeWidth={0.55} />
      <path className="tw b" d={groups[1]} strokeWidth={0.55} />
    </g>
  );
}

/** 星星：大小、亮度随机，越靠海平线越淡；三分之一会慢慢闪 */
function stars(seed: number, n: number, maxY: number) {
  const r = rng(seed);
  const out: ReactNode[] = [];
  for (let i = 0; i < n; i++) {
    const x = r() * W, y = r() * maxY, s = r();
    out.push(<circle key={i} className={i % 3 === 0 ? `tw ${i % 2 ? "a" : "b"}` : undefined} cx={f1(x)} cy={f1(y)} r={f1(0.25 + s * s * 0.65)} opacity={f1((0.35 + s * 0.65) * (1 - (y / maxY) * 0.6))} />);
  }
  return <g fill="#e8eefc">{out}</g>;
}

/** 椰树：弯曲变细的树干（向光一侧描一道暖色轮廓）+ 一圈下垂的羽状叶（主脉 + 两侧小叶） */
function palm(seed: number, bx: number, by: number, h: number, lean: number, rim: string) {
  const r = rng(seed);
  const top: Pt = [bx + lean, by - h], ctl: Pt = [bx + lean * 0.15, by - h * 0.55];
  const q = (t: number): Pt => [
    (1 - t) * (1 - t) * bx + 2 * (1 - t) * t * ctl[0] + t * t * top[0],
    (1 - t) * (1 - t) * by + 2 * (1 - t) * t * ctl[1] + t * t * top[1],
  ];
  const left: Pt[] = [], right: Pt[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16, [x, y] = q(t), [x2, y2] = q(Math.min(1, t + 0.01));
    const dx = x2 - x, dy = y2 - y, l = Math.hypot(dx, dy) || 1, w = 2.1 - 1.2 * t + (i % 3 === 0 ? 0.15 : 0); // 一节一节微微鼓起
    left.push([x - (dy / l) * w, y + (dx / l) * w]);
    right.push([x + (dy / l) * w, y - (dx / l) * w]);
  }
  const trunk = "M" + [...left, ...[...right].reverse()].map(([x, y]) => `${f1(x)} ${f1(y)}`).join("L") + "Z";
  const rimD = "M" + left.map(([x, y]) => `${f1(x + 0.3)} ${f1(y)}`).join("L");

  let spines = "", leaves = "";
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a = Math.PI + (i / (n - 1)) * Math.PI + (r() - 0.5) * 0.25; // 从左到右扇形展开
    const L = 15 + r() * 9, dx = Math.cos(a), dy = Math.sin(a);
    const droop = L * (0.35 + 0.35 * (1 - Math.abs(dy))); // 越平伸的叶子垂得越厉害
    const p0 = top, p1: Pt = [top[0] + dx * L * 0.55, top[1] + dy * L * 0.55 - L * 0.12], p2: Pt = [top[0] + dx * L, top[1] + dy * L * 0.5 + droop];
    spines += `M${f1(p0[0])} ${f1(p0[1])}Q${f1(p1[0])} ${f1(p1[1])} ${f1(p2[0])} ${f1(p2[1])}`;
    for (let k = 2; k <= 13; k++) {
      const t = k / 14;
      const x = (1 - t) * (1 - t) * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0];
      const y = (1 - t) * (1 - t) * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1];
      const tx = 2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]), ty = 2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
      const tl = Math.hypot(tx, ty) || 1, ux = tx / tl, uy = ty / tl;
      const ll = (5.5 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 1) * (0.8 + r() * 0.4);
      for (const s of [1, -1]) {
        // 小叶朝前斜约 43° 再往下垂一点
        const c = Math.cos(0.75), sn = Math.sin(0.75) * s;
        const lx = ux * c - uy * sn, ly = ux * sn + uy * c + 0.55;
        const m = Math.hypot(lx, ly);
        leaves += `M${f1(x)} ${f1(y)}l${f1((lx / m) * ll)} ${f1((ly / m) * ll)}`;
      }
    }
  }
  const style = { transformOrigin: `${f1(top[0])}px ${f1(top[1])}px`, animationDelay: `${-(seed % 5)}s` } as CSSProperties;
  return (
    <g>
      <path d={trunk} />
      <path d={rimD} fill="none" stroke={rim} strokeWidth={0.5} />
      <g className="sway" style={style}>
        <path d={spines} fill="none" stroke="#06070b" strokeWidth={0.9} />
        <path d={leaves} fill="none" stroke="#06070b" strokeWidth={0.55} strokeLinecap="round" />
        <circle cx={f1(top[0] - 1.2)} cy={f1(top[1] + 1.6)} r={1.1} />
        <circle cx={f1(top[0] + 1)} cy={f1(top[1] + 1.9)} r={1} />
      </g>
    </g>
  );
}

/** 海平线上的战舰剪影（长约 48、高约 10；示意，不是哪艘真船），船头朝右 */
const WARSHIP = "M0 0L2.5-2.6H9V-3.6H13.4V-2.6H15.5V-4.4H18V-6.2H19.6V-10H20.4V-6.2H22.6V-4.4H24.2L24.9-7.6H27.1L27.6-4.4H30V-2.6H33V-3.8H37.4V-2.6H44.5L48-1.6L46.2 0ZM9-3.2H5.4V-2.9H9ZM37.4-3.4H40.6V-3.1H37.4Z";

/** 颗粒：一层很淡的噪点，压掉矢量图的“塑料感”（静态，不参与动画） */
function Grain({ id }: { id: string }) {
  return (
    <filter id={id} x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" stitchTiles="stitch" />
      <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .5 0" />
    </filter>
  );
}
const grainRect = (id: string) => <rect className="grain" width={W} height={H} filter={`url(#${id})`} />;

function Sunset() {
  const sx = 286;
  return (
    <svg className="art" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMaxYMax slice">
      <defs>
        <linearGradient id="ss-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0f1322" />
          <stop offset=".3" stopColor="#272338" />
          <stop offset=".55" stopColor="#5a3443" />
          <stop offset=".78" stopColor="#b2603f" />
          <stop offset=".93" stopColor="#e39a55" />
          <stop offset="1" stopColor="#f2bd74" />
        </linearGradient>
        <radialGradient id="ss-glow" cx={sx} cy={HY} r="150" gradientUnits="userSpaceOnUse" gradientTransform={`translate(${sx} ${HY}) scale(1 .42) translate(${-sx} ${-HY})`}>
          <stop offset="0" stopColor="#ffd9a0" stopOpacity=".85" />
          <stop offset=".18" stopColor="#f6a860" stopOpacity=".45" />
          <stop offset=".55" stopColor="#c86a45" stopOpacity=".12" />
          <stop offset="1" stopColor="#c86a45" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="ss-sun" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#fff6e2" />
          <stop offset=".7" stopColor="#ffe0a6" />
          <stop offset="1" stopColor="#f8b868" />
        </radialGradient>
        <linearGradient id="ss-cloud" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a1f33" stopOpacity=".75" />
          <stop offset=".65" stopColor="#5b3442" stopOpacity=".55" />
          <stop offset="1" stopColor="#f0a065" stopOpacity=".7" />
        </linearGradient>
        <linearGradient id="ss-sea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7a4a45" />
          <stop offset=".25" stopColor="#3b2a35" />
          <stop offset="1" stopColor="#0c0f18" />
        </linearGradient>
        <radialGradient id="ss-refl" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#ffc27e" stopOpacity=".55" />
          <stop offset="1" stopColor="#ffc27e" stopOpacity="0" />
        </radialGradient>
        <clipPath id="ss-seaclip"><rect y={HY} width={W} height={H - HY} /></clipPath>
        <Grain id="ss-grain" />
      </defs>
      <rect width={W} height={HY} fill="url(#ss-sky)" />
      <rect width={W} height={HY} fill="url(#ss-glow)" />
      {/* 晚霞：几条拉长的云，底边被夕阳照亮 */}
      <g fill="url(#ss-cloud)">
        <ellipse cx="236" cy="38" rx="58" ry="2.2" />
        <ellipse cx="318" cy="44" rx="44" ry="1.6" />
        <ellipse cx="170" cy="30" rx="70" ry="1.8" opacity=".7" />
        <ellipse cx="350" cy="27" rx="38" ry="1.3" opacity=".6" />
        <ellipse cx="262" cy="51" rx="30" ry="1.1" opacity=".8" />
      </g>
      <circle cx={sx} cy={HY - 2} r="9" fill="url(#ss-sun)" />
      {/* 远山：海平线上一道很淡的岸线（大气透视，颜色接近天空） */}
      <path d={`M0 ${HY}V${HY - 3}Q30 ${HY - 6} 62 ${HY - 3.5}T128 ${HY - 2}L150 ${HY}Z`} fill="#6e4048" opacity=".7" />
      <rect y={HY} width={W} height={H - HY} fill="url(#ss-sea)" />
      <rect y={HY} width={W} height={H - HY} fill="url(#ss-glow)" opacity=".5" />
      <ellipse cx={sx} cy={HY} rx="30" ry={H - HY} fill="url(#ss-refl)" clipPath="url(#ss-seaclip)" />
      {waves(7, "rgba(255,196,140,.14)", "rgba(10,8,16,.35)")}
      {glitter(3, sx, "#ffd8a0", 3, 46)}
      {/* 战舰剪影 + 水里很淡的倒影 */}
      <g transform={`translate(178 ${HY})`} fill="#2b1c27">
        <path d={WARSHIP} />
        <path d={WARSHIP} transform="scale(1 -.5)" opacity=".25" />
      </g>
      {/* 右下角沙地 + 两棵椰树（逆光剪影） */}
      <path d={`M330 ${H}Q352 ${H - 9} 376 ${H - 10}T${W} ${H - 13}V${H}Z`} fill="#07080c" />
      <g fill="#07080c">
        {palm(11, 364, H - 9, 64, -16, "rgba(255,170,100,.45)")}
        {palm(5, 384, H - 12, 50, -6, "rgba(255,170,100,.35)")}
      </g>
      {grainRect("ss-grain")}
    </svg>
  );
}

function Night() {
  const mx = 246, my = 20;
  return (
    <svg className="art" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMaxYMax slice">
      <defs>
        <linearGradient id="nt-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#04060c" />
          <stop offset=".55" stopColor="#0b1424" />
          <stop offset="1" stopColor="#1d2c40" />
        </linearGradient>
        <radialGradient id="nt-glow" cx={mx} cy={my} r="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#dfe8f5" stopOpacity=".35" />
          <stop offset=".25" stopColor="#9fb3cc" stopOpacity=".12" />
          <stop offset="1" stopColor="#9fb3cc" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="nt-moon" cx=".42" cy=".4" r=".6">
          <stop offset="0" stopColor="#fbf8ee" />
          <stop offset=".8" stopColor="#e5e0cf" />
          <stop offset="1" stopColor="#c9c3b0" />
        </radialGradient>
        <linearGradient id="nt-sea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1a2638" />
          <stop offset="1" stopColor="#05080e" />
        </linearGradient>
        <Grain id="nt-grain" />
      </defs>
      <rect width={W} height={HY} fill="url(#nt-sky)" />
      {stars(21, 90, HY - 6)}
      <rect width={W} height={HY} fill="url(#nt-glow)" />
      <circle cx={mx} cy={my} r="5.2" fill="url(#nt-moon)" />
      <g fill="#b9b3a1" opacity=".35">
        <circle cx={mx + 1.5} cy={my - 1} r="1.1" />
        <circle cx={mx - 1.8} cy={my + 1.6} r=".8" />
        <circle cx={mx + 0.6} cy={my + 2.4} r=".5" />
      </g>
      {/* 月亮前面一道很淡的薄云 */}
      <ellipse cx={mx - 10} cy={my + 7} rx="40" ry="1.4" fill="#2a3a50" opacity=".55" />
      <rect y={HY} width={W} height={H - HY} fill="url(#nt-sea)" />
      {waves(17, "rgba(170,195,225,.10)", "rgba(0,0,0,.35)")}
      {glitter(9, mx, "#cfdcec", 2, 30, 0.55)}
      {/* 远处的船：剪影 + 几盏灯（桅灯慢慢闪）+ 灯在水里的倒影 */}
      <g transform={`translate(132 ${HY})`}>
        <path d={WARSHIP} fill="#03050a" />
        <g fill="#ffd78a">
          <circle cx="20" cy="-10.4" r=".55" className="tw a" />
          <circle cx="16" cy="-4.9" r=".35" />
          <circle cx="23" cy="-4.9" r=".35" />
          <circle cx="40" cy="-2" r=".3" opacity=".8" />
        </g>
        <path d="M20 1.5v6M16 1v3.5M23 1v3.5" stroke="#ffd78a" strokeWidth=".4" opacity=".25" />
      </g>
      {grainRect("nt-grain")}
    </svg>
  );
}

function Lighthouse() {
  const lx = 364, ly = 26; // 灯的位置
  const ridge = `M304 ${HY + 4}Q318 ${HY - 2} 330 ${HY - 4}L344 ${HY - 12}Q352 ${HY - 16} 360 ${HY - 15}L374 ${HY - 14}Q388 ${HY - 12} ${W} ${HY - 18}`;
  return (
    <svg className="art" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMaxYMax slice">
      <defs>
        <linearGradient id="lh-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#070b16" />
          <stop offset=".45" stopColor="#14223a" />
          <stop offset=".8" stopColor="#30496a" />
          <stop offset="1" stopColor="#5f7894" />
        </linearGradient>
        <radialGradient id="lh-lamp" cx={lx} cy={ly} r="34" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff1c4" stopOpacity=".9" />
          <stop offset=".15" stopColor="#ffd98a" stopOpacity=".4" />
          <stop offset="1" stopColor="#ffd98a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="lh-beam" x1="1" y1="0" x2="0" y2="0">
          <stop offset="0" stopColor="#fff0c2" stopOpacity=".55" />
          <stop offset=".5" stopColor="#ffe3a0" stopOpacity=".16" />
          <stop offset="1" stopColor="#ffe3a0" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="lh-tower" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#5e6b7a" />
          <stop offset=".45" stopColor="#c9d0d8" />
          <stop offset="1" stopColor="#3a4452" />
        </linearGradient>
        <linearGradient id="lh-band" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#4a1f1f" />
          <stop offset=".45" stopColor="#9a3d36" />
          <stop offset="1" stopColor="#331616" />
        </linearGradient>
        <linearGradient id="lh-sea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2a3d56" />
          <stop offset="1" stopColor="#060a12" />
        </linearGradient>
        <Grain id="lh-grain" />
      </defs>
      <rect width={W} height={HY} fill="url(#lh-sky)" />
      {stars(33, 50, 34)}
      <rect y={HY} width={W} height={H - HY} fill="url(#lh-sea)" />
      {waves(29, "rgba(190,210,235,.12)", "rgba(0,0,0,.3)")}
      {/* 光束：scaleX 从 1 到 -1 模拟灯转过来又转过去；转到正对镜头（光束最短）时灯最亮 */}
      <g className="beam" style={{ transformOrigin: `${lx}px ${ly}px` } as CSSProperties}>
        <path d={`M${lx} ${ly - 1.2}L${lx - 250} ${ly - 13}V${ly + 11}L${lx} ${ly + 1.2}Z`} fill="url(#lh-beam)" />
      </g>
      <circle className="lamp-glow" cx={lx} cy={ly} r="34" fill="url(#lh-lamp)" />
      {/* 岬角：近处的礁石，顶边描一道冷色轮廓光 */}
      <path d={`M300 ${H}L${ridge.slice(1)}V${H}Z`} fill="#05080e" />
      <path d={ridge} fill="none" stroke="rgba(150,180,215,.35)" strokeWidth=".6" />
      <path d={`M312 ${HY + 6}l6 9M326 ${HY}l4 12l-3 10M342 ${HY - 8}l5 14l-2 12M358 ${HY - 12}l2 10l6 9M378 ${HY - 11}l-3 14l4 10M392 ${HY - 14}l2 12`} fill="none" stroke="rgba(130,160,200,.07)" strokeWidth=".5" strokeLinejoin="round" />
      {/* 拍岸的浪 */}
      <path className="tw a" d={`M296 ${HY + 6}q4-1.4 8 0M290 ${HY + 9}q5-1.6 10 0M298 ${HY + 13}q4-1 7 0`} fill="none" stroke="rgba(215,228,245,.45)" strokeWidth=".6" strokeLinecap="round" />
      {/* 灯塔：塔身（左亮右暗的圆柱）、两道红环、看台和栏杆、灯室、圆顶 */}
      <path d={`M${lx - 4.4} ${HY - 15}L${lx - 2.9} ${ly + 5}H${lx + 2.9}L${lx + 4.4} ${HY - 15}Z`} fill="url(#lh-tower)" />
      <path d={`M${lx - 3.95} ${HY - 21}L${lx - 3.6} ${HY - 25}H${lx + 3.6}L${lx + 3.95} ${HY - 21}ZM${lx - 3.35} ${ly + 13}L${lx - 3.1} ${ly + 9}H${lx + 3.1}L${lx + 3.35} ${ly + 13}Z`} fill="url(#lh-band)" />
      <path d={`M${lx - 4.4} ${ly + 5}h8.8v1.2h-8.8z`} fill="#1a2230" />
      <path d={`M${lx - 4} ${ly + 5}v-1.6M${lx - 2} ${ly + 5}v-1.6M${lx + 2} ${ly + 5}v-1.6M${lx + 4} ${ly + 5}v-1.6M${lx - 4.2} ${ly + 3.4}h8.4`} stroke="#1a2230" strokeWidth=".4" />
      <rect x={lx - 2.3} y={ly - 1.8} width="4.6" height="5.2" fill="#ffe9b0" />
      <path d={`M${lx - 2.3} ${ly - 1.8}v5.2M${lx} ${ly - 1.8}v5.2M${lx + 2.3} ${ly - 1.8}v5.2`} stroke="#2a2a2a" strokeWidth=".35" />
      <path d={`M${lx - 3} ${ly - 1.8}Q${lx} ${ly - 6} ${lx + 3} ${ly - 1.8}ZM${lx} ${ly - 5}v-1.6`} fill="#141a24" stroke="#141a24" strokeWidth=".4" />
      {grainRect("lh-grain")}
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

/** 方位刻度：外圈每 10° 一格、每 30° 长一点 */
function Bearings({ r }: { r: number }) {
  const out: ReactNode[] = [];
  for (let d = 0; d < 360; d += 10) {
    const a = ((d - 90) * Math.PI) / 180, l = d % 30 === 0 ? 5 : 2.5;
    out.push(<line key={d} x1={f1(50 + Math.cos(a) * r)} y1={f1(50 + Math.sin(a) * r)} x2={f1(50 + Math.cos(a) * (r - l))} y2={f1(50 + Math.sin(a) * (r - l))} />);
  }
  return <g>{out}</g>;
}

export function Radar({ className = "", blips = true, scale = false }: { className?: string; blips?: boolean; scale?: boolean }) {
  return (
    <span className={`radar ${className}`} aria-hidden="true">
      {scale && <svg className="radar-scale" viewBox="0 0 100 100"><Bearings r={49} /></svg>}
      <i className="sweep" />
      {blips && BLIPS.map((b, i) => <i key={i} className="blip" style={blipStyle(b)} />)}
    </span>
  );
}

const ART: Record<Variant, () => ReactNode> = {
  sunset: () => <Sunset />,
  night: () => <><Night /><Radar className="scene-radar" scale /></>,
  lighthouse: () => <Lighthouse />,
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
      <div className="scene-art" aria-hidden="true">{ART[variant]()}</div>
      <div className="scene-text">
        <i>{tag}</i>
        <b>{title}</b>
        {sub && <span>{sub}</span>}
      </div>
    </div>
  );
}
