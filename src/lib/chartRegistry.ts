import type { QueryResult } from "./duckdb";
import type { ChartTypeOverride } from "./chartTweaks";

function definition(series: "bar" | "line" | "pie" | "scatter", fields: "category" | "multiple" | "pair" | "coordinates" = "category") {
  return {
    series, fields,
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
} satisfies Record<Exclude<ChartTypeOverride, "table" | "kpi">, ReturnType<typeof definition>>;

export type CanvasType = keyof typeof registry;

function numeric(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return Number(value);
  return NaN;
}

export function buildChart(type: CanvasType, { rows, columns }: QueryResult, x: string, y: string) {
  const { fields, series } = registry[type];
  if (!rows.length || x === y || rows.some(r => r[x] == null || String(r[x]).trim() === "")) return null;
  const keys = [y];
  if (fields === "multiple" || fields === "pair") {
    keys.push(...columns.filter(c => c !== x && c !== y));
    if (keys.length < 2 || (fields === "pair" && keys.length !== 2)) return null;
  }
  const values = keys.map(k => rows.map(r => numeric(r[k])));
  if (values.some(v => !v.every(Number.isFinite))) return null;
  const labels = rows.map(r => String(r[x]));
  if (fields === "coordinates") {
    const xs = rows.map(r => numeric(r[x]));
    if (!xs.every(Number.isFinite)) return null;
    return {
      xAxis: { type: "value", name: x },
      yAxis: { type: "value", name: y },
      series: [{ type: series, name: y, data: xs.map((v,i) => [v, values[0][i]]) }],
    };
  }
  if (series === "pie") {
    if (values[0].some(v => v < 0) || !values[0].some(v => v > 0) || new Set(labels).size !== labels.length) return null;
    return { series: [{
      type: series, name: y, radius: type === "pie" ? "60%" : ["38%", "60%"],
      data: labels.map((name,i) => ({ name, value: values[0][i] })),
    }] };
  }
  const categories = { type: "category", data: labels };
  const measure = { type: "value" };
  return {
    xAxis: type === "horizontalBar" ? measure : categories,
    yAxis: type === "horizontalBar" ? categories : measure,
    series: keys.map((name,i) => ({
      name, data: values[i],
      type: type === "combination" && i === 1 ? "line" : series,
      stack: type === "stackedBar" ? "total" : undefined,
      areaStyle: type === "area" ? {} : undefined,
    })),
  };
}
