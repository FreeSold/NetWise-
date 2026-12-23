import { describe, expect, it } from "vitest";
import { buildNiceYTicks, formatYTickLabel } from "./geometry";

describe("trend chart Y axis", () => {
  it("keeps small bill amounts readable instead of rounding all ticks to zero", () => {
    const scale = buildNiceYTicks(-33, 0, 5);
    expect(scale.ticks.map(formatYTickLabel)).toEqual(["-40", "-30", "-20", "-10", "0", "10"]);
    expect(formatYTickLabel(-0.5)).toBe("-0.5");
    expect(formatYTickLabel(0.25)).toBe("0.25");
  });

  it("keeps a constant negative net value inside the chart domain", () => {
    const scale = buildNiceYTicks(-33, -33, 5);
    expect(scale.domainMin).toBeLessThan(-33);
    expect(scale.domainMax).toBeGreaterThan(-33);
  });
});
