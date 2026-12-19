import { ALLOWED_CHART_TYPES } from "./chartConfig";
import { geoTypes, type GeoType } from "./geoFields";
import type {
  Aggregation,
  CardChartType,
  Dashboard,
  DashboardCard,
  DashboardExport,
  DashboardFilter,
  DashboardGeoConfig,
  DashboardState,
  MetricDefinition,
  MetricOperation,
} from "./dashboardTypes";
import {
  DASHBOARD_SCHEMA_VERSION,
  MAX_CARDS_PER_DASHBOARD,
  MAX_DASHBOARD_FILTERS,
  MAX_DASHBOARDS,
  MAX_FILTER_VALUES,
  MAX_IMPORT_BYTES,
  MAX_TOP_N,
} from "./dashboardTypes";
import { COMPARISON_PRESETS, parseDateMs } from "./dashboardEngine";
import type { KpiComparisonConfig, KpiTargetConfig } from "./dashboardTypes";
import { nextDashboardId } from "./dashboardProvenance";

export type ImportErrorCode =
  | "file-too-large"
  | "invalid-json"
  | "unsafe-key"
  | "unsupported-version"
  | "invalid-shape"
  | "too-many-dashboards"
  | "too-many-cards"
  | "invalid-card"
  | "invalid-plan"
  | "invalid-filter"
  | "invalid-geo";

const MAX_IMPORTED_CARDS = 200;
const MAX_NESTING = 12;
const AGGREGATIONS: Aggregation[] = [
  "sum",
  "avg",
  "min",
  "max",
  "count",
  "distinct_count",
  "weighted_avg",
  "first",
];
const DATE_GRAINS = ["year", "quarter", "month", "day"];
const METRIC_OPS: MetricOperation[] = [...AGGREGATIONS, "ratio", "percent"];
const SNAPSHOT_REASONS = [
  "no-dataset",
  "kpi-metric-required",
  "unsupported-shape",
  "chart-not-recalculable",
  "explicit",
];
const CARD_CHART_TYPES = new Set<string>([
  ...ALLOWED_CHART_TYPES,
  "table",
  "none",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeString(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length <= maxLength;
}

/** Rejects excessive JSON nesting and prototype-pollution keys before validation. */
export function validateJsonSafety(value: unknown, depth = 0): ImportErrorCode | null {
  if (depth > MAX_NESTING) return "invalid-json";
  if (Array.isArray(value)) {
    if (value.length > 50_000) return "invalid-json";
    for (const item of value) {
      const err = validateJsonSafety(item, depth + 1);
      if (err) return err;
    }
    return null;
  }
  if (isRecord(value)) {
    const keys = Object.keys(value);
    if (keys.length > 500) return "invalid-json";
    for (const key of keys) {
      if (key === "__proto__" || key === "constructor" || key === "prototype") {
        return "unsafe-key";
      }
      const err = validateJsonSafety(value[key], depth + 1);
      if (err) return err;
    }
  }
  return null;
}

function validateMetricShape(raw: unknown): MetricDefinition | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.op !== "string" || !METRIC_OPS.includes(raw.op as MetricOperation)) {
    return null;
  }
  const metric: MetricDefinition = { op: raw.op as MetricOperation };
  for (const key of ["column", "weight", "numerator", "denominator"] as const) {
    if (raw[key] !== undefined) {
      if (!safeString(raw[key], 200) || !raw[key]) return null;
      metric[key] = raw[key] as string;
    }
  }
  if (raw.format !== undefined) {
    if (raw.format !== "number" && raw.format !== "percent") return null;
    metric.format = raw.format;
  }
  if (metric.op === "ratio" || metric.op === "percent") {
    if (!metric.numerator || !metric.denominator) return null;
  } else if (!metric.column) {
    return null;
  }
  if (metric.op === "weighted_avg" && !metric.weight) return null;
  return metric;
}

