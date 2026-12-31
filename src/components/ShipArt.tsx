// 船图：直接从官方图片服务器加载，图不进仓库。
//   - 插画：俄服官方商店（Armory）里金币船 / 特殊船商品的宣传图（2560×1440），只有在商店上架过的船才有（ships.json 的 art）。
//   - 新闻插画：俄服官网新闻的头图里人工核对过的（pipeline/news_art.json，1200×790），造船厂船、活动船多。
//   - 渲染图：官网 vortex 舰船列表的大图（870×512 透明底的港口渲染图），每艘船都有（ships.json 的 img）。
// 详情页顶部显示第一张（有插画先放插画），点开全屏欣赏：双指缩放、拖动、双击放大 / 还原、左右滑动换图，电脑上可以用滚轮和方向键。
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type WheelEvent as RWheelEvent } from "react";
import { createPortal } from "react-dom";
import type { Ship } from "../data/types";
import { portalRoot, toLocal } from "../lib/orient";

export const RENDER_HOST = "https://glossary.korabli.su/icons/vehicle/large/";
export const ARMORY_HOST = "https://ops-media.korabli.su/armory/images/";
export const NEWS_HOST = "https://cdn-static.korabli.su/media/image/";

export interface Slide { src: string; kind: "art" | "news" | "render" }

export function shipSlides(s: Pick<Ship, "idx" | "img" | "art" | "news">): Slide[] {
  const out: Slide[] = [];
  for (const a of [...(s.art ?? [])].reverse()) { // 新收的插画放前面
    if (/^[\w.-]+\.[0-9a-f]{32}\.jpg$/.test(a)) out.push({ src: ARMORY_HOST + a, kind: "art" });
  }
  for (const f of s.news ?? []) {
    if (/^[0-9a-f-]{36}\.(jpg|png)$/.test(f)) out.push({ src: NEWS_HOST + f, kind: "news" });
  }
  if (s.img && /^[0-9a-f]{64}$/.test(s.img)) out.push({ src: `${RENDER_HOST}${s.idx}_${s.img}.png`, kind: "render" });
  return out;
}

const KIND_ZH = { art: "官方商店插画", news: "官网新闻插画", render: "港口渲染图" } as const;

export function ShipArt({ ship, name }: { ship: Ship; name: string }) {
  const all = shipSlides(ship);
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => setFailed(new Set()), [ship.id]);
  const slides = all.filter((x) => !failed.has(x.src));
  const fail = (src: string) => setFailed((f) => new Set(f).add(src));
  if (!slides.length) return null;
  const first = slides[0];
  return (
    <>
      <button type="button" className={"ship-art " + first.kind} onClick={() => setOpen(0)} aria-label={`放大查看 ${name} 的船图`}>
        <img key={first.src} src={first.src} alt={name} loading="lazy" decoding="async" onError={() => fail(first.src)} />
        <span className="ship-art-hint">{slides.length > 1 ? `点按放大 · 共 ${slides.length} 张` : "点按放大"}</span>
      </button>
      {open != null && <Lightbox slides={slides} start={Math.min(open, slides.length - 1)} alt={name} onFail={fail} onClose={() => setOpen(null)} />}
    </>
  );
}

interface View { s: number; x: number; y: number }
type Pt = { x: number; y: number };
const ZERO: View = { s: 1, x: 0, y: 0 };

