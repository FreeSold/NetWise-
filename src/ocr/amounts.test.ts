import { describe, expect, it } from "vitest";
import { parseOcrText } from "../parsers/templates";
import { readAmount, type OcrLine } from "./amounts";

const line = (text: string, left: number, top: number, width = 100): OcrLine =>
  ({ text, frame: { left, top, width, height: 30 } });
const parse = (...lines: OcrLine[]) => parseOcrText(lines.map(l => l.text).join("\n"), [], [], lines);

describe("OCR monetary tokens", () => {
  it.each(["1,23000", "12.456", "4.30%", "2O2O", "2026-01-12", "10:34", "1万", "123***"])(
    "does not guess a balance from %s", text => expect(readAmount(text)).toBeUndefined()
  );
  it("normalizes full width punctuation and spaced thousands", () => {
    expect(readAmount("￥１２，３４５．６７元")?.value).toBe(12345.67);
    expect(readAmount("12 345.67")?.value).toBe(12345.67);
  });
  it("flags repairs to O in a decimal", () => {
    const result = parseOcrText("支付宝\n余额宝 1O,OOO.OO");
    expect(result.assets[0].amount).toBe(10000);
    expect(result.warnings.join()).toContain("核对");
  });
});

describe("OCR label matching", () => {
  it("matches two columns despite reversed OCR order", () => {
    const result = parse(line("招商银行", 20, 0), line("总资产", 20, 70), line("300.00", 400, 70),
      line("基金", 20, 180), line("理财", 400, 180), line("200.00", 400, 227), line("100.00", 20, 227));
    expect(result.reportedTotal).toBe(300);
    expect(result.assets.find(a => a.assetClass === "fund")?.amount).toBe(100);
    expect(result.assets.find(a => a.assetClass === "wealth_management")?.amount).toBe(200);
  });
  it("never counts 零钱通 as 零钱", () => {
    const result = parseOcrText("微信钱包\n零钱通 834.10\n零钱 10.20");
    expect(result.assets.map(a => a.amount)).toEqual([10.2,834.1]);
    expect(parseOcrText("微信钱包\n零钱通 834.10").assets).toHaveLength(1);
  });
  it("does not borrow from a yield row", () => {
    const result = parse(line("支付宝",10,0), line("余额宝",10,100), line("昨日收益",10,140), line("12.00",10,180));
    expect(result.assets).toHaveLength(0);
  });
  it("does not use a status time or an unrelated amount as the reported total", () => {
    expect(parseOcrText("09:41\n总资产\n基金 200").reportedTotal).toBeUndefined();
  });
  it("prefers direct evidence over a larger number and flags conflicts", () => {
    const r = parseOcrText("微信钱包\n零钱\n900.00\n零钱 20.00");
    expect(r.assets[0].amount).toBe(20);
    expect(r.warnings.join()).toContain("多个金额");
  });
  it("pairs a custom anchor with its own amount", () => {
    const lines = [line("我的余额",10,100),line("本日收益",10,170),line("20.50",400,170),line("122.20",400,100)];
    const r = parseOcrText(lines.map(l => l.text).join("\n"),
      [{id:"custom",sourceSnippet:"我的余额",recognizedContent:"余额",assetClass:"cash"}],[],lines);
    expect(r.assets[0].amount).toBe(122.20);
  });
});

describe("import review", () => {
  it("preserves custom Latin anchors with spaces and currency separators", () => {
    const r = parseOcrText("My Balance ￥1,234.00", [
      { id: "r", sourceSnippet: "My Balance", recognizedContent: "余额", assetClass: "cash" }
    ]);
    expect(r.assets[0].amount).toBe(1234);
  });

  it("warns about low-confidence numbers without changing them", () => {
    const r = parse(line("微信钱包",10,0),line("零钱",10,120),{...line("100.03",410,120),confidence:0.72});
    expect(r.assets[0].amount).toBe(100.03);
    expect(r.warnings.join()).toContain("核对");
  });

  it("rejects corrupted decimals instead of extracting a prefix", () => {
    expect(parseOcrText("微信钱包\n零钱 ￥1,23.456").assets).toHaveLength(0);
  });
});
