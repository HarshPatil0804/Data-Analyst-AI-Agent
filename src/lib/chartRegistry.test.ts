import { describe, expect, it } from "vitest";
import { buildChart, registry, type CanvasType } from "./chartRegistry";
import { validateChartConfig } from "./chartConfig";
import { parseChartTweak } from "./chartTweaks";

const x = "\u0928\u093e\u092e";
const label = "<img src=x onerror=alert(1)>";
const result = { columns: [x, "a", "b"], rows: [
  { [x]: label, a: 1.123456789, b: 2 },
  { [x]: "B", a: 4, b: 5 },
] };

describe("canvas registry", () => {
  for (const type of Object.keys(registry) as CanvasType[]) {
    it(type + " validates fields and drops executable options", () => {
      expect(validateChartConfig({ type, formatter: "alert(1)" })).toEqual({ type, title: "" });
      const axis = type === "scatter" ? "b" : x;
      const option = buildChart(type, result, axis, "a");
      expect(option?.series[0].type).toBe(registry[type].series);
      expect(JSON.stringify(option)).toContain("1.123456789");
      if (axis === x) expect(JSON.stringify(option)).toContain(label);
      for (const a of [null, "", " ", false, Infinity, "bad"]) {
        expect(buildChart(type, { ...result, rows: [result.rows[0], { [x]: "B", a, b: 5 }] }, axis, "a")).toBeNull();
      }
    });
  }
  it("requires two measures and preserves their order", () => {
    expect(buildChart("combination", result, x, "b")?.series.map(s => s.type)).toEqual(["bar","line"]);
    expect(buildChart("stackedBar", { ...result, columns: [x,"a"] }, x, "a")).toBeNull();
    expect(parseChartTweak("Show this as a stacked bar chart")).toEqual({chartType:"stackedBar"});
  });
  it("shares a cached runtime across canvas types", async () => {
    expect(await registry.bar.load()).toBe(await registry.pie.load());
  });
});
