import { expect, it } from "vitest";
import outputs from "../../../test-results/bills/outputs.json";
import { parseBillList } from "./billOcr";
import { emptyFilter, selectBills, toEntry } from "./model";

for (const [engine,lines] of Object.entries(outputs)) {
  it(engine+" 账单回放应排除汇总并得到三笔收支",()=>{
    const entries = parseBillList(lines, "fixture").map(toEntry);
    expect(entries.map(e=>[e.date,e.time,e.type,e.amount])).toEqual([
      ["2026-12-21","15:30","expense",18.50],
      ["2026-12-21","11:20","income",500],
      ["2026-12-21","08:15","expense",88]
    ]);
    expect(selectBills(entries,emptyFilter)).toMatchObject({totalIncome:500,totalExpense:106.50,balance:393.50});
  });
}
