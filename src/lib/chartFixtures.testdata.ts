import type { ChartId } from "./chartRegistry";
import type { QueryResult } from "./duckdb";

const categories = [
  { label: "東京", value: 7 },
  { label: "Paris", value: 5 },
  { label: "<b>A</b>", value: 2 },
];
const hierarchy = [
  { id: "A", parent: null, value: 7 },
  { id: "B", parent: "A", value: 5 },
  { id: "C", parent: "A", value: 2 },
];
const edges = [
  { source: "A", target: "B", weight: 4 },
  { source: "B", target: "C", weight: 3 },
];
const pairs = [
  { a: 1, b: 3 },
  { a: 2, b: 1 },
  { a: 3, b: 2 },
];
export function fixture(type: ChartId): QueryResult {
  const rows =
    (
      {
        groupedBar: categories.map((r) => ({ ...r, b: 3 })),
        stackedBar: categories.map((r) => ({ ...r, b: 1 })),
        combination: categories.map((r) => ({ ...r, b: 4 })),
        scatter: pairs,
        bubble: pairs.map((r) => ({ ...r, size: r.b })),
        heatmap: pairs,
        parallel: categories,
        gauge: [{ value: 6, min: 1, max: 10 }],
        waterfall: [
          { label: "A", value: 3 },
          { label: "B", value: -5 },
          { label: "C", value: 4 },
        ],
        tree: hierarchy,
        treemap: hierarchy,
        sunburst: hierarchy,
        network: edges,
        sankey: edges,
        calendar: [
          { date: "2024-02-29", value: 2 },
          { date: "2024-02-29", value: 1 },
          { date: "2024-01-01", value: 5 },
        ],
        candlestick: [
          { date: "2024-02-01", open: 3, close: 2, low: 1, high: 5 },
          { date: "2024-01-01", open: 2, close: 3, low: 2, high: 4 },
        ],
        themeRiver: ["2024-02-01", "2024-01-01"].flatMap((date, i) =>
          ["a", "b"].map((category, j) => ({ date, category, value: i + j + 1 }))
        ),
      } as Partial<Record<ChartId, QueryResult["rows"]>>
    )[type] ?? categories;
  return { columns: Object.keys(rows[0]), rows: rows.map((row) => ({ ...row })) };
}