function validateComparisonShape(raw: unknown): KpiComparisonConfig | null {
  if (!isRecord(raw)) return null;
  if (!safeString(raw.dateColumn, 200) || !raw.dateColumn) return null;
  if (
    typeof raw.preset !== "string" ||
    !COMPARISON_PRESETS.includes(raw.preset as KpiComparisonConfig["preset"])
  ) {
    return null;
  }
  const isDateOnly = (value: unknown): value is string =>
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && parseDateMs(value) !== null;
  if (!isDateOnly(raw.currentStart) || !isDateOnly(raw.currentEnd)) return null;
  if ((parseDateMs(raw.currentStart) as number) > (parseDateMs(raw.currentEnd) as number)) return null;
  const config: KpiComparisonConfig = {
    dateColumn: raw.dateColumn,
    preset: raw.preset as KpiComparisonConfig["preset"],
    currentStart: raw.currentStart,
    currentEnd: raw.currentEnd,
  };
  if (raw.preset === "custom") {
    if (!isDateOnly(raw.previousStart) || !isDateOnly(raw.previousEnd)) return null;
    if ((parseDateMs(raw.previousStart) as number) > (parseDateMs(raw.previousEnd) as number)) return null;
    config.previousStart = raw.previousStart;
    config.previousEnd = raw.previousEnd;
  }
  return config;
}

function validateTargetShape(raw: unknown): KpiTargetConfig | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.value !== "number" || !Number.isFinite(raw.value)) return null;
  if (raw.direction !== "higher-better" && raw.direction !== "lower-better") return null;
  return { value: raw.value, direction: raw.direction };
}

function validatePlanShape(raw: unknown): DashboardCard["plan"] | null {
  if (!isRecord(raw) || typeof raw.kind !== "string") return null;
  if (raw.kind === "group") {
    if (!safeString(raw.category, 200) || !raw.category) return null;
    if (
      !Array.isArray(raw.measures) ||
      raw.measures.length === 0 ||
      raw.measures.length > 32 ||
      !raw.measures.every((m) => safeString(m, 200) && m.length > 0)
    ) {
      return null;
    }
    if (typeof raw.aggregation !== "string" || !AGGREGATIONS.includes(raw.aggregation as Aggregation)) {
      return null;
    }
    if (raw.weight !== undefined && (!safeString(raw.weight, 200) || !raw.weight)) return null;
    if (raw.aggregation === "weighted_avg" && (!raw.weight || raw.measures.length !== 1)) return null;
    if (raw.dateGrain !== undefined && (typeof raw.dateGrain !== "string" || !DATE_GRAINS.includes(raw.dateGrain))) {
      return null;
    }
    let categoryAlias: string | undefined;
    if (raw.categoryAlias !== undefined) {
      if (!safeString(raw.categoryAlias, 200) || !raw.categoryAlias) return null;
      categoryAlias = raw.categoryAlias;
    }
    let measureAliases: Record<string, string> | undefined;
    if (raw.measureAliases !== undefined) {
      if (!isRecord(raw.measureAliases)) return null;
      const entries = Object.entries(raw.measureAliases);
      if (entries.length > 32) return null;
      const aliases: Record<string, string> = {};
      for (const [column, alias] of entries) {
        if (!(raw.measures as string[]).includes(column)) return null;
        if (!safeString(alias, 200) || !alias) return null;
        aliases[column] = alias;
      }
      measureAliases = aliases;
    }
    const outputNames = [
      categoryAlias ?? (raw.category as string),
      ...(raw.measures as string[]).map((m) => measureAliases?.[m] ?? m),
    ];
    if (new Set(outputNames).size !== outputNames.length) return null;
    return {
      kind: "group",
      category: raw.category,
      ...(categoryAlias ? { categoryAlias } : {}),
      measures: raw.measures as string[],
      ...(measureAliases ? { measureAliases } : {}),
      aggregation: raw.aggregation as Aggregation,
      ...(raw.weight ? { weight: raw.weight as string } : {}),
      ...(raw.dateGrain ? { dateGrain: raw.dateGrain as "year" | "quarter" | "month" | "day" } : {}),
    };
  }
  if (raw.kind === "metric") {
    const metric = validateMetricShape(raw.metric);
    return metric ? { kind: "metric", metric } : null;
  }
  if (raw.kind === "rows") {
    if (
      !Array.isArray(raw.columns) ||
      raw.columns.length === 0 ||
      raw.columns.length > 100 ||
      !raw.columns.every((c) => safeString(c, 200) && c.length > 0)
    ) {
      return null;
    }
    return { kind: "rows", columns: raw.columns as string[] };
  }
  if (raw.kind === "snapshot") {
    if (typeof raw.reason !== "string" || !SNAPSHOT_REASONS.includes(raw.reason)) return null;
    return { kind: "snapshot", reason: raw.reason as "explicit" };
  }
  return null;
}

