import { describe, expect, it } from "vitest";
import type { Ship } from "../data/types";
import { EMPTY_FILTER, passFilter } from "./ShipFilters";

const ship = (tier: number, type: string, nation: string) => ({ tier, type, nation }) as Ship;

describe("passFilter", () => {
  it("什么都不选 = 全部（包括没收录的船）", () => {
    expect(passFilter(EMPTY_FILTER, ship(10, "Battleship", "Japan"))).toBe(true);
    expect(passFilter(EMPTY_FILTER, undefined)).toBe(true);
  });
  it("同一行多选是“或”，不同行之间是“且”；有条件时没收录的船不显示", () => {
    const f = { tiers: new Set([9, 10]), types: new Set(["Battleship"]), nations: new Set<string>() };
    expect(passFilter(f, ship(10, "Battleship", "Japan"))).toBe(true);
    expect(passFilter(f, ship(9, "Battleship", "USA"))).toBe(true);
    expect(passFilter(f, ship(8, "Battleship", "USA"))).toBe(false);
    expect(passFilter(f, ship(10, "Cruiser", "USA"))).toBe(false);
    expect(passFilter(f, undefined)).toBe(false);
  });
});
