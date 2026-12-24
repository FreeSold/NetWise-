import { describe, expect, it } from "vitest";
import type { OcrCustomRule } from "../domain/types";
import { parseOcrText } from "./templates";

describe("parseOcrText", () => {
  it("detects a CMB property page and extracts cash", () => {
    const raw = ["招商银行", "总资产", "1,000,000.00", "活期 5,432.10"].join("\n");
    const result = parseOcrText(raw);
    expect(result.screenType).toBe("cmb_property");
    expect(result.assets.some(asset => asset.amount === 5432.1 && asset.assetClass === "cash")).toBe(true);
  });

  it("detects Alipay wealth", () => {
    const result = parseOcrText(["支付宝", "余额宝 3,210.50"].join("\n"));
    expect(result.screenType).toBe("alipay_wealth");
    expect(result.assets.some(asset => asset.amount === 3210.5)).toBe(true);
  });

  it("applies a matching custom OCR rule", () => {
    const rules: OcrCustomRule[] = [{
      id: "r1", sourceSnippet: "自定义锚点", recognizedContent: "我的条目", assetClass: "fund"
    }];
    const result = parseOcrText("某页面\n自定义锚点\n9,999.00", rules);
    expect(result.assets.find(asset => asset.source === "custom"))
      .toMatchObject({ name: "我的条目", amount: 9999 });
  });

  it("routes brokerage holdings to custom rules without a built-in page match", () => {
    const rules: OcrCustomRule[] = [{
      id: "brokerage-total", sourceSnippet: "人民币账户 A股",
      recognizedContent: "证券账户总资产", assetClass: "stock"
    }];
    const raw = [
      "委托交易", "持仓", "人民币账户 A股", "64464.28",
      "总市值", "55250.60", "证券持仓(6)", "理财", "我的", "招行活动理财"
    ].join("\n");
    const result = parseOcrText(raw, rules);
    expect(result.screenType).toBe("unknown");
    expect(result.assets.find(asset => asset.source === "custom"))
      .toMatchObject({ name: "证券账户总资产", amount: 64464.28, assetClass: "stock" });
  });
});