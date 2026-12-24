import { describe, expect, it } from "vitest";
import type { ParsedAsset } from "../domain/types";
import {
  buildTrendDashboardBundleFromSnapshots,
  combinedSummaryFromSnapshotList,
  resolveSnapshotBucketIdFromParseResult,
  splitClassBreakdownTestAmount,
  type SnapshotRecord
} from "./assetHistoryDb";

function asset(
  name: string,
  amount: number,
  source: ParsedAsset["source"],
  assetClass: ParsedAsset["assetClass"] = "cash"
): ParsedAsset {
  return {
    name,
    amount,
    currency: "CNY",
    assetClass,
    source,
    confidence: 1,
    recognizedLabel: name
  };
}

describe("resolveSnapshotBucketIdFromParseResult", () => {
  it("uses builtin screen type when known", () => {
    expect(
      resolveSnapshotBucketIdFromParseResult({
        screenType: "alipay_wealth",
        assets: [],
        warnings: []
      })
    ).toBe("alipay_wealth");
  });

  it("uses first custom module id on unknown + customModuleIds", () => {
    expect(
      resolveSnapshotBucketIdFromParseResult({
        screenType: "unknown",
        customModuleIds: ["mod-a", "mod-b"],
        assets: [],
        warnings: []
      })
    ).toBe("mod-a");
  });

  it("falls back to unknown", () => {
    expect(
      resolveSnapshotBucketIdFromParseResult({
        screenType: "unknown",
        assets: [],
        warnings: []
      })
    ).toBe("unknown");
  });
});

describe("combinedSummaryFromSnapshotList", () => {
  it("takes latest per platform by importDate then id", () => {
    const older: SnapshotRecord = {
      id: 1,
      importDate: "2026-01-01",
      imageHashes: ["a"],
      assets: [asset("a", 100, "alipay_wealth")],
      assetBuckets: [{ bucketId: "alipay_wealth", assets: [asset("a", 100, "alipay_wealth")] }]
    };
    const newer: SnapshotRecord = {
      id: 2,
      importDate: "2026-01-02",
      imageHashes: ["b"],
      assets: [asset("b", 250, "alipay_wealth")],
      assetBuckets: [{ bucketId: "alipay_wealth", assets: [asset("b", 250, "alipay_wealth")] }]
    };
    const { total, byClass } = combinedSummaryFromSnapshotList([older, newer], [], "all");
    expect(total).toBe(250);
    expect(byClass.cash).toBe(250);
  });

  it("sums latest snapshot per platform independently", () => {
    const alipay: SnapshotRecord = {
      id: 1,
      importDate: "2026-01-10",
      imageHashes: ["x"],
      assets: [asset("yeb", 1000, "alipay_wealth")],
      assetBuckets: [{ bucketId: "alipay_wealth", assets: [asset("yeb", 1000, "alipay_wealth")] }]
    };
    const cmb: SnapshotRecord = {
      id: 2,
      importDate: "2026-01-10",
      imageHashes: ["y"],
      assets: [asset("活期", 500, "cmb_property")],
      assetBuckets: [{ bucketId: "cmb_property", assets: [asset("活期", 500, "cmb_property")] }]
    };
    const { total } = combinedSummaryFromSnapshotList([alipay, cmb], [], "all");
    expect(total).toBe(1500);
  });

  it("uses custom module bucket from latest qualifying snapshot", () => {
    const modId = "m-stock";
    const older: SnapshotRecord = {
      id: 1,
      importDate: "2026-02-01",
      imageHashes: ["a"],
      assets: [],
      assetBuckets: [{ bucketId: modId, assets: [asset("x", 10, "custom", "stock")] }],
      ocrTexts: ["关键词A"]
    };
    const newer: SnapshotRecord = {
      id: 2,
      importDate: "2026-02-05",
      imageHashes: ["b"],
      assets: [],
      assetBuckets: [{ bucketId: modId, assets: [asset("x", 99, "custom", "stock")] }],
      ocrTexts: ["关键词A"]
    };
    const { total, byClass } = combinedSummaryFromSnapshotList([older, newer], [{ id: modId, keywords: ["关键词A"] }], "all");
    expect(byClass.stock).toBe(99);
    expect(total).toBe(99);
  });
});

describe("splitClassBreakdownTestAmount", () => {
  it("covers all five asset classes and preserves the exact original amount", () => {
    const assets = splitClassBreakdownTestAmount(12345.67);
    expect(assets.map((item) => item.assetClass)).toEqual(["cash", "fund", "insurance", "stock", "wealth_management"]);
    expect(assets.reduce((sum, item) => sum + item.amount, 0)).toBe(12345.67);
    expect(assets.every((item) => item.source === "cmb_property" && item.amount > 0)).toBe(true);
  });
});