function validateFilterShape(raw: unknown): DashboardFilter | null {
  if (!isRecord(raw)) return null;
  if (!safeString(raw.id, 100) || !raw.id) return null;
  if (!safeString(raw.column, 200) || !raw.column) return null;
  if (typeof raw.enabled !== "boolean") return null;
  if (raw.kind === "categorical" || raw.kind === "geo") {
    if (raw.mode !== "include" && raw.mode !== "exclude") return null;
    if (
      !Array.isArray(raw.values) ||
      raw.values.length > MAX_FILTER_VALUES ||
      !raw.values.every((v) => safeString(v, 500))
    ) {
      return null;
    }
    if (raw.includeMissing !== undefined && typeof raw.includeMissing !== "boolean") return null;
    return {
      id: raw.id,
      kind: raw.kind,
      column: raw.column,
      enabled: raw.enabled,
      values: raw.values as string[],
      mode: raw.mode,
      ...(raw.includeMissing !== undefined ? { includeMissing: raw.includeMissing as boolean } : {}),
    };
  }
  if (raw.kind === "numeric") {
    const ops = ["gt", "gte", "lt", "lte", "eq", "between"];
    if (typeof raw.operator !== "string" || !ops.includes(raw.operator)) return null;
    for (const key of ["value", "min", "max"] as const) {
      if (raw[key] !== undefined && (typeof raw[key] !== "number" || !Number.isFinite(raw[key]))) {
        return null;
      }
    }
    if (raw.operator === "between") {
      if (raw.min === undefined && raw.max === undefined) return null;
      if (
        typeof raw.min === "number" &&
        typeof raw.max === "number" &&
        raw.min > raw.max
      ) {
        return null;
      }
    } else if (typeof raw.value !== "number") {
      return null;
    }
    for (const key of ["minInclusive", "maxInclusive"] as const) {
      if (raw[key] !== undefined && typeof raw[key] !== "boolean") return null;
    }
    return {
      id: raw.id,
      kind: "numeric",
      column: raw.column,
      enabled: raw.enabled,
      operator: raw.operator as "gt" | "gte" | "lt" | "lte" | "eq" | "between",
      ...(typeof raw.value === "number" ? { value: raw.value } : {}),
      ...(typeof raw.min === "number" ? { min: raw.min } : {}),
      ...(typeof raw.max === "number" ? { max: raw.max } : {}),
      ...(typeof raw.minInclusive === "boolean" ? { minInclusive: raw.minInclusive } : {}),
      ...(typeof raw.maxInclusive === "boolean" ? { maxInclusive: raw.maxInclusive } : {}),
    };
  }
  if (raw.kind === "date") {
    if (raw.missing !== "include" && raw.missing !== "exclude") return null;
    if (raw.start !== undefined && (typeof raw.start !== "string" || parseDateMs(raw.start) === null)) {
      return null;
    }
    if (raw.end !== undefined && (typeof raw.end !== "string" || parseDateMs(raw.end) === null)) {
      return null;
    }
    if (
      typeof raw.start === "string" &&
      typeof raw.end === "string" &&
      (parseDateMs(raw.start) as number) > (parseDateMs(raw.end) as number)
    ) {
      return null;
    }
    for (const key of ["startInclusive", "endInclusive"] as const) {
      if (raw[key] !== undefined && typeof raw[key] !== "boolean") return null;
    }
    return {
      id: raw.id,
      kind: "date",
      column: raw.column,
      enabled: raw.enabled,
      ...(typeof raw.start === "string" ? { start: raw.start } : {}),
      ...(typeof raw.end === "string" ? { end: raw.end } : {}),
      ...(typeof raw.startInclusive === "boolean" ? { startInclusive: raw.startInclusive } : {}),
      ...(typeof raw.endInclusive === "boolean" ? { endInclusive: raw.endInclusive } : {}),
      missing: raw.missing,
    };
  }
  if (raw.kind === "missing") {
    if (
      raw.mode !== "includeMissing" &&
      raw.mode !== "excludeMissing" &&
      raw.mode !== "missingOnly"
    ) {
      return null;
    }
    return {
      id: raw.id,
      kind: "missing",
      column: raw.column,
      enabled: raw.enabled,
      mode: raw.mode,
    };
  }
  if (raw.kind === "topN") {
    if (!safeString(raw.measure, 200) || !raw.measure) return null;
    if (raw.direction !== "top" && raw.direction !== "bottom") return null;
    if (
      typeof raw.n !== "number" ||
      !Number.isInteger(raw.n) ||
      raw.n < 1 ||
      raw.n > MAX_TOP_N
    ) {
      return null;
    }
    return {
      id: raw.id,
      kind: "topN",
      column: raw.column,
      enabled: raw.enabled,
      measure: raw.measure,
      n: raw.n,
      direction: raw.direction,
    };
  }
  return null;
}

