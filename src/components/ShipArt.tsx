// 船图：俄服官网 vortex 舰船列表的大图（870×512 透明底的港口渲染图），直接从官网图片服务器加载，图不进仓库。
// 详情页顶部显示一张，点开全屏欣赏：双指缩放、拖动、双击放大 / 还原，电脑上可以用滚轮。
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type WheelEvent as RWheelEvent } from "react";
import { createPortal } from "react-dom";
import type { Ship } from "../data/types";

export const ART_HOST = "https://glossary.korabli.su/icons/vehicle/large/";
const MAX = 3; // 原图 870 px，放到 3 倍在手机上已经开始发虚

export function shipArtUrl(s: Pick<Ship, "idx" | "img">): string | null {
  return s.img && /^[0-9a-f]{64}$/.test(s.img) ? `${ART_HOST}${s.idx}_${s.img}.png` : null;
}

export function ShipArt({ ship, name }: { ship: Ship; name: string }) {
  const src = shipArtUrl(ship);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return null;
  return (
    <>
      <button type="button" className="ship-art" onClick={() => setOpen(true)} aria-label={`放大查看 ${name} 的船图`}>
        <img src={src} alt={name} width={870} height={512} loading="lazy" decoding="async" onError={() => setFailed(true)} />
        <span className="ship-art-hint">点按放大</span>
      </button>
      {open && <Lightbox src={src} alt={name} onClose={() => setOpen(false)} />}
    </>
  );
}

interface View { s: number; x: number; y: number }
type Pt = { x: number; y: number };

function Lightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const [v, setV] = useState<View>({ s: 1, x: 0, y: 0 });
  const [busy, setBusy] = useState(false); // 手指按着的时候不要过渡动画
  const stage = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const vr = useRef(v);
  vr.current = v;
  const pts = useRef(new Map<number, Pt>());
  const g = useRef<{ s0: number; x0: number; y0: number; d0: number; m0: Pt; moved: boolean } | null>(null);
  const tap = useRef<{ t: number; p: Pt } | null>(null);

  // Esc 只关大图，不连详情面板一起关（详情面板也在 window 上听 Esc）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopImmediatePropagation(); onClose(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  /** 相对舞台中心的坐标 */
  const rel = (e: { clientX: number; clientY: number }): Pt => {
    const r = stage.current!.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };
  /** 限制拖动范围：图片边缘不离开舞台；缩回 1 倍就居中 */
  const clamp = (n: View): View => {
    const s = Math.min(MAX, Math.max(1, n.s));
    if (s <= 1.01 || !stage.current || !img.current) return { s: 1, x: 0, y: 0 };
    const W = stage.current.clientWidth, H = stage.current.clientHeight;
    const w = img.current.clientWidth * s, h = img.current.clientHeight * s;
    const mx = Math.max(0, (w - W) / 2), my = Math.max(0, (h - H) / 2);
    return { s, x: Math.min(mx, Math.max(-mx, n.x)), y: Math.min(my, Math.max(-my, n.y)) };
  };
  /** 以 p 点为中心缩放到 s */
  const zoomAt = (p: Pt, s: number, from: View = vr.current): View => {
    const k = s / from.s;
    return { s, x: p.x - (p.x - from.x) * k, y: p.y - (p.y - from.y) * k };
  };

  const start = () => {
    const list = [...pts.current.values()];
    const cur = vr.current;
    if (list.length >= 2) {
      const [a, b] = list;
      g.current = { s0: cur.s, x0: cur.x, y0: cur.y, d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, moved: true };
    } else if (list.length === 1) {
      g.current = { s0: cur.s, x0: cur.x, y0: cur.y, d0: 0, m0: list[0], moved: false };
    }
  };

  const onDown = (e: RPointerEvent) => {
    stage.current?.setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, rel(e));
    setBusy(true);
    start();
  };
  const onMove = (e: RPointerEvent) => {
    if (!pts.current.has(e.pointerId) || !g.current) return;
    pts.current.set(e.pointerId, rel(e));
    const list = [...pts.current.values()];
    const st = g.current;
    if (list.length >= 2) {
      const [a, b] = list;
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const s = Math.min(MAX * 1.15, Math.max(0.85, st.s0 * Math.hypot(a.x - b.x, a.y - b.y) / st.d0));
      const k = s / st.s0;
      setV({ s, x: m.x - (st.m0.x - st.x0) * k, y: m.y - (st.m0.y - st.y0) * k });
    } else {
      const p = list[0];
      const dx = p.x - st.m0.x, dy = p.y - st.m0.y;
      if (Math.hypot(dx, dy) > 6) st.moved = true;
      if (st.moved && st.s0 > 1) setV({ s: st.s0, x: st.x0 + dx, y: st.y0 + dy });
    }
  };
  const onUp = (e: RPointerEvent) => {
    if (!pts.current.has(e.pointerId)) return;
    const p = pts.current.get(e.pointerId)!;
    pts.current.delete(e.pointerId);
    const wasTap = g.current && !g.current.moved && pts.current.size === 0;
    if (pts.current.size) { start(); if (g.current) g.current.moved = true; return; }
    g.current = null;
    setBusy(false);
    if (wasTap) {
      const now = Date.now();
      const last = tap.current;
      if (last && now - last.t < 320 && Math.hypot(p.x - last.p.x, p.y - last.p.y) < 30) {
        tap.current = null;
        setV(vr.current.s > 1.05 ? { s: 1, x: 0, y: 0 } : clamp(zoomAt(p, 2.2)));
        return;
      }
      tap.current = { t: now, p };
    }
    setV(clamp(vr.current));
  };
  const onWheel = (e: RWheelEvent) => {
    const p = rel(e);
    setV(clamp(zoomAt(p, vr.current.s * Math.exp(-e.deltaY / 400))));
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
          ref={img}
          src={src}
          alt={alt}
          draggable={false}
          style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})` }}
        />
      </div>
      <div className="art-bar">
        <div>
          <div className="art-name">{alt}</div>
          <div className="art-src">双指缩放 · 双击放大 · 图片来自俄服官网</div>
        </div>
        <button type="button" className="btn art-close" onClick={onClose}>关闭</button>
      </div>
    </div>,
    document.body,
  );
}
