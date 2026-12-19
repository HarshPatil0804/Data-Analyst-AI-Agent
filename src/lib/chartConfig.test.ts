import { describe, it, expect } from "vitest";
import { resolveChartConfig, validateChartConfig, sanitizeLabel } from "./chartConfig";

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

describe("resolveChartConfig", () => {
  const rows = [
    { region: "Pune", total_revenue: 1200 },
    { region: "Mumbai", total_revenue: 900 },
  ];

  it("swaps reversed category/measure bindings for bar charts", () => {
    expect(
      resolveChartConfig(
        { type: "bar", title: "Revenue", xAxis: "total_revenue", yAxis: "region" },
        ["region", "total_revenue"],
        rows
      )
    ).toEqual({ type: "bar", title: "Revenue", xAxis: "region", yAxis: "total_revenue" });
  });

  it("resolves case and spacing differences and keeps a valid chart type when a hint is unknown", () => {
    expect(
      resolveChartConfig(
        { type: "bar", title: "Revenue", xAxis: "Region", yAxis: "Total Revenue" },
        ["region", "total_revenue"],
        rows
      )
    ).toEqual({ type: "bar", title: "Revenue", xAxis: "region", yAxis: "total_revenue" });
    expect(
      resolveChartConfig(
        { type: "bar", title: "Revenue", xAxis: "क्षेत्र", yAxis: "total_revenue" },
        ["region", "total_revenue"],
        rows
      )
    ).toEqual({ type: "bar", title: "Revenue", yAxis: "total_revenue" });
  });

  it("still rejects invalid chart types and structural fields", () => {
    expect(resolveChartConfig({ type: "map3d", title: "x" }, ["region"], rows)).toBeNull();
    expect(resolveChartConfig({ type: "bar", title: 123 }, ["region"], rows)).toBeNull();
    expect(resolveChartConfig({ type: "bar", title: "x", xAxis: { evil: true } }, ["region"], rows)).toBeNull();
  });
});

describe("sanitizeLabel", () => {
  it("escapes HTML significant characters", () => {
    expect(sanitizeLabel('<script>alert("x")</script>')).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"
    );
  });
});
