import type { OcrLine } from "../../ocr/amounts";
import { localDay, validDay, type Draft, type BillPlatform, type BillTradeType } from "./model";

function visualRows(lines: OcrLine[]) {
  const clean = lines.filter(l => l.text.trim());
  if (!clean.every(l => l.frame && l.frame.height > 0)) return clean.map(l => l.text);
  const cells = clean.map(l => ({ x: l.frame!.left, y: l.frame!.top + l.frame!.height/2,
    height: l.frame!.height, text: l.text.trim() })).sort((a,b) => a.y-b.y);
  const rows: (typeof cells)[] = [];
  for (const cell of cells) {
    const last = rows[rows.length-1];
    if (last && cell.y-last[0].y <= Math.max(cell.height,last[0].height)*0.58) last.push(cell);
    else rows.push([cell]);
  }
  return rows.map(row => row.sort((a,b) => a.x-b.x).map(c => c.text).join(" "));
}

function category(s: string): BillTradeType {
  if (/退款|退回/.test(s)) return "refund";
  if (/工资|薪资/.test(s)) return "salary";
  if (/红包|转账/.test(s)) return "transfer";
  if (/餐|饭|面馆|咖啡|奶茶|外卖|早餐|小吃|火锅/.test(s)) return "catering";
  if (/缴费|电费|水费|燃气|话费/.test(s)) return "utility";
  if (/超市|商店|淘宝|拼多多|京东|购物|便利店/.test(s)) return "shopping";
  if (/打车|地铁|公交|服务|停车|出行/.test(s)) return "service";
  return "other";
}

const dayRE = /今天|昨天|前天|(?:(\d{4})\s*[年./-]\s*)?(\d{1,2})\s*[月/-]\s*(\d{1,2})\s*日?(?![\d.])/;
const timeRE = /(?:[01]?\d|2[0-3])\s*:\s*[0-5]\d(?::\d{2})?/;
const summary = /支出总额|收入总额|总支出|总收入|支出共|收入共|合计|总计|结余|余额(?!宝)|本[月周年]|累计|共\s*\d+\s*笔|月账单|收入.*支出|支出.*收入|预算|已关闭|交易失败|已取消/;
const money = /([+-]?)\s*([¥￥]?)\s*([+-]?)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*元?\s*$/;

function readDate(match: RegExpMatchArray, now: Date) {
  const relative = ["今天","昨天","前天"].indexOf(match[0]);
  if (relative >= 0) {
    const date = new Date(now);
    date.setDate(date.getDate()-relative);
    return localDay(date);
  }
  const day = [match[1] || now.getFullYear(),match[2].padStart(2,"0"),match[3].padStart(2,"0")].join("-");
  return validDay(day) ? day : "";
}

function platformOf(s: string): BillPlatform {
  if (/微信支付|微信账单|微信钱包/.test(s)) return "wechat";
  if (/支付宝/.test(s)) return "alipay";
  if (/招商银行|招行/.test(s)) return "cmb";
  if (/美团账单/.test(s)) return "meituan";
  return "other";
}

// One candidate per amount. Preserve uncertainty in the draft until the user confirms.
export function parseBillList(lines: OcrLine[], imageKey: string, now = new Date()): Draft[] {
  const rows = visualRows(lines).map(s => s.normalize("NFKC").replace(/[−–—]/g,"-").trim());
  const platform = platformOf(rows.slice(0,5).join(""));
  const results: Draft[] = [];
  let groupDay = "";
  let pending = "";
  let previous: Draft | undefined;
  let dateHint = "";
  for (const raw of rows) {
    const date = raw.match(dayRE);
    const time = raw.match(timeRE)?.[0].replace(/\s/g,"").split(":").slice(0,2).join(":").padStart(5,"0");
    const day = date ? readDate(date,now) : "";
    const hint = date && !date[1] && date[2] ? "年份按本年补全" : "";
    const text = raw.replace(dayRE," ").replace(timeRE," ").trim().replace(/^[|丨]\s*/, "");
    if (summary.test(raw) || /^(?:收入|支出)\s*[¥￥]?\s*[\d,.]+$/.test(text)) {
      pending = "";
      previous = undefined;
      continue;
    }
    if (!text && (date || time)) {
      if (previous && time && !previous.time) {
        previous.time = time;
        if (date) { previous.date = day; previous.hint = hint; }
      } else if (date) {
        groupDay = day;
        dateHint = hint;
      }
      continue;
    }
    const m = text.match(money);
    if (!m) {
      if (!/账单|明细|筛选|支付方式|全部|^支付宝$|^微信支付$|^\d+月/.test(text)) pending = text;
      previous = undefined;
      continue;
    }
    const before = text.slice(0,m.index).trim();
    const sign = m[1] || m[3];
    if ((m[1] && m[3]) || /[.,:%*]$/.test(before) || (!sign && !m[2] && !/\.\d{2}$/.test(m[4]))) continue;
    const amount = m[4].replace(/,/g,"");
    if (Number(amount) <= 0) continue;
    const description = before || pending;
    pending = "";
    const type = sign === "-" ? "expense" : sign === "+" ? "income" :
      /收入|到账|收款|退款成功/.test(description) ? "income" :
      /支出|付款成功|消费/.test(description) ? "expense" : "";
    const importKey = imageKey + ":" + results.length;
    previous = {
      id: importKey, importKey, date: date ? day : groupDay, time, type, amount,
      platform, tradeType: category(description), description,
      hint: date ? hint : dateHint
    };
    results.push(previous);
  }
  return results;
}
