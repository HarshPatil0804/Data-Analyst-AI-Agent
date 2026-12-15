import { describe, it, expect } from "vitest";
import { validateChartConfig, sanitizeLabel } from "./chartConfig";

describe("validateChartConfig", () => {
  it("accepts a valid config for existing columns", () => {
    const config = validateChartConfig(
      { type: "bar", title: "Revenue by region", xAxis: "region", yAxis: "revenue" },
      ["region", "revenue"]
    );
    expect(config).toEqual({
      type: "bar",
      title: "Revenue by region",
      xAxis: "region",
      yAxis: "revenue",
    });
  });

  it("rejects unsupported chart types", () => {
    expect(validateChartConfig({ type: "map3d", title: "x" })).toBeNull();
    expect(validateChartConfig({ type: "javascript", title: "x" })).toBeNull();
  });

  it("rejects axis references that are not in the result columns", () => {
    expect(
      validateChartConfig({ type: "bar", title: "x", xAxis: "nope", yAxis: "revenue" }, [
        "region",
        "revenue",
      ])
    ).toBeNull();
  });

  it("rejects non-string or oversized fields and non-objects", () => {
    expect(validateChartConfig("bar")).toBeNull();
    expect(validateChartConfig([])).toBeNull();
    expect(validateChartConfig({ type: "bar", title: 123 })).toBeNull();
    expect(validateChartConfig({ type: "bar", title: "x".repeat(500) })).toBeNull();
    expect(validateChartConfig({ type: "bar", title: "x", xAxis: { evil: true } })).toBeNull();
  });

  it("accepts malicious labels as plain text (escaping happens at render time)", () => {
    const config = validateChartConfig(
      { type: "bar", title: "<img src=x onerror=alert(1)>", xAxis: "region", yAxis: "revenue" },
      ["region", "revenue"]
    );
    expect(config?.title).toBe("<img src=x onerror=alert(1)>");
  });
});

describe("sanitizeLabel", () => {
  it("escapes HTML significant characters", () => {
    expect(sanitizeLabel('<script>alert("x")</script>')).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"
    );
  });
});
