import { describe, expect, it } from "vitest";
import { currentMonthSummary, recentMonthTrends, shiftMonth } from "./billHomeSummary";
import type { BillEntry } from "./model";

const entry = (id: string, date: string, type: BillEntry["type"], amount: number): BillEntry => ({
  id, date, type, amount, platform: "other", tradeType: "other", description: id
});

describe("home bill month calculations", () => {
  it("shifts month keys across year boundaries", () => {
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });

  it("builds six consecutive months ending at January", () => {
    const trend = recentMonthTrends([], "2027-01");
    expect(trend.expense.map(point => point.date.slice(0, 7))).toEqual([
      "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01"
    ]);
  });

  it("uses the selected month for totals and recent rows", () => {
    const entries = [
      entry("old", "2026-12-02", "expense", 1.25),
      entry("income", "2027-01-04", "income", 10),
      entry("new", "2027-01-05", "expense", 2.5)
    ];
    const summary = currentMonthSummary(entries, "2027-01");
    expect(summary.totalIncome).toBe(10);
    expect(summary.totalExpense).toBe(2.5);
    expect(summary.balance).toBe(7.5);
    expect(summary.recent.map(row => row.id)).toEqual(["new", "income"]);
  });
});