const GEO_ROLES = [
  "region",
  "lat",
  "lon",
  "fromLat",
  "fromLon",
  "toLat",
  "toLon",
  "measure",
  "color",
] as const;

function validateGeoShape(raw: unknown): DashboardGeoConfig | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.type !== "string" || !geoTypes.includes(raw.type as GeoType)) return null;
  if (!isRecord(raw.fields)) return null;
  const fields: DashboardGeoConfig["fields"] = {};
  for (const role of GEO_ROLES) {
    const value = raw.fields[role];
    if (value !== undefined) {
      if (!safeString(value, 200) || !value) return null;
      fields[role] = value;
    }
  }
  if (raw.aggregation !== "unique" && raw.aggregation !== "sum" && raw.aggregation !== "mean") {
    return null;
  }
  if (raw.palette !== "auto" && raw.palette !== "blue" && raw.palette !== "diverging") {
    return null;
  }
  if (typeof raw.intensity !== "number" || !Number.isFinite(raw.intensity) || raw.intensity < 4 || raw.intensity > 48) {
    return null;
  }
  if (raw.useIndiaAliases !== undefined && typeof raw.useIndiaAliases !== "boolean") return null;
  // Session GeoJSON and session property names are never imported.
  return {
    type: raw.type as GeoType,
    fields,
    aggregation: raw.aggregation,
    palette: raw.palette,
    intensity: raw.intensity,
    ...(raw.useIndiaAliases !== undefined ? { useIndiaAliases: raw.useIndiaAliases as boolean } : {}),
  };
}

