import { geoTypes } from "./geoFields.js";
import { numberOf } from "./chartStats.js";
import type { ChartConfig } from "./llm.js";

export const ALLOWED_CHART_TYPES = [
  "bar",
  "horizontalBar",
  "groupedBar",
  "stackedBar",
  "line",
  "area",
  "pie",
  "donut",
  "combination",
  "scatter",
  "bubble",
  "histogram",
  "boxplot",
  "heatmap",
  "radar",
  "gauge",
  "funnel",
  "waterfall",
  "pareto",
  "treemap",
  "sunburst",
  "tree",
  "sankey",
  "network",
  "parallel",
  "calendar",
  "candlestick",
  "themeRiver",
  ...geoTypes,
  "kpi",
  "none",
] as const;

const MAX_TITLE_LENGTH = 200;
const MAX_AXIS_NAME_LENGTH = 200;

/**
 * Runtime validation for model-generated chart configuration. Model output is
 * untrusted: reject unknown chart types, non-string or oversized fields, and
 * axis references that do not exist in the actual result columns.
 */
export function validateChartConfig(input: unknown, columns?: string[]): ChartConfig | null {
  if (input === null || input === undefined) return null;
  if (typeof input !== "object" || Array.isArray(input)) return null;

  const raw = input as Record<string, unknown>;
  const type = raw.type;
  if (typeof type !== "string" || !(ALLOWED_CHART_TYPES as readonly string[]).includes(type)) {
    return null;
  }

  const title = raw.title === undefined ? "" : raw.title;
  if (typeof title !== "string" || title.length > MAX_TITLE_LENGTH) return null;

  const xAxis = raw.xAxis;
  const yAxis = raw.yAxis;
  if (xAxis !== undefined && typeof xAxis !== "string") return null;
  if (yAxis !== undefined && typeof yAxis !== "string") return null;
  if (typeof xAxis === "string" && xAxis.length > MAX_AXIS_NAME_LENGTH) return null;
  if (typeof yAxis === "string" && yAxis.length > MAX_AXIS_NAME_LENGTH) return null;

  if (columns) {
    const known = new Set(columns);
    if (xAxis !== undefined && xAxis !== "" && !known.has(xAxis as string)) return null;
    if (yAxis !== undefined && yAxis !== "" && !known.has(yAxis as string)) return null;
  }

  return {
    type: type as ChartConfig["type"],
    title,
    ...(typeof xAxis === "string" && xAxis ? { xAxis } : {}),
    ...(typeof yAxis === "string" && yAxis ? { yAxis } : {}),
  };
}

function matchResultColumn(name: string | undefined, columns: string[]): string | undefined {
  if (!name) return undefined;
  if (columns.includes(name)) return name;
  const normalized = name.normalize("NFKC").trim().toLowerCase();
  const compact = normalized.replace(/[^\p{L}\p{N}]/gu, "");
  const exact = columns.filter((column) => column.normalize("NFKC").trim().toLowerCase() === normalized);
  if (exact.length === 1) return exact[0];
  const compactMatches = columns.filter(
    (column) => column.normalize("NFKC").trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") === compact
  );
  return compactMatches.length === 1 ? compactMatches[0] : undefined;
}

/**
 * Resolves provider-generated axis hints against the actual result columns without
 * weakening structural validation. Valid chart types/titles are retained even when
 * an axis hint is missing, uses different spacing/case, or has category/measure roles
 * reversed. The renderer then binds only real columns and real data roles.
 */
export function resolveChartConfig(
  input: unknown,
  columns: string[],
  rows?: Record<string, unknown>[]
): ChartConfig | null {
  const structurallyValid = validateChartConfig(input);
  if (!structurallyValid) return null;
  let xAxis = matchResultColumn(structurallyValid.xAxis, columns);
  let yAxis = matchResultColumn(structurallyValid.yAxis, columns);
  if (xAxis === yAxis) yAxis = undefined;

  const type = structurallyValid.type;
  const preservesMeasureOrder = [
    "scatter",
    "bubble",
    "heatmap",
    "parallel",
    "candlestick",
    "gauge",
    "geoBubble",
    "geoHeatmap",
    "geoFlow",
  ].includes(type);
  if (rows && rows.length > 0 && !preservesMeasureOrder && xAxis && yAxis) {
    const numeric = (column: string) =>
      rows.some((row) => row[column] !== null && row[column] !== "" && Number.isFinite(numberOf(row[column])));
    if (numeric(xAxis) && !numeric(yAxis)) {
      [xAxis, yAxis] = [yAxis, xAxis];
    }
  }

  return {
    type,
    title: structurallyValid.title,
    ...(xAxis ? { xAxis } : {}),
    ...(yAxis ? { yAxis } : {}),
  };
}

/**
 * Strips HTML-significant characters from text placed into tooltips. Tooltips
 * render in ECharts rich-text mode (never HTML), and this is a second layer of
 * defense for any text that might later be rendered in an HTML context.
 */
export function sanitizeLabel(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
