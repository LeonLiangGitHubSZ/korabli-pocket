// 战绩数据：俄服官网接口 vortex（不用密钥，允许网页直接调用）+ yuyuko 单船榜
import { load, save } from "../lib/storage";

const VX = "https://vortex.korabli.su/api";
const YUYUKO = "https://v3-api.wows.shinoaki.com/public/rank/yuyuko_ship/ru";

/** 官网接口返回的一组统计（账号某模式的合计，或某艘船某模式的合计） */
export type RawStats = Record<string, number | undefined>;

export interface AccountInfo {
  id: number;
  name: string;
  createdAt?: number;
  lastBattle?: number;
  hidden?: boolean;
  /** 各模式的账号合计：pvp、pvp_solo、rank_solo、rating、pve…… */
  stats: Record<string, RawStats>;
}

/** 有逐船数据的模式（军团战 clan 只有账号合计） */
export const MODES: { key: string; label: string }[] = [
  { key: "pvp", label: "随机战" },
  { key: "pvp_solo", label: "单野" },
  { key: "pvp_div2", label: "2 人分队" },
  { key: "pvp_div3", label: "3 人分队" },
  { key: "rank", label: "排位战" },
  { key: "rating", label: "评级战" },
  { key: "pve", label: "联合作战" },
  { key: "oper_mm", label: "行动" },
  { key: "brawl", label: "对决" },
];

async function getJSON<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as T;
}

export async function searchAccount(name: string): Promise<{ id: number; name: string; hidden: boolean }[]> {
  const j = await getJSON<{ data?: { spa_id: number; name: string; hidden: boolean }[] }>(
    `${VX}/accounts/search/autocomplete/${encodeURIComponent(name)}/`,
  );
  return (j.data ?? []).map((a) => ({ id: a.spa_id, name: a.name, hidden: a.hidden }));
}

export async function fetchAccount(id: number): Promise<AccountInfo> {
  const j = await getJSON<{ data: Record<string, { name: string; created_at?: number; hidden_profile?: boolean; statistics?: Record<string, RawStats> }> }>(
    `${VX}/accounts/${id}/`,
  );
  const a = j.data[String(id)];
  if (!a) throw new Error("没有找到这个账号");
  const stats = a.statistics ?? {};
  return {
    id,
    name: a.name,
    createdAt: a.created_at,
    lastBattle: (stats.basic?.last_battle_time as number | undefined) ?? undefined,
    hidden: a.hidden_profile || !Object.keys(stats).length,
    stats,
  };
}

/** 每艘船在某个模式下的统计：{船 ID: RawStats} */
export async function fetchShipStats(id: number, mode: string): Promise<Record<string, RawStats>> {
  const j = await getJSON<{ data: Record<string, { statistics?: Record<string, Record<string, RawStats>> }> }>(
    `${VX}/accounts/${id}/ships/${mode}/`,
  );
  const st = j.data[String(id)]?.statistics ?? {};
  const out: Record<string, RawStats> = {};
  for (const [sid, v] of Object.entries(st)) {
    const s = v[mode];
    if (s && s.battles_count) out[sid] = s;
  }
  return out;
}

export interface RankEntry {
  rank: number;
  accountId: number;
  name: string;
  battles: number;
  wins: number;
  damage: number;
  frags: number;
  xp: number;
  pr: number;
}

/** yuyuko 单船榜：它收录的俄服账号里按 PR 排的前 50 名（不是全服） */
export async function fetchYuyukoRank(shipId: number): Promise<RankEntry[]> {
  const j = await getJSON<{ code: number; message?: string; data?: { value?: Record<string, unknown>[] } }>(
    `${YUYUKO}?shipId=${shipId}&page=1`,
  );
  if (j.code !== 200) throw new Error(j.message || `yuyuko 返回 ${j.code}`);
  return (j.data?.value ?? []).map((e) => {
    const user = (e.userInfo ?? {}) as { userName?: string };
    const pr = (e.pr ?? {}) as { value?: number };
    return {
      rank: Number(e.sortIndex),
      accountId: Number(e.accountId),
      name: String(user.userName ?? ""),
      battles: Number(e.battle),
      wins: Number(e.wins),
      damage: Number(e.damage),
      frags: Number(e.frags),
      xp: Number(e.xp),
      pr: Number(pr.value ?? 0),
    };
  });
}

/** 带本机缓存的读取：先给缓存（如果有），再去取新的 */
export interface Cached<T> {
  value: T;
  at: number;
}

export function readCache<T>(key: string): Cached<T> | null {
  return load<Cached<T> | null>("cache." + key, null);
}

export function writeCache<T>(key: string, value: T) {
  save("cache." + key, { value, at: Date.now() } satisfies Cached<T>);
}