function validateProvenanceShape(raw: unknown): DashboardCard["provenance"] | null {
  if (!isRecord(raw)) return null;
  if (!safeString(raw.datasetId, 300) || !safeString(raw.datasetName, 300)) return null;
  if (typeof raw.datasetRevision !== "number" || !Number.isInteger(raw.datasetRevision) || raw.datasetRevision < 0) {
    return null;
  }
  const engines = [null, "sql", "python", "insights", "meta"];
  if (!engines.includes(raw.engine as null | string)) return null;
  if (!safeString(raw.question, 10_000)) return null;
  if (raw.code !== null && !safeString(raw.code, 100_000)) return null;
  const stringArray = (value: unknown, maxItems: number) =>
    Array.isArray(value) &&
    value.length <= maxItems &&
    value.every((item) => safeString(item, 200));
  if (!stringArray(raw.sourceColumns, 200) || !stringArray(raw.measures, 100)) return null;
  const aggValues: Array<string | null> = [...METRIC_OPS, null];
  if (!aggValues.includes(raw.aggregation as string | null)) return null;
  for (const key of ["isAggregated", "isTruncated", "staticSnapshot"] as const) {
    if (typeof raw[key] !== "boolean") return null;
  }
  if (typeof raw.resultRowCount !== "number" || !Number.isInteger(raw.resultRowCount) || raw.resultRowCount < 0) {
    return null;
  }
  if (raw.staticReason !== null && (typeof raw.staticReason !== "string" || !SNAPSHOT_REASONS.includes(raw.staticReason))) {
    return null;
  }
  if (typeof raw.createdAt !== "number" || !Number.isFinite(raw.createdAt)) return null;
  return {
    datasetId: raw.datasetId,
    datasetName: raw.datasetName,
    datasetRevision: raw.datasetRevision,
    engine: raw.engine as DashboardCard["provenance"]["engine"],
    question: raw.question,
    code: raw.code as string | null,
    sourceColumns: raw.sourceColumns as string[],
    measures: raw.measures as string[],
    aggregation: raw.aggregation as DashboardCard["provenance"]["aggregation"],
    isAggregated: raw.isAggregated as boolean,
    isTruncated: raw.isTruncated as boolean,
    resultRowCount: raw.resultRowCount,
    staticSnapshot: raw.staticSnapshot as boolean,
    staticReason: raw.staticReason as DashboardCard["provenance"]["staticReason"],
    createdAt: raw.createdAt,
  };
}

function validateCardShape(raw: unknown, now: number): DashboardCard | null {
  if (!isRecord(raw)) return null;
  if (!safeString(raw.title, 200) || !raw.title.trim()) return null;
  if (typeof raw.chartType !== "string" || !CARD_CHART_TYPES.has(raw.chartType)) return null;
  const plan = validatePlanShape(raw.plan);
  if (!plan) return null;
  const provenance = validateProvenanceShape(raw.provenance);
  if (!provenance) return null;
  let chart: DashboardCard["chart"] = null;
  if (raw.chart !== null && raw.chart !== undefined) {
    if (!isRecord(raw.chart)) return null;
    if (typeof raw.chart.type !== "string" || !CARD_CHART_TYPES.has(raw.chart.type)) return null;
    if (!safeString(raw.chart.title, 200)) return null;
    if (raw.chart.xAxis !== undefined && !safeString(raw.chart.xAxis, 200)) return null;
    if (raw.chart.yAxis !== undefined && !safeString(raw.chart.yAxis, 200)) return null;
    chart = {
      type: (raw.chart.type === "table" || raw.chart.type === "none"
        ? "none"
        : raw.chart.type) as NonNullable<DashboardCard["chart"]>["type"],
      title: raw.chart.title,
      ...(raw.chart.xAxis !== undefined ? { xAxis: raw.chart.xAxis as string } : {}),
      ...(raw.chart.yAxis !== undefined ? { yAxis: raw.chart.yAxis as string } : {}),
    };
  }
  let metric: MetricDefinition | undefined;
  if (raw.metric !== undefined) {
    const parsed = validateMetricShape(raw.metric);
    if (!parsed) return null;
    metric = parsed;
  }
  let comparison: KpiComparisonConfig | undefined;
  if (raw.comparison !== undefined && raw.comparison !== null) {
    const parsed = validateComparisonShape(raw.comparison);
    if (!parsed) return null;
    comparison = parsed;
  }
  let target: KpiTargetConfig | undefined;
  if (raw.target !== undefined && raw.target !== null) {
    const parsed = validateTargetShape(raw.target);
    if (!parsed) return null;
    target = parsed;
  }
  let geo: DashboardGeoConfig | undefined;
  if (raw.geo !== undefined) {
    const parsed = validateGeoShape(raw.geo);
    if (!parsed) return null;
    geo = parsed;
  }
  let drill: DashboardCard["drill"];
  if (raw.drill !== undefined) {
    if (!isRecord(raw.drill)) return null;
    if (raw.drill.kind !== "date" && raw.drill.kind !== "category") return null;
    if (
      !Array.isArray(raw.drill.hierarchy) ||
      raw.drill.hierarchy.length < 1 ||
      raw.drill.hierarchy.length > 5 ||
      !raw.drill.hierarchy.every((item) => safeString(item, 200) && item.length > 0)
    ) {
      return null;
    }
    if (
      typeof raw.drill.level !== "number" ||
      !Number.isInteger(raw.drill.level) ||
      raw.drill.level < 0 ||
      raw.drill.level >= raw.drill.hierarchy.length
    ) {
      return null;
    }
    drill = {
      kind: raw.drill.kind,
      hierarchy: raw.drill.hierarchy as string[],
      level: raw.drill.level,
    };
  }
  const layoutSize =
    isRecord(raw.layout) &&
    (raw.layout.size === "sm" || raw.layout.size === "md" || raw.layout.size === "lg")
      ? raw.layout.size
      : "md";
  return {
    id: nextDashboardId("card"),
    title: raw.title.slice(0, 200),
    chartType: raw.chartType as CardChartType,
    chart: chart ?? null,
    ...(raw.xAxis !== undefined && safeString(raw.xAxis, 200) ? { xAxis: raw.xAxis } : {}),
    ...(raw.yAxis !== undefined && safeString(raw.yAxis, 200) ? { yAxis: raw.yAxis } : {}),
    plan,
    provenance: { ...provenance, createdAt: now },
    // Imported configurations never restore prior analytical rows.
    snapshotResult: null,
    ...(metric ? { metric } : {}),
    ...(comparison ? { comparison } : {}),
    ...(target ? { target } : {}),
    ...(geo ? { geo } : {}),
    ...(drill ? { drill } : {}),
    layout: { size: layoutSize },
  };
}

