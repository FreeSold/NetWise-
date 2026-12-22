export type BillPlatform = "alipay" | "wechat" | "cmb" | "meituan" | "other";

export const BILL_PLATFORM_LABEL: Record<BillPlatform, string> = {
  alipay: "支付宝",
  wechat: "微信",
  cmb: "招商银行",
  meituan: "美团",
  other: "其他"
};

export type BillTradeType =
  | "catering"       // 餐饮
  | "shopping"        // 购物
  | "transfer"        // 红包/转账
  | "service"         // 服务
  | "other"           // 其他
  | "utility"         // 生活缴费
  | "refund"          // 退款
  | "salary";         // 工资

export const BILL_TRADE_TYPE_LABEL: Record<BillTradeType, string> = {
  catering: "餐饮",
  shopping: "购物",
  transfer: "红包/转账",
  service: "服务",
  other: "其他",
  utility: "生活缴费",
  refund: "退款",
  salary: "工资"
};

export type BillType = "income" | "expense";

export type BillEntry = {
  id: string;
  date: string;
  type: BillType;
  amount: number;
  platform: BillPlatform;
  tradeType: BillTradeType;
  description: string;
  transactionId?: string;
  imageUri?: string;
  time?: string;
  importKey?: string;
};

export type Draft = Omit<BillEntry, "amount" | "type"> & {
  amount: string;
  type: BillType | "";
  hint?: string;
};

export type Filter = {
  start: string; end: string; min: string; max: string;
  search: string; type: BillType | "";
  platforms: BillPlatform[]; categories: BillTradeType[];
};

export const emptyFilter: Filter = {
  start: "", end: "", min: "", max: "", search: "", type: "", platforms: [], categories: []
};

export function localDay(d = new Date()) {
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
}

export const periods = ["全部", "本年", "本月", "本周", "今天"] as const;
export function range(period: typeof periods[number], now = new Date()) {
  const today = localDay(now);
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  const start = period === "本年" ? today.slice(0,4)+"-01-01" :
    period === "本月" ? today.slice(0,7)+"-01" : period === "今天" ? today : "";
  const periodStart = period === "本周" ? localDay(weekStart) : start;
  return { start: periodStart, end: periodStart ? today : "" };
}

export function billDailyTrend(entries: BillEntry[], filter: Filter) {
  const visible = selectBills(entries, filter).rows;
  const byDate = new Map<string, { income: number; expense: number }>();
  for (const entry of visible) {
    const daily = byDate.get(entry.date) ?? { income: 0, expense: 0 };
    daily[entry.type] += Math.round(entry.amount * 100);
    byDate.set(entry.date, daily);
  }
  const firstVisibleDate = visible.length ? visible.reduce((min, row) => row.date < min ? row.date : min, visible[0].date) : "";
  const lastVisibleDate = visible.length ? visible.reduce((max, row) => row.date > max ? row.date : max, visible[0].date) : "";
  const start = filter.start || firstVisibleDate;
  const end = filter.end || lastVisibleDate;
  if (!start || !end) return { income: [], expense: [], net: [] };
  const income: Array<{ date: string; total: number }> = [];
  const expense: Array<{ date: string; total: number }> = [];
  const net: Array<{ date: string; total: number }> = [];
  const cursor = new Date(`${filter.start || start}T12:00:00`);
  const last = new Date(`${filter.end || end}T12:00:00`);
  while (cursor <= last && net.length < 4000) {
    const date = localDay(cursor);
    const day = byDate.get(date) ?? { income: 0, expense: 0 };
    income.push({ date, total: day.income / 100 });
    expense.push({ date, total: day.expense / 100 });
    net.push({ date, total: (day.income - day.expense) / 100 });
    cursor.setDate(cursor.getDate() + 1);
  }
  return { income, expense, net };
}

export function validDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const [y,m,d] = day.split("-").map(Number);
  return localDay(new Date(y,m-1,d)) === day;
}

function validAmount(s: string) {
  return /^(?:\d{1,10}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/.test(s.trim());
}

function value(s: string) { return Number(s.replace(/,/g,"")); }

export function draftError(d: Draft) {
  if (!d.type) return "请选择收入或支出";
  if (!validAmount(d.amount) || value(d.amount) <= 0) return "请输入正数金额，最多两位小数";
  if (!validDay(d.date)) return "请输入有效日期，如 2026-12-21";
  if (d.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time)) return "请输入有效时间，如 08:30";
  return "";
}

export function toEntry(d: Draft): BillEntry {
  const error = draftError(d);
  if (error || !d.type) throw new Error(error);
  const { hint, ...fields } = d;
  return { ...fields, type: d.type, amount: value(d.amount), description: d.description.trim(),
    transactionId: d.transactionId?.trim() || undefined };
}

