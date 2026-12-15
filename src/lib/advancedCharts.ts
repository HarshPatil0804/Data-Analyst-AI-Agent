import type { EChartsCoreOption } from "echarts/core";
import type { QueryResult } from "./duckdb";
import { boxSummary, correlations, histogram, numberOf, pareto, validDay } from "./chartStats";
import { edges, hierarchy, waterfall } from "./chartStructures";

const basic = () => import("./chartRenderer");
const loaders = {
  statistics: () => import("./statsRenderer"),
  business: () => import("./businessRenderer"),
  hierarchy: () => import("./hierarchyRenderer"),
  relationships: () => import("./relationsRenderer"),
  time: () => import("./timeRenderer"),
};
function entry(category: keyof typeof loaders, fields: string, load = loaders[category]) {
  return {
    category,
    fields,
    load,
    exports: ["png", "csv"],
    fallback: "table",
    interactions: ["tooltip"],
  } as const;
}
export const advanced = {
  bubble: entry("statistics", "x, y, size", basic),
  histogram: entry("statistics", "y", basic),
  boxplot: entry("statistics", "y"),
  heatmap: entry("statistics", "2–20 × #"),
  radar: entry("statistics", "x, y ≥ 0"),
  gauge: entry("business", "min ≤ value ≤ max"),
  funnel: entry("business", "x, y ≥ 0"),
  waterfall: entry("business", "x, y, [kind]"),
  pareto: entry("business", "x, y ≥ 0", basic),
  tree: entry("hierarchy", "id, parent"),
  treemap: entry("hierarchy", "id, parent, value"),
  sunburst: entry("hierarchy", "id, parent, value"),
  sankey: entry("relationships", "source, target, weight > 0"),
  network: entry("relationships", "source, target"),
  parallel: entry("relationships", "2–12 × (123 / ABC)"),
  calendar: entry("time", "YYYY-MM-DD, Σ y"),
  candlestick: entry("time", "YYYY-MM-DD, open, high, low, close"),
  themeRiver: entry("time", "YYYY-MM-DD, category, value"),
};
export type Advanced = keyof typeof advanced;

const axis = { type: "value" };
const category = (data: string[]) => ({ type: "category", data });
const cartesian = (labels: string[]) => ({ xAxis: category(labels), yAxis: axis });
const scale = (min: number, max: number) => ({
  min,
  max,
  orient: "horizontal",
  bottom: 0,
  left: "center",
  calculable: true,
});