export function exportDashboardConfig(
  state: DashboardState,
  options: { includeSnapshots?: boolean; includeSessionGeoJson?: boolean; now?: Date } = {}
): DashboardExport {
  const includeSnapshots = options.includeSnapshots === true;
  const includeSessionGeoJson = options.includeSessionGeoJson === true;
  const dashboards = state.dashboards.map((dashboard) => ({
    ...dashboard,
    cards: dashboard.cards.map((card) => ({
      ...card,
      snapshotResult: includeSnapshots ? card.snapshotResult : null,
      chart: card.chart ? { ...card.chart } : null,
      plan:
        card.plan.kind === "group" && card.plan.measureAliases
          ? { ...card.plan, measureAliases: { ...card.plan.measureAliases } }
          : { ...card.plan },
      provenance: {
        ...card.provenance,
        sourceColumns: [...card.provenance.sourceColumns],
        measures: [...card.provenance.measures],
      },
      layout: { ...card.layout },
      ...(card.metric ? { metric: { ...card.metric } } : {}),
      ...(card.comparison ? { comparison: { ...card.comparison } } : {}),
      ...(card.target ? { target: { ...card.target } } : {}),
      ...(card.geo
        ? {
            geo: {
              ...card.geo,
              fields: { ...card.geo.fields },
              ...(includeSessionGeoJson
                ? {
                    sessionGeoJson: card.geo.sessionGeoJson,
                    sessionGeoJsonProperty: card.geo.sessionGeoJsonProperty,
                  }
                : { sessionGeoJson: undefined, sessionGeoJsonProperty: undefined }),
            },
          }
        : {}),
    })),
    filters: dashboard.filters.map((filter) => ({ ...filter })),
  }));
  const cardCount = dashboards.reduce((sum, d) => sum + d.cards.length, 0);
  return {
    metadata: {
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      exportedAt: (options.now ?? new Date()).toISOString(),
      application: "data-analyst-ai-agent",
      includesRawDataset: false,
      includesSnapshotRows: includeSnapshots,
      includesSessionGeoJson: includeSessionGeoJson,
      dashboardCount: dashboards.length,
      cardCount,
    },
    activeDashboardId: state.activeDashboardId,
    dashboards,
  };
}

