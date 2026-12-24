import { emptyFilter, selectBills, type BillEntry } from "./model";

export function currentMonthSummary(entries: BillEntry[], month = currentMonthKey()) {
  const { rows, totalIncome, totalExpense, balance } = selectBills(entries, monthFilter(month));
  return { month, totalIncome, totalExpense, balance, recent: rows.slice(0, 5) };
}

export function monthFilter(month: string) {
  const year = Number(month.slice(0, 4));
  const monthNumber = Number(month.slice(5, 7));
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return { ...emptyFilter, start: `${month}-01`, end: `${month}-${lastDay}` };
}

export function currentMonthKey(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function monthOffset(month: string, delta: number) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!match) return currentMonthKey();
  const date = new Date(Number(match[1]), Number(match[2]) - 1 + delta, 1);
  return currentMonthKey(date);
}

export function shiftMonth(month: string, delta: number) {
  return monthOffset(month, delta);
}

export function recentMonthTrends(entries: BillEntry[], endMonth = currentMonthKey()) {
  const monthEnd = /^(\d{4})-(0[1-9]|1[0-2])$/.test(endMonth) ? endMonth : currentMonthKey();
  const months = Array.from({ length: 6 }, (_, index) => monthOffset(monthEnd, index - 5));
  const sums = new Map(months.map(month => [month, { income: 0, expense: 0 }]));
  for (const row of entries) {
    const key = row.date.slice(0, 7);
    const month = sums.get(key);
    if (month) month[row.type] += Math.round(row.amount * 100);
  }
  return {
    income: months.map(month => ({ date: `${month}-01`, total: (sums.get(month)?.income ?? 0) / 100 })),
    expense: months.map(month => ({ date: `${month}-01`, total: (sums.get(month)?.expense ?? 0) / 100 }))
  };
}
