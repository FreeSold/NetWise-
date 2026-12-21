import type { Frame } from "@react-native-ml-kit/text-recognition";

export type OcrLine = { text: string; frame?: Frame; confidence?: number };
export type AmountMatch = { value: number; corrected: boolean };

export function normalizeDigits(text: string) {
  return text.replace(/[０-９]/g, c => String(c.charCodeAt(0) - 0xff10))
    .replace(/，/g, ",").replace(/．/g, ".").replace(/－|−/g, "-");
}

// Only repair O/0 in a recognizably monetary token. Never infer a decimal point.
export function readAmount(text: string): AmountMatch | undefined {
  const token = normalizeDigits(text).trim().replace(/\s*[>›》]$/, "")
    .replace(/^(?:人民币|CNY|[¥￥$])\s*/i, "").replace(/\s*元$/, "");
  if (!/\d/.test(token)) return;
  const corrected = /[Oo]/.test(token);
  if (corrected && !/[,.]/.test(token)) return;
  const digits = token.replace(/[Oo]/g, "0");
  if (!/^[+-]?(?:\d{1,3}(?:[ ,]\d{3})+|\d+)(?:\.\d{1,2})?$/.test(digits)) return;
  const value = Number(digits.replace(/[ ,]/g, ""));
  if (Number.isSafeInteger(Math.trunc(value))) return { value, corrected };
}

export function afterLabel(tail: string) {
  const rest = tail.replace(/^[\s:：|·]*(?:[（(]元[）)])?[\s:：]*/, "");
  return readAmount(rest.replace(/^(?:持有金额|持仓金额|余额|资产|金额|持仓)\s*[:：]?\s*/, ""));
}

function valid(f?: Frame): f is Frame {
  return !!f && f.height > 0 && f.width > 0 && Number.isFinite(f.left + f.top + f.width + f.height);
}

function relation(label: Frame, other: Frame) {
  const unit = Math.max(label.height, other.height);
  const dx = (other.left - label.left) / unit;
  const dy = (other.top + other.height / 2 - label.top - label.height / 2) / unit;
  const center = dx + (other.width - label.width) / (2 * unit);
  if (Math.abs(dy) <= 0.5 && other.left >= label.left + label.width - unit * 0.15)
    return { axis: "right", score: Math.abs(dy) * 2 + dx / 25 };
  const alignment = Math.min(Math.abs(dx), Math.abs(center));
  if (dy >= 0.65 && dy <= 3 && alignment <= 0.85)
    return { axis: "below", score: alignment + dy / 3 };
}

// Each amount belongs to at most one label. Intervening rows/columns block a match.
export function pairLines(lines: OcrLine[]) {
  const rows = lines.map(({text, frame}) => ({ text: text.trim(), frame, amount: readAmount(text) }));
  const proposals: Array<{ label: number; amount: number; score: number }> = [];
  rows.forEach(({ frame, amount, text }, label) => {
    if (!valid(frame) || amount || !text || /[\dOo][\dOo,.]*\s*元?$/.test(text)) return;
    const nearest = new Map<string, { index: number; distance: number; score: number }>();
    rows.forEach((other, index) => {
      if (!valid(other.frame) || index === label || !other.text) return;
      const r = relation(frame, other.frame);
      if (!r) return;
      const distance = r.axis === "right" ? other.frame.left - frame.left : other.frame.top - frame.top;
      if ((nearest.get(r.axis)?.distance ?? Infinity) > distance)
        nearest.set(r.axis, { index, distance, score: r.score });
    });
    for (const { index, score } of nearest.values()) {
      if (rows[index].amount) proposals.push({ label, amount: index, score });
    }
  });
  const used = new Set<number>();
  const matches = new Map<number, string>();
  for (const pair of proposals.sort((a,b) => a.score - b.score)) {
    if (used.has(pair.amount) || matches.has(pair.label)) continue;
    matches.set(pair.label, rows[pair.amount].text);
    used.add(pair.amount);
  }
  return rows.flatMap((row,i) => used.has(i) ? [] : [matches.has(i) ? row.text + " " + matches.get(i) : row.text]);
}
