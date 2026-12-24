import { describe, expect, it } from "vitest";
import { computeTrendLineChartLayout } from "./computeLayout";

describe("computeTrendLineChartLayout asset class series", () => {
  it("creates an aligned path for each populated asset class", () => {
    const computed = computeTrendLineChartLayout({
      points: [
        { date: "2026-12-20", total: 240 },
        { date: "2026-12-21", total: 325 },
        { date: "2026-12-22", total: 400 }
      ],
      breakdownByClass: [
        { assetClass: "cash", points: [{ date: "2026-12-20", total: 100 }, { date: "2026-12-21", total: 120 }, { date: "2026-12-22", total: 130 }] },
        { assetClass: "fund", points: [{ date: "2026-12-20", total: 50 }, { date: "2026-12-21", total: 75 }, { date: "2026-12-22", total: 90 }] },
        { assetClass: "stock", points: [{ date: "2026-12-20", total: 90 }, { date: "2026-12-21", total: 130 }, { date: "2026-12-22", total: 180 }] }
      ],
      axisFreezeStart: null,
      windowStart: 0,
      width: 320,
      height: 180,
      paddingY: 28,
      rightPad: 24
    });

    expect(computed.breakdownPaths.map((path) => path.assetClass)).toEqual(["cash", "fund", "stock"]);
    expect(computed.breakdownPaths.every((path) => path.d.length > 0)).toBe(true);
    expect(new Set(computed.breakdownPaths.map((path) => path.d)).size).toBe(3);
  });
});
