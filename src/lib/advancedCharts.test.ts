import { expect, it } from "vitest";
import { advanced, buildAdvanced, type Advanced } from "./advancedCharts";
import { fixture } from "./chartFixtures.testdata";
import { recommend } from "./chartRegistry";
import { edges, hierarchy, waterfall } from "./chartStructures";
import { validateChartConfig } from "./chartConfig";

for (const type of Object.keys(advanced) as Advanced[]) {
  it("validates " + type + " and rejects missing data", async () => {
    const r = fixture(type),
      [x, y] = r.columns;
    expect(validateChartConfig({ type, xAxis: x, yAxis: y, formatter: "bad" }, r.columns)).toEqual({
      type,
      xAxis: x,
      yAxis: y,
      title: "",
    });
    expect(buildAdvanced(type, r, x, y)?.series).toBeTruthy();
    expect(buildAdvanced(type, { ...r, rows: [] }, x, y)).toBeNull();
    expect(buildAdvanced(type, { ...r, rows: [{}] }, x, y)).toBeNull();
    const [a, b] = await Promise.all([advanced[type].load(), advanced[type].load()]);
    expect(a.init).toBe(b.init);
  });
}
it("detects invalid parent chains and uses only leaf weights", () => {
  const rows = fixture("tree").rows;
  expect(hierarchy(rows, "id", "parent", "value")?.[0].value).toBeUndefined();
  for (const bad of [
    rows.concat(rows),
    rows.slice(1),
    [{ id: "A", parent: "B" }, ...rows.slice(1)],
    Array.from({ length: 23 }, (_, id) => ({ id, parent: id ? id - 1 : null })),
  ])
    expect(hierarchy(bad, "id", "parent")).toBeNull();
});
it("rejects cyclic flows, zero weights and missing endpoints", () => {
  const rows = fixture("sankey").rows;
  for (const bad of [
    { source: "C", target: "A", weight: 1 },
    { source: "B", target: "D", weight: 0 },
    { source: "D", weight: 1 },
  ])
    expect(edges([...rows, bad], "source", "target", "weight", true)).toBeNull();
});
it("handles zero crossings, explicit totals and inconsistent totals", () => {
  expect(waterfall([3, -5, -2, 4, 2], ["change", "change", "subtotal", "change", "total"])).toEqual([
    [0, 3, 0, 3],
    [3, -2, -2, 3],
    [0, -2, -2, 0],
    [-2, 2, -2, 2],
    [0, 2, 0, 2],
  ]);
  expect(waterfall([1, 3], ["change", "total"])).toBeNull();
});
it("aggregates calendar days, sorts OHLC and rejects incomplete time series", () => {
  const c = fixture("calendar");
  expect(buildAdvanced("calendar", c, "date", "value")).toMatchObject({
    series: [
      {
        data: [
          ["2024-01-01", 5],
          ["2024-02-29", 3],
        ],
      },
    ],
  });
  const r = fixture("candlestick");
  expect(buildAdvanced("candlestick", r, "date", "open")).toMatchObject({
    series: [
      {
        data: [
          [2, 3, 2, 4],
          [3, 2, 1, 5],
        ],
      },
    ],
  });
  r.rows[0].high = 1;
  expect(buildAdvanced("candlestick", r, "date", "open")).toBeNull();
  const t = fixture("themeRiver");
  t.rows.pop();
  expect(buildAdvanced("themeRiver", t, "date", "value")).toBeNull();
});
it("recommends charts only on compatible schemas", () => {
  for (const type of ["treemap", "sankey", "candlestick", "gauge", "scatter", "groupedBar"] as const)
    expect(recommend(fixture(type))).toBe(type);
  expect(recommend({ rows: [], columns: [] })).toBe("table");
});
it("rejects invented scales, sizes, stages and negative shares", () => {
  for (const type of ["gauge", "bubble", "funnel", "pareto", "radar"] as const) {
    const result = fixture(type);
    const [x, y] = result.columns;
    if (type === "gauge") delete result.rows[0].min;
    else if (type === "bubble") result.rows[0].size = -1;
    else if (type === "funnel") result.rows[1][x] = result.rows[0][x];
    else result.rows[0][y] = -1;
    expect(buildAdvanced(type, result, x, y)).toBeNull();
  }
});
it("retains stage order and never fills gaps in parallel dimensions", () => {
  const r = fixture("funnel");
  r.rows.reverse();
  expect(buildAdvanced("funnel", r, "label", "value")).toMatchObject({
    series: [{ sort: "none", data: [{ value: 2 }, { value: 5 }, { value: 7 }] }],
  });
  r.rows[1].value = null;
  expect(buildAdvanced("parallel", r, "label", "value")).toBeNull();
});
it("omits undefined correlations and never emits invalid OHLC or dates", () => {
  const r = fixture("heatmap");
  r.rows.forEach((row) => (row.b = 1));
  expect(buildAdvanced("heatmap", r, "a", "b")).toBeNull();
  const c = fixture("candlestick");
  delete c.rows[1].low;
  expect(buildAdvanced("candlestick", c, "date", "open")).toBeNull();
  const d = fixture("calendar");
  d.rows[0].date = "2024-02-30";
  expect(buildAdvanced("calendar", d, "date", "value")).toBeNull();
});
it("enforces graph and hierarchy resource limits", () => {
  const chain = Array.from({ length: 250 }, (_, i) => ({ a: i, b: i + 1, w: 1 }));
  expect(edges(chain, "a", "b", "w", true)).toBeNull();
  expect(hierarchy(Array(1501).fill({}), "id", "parent")).toBeNull();
});