export function buildAdvanced(
  type: Advanced,
  { rows, columns }: QueryResult,
  x: string,
  y: string,
  locale = "en"
): EChartsCoreOption | null {
  const n = rows.length;
  if (!n || n > 10000 || columns.length > 100) return null;
  const field = (...names: string[]) => columns.find((k) => names.includes(k.toLowerCase()));
  const nums = (key: string) => rows.map((r) => numberOf(r[key]));
  const complete = (a: number[]) => a.every(Number.isFinite);
  const text = (key: string) => rows.map((r) => String(r[key] ?? ""));
  const labels = text(x),
    values = nums(y);
  const unique = new Set(labels).size === n;
  const validLabels = labels.every((s) => s.trim() && s.length <= 256);
  const f = new Intl.NumberFormat(locale, { maximumSignificantDigits: 16 });
  const measure = field("value", "weight");
  if (type === "tree" || type === "treemap" || type === "sunburst") {
    const id = field("id", "name"),
      parent = field("parent", "parent_id");
    if (!id || !parent || (type !== "tree" && !measure)) return null;
    const data = hierarchy(rows, id, parent, type === "tree" ? undefined : measure);
    return data
      ? {
          series: [
            { type, data, top: 48, bottom: 30, roam: true, initialTreeDepth: 3, radius: ["0%", "70%"] },
          ],
        }
      : null;
  }
  if (type === "network" || type === "sankey") {
    const a = field("source"),
      b = field("target");
    if (!a || !b) return null;
    const graph = edges(rows, a, b, field("weight", "value"), type === "sankey");
    if (!graph) return null;
    return {
      series: [
        {
          ...graph,
          top: 50,
          type: type === "network" ? "graph" : "sankey",
          layout: type === "network" ? "circular" : "none",
          roam: true,
          label: { show: true },
          edgeSymbol: ["none", "arrow"],
        },
      ],
    };
  }
  if (type === "parallel") {
    if (columns.length < 2 || columns.length > 12 || n > 2000) return null;
    const data: (number | string)[][] = rows.map(() => []);
    const parallelAxis = [];
    for (const [dim, key] of columns.entries()) {
      const a = nums(key),
        strings = text(key),
        numeric = complete(a);
      if (
        !numeric &&
        (a.some(Number.isFinite) || strings.some((s) => !s.trim()) || new Set(strings).size > 50)
      )
        return null;
      parallelAxis.push({ dim, name: key, ...(numeric ? axis : category([...new Set(strings)])) });
      rows.forEach((_, i) => data[i].push(numeric ? a[i] : strings[i]));
    }
    return { parallelAxis, parallel: { top: 75 }, series: [{ type, data }] };
  }
  if (type === "heatmap") {
    const keys = columns.filter(
      (k) =>
        rows.every((r) => r[k] == null || r[k] === "" || Number.isFinite(numberOf(r[k]))) &&
        nums(k).some(Number.isFinite)
    );
    if (keys.length < 2 || keys.length > 20) return null;
    const matrix = correlations(keys.map(nums));
    const data = matrix.flatMap((row, i) => row.flatMap((v, j) => (v === null ? [] : [[i, j, v]])));
    if (!data.some(([i, j]) => i !== j)) return null;
    return {
      xAxis: category(keys),
      yAxis: category(keys),
      visualMap: scale(-1, 1),
      series: [
        {
          type,
          data,
          label: {
            show: keys.length <= 6,
            formatter: ({ value }: { value: number[] }) => f.format(+value[2].toFixed(3)),
          },
        },
      ],
    };
  }
  if (type === "histogram" || type === "boxplot") {
    if (!values.some(Number.isFinite)) return null;
    if (type === "histogram") {
      const bins = histogram(values);
      if (!bins.length) return null;
      return {
        ...cartesian(
          bins.map(
            (b, i) => "[" + f.format(b.lo) + ", " + f.format(b.hi) + (i === bins.length - 1 ? "]" : ")")
          )
        ),
        series: [{ type: "bar", barCategoryGap: 0, name: y, data: bins.map((b) => b.count) }],
      };
    }
    const b = boxSummary(values);
    if (!b) return null;
    return {
      ...cartesian([y]),
      series: [
        { type, data: [[b.lower, b.q1, b.median, b.q3, b.upper]] },
        { type: "scatter", data: b.outliers.map((v) => [0, v]) },
      ],
    };
  }
  if (type === "gauge") {
    const lo = field("min"),
      hi = field("max"),
      key = field("value") ?? y;
    if (n !== 1 || !lo || !hi || [lo, hi].includes(key)) return null;
    const min = nums(lo)[0],
      max = nums(hi)[0],
      value = nums(key)[0];
    return min < max && min <= value && value <= max
      ? {
          series: [
            {
              type,
              min,
              max,
              data: [{ value, name: key }],
              detail: { formatter: (v: number) => f.format(v) },
            },
          ],
        }
      : null;
  }
  if (type === "bubble") {
    const size =
      field("size", "radius") ?? (columns.length === 3 ? columns.find((k) => k !== x && k !== y) : undefined);
    if (!size || new Set([x, y, size]).size !== 3) return null;
    const xs = nums(x),
      sizes = nums(size),
      max = Math.max(...sizes);
    if (!complete(xs) || !complete(values) || !sizes.every((v) => v > 0)) return null;
    return {
      xAxis: { ...axis, name: x },
      yAxis: { ...axis, name: y },
      series: [
        {
          type: "scatter",
          name: size,
          data: xs.map((v, i) => [v, values[i], sizes[i]]),
          symbolSize: (p: number[]) => 48 * Math.sqrt(p[2] / max),
        },
      ],
    };
  }
  if (type === "calendar" || type === "themeRiver" || type === "candlestick") {
    const dateKey = field("date", "day", "time") ?? x;
    const dates = text(dateKey);
    if (!dates.every(validDay) || (type === "calendar" && dateKey === y)) return null;
    const order = dates.map((_, i) => i).sort((a, b) => dates[a].localeCompare(dates[b]));
    if (type === "candlestick") {
      const keys = ["open", "close", "low", "high"].map((k) => field(k));
      if (keys.includes(undefined) || new Set(dates).size !== n) return null;
      const data = order.map((i) => keys.map((k) => numberOf(rows[i][k!])));
      if (!data.every(([o, c, l, h]) => l <= Math.min(o, c) && h >= Math.max(o, c))) return null;
      return { ...cartesian(order.map((i) => dates[i])), series: [{ type, data }] };
    }
    const a = nums(type === "themeRiver" ? (measure ?? y) : y);
    if (!complete(a)) return null;
    if (type === "calendar") {
      const days = new Map<string, number>();
      for (const i of order) days.set(dates[i], (days.get(dates[i]) ?? 0) + a[i]);
      const totals = [...days.values()];
      if (!complete(totals) || new Set(dates.map((s) => s.slice(0, 4))).size !== 1) return null;
      return {
        calendar: {
          range: dates[0].slice(0, 4),
          top: 65,
          left: 40,
          right: 15,
          cellSize: ["auto", 24],
          monthLabel: {
            nameMap: Array.from({ length: 12 }, (_, i) =>
              new Intl.DateTimeFormat(locale, { month: "short" }).format(new Date(2024, i, 1))
            ),
          },
          dayLabel: { show: false },
        },
        visualMap: scale(Math.min(...totals), Math.max(...totals)),
        series: [{ type: "heatmap", coordinateSystem: "calendar", name: "Σ " + y, data: [...days] }],
      };
    }
    const key = field("category", "series");
    if (
      !key ||
      !measure ||
      new Set([key, measure, dateKey]).size !== 3 ||
      a.some((v) => v < 0) ||
      !a.some((v) => v > 0)
    )
      return null;
    const names = text(key),
      days = new Set(dates),
      groups = new Set(names);
    if (
      names.some((s) => !s.trim()) ||
      days.size < 2 ||
      groups.size > 40 ||
      days.size * groups.size !== n ||
      new Set(dates.map((d, i) => d + names[i])).size !== n
    )
      return null;
    return {
      singleAxis: { type: "time", top: 55, bottom: 55 },
      series: [{ type, data: order.map((i) => [dates[i], a[i], names[i]]) }],
    };
  }
  if (!validLabels || !complete(values) || x === y) return null;
  if (type === "waterfall") {
    const kind = field("kind") ?? (field("type") !== x ? field("type") : undefined);
    const data = waterfall(values, kind ? text(kind).map((s) => s.toLowerCase()) : rows.map(() => "change"));
    return data ? { ...cartesian(labels), series: [{ type: "candlestick", name: y, data }] } : null;
  }
  if (!unique || values.some((v) => v < 0) || !values.some((v) => v > 0)) return null;
  if (type === "pareto") {
    const p = pareto(values);
    return p
      ? {
          xAxis: category(p.order.map((i) => labels[i])),
          yAxis: [axis, { ...axis, min: 0, max: 100, axisLabel: { formatter: "{value}%" } }],
          series: [
            { type: "bar", name: y, data: p.order.map((i) => values[i]) },
            { type: "line", name: "%", yAxisIndex: 1, data: p.percent },
          ],
        }
      : null;
  }
  if (type === "radar") {
    if (n < 3 || n > 16) return null;
    const max = Math.max(...values);
    return {
      radar: { radius: "58%", indicator: labels.map((name) => ({ name, max })) },
      series: [{ type, data: [{ name: y, value: values }] }],
    };
  }
  if (type !== "funnel") return null;
  return n >= 2 && n <= 40
    ? {
        series: [
          {
            type: "funnel",
            sort: "none",
            top: 45,
            bottom: 45,
            max: Math.max(...values),
            data: labels.map((name, i) => ({ name, value: values[i] })),
          },
        ],
      }
    : null;
}
