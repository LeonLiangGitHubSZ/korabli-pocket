export const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "★"];

export const tierLabel = (t: number) => ROMAN[t] ?? String(t);

/** 去掉多余的小数：1.50 → 1.5，2.00 → 2 */
export function num(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return String(Number(v.toFixed(digits)));
}

/** 带正负号：+4.1 / −1.6 / 0（核心区高度这类相对水线的数值） */
export function signed(v: number, digits = 1): string {
  const t = num(Math.abs(v), digits);
  if (t === "0") return "0";
  return v > 0 ? `+${t}` : `−${t}`;
}

/** 千位分隔：122306207 → 122,306,207 */
export function int(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return Math.round(v).toLocaleString("en-US");
}

/** 百分比：a / b */
export function pct(a: number, b: number, digits = 2): string {
  return b ? `${(a / b * 100).toFixed(digits)}%` : "—";
}

/** 平均值：a / b，按位数取整 */
export function avg(a: number, b: number, digits = 0): string {
  if (!b) return "—";
  return digits ? (a / b).toFixed(digits) : int(a / b);
}

/** 秒级时间戳 → 2026-12-16 */
export function date(ts: number): string {
  return new Date(ts * 1000).toLocaleDateString("sv-SE", { timeZone: "Asia/Shanghai" });
}

/** 毫秒时间戳 → 刚刚 / 5 分钟前 / 3 小时前 / 2 天前 */
export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, (now - ms) / 1000);
  if (s < 60) return "刚刚";
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
}