describe("asset trend dashboard", () => {
  it("builds cumulative total, platform class lines, and custom module trends from the same snapshots", () => {
    const snapshots: SnapshotRecord[] = [
      {
        id: 1,
        importDate: "2026-01-01",
        imageHashes: ["alipay-1", "cmb-1"],
        assets: [
          asset("balance", 100, "alipay_wealth", "cash"),
          asset("policy", 25, "alipay_wealth", "insurance"),
          asset("wealth", 40, "alipay_wealth", "wealth_management"),
          asset("fund", 50, "alipay_fund", "fund"),
          asset("shares", 200, "cmb_property", "stock"),
          asset("other shares", 10, "custom", "stock")
        ],
        assetBuckets: [
          { bucketId: "alipay_wealth", assets: [
            asset("balance", 100, "alipay_wealth", "cash"),
            asset("policy", 25, "alipay_wealth", "insurance"),
            asset("wealth", 40, "alipay_wealth", "wealth_management")
          ] },
          { bucketId: "alipay_fund", assets: [asset("fund", 50, "alipay_fund", "fund")] },
          { bucketId: "cmb_property", assets: [asset("shares", 200, "cmb_property", "stock")] },
          { bucketId: "custom-stock", assets: [asset("other shares", 10, "custom", "stock")] }
        ]
      },
      {
        id: 2,
        importDate: "2026-01-02",
        imageHashes: ["alipay-2", "cmb-2"],
        assets: [
          asset("balance", 120, "alipay_wealth", "cash"),
          asset("policy", 30, "alipay_wealth", "insurance"),
          asset("wealth", 45, "alipay_wealth", "wealth_management"),
          asset("fund", 60, "alipay_fund", "fund"),
          asset("shares", 250, "cmb_property", "stock"),
          asset("other shares", 15, "custom", "stock")
        ],
        assetBuckets: [
          { bucketId: "alipay_wealth", assets: [
            asset("balance", 120, "alipay_wealth", "cash"),
            asset("policy", 30, "alipay_wealth", "insurance"),
            asset("wealth", 45, "alipay_wealth", "wealth_management")
          ] },
          { bucketId: "alipay_fund", assets: [asset("fund", 60, "alipay_fund", "fund")] },
          { bucketId: "cmb_property", assets: [asset("shares", 250, "cmb_property", "stock")] },
          { bucketId: "custom-stock", assets: [asset("other shares", 15, "custom", "stock")] }
        ]
      },
      {
        id: 3,
        importDate: "2026-01-02",
        imageHashes: ["alipay-wealth-later"],
        assets: [asset("balance", 130, "alipay_wealth", "cash")],
        assetBuckets: [
          { bucketId: "alipay_wealth", assets: [asset("balance", 130, "alipay_wealth", "cash")] }
        ]
      }
    ];
    const customModules = [{ id: "custom-stock", keywords: [] }];
    const bundle = buildTrendDashboardBundleFromSnapshots(snapshots, customModules, {
      mainTrendFilter: "all",
      platform: { alipay: "all", cmb: "all", wechat: "all" },
      customModuleFilterById: { "custom-stock": "all" }
    });

    expect(bundle.mainTrend).toEqual([
      { date: "2026-01-01", total: 425 },
      { date: "2026-01-02", total: 455 }
    ]);
    expect(bundle.mainBreakdown?.map((series) => [series.assetClass, series.points.map((point) => point.total)])).toEqual([
      ["cash", [100, 130]],
      ["fund", [50, 60]],
      ["insurance", [25, 0]],
      ["stock", [210, 265]],
      ["wealth_management", [40, 0]]
    ]);
    expect(bundle.platform.alipay.primary).toEqual([
      { date: "2026-01-01", total: 215 },
      { date: "2026-01-02", total: 190 }
    ]);
    expect(bundle.platform.alipay.breakdown?.map((series) => [series.assetClass, series.points.map((point) => point.total)])).toEqual([
      ["cash", [100, 130]],
      ["fund", [50, 60]],
      ["insurance", [25, 0]],
      ["wealth_management", [40, 0]]
    ]);
    expect(bundle.platform.cmb.breakdown?.map((series) => series.assetClass)).toEqual(["stock"]);
    expect(bundle.customByModuleId["custom-stock"].primary).toEqual([
      { date: "2026-01-01", total: 10 },
      { date: "2026-01-02", total: 15 }
    ]);
    expect(bundle.customByModuleId["custom-stock"].breakdown?.map((series) => [series.assetClass, series.points.map((point) => point.total)])).toEqual([
      ["stock", [10, 15]]
    ]);
    expect(bundle.heroSummary.total).toBe(455);
  });
});