function Lightbox({ slides, start, alt, onFail, onClose }: { slides: Slide[]; start: number; alt: string; onFail: (src: string) => void; onClose: () => void }) {
  const [idx, setIdx] = useState(start);
  const [v, setV] = useState<View>(ZERO);
  const [busy, setBusy] = useState(false); // 手指按着的时候不要过渡动画
  const stage = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const vr = useRef(v);
  vr.current = v;
  const pts = useRef(new Map<number, Pt>());
  const g = useRef<{ s0: number; x0: number; y0: number; d0: number; m0: Pt; moved: boolean; swipe: boolean } | null>(null);
  const tap = useRef<{ t: number; p: Pt } | null>(null);
  const n = slides.length;
  const cur = slides[Math.min(idx, n - 1)];
  const go = (d: number) => { if (n > 1) { setIdx((i) => (i + d + n) % n); setV(ZERO); } };
  /** 最大放大倍数：插画原图 2560 px 可以放到 4 倍，渲染图 870 px 放到 3 倍就开始发虚 */
  const max = () => ((img.current?.naturalWidth ?? 0) >= 2000 ? 4 : 3);

  // Esc 只关大图，不连详情面板一起关（详情面板也在 window 上听 Esc）；左右方向键换图
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopImmediatePropagation(); onClose(); }
      else if (e.key === "ArrowLeft") go(-1);
      else if (e.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  /** 相对舞台中心的坐标（锁定竖屏转着的时候先换成页面里的方向） */
  const rel = (e: { clientX: number; clientY: number }): Pt => {
    const r = stage.current!.getBoundingClientRect();
    const p = toLocal(e.clientX, e.clientY), c = toLocal(r.left + r.width / 2, r.top + r.height / 2);
    return { x: p.x - c.x, y: p.y - c.y };
  };
  /** 限制拖动范围：图片边缘不离开舞台；缩回 1 倍就居中 */
  const clamp = (nv: View): View => {
    const s = Math.min(max(), Math.max(1, nv.s));
    if (s <= 1.01 || !stage.current || !img.current) return ZERO;
    const W = stage.current.clientWidth, H = stage.current.clientHeight;
    const w = img.current.clientWidth * s, h = img.current.clientHeight * s;
    const mx = Math.max(0, (w - W) / 2), my = Math.max(0, (h - H) / 2);
    return { s, x: Math.min(mx, Math.max(-mx, nv.x)), y: Math.min(my, Math.max(-my, nv.y)) };
  };
  /** 以 p 点为中心缩放到 s */
  const zoomAt = (p: Pt, s: number, from: View = vr.current): View => {
    const k = s / from.s;
    return { s, x: p.x - (p.x - from.x) * k, y: p.y - (p.y - from.y) * k };
  };

  const begin = () => {
    const list = [...pts.current.values()];
    const c = vr.current;
    if (list.length >= 2) {
      const [a, b] = list;
      g.current = { s0: c.s, x0: c.x, y0: c.y, d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, moved: true, swipe: false };
    } else if (list.length === 1) {
      g.current = { s0: c.s, x0: c.x, y0: c.y, d0: 0, m0: list[0], moved: false, swipe: false };
    }
  };

  const onDown = (e: RPointerEvent) => {
    stage.current?.setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, rel(e));
    setBusy(true);
    begin();
  };
  const onMove = (e: RPointerEvent) => {
    if (!pts.current.has(e.pointerId) || !g.current) return;
    pts.current.set(e.pointerId, rel(e));
    const list = [...pts.current.values()];
    const st = g.current;
    if (list.length >= 2) {
      const [a, b] = list;
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const s = Math.min(max() * 1.15, Math.max(0.85, st.s0 * Math.hypot(a.x - b.x, a.y - b.y) / st.d0));
      const k = s / st.s0;
      st.swipe = false;
      setV({ s, x: m.x - (st.m0.x - st.x0) * k, y: m.y - (st.m0.y - st.y0) * k });
    } else {
      const p = list[0];
      const dx = p.x - st.m0.x, dy = p.y - st.m0.y;
      if (Math.hypot(dx, dy) > 6) st.moved = true;
      if (!st.moved) return;
      if (st.s0 > 1.01) setV({ s: st.s0, x: st.x0 + dx, y: st.y0 + dy });
      else if (n > 1) { st.swipe = true; setV({ s: 1, x: dx, y: 0 }); } // 没放大时横着拖 = 换图
    }
  };
  const onUp = (e: RPointerEvent) => {
    if (!pts.current.has(e.pointerId)) return;
    const p = pts.current.get(e.pointerId)!;
    pts.current.delete(e.pointerId);
    const st = g.current;
    const wasTap = st && !st.moved && pts.current.size === 0;
    if (pts.current.size) { begin(); if (g.current) g.current.moved = true; return; }
    g.current = null;
    setBusy(false);
    if (st?.swipe) {
      const W = stage.current?.clientWidth ?? 400;
      const dx = vr.current.x;
      if (Math.abs(dx) > Math.min(90, W * 0.18)) go(dx < 0 ? 1 : -1);
      else setV(ZERO);
      return;
    }
    if (wasTap) {
      const now = Date.now();
      const last = tap.current;
      if (last && now - last.t < 320 && Math.hypot(p.x - last.p.x, p.y - last.p.y) < 30) {
        tap.current = null;
        setV(vr.current.s > 1.05 ? ZERO : clamp(zoomAt(p, 2.2)));
        return;
      }
      tap.current = { t: now, p };
    }
    setV(clamp(vr.current));
  };
  const onWheel = (e: RWheelEvent) => {
    setV(clamp(zoomAt(rel(e), vr.current.s * Math.exp(-e.deltaY / 400))));
  };

  return createPortal(
    <div className="art-box" role="dialog" aria-modal="true" aria-label={alt}>
      <div
        ref={stage}
        className={"art-stage" + (busy ? " busy" : "")}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={onWheel}
      >
        <img
          key={cur.src}
          ref={img}
          src={cur.src}
          alt={`${alt} · ${KIND_ZH[cur.kind]}`}
          draggable={false}
          onError={() => onFail(cur.src)}
          style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})` }}
        />
        {n > 1 && (
          <>
            <button type="button" className="art-nav prev" aria-label="上一张" onPointerDown={(e) => e.stopPropagation()} onClick={() => go(-1)}>‹</button>
            <button type="button" className="art-nav next" aria-label="下一张" onPointerDown={(e) => e.stopPropagation()} onClick={() => go(1)}>›</button>
          </>
        )}
      </div>
      <div className="art-bar">
        <div>
          <div className="art-name">{alt}{n > 1 && <span className="art-count">{idx + 1} / {n}</span>}</div>
          <div className="art-src">{KIND_ZH[cur.kind]} · 双指缩放 · 双击放大{n > 1 ? " · 左右滑动换图" : ""}</div>
        </div>
        <button type="button" className="btn art-close" onClick={onClose}>关闭</button>
      </div>
    </div>,
    portalRoot(),
  );
}