export function serializeDashboardConfig(
  state: DashboardState,
  options: { includeSnapshots?: boolean; includeSessionGeoJson?: boolean; now?: Date } = {}
): string {
  return JSON.stringify(exportDashboardConfig(state, options), null, 2);
}

export type ImportResult =
  | { ok: true; dashboards: Dashboard[] }
  | { ok: false; code: ImportErrorCode };

/** Session geometry is never imported; remove it before size/depth validation. */
function stripSessionGeo(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) stripSessionGeo(item);
    return;
  }
  if (isRecord(value)) {
    delete value.sessionGeoJson;
    delete value.sessionGeoJsonProperty;
    for (const key of Object.keys(value)) stripSessionGeo(value[key]);
  }
}

export function importDashboardConfig(rawText: string): ImportResult {
  if (new TextEncoder().encode(rawText).length > MAX_IMPORT_BYTES) {
    return { ok: false, code: "file-too-large" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, code: "invalid-json" };
  }
  stripSessionGeo(parsed);
  const safety = validateJsonSafety(parsed);
  if (safety) return { ok: false, code: safety };
  if (!isRecord(parsed)) return { ok: false, code: "invalid-shape" };
  if (parsed.schemaVersion !== undefined && parsed.schemaVersion !== DASHBOARD_SCHEMA_VERSION) {
    return { ok: false, code: "unsupported-version" };
  }
  const metadata = isRecord(parsed.metadata) ? parsed.metadata : null;
  if (
    parsed.schemaVersion !== DASHBOARD_SCHEMA_VERSION &&
    (!metadata || metadata.schemaVersion !== DASHBOARD_SCHEMA_VERSION)
  ) {
    return { ok: false, code: "unsupported-version" };
  }
  if (!Array.isArray(parsed.dashboards)) return { ok: false, code: "invalid-shape" };
  if (parsed.dashboards.length > MAX_DASHBOARDS) {
    return { ok: false, code: "too-many-dashboards" };
  }
  let totalCards = 0;
  const dashboards: Dashboard[] = [];
  for (const rawDashboard of parsed.dashboards) {
    if (!isRecord(rawDashboard)) return { ok: false, code: "invalid-shape" };
    if (!safeString(rawDashboard.name, 100) || !rawDashboard.name.trim()) {
      return { ok: false, code: "invalid-shape" };
    }
    if (!Array.isArray(rawDashboard.cards)) return { ok: false, code: "invalid-card" };
    if (rawDashboard.cards.length > MAX_CARDS_PER_DASHBOARD) {
      return { ok: false, code: "too-many-cards" };
    }
    totalCards += rawDashboard.cards.length;
    if (totalCards > MAX_IMPORTED_CARDS) return { ok: false, code: "too-many-cards" };
    const filtersRaw = Array.isArray(rawDashboard.filters) ? rawDashboard.filters : [];
    if (filtersRaw.length > MAX_DASHBOARD_FILTERS) return { ok: false, code: "invalid-filter" };
    const filters: DashboardFilter[] = [];
    for (const rawFilter of filtersRaw) {
      const filter = validateFilterShape(rawFilter);
      if (!filter) return { ok: false, code: "invalid-filter" };
      filters.push(filter);
    }
    const now = Date.now();
    const cards: DashboardCard[] = [];
    for (const rawCard of rawDashboard.cards) {
      const card = validateCardShape(rawCard, now);
      if (!card) return { ok: false, code: "invalid-card" };
      cards.push(card);
    }
    dashboards.push({
      id: nextDashboardId("dash"),
      name: rawDashboard.name.trim().slice(0, 100),
      cards,
      filters,
      createdAt: now,
      updatedAt: now,
    });
  }
  return { ok: true, dashboards };
}
