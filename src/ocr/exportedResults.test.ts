import { expect, it } from "vitest";
import outputs from "../../test-results/outputs.json";
import { parseOcrText } from "../parsers/templates";

for (const [engine, lines] of Object.entries(outputs)) {
  it(engine + " 模拟器输出应解析为支付宝余额宝 1234.56 元", () => {
    const result = parseOcrText(lines.map(l => l.text).join("\n"), [], [], lines);
    expect(result.screenType).toBe("alipay_wealth");
    expect(result.assets).toHaveLength(1);
    expect(result.assets[0]).toMatchObject({ name: "余额宝", amount: 1234.56, assetClass: "cash" });
  });
}
