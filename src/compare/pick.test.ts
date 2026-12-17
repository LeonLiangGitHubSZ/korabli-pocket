import { describe, expect, it } from "vitest";
import { batchOf, removeAll } from "./pick";

describe("batchOf", () => {
  it("只加当前列表里还没选的船", () => {
    expect(batchOf([2], [1, 2, 3], 10)).toEqual({ rest: [1, 3], allIn: false, fits: true });
  });
  it("当前列表都选了 = 全选状态；空列表不算", () => {
    expect(batchOf([1, 2, 3], [1, 2], 10).allIn).toBe(true);
    expect(batchOf([1], [], 10).allIn).toBe(false);
  });
  it("加上已选的刚好到上限可以，超过一艘就不行", () => {
    expect(batchOf([9], [1, 2, 3], 4).fits).toBe(true);
    expect(batchOf([8, 9], [1, 2, 3], 4).fits).toBe(false);
  });
});

describe("removeAll", () => {
  it("只去掉当前列表里的船，其余的顺序不变", () => {
    expect(removeAll([5, 1, 7, 2], [1, 2, 3])).toEqual([5, 7]);
  });
});
