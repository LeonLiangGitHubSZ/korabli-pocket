// 读取 public/data 下的静态数据（舰船、PR 期望值、更新时间）。离线时由 Service Worker 缓存提供。
import { useEffect, useState } from "react";
import type { Meta, Plate, PlateData, PrExpected, Ship, ShipData } from "./types";

export interface ShipStore {
  data: ShipData;
  ships: Ship[];
  byId: Map<number, Ship>;
  byKey: Map<string, Ship>;
}

const url = (p: string) => import.meta.env.BASE_URL + p;

async function getJSON<T>(path: string): Promise<T> {
  const r = await fetch(url(path));
  if (!r.ok) throw new Error(`${path}：HTTP ${r.status}`);
  return (await r.json()) as T;
}

let shipsP: Promise<ShipStore> | null = null;
export function loadShips(): Promise<ShipStore> {
  shipsP ??= getJSON<ShipData>("data/ships.json").then((data) => ({
    data,
    ships: data.ships,
    byId: new Map(data.ships.map((s) => [s.id, s])),
    byKey: new Map(data.ships.map((s) => [s.key, s])),
  }));
  shipsP.catch(() => (shipsP = null)); // 失败了下次重试
  return shipsP;
}

let prP: Promise<Map<number, PrExpected>> | null = null;
export function loadPrExpected(): Promise<Map<number, PrExpected>> {
  prP ??= getJSON<{ data: Record<string, PrExpected> }>("data/pr.json")
    .then((j) => new Map(Object.entries(j.data).map(([k, v]) => [Number(k), v])));
  prP.catch(() => (prP = null));
  return prP;
}

let platesP: Promise<Map<number, Plate[]>> | null = null;
/** 逐块装甲（约 1 MB，只有详情页用，第一次打开详情时才下载） */
export function loadPlates(): Promise<Map<number, Plate[]>> {
  platesP ??= getJSON<PlateData>("data/plates.json")
    .then((j) => new Map(Object.entries(j.ships).map(([k, v]) => [Number(k), v])));
  platesP.catch(() => (platesP = null));
  return platesP;
}

export const loadMeta = () => getJSON<Meta>("data/meta.json").catch(() => ({}) as Meta);

/** 通用的异步加载 hook */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []): { value?: T; error?: string } {
  const [state, setState] = useState<{ value?: T; error?: string }>({});
  useEffect(() => {
    let alive = true;
    fn().then(
      (value) => alive && setState({ value }),
      (e: unknown) => alive && setState({ error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}
