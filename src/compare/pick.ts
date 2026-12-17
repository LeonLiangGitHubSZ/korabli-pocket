// 选船面板的“全选”：把当前列表里还没选的船一次加进来（不能超过上限），或者把当前列表的船全部取消

export interface Batch {
  /** 当前列表里还没选的船 */
  rest: number[];
  /** 当前列表的船都已经选了 */
  allIn: boolean;
  /** 全部加进来也不超过上限 */
  fits: boolean;
}

export function batchOf(picked: number[], list: number[], max: number): Batch {
  const has = new Set(picked);
  const rest = list.filter((id) => !has.has(id));
  return { rest, allIn: list.length > 0 && rest.length === 0, fits: picked.length + rest.length <= max };
}

/** 去掉当前列表里的船，其余已选的不动 */
export function removeAll(picked: number[], list: number[]): number[] {
  const drop = new Set(list);
  return picked.filter((id) => !drop.has(id));
}
