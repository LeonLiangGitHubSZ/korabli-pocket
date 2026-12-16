// 本机存储（localStorage），键统一加 kp. 前缀
export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem("kp." + key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown) {
  try {
    if (value === undefined) localStorage.removeItem("kp." + key);
    else localStorage.setItem("kp." + key, JSON.stringify(value));
  } catch {
    // 存储满了或被禁用：不影响使用
  }
}
