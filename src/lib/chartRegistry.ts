import { recommendGeo, type GeoRole, type GeoType } from "./geoFields";
import { advanced, buildAdvanced, type Advanced } from "./advancedCharts";
import { numberOf as numeric } from "./chartStats";
import { chooseChartType } from "./chartSelection";
import type { QueryResult } from "./duckdb";
import type { ChartTypeOverride } from "./chartTweaks";

function definition(
  series: "bar" | "line" | "pie" | "scatter",
  fields: "category" | "multiple" | "pair" | "coordinates" = "category"
) {
  return {
    series,
    fields,
    category: series === "scatter" ? "statistics" : "comparison",
    exports: ["png", "csv"],
    interactions: ["tooltip", "legend"],
    fallback: "table",
    load: () => import("./chartRenderer"),
  } as const;
}

export const registry = {
  bar: definition("bar"),
  horizontalBar: definition("bar"),
  groupedBar: definition("bar", "multiple"),
  stackedBar: definition("bar", "multiple"),
  line: definition("line"),
  area: definition("line"),
  pie: definition("pie"),
  donut: definition("pie"),
  combination: definition("bar", "pair"),
  scatter: definition("scatter", "coordinates"),
} satisfies Record<
  Exclude<ChartTypeOverride, "table" | "kpi" | Advanced | GeoType>,
  ReturnType<typeof definition>
>;

export type CanvasType = keyof typeof registry;

export const allCharts = { ...registry, ...advanced };
const mapDefinition = (fields: GeoRole[]) =>
  ({
    category: "geography",
    fields,
    load: () => import("../components/GeoView"),
    fallback: "table",
    exports: ["png", "csv"],
    interactions: ["select", "roam", "reset"],
  }) as const;
export const selectableCharts = {
  ...allCharts,
  choropleth: mapDefinition(["region", "measure"]),
  geoBubble: mapDefinition(["lat", "lon"]),
  geoHeatmap: mapDefinition(["lat", "lon"]),
  geoFlow: mapDefinition(["fromLat", "fromLon", "toLat", "toLon"]),
};
export type ChartId = keyof typeof allCharts;

export function optionsFor(type: ChartId, result: QueryResult, x: string, y: string, locale?: string) {
  return Object.hasOwn(advanced, type)
    ? buildAdvanced(type as Advanced, result, x, y, locale)
    : buildChart(type as CanvasType, result, x, y);
}

export function recommend(result: QueryResult): ChartTypeOverride {
  const { columns, rows } = result;
  if (!rows.length || !columns.length || columns.length > 100) return "table";
  if (columns.length === 1 && rows.length === 1) return "kpi";
  const geographic = recommendGeo(result);
  if (geographic) return geographic;
  const has = (key: string) => columns.some((k) => k.toLowerCase() === key);
  const nums = columns.filter((k) => rows.every((r) => Number.isFinite(numeric(r[k]))));
  const x = columns.find((c) => !nums.includes(c)) ?? columns[0];
  const y = nums.find((c) => c !== x) ?? nums[0];
  const choices: ChartId[] = [];
  if (columns.length === 1 && rows.some((r) => Number.isFinite(numeric(r[x])))) return "histogram";
  if (has("open") && has("close")) choices.push("candlestick");
  if (has("parent") || has("parent_id")) choices.push("treemap", "tree");
  if (has("source") && has("target")) choices.push("sankey", "network");
  if (has("min") && has("max") && has("value")) choices.push("gauge");
  if (nums.length === columns.length) choices.push(columns.length === 2 ? "scatter" : "parallel");
  else if (nums.length === columns.length - 1 && nums.length > 1) choices.push("groupedBar");
  const simple = chooseChartType(result);
  if (simple) choices.push(simple.type, "bar");
  return choices.find((type) => optionsFor(type, result, x, y)) ?? "table";
}

export function buildChart(type: CanvasType, { rows, columns }: QueryResult, x: string, y: string) {
  const { fields, series } = registry[type];
  if (
    !rows.length ||
    columns.length > 100 ||
    x === y ||
    rows.some((r) => r[x] == null || String(r[x]).trim() === "")
  )
    return null;
  const keys = [y];
  if (fields === "multiple" || fields === "pair") {
    keys.push(...columns.filter((c) => c !== x && c !== y));
    if (keys.length < 2 || (fields === "pair" && keys.length !== 2)) return null;
  }
  const values = keys.map((k) => rows.map((r) => numeric(r[k])));
  if (values.some((v) => !v.every(Number.isFinite))) return null;
  const labels = rows.map((r) => String(r[x]));
  if (fields === "coordinates") {
    const xs = rows.map((r) => numeric(r[x]));
    if (!xs.every(Number.isFinite)) return null;
    return {
      xAxis: { type: "value", name: x },
      yAxis: { type: "value", name: y },
      series: [{ type: series, name: y, data: xs.map((v, i) => [v, values[0][i]]) }],
    };
  }
  if (series === "pie") {
    if (
      values[0].some((v) => v < 0) ||
      !values[0].some((v) => v > 0) ||
      new Set(labels).size !== labels.length
    )
      return null;
    return {
      series: [
        {
          type: series,
          name: y,
          radius: type === "pie" ? "60%" : ["38%", "60%"],
          data: labels.map((name, i) => ({ name, value: values[0][i] })),
        },
      ],
    };
  }
  const categories = { type: "category", data: labels };
  const measure = { type: "value" };
  return {
    xAxis: type === "horizontalBar" ? measure : categories,
    yAxis: type === "horizontalBar" ? categories : measure,
    series: keys.map((name, i) => ({
      name,
      data: values[i],
      type: type === "combination" && i === 1 ? "line" : series,
      stack: type === "stackedBar" ? "total" : undefined,
      areaStyle: type === "area" ? {} : undefined,
    })),
  };
}
