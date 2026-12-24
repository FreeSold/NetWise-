import { describe, expect, it } from "vitest";
import { filterVisibleClassSeries } from "./visibility";

describe("filterVisibleClassSeries", () => {
  const series = [
    { assetClass: "cash" as const, value: "cash-line" },
    { assetClass: "fund" as const, value: "fund-line" },
    { assetClass: "stock" as const, value: "stock-line" }
  ];

  it("keeps every class visible by default", () => {
    expect(filterVisibleClassSeries(series)).toEqual(series);
  });

  it("hides only selected classes and retains the original series objects", () => {
    expect(filterVisibleClassSeries(series, new Set(["fund"]))).toEqual([
      series[0],
      series[2]
    ]);
  });

  it("returns no class series when all categories are hidden", () => {
    expect(filterVisibleClassSeries(series, new Set(["cash", "fund", "stock"]))).toEqual([]);
  });
});