export function filterError(f: Filter) {
  if ([f.start,f.end].some(s => s && !validDay(s))) return "日期格式应为 YYYY-MM-DD";
  if (f.start && f.end && f.start > f.end) return "开始日期不能晚于结束日期";
  if ([f.min,f.max].some(s => s && !validAmount(s))) return "请填写有效金额范围";
  if (f.min && f.max && value(f.min) > value(f.max)) return "最低金额不能高于最高金额";
  return "";
}

export function selectBills(entries: BillEntry[], f: Filter) {
  const query = f.search.trim().toLowerCase();
  const rows = entries.filter(e =>
    (!f.type || e.type === f.type) && (!f.start || e.date >= f.start) && (!f.end || e.date <= f.end) &&
    (!f.min || e.amount >= value(f.min)) && (!f.max || e.amount <= value(f.max)) &&
    (!f.platforms.length || f.platforms.includes(e.platform)) &&
    (!f.categories.length || f.categories.includes(e.tradeType)) &&
    (!query || [e.description,e.transactionId,BILL_TRADE_TYPE_LABEL[e.tradeType],BILL_PLATFORM_LABEL[e.platform]]
      .some(s => s?.toLowerCase().includes(query)))
  ).sort((a,b) => b.date.localeCompare(a.date) || (b.time ?? "").localeCompare(a.time ?? ""));
  let income = 0, expense = 0;
  for (const e of rows) {
    const cents = Math.round(e.amount * 100);
    if (e.type === "income") income += cents;
    else expense += cents;
  }
  return { rows, totalIncome: income/100, totalExpense: expense/100, balance: (income-expense)/100 };
}

export function possibleDuplicate(d: Draft, other: BillEntry | Draft) {
  if (d.id === other.id) return false;
  if (d.importKey && other.importKey === d.importKey) return true;
  if (d.platform !== other.platform) return false;
  if (d.transactionId && other.transactionId) return d.transactionId === other.transactionId;
  return d.date === other.date && d.type === other.type &&
    value(d.amount) === value(String(other.amount)) &&
    (!d.time || !other.time || d.time === other.time) &&
    d.description.replace(/\s/g,"") === other.description.replace(/\s/g,"");
}

/** Build lookup buckets once so batch duplicate checks avoid rescanning every existing bill. */
export function createBillDuplicateIndex(entries: Array<BillEntry | Draft>) {
  const imports = new Set<string>();
  const transactions = new Set<string>();
  const exact = new Set<string>();
  const loose = new Set<string>();
  const normalizedDescription = (description: string) => description.replace(/\s/g, "");
  for (const entry of entries) {
    if (entry.importKey) imports.add(entry.importKey);
    if (entry.transactionId) transactions.add(`${entry.platform}\u0000${entry.transactionId}`);
    const amount = typeof entry.amount === "number" ? entry.amount : value(entry.amount);
    if (!Number.isFinite(amount)) continue;
    const base = `${entry.platform}\u0000${entry.date}\u0000${entry.type}\u0000${Math.round(amount * 100)}\u0000`;
    const description = normalizedDescription(entry.description);
    exact.add(`${base}${entry.time ?? ""}\u0000${description}`);
    loose.add(`${base}${description}`);
  }
  return {
    has(d: Draft) {
      if (d.importKey && imports.has(d.importKey)) return true;
      if (d.transactionId && transactions.has(`${d.platform}\u0000${d.transactionId}`)) return true;
      const amount = value(d.amount);
      if (!Number.isFinite(amount)) return false;
      const base = `${d.platform}\u0000${d.date}\u0000${d.type}\u0000${Math.round(amount * 100)}\u0000`;
      const description = normalizedDescription(d.description);
      return d.time
        ? exact.has(`${base}${d.time}\u0000${description}`) || loose.has(`${base}${description}`)
        : loose.has(`${base}${description}`);
    },
    add(entry: BillEntry | Draft) {
      if (entry.importKey) imports.add(entry.importKey);
      if (entry.transactionId) transactions.add(`${entry.platform}\u0000${entry.transactionId}`);
      const amount = typeof entry.amount === "number" ? entry.amount : value(entry.amount);
      if (!Number.isFinite(amount)) return;
      const base = `${entry.platform}\u0000${entry.date}\u0000${entry.type}\u0000${Math.round(amount * 100)}\u0000`;
      const description = normalizedDescription(entry.description);
      exact.add(`${base}${entry.time ?? ""}\u0000${description}`);
      loose.add(`${base}${description}`);
    }
  };
}
