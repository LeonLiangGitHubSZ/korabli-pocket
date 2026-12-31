// 锁定竖屏（2026-12-31 主人要求“不想页面随着横竖变化，可以锁住”）。
// iPhone 不给网页应用锁方向的接口（manifest 的 orientation、screen.orientation.lock 在 iOS 上都不生效），
// 所以开着这个开关、手机横过来时，把整页放进一个反向转 90° 的框（#kp-frame）里，框里自己滚动（#kp-scroll），
// 看起来和竖着拿一样。只在触屏设备、且屏幕确实转了 ±90° 时才转：电脑上把窗口拉宽不会误转。
import { useLayoutEffect, useRef, useState } from "react";
import { load, save } from "./storage";

export const FRAME_ID = "kp-frame";
export const SCROLL_ID = "kp-scroll";
const KEY = "lockPortrait";

export const lockPortraitSaved = () => load<boolean>(KEY, true);
export const saveLockPortrait = (on: boolean) => save(KEY, on);

/** 屏幕相对竖屏转了多少度：90 = 顶边朝左（逆时针横过来），-90 = 顶边朝右，其余 0。
 *  先看 window.orientation（iOS 和安卓都有，含义明确），没有再看 screen.orientation.angle。 */
export function screenAngle(): number {
  const wo = (window as { orientation?: unknown }).orientation;
  let a = typeof wo === "number" ? wo : typeof screen !== "undefined" && screen.orientation ? screen.orientation.angle : 0;
  a = ((a % 360) + 360) % 360;
  return a === 90 ? 90 : a === 270 ? -90 : 0;
}

/** 当前页面的滚动容器：转着的时候是 #kp-scroll，平时是整个窗口 */
export function scrollToTop() {
  window.scrollTo(0, 0);
  document.getElementById(SCROLL_ID)?.scrollTo(0, 0);
}

/** 屏幕坐标（clientX / clientY）换成页面里的坐标：转着的时候手指的方向要跟着转回来（全屏看图的缩放、拖动、滑动换图用） */
export function toLocal(x: number, y: number): { x: number; y: number } {
  const c = document.documentElement.classList;
  if (c.contains("kp-rot-l")) return { x: window.innerHeight - y, y: x }; // 页面 (x, y) 在屏幕上是 (y, H − x)
  if (c.contains("kp-rot-r")) return { x: y, y: window.innerWidth - x }; // 页面 (x, y) 在屏幕上是 (W − y, x)
  return { x, y };
}

/** 弹出层（全屏看图等）挂到哪里：转着的时候要挂进 #kp-frame 才会一起转 */
export const portalRoot = () => document.getElementById(FRAME_ID) ?? document.body;

/** 根据开关和屏幕方向切换 html 上的 kp-rot / kp-rot-l / kp-rot-r，返回现在转了多少度 */
export function useOrientationLock(on: boolean): number {
  const [rot, setRot] = useState(0);
  const cur = useRef(0);
  useLayoutEffect(() => {
    const html = document.documentElement;
    const apply = () => {
      const w = window.innerWidth, h = window.innerHeight;
      html.style.setProperty("--vw", `${w}px`);
      html.style.setProperty("--vh", `${h}px`);
      const a = screenAngle();
      const touch = window.matchMedia?.("(pointer: coarse)").matches ?? false;
      const r = on && touch && w > h && a !== 0 ? a : 0;
      if (r === cur.current) return;
      // 换滚动容器时把滚动位置带过去，不然一转屏就回到顶上
      const sc = document.getElementById(SCROLL_ID);
      const y = cur.current ? sc?.scrollTop ?? 0 : window.scrollY;
      cur.current = r;
      html.classList.toggle("kp-rot", r !== 0);
      html.classList.toggle("kp-rot-l", r === 90);
      html.classList.toggle("kp-rot-r", r === -90);
      requestAnimationFrame(() => {
        if (r) sc?.scrollTo(0, y);
        else window.scrollTo(0, y);
      });
      setRot(r);
    };
    apply();
    // iOS 先发 orientationchange、窗口尺寸稍后才变：过一会儿再量一次
    const later = () => window.setTimeout(apply, 350);
    window.addEventListener("resize", apply);
    window.addEventListener("orientationchange", apply);
    window.addEventListener("orientationchange", later);
    screen.orientation?.addEventListener?.("change", apply);
    return () => {
      window.removeEventListener("resize", apply);
      window.removeEventListener("orientationchange", apply);
      window.removeEventListener("orientationchange", later);
      screen.orientation?.removeEventListener?.("change", apply);
    };
  }, [on]);
  return rot;
}
