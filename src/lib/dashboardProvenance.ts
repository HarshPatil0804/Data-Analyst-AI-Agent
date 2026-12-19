import type { ParsedCsv } from "./csv";
import type { QueryResult } from "./duckdb";
import type { ChartConfig, Engine } from "./llm";
import { isGeo } from "./geoFields";
import { detectGeo } from "./geoFields";
import type {
  ActiveDataset,
  AnalyticalPlan,
  CardChartType,
  DashboardCard,
  DashboardGeoConfig,
  GroupPlan,
  MetricDefinition,
  SafeAggregateProvenance,
  SnapshotPlan,
} from "./dashboardTypes";
import { isMetricDefinitionValid } from "./dashboardEngine";

export interface PinData {
  chart: ChartConfig;
  result: QueryResult;
  activeType: CardChartType;
  xAxis?: string;
  yAxis?: string;
  explanation?: string | null;
  question?: string;
  engine?: Engine | null;
  code?: string | null;
  metric?: MetricDefinition;
  geo?: DashboardGeoConfig;
  /** Safe additive provenance for deterministic local SQL results. */
  aggregate?: SafeAggregateProvenance;
}

export interface BuildCardInput {
  pin: PinData;
  dataset: ActiveDataset | null;
  snapshotMode?: boolean;
  title?: string;
  cardId?: string;
  now?: number;
}

export interface BuiltCardProvenance {
  datasetIdentityMatched: boolean;
  staticReason: SnapshotPlan["reason"] | null;
}

const GROUP_CHART_TYPES = new Set([
  "bar",
  "horizontalBar",
  "groupedBar",
  "stackedBar",
  "line",
  "area",
  "pie",
  "donut",
  "combination",
]);

const MULTI_MEASURE_TYPES = new Set(["groupedBar", "stackedBar", "combination"]);
const MAX_COLUMNS = 100;

let idCounter = 0;
export function nextDashboardId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

function hashString(value: string): string {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(36);
}

export function datasetIdentityFor(parsed: ParsedCsv): { id: string; name: string } {
  const signature = parsed.fileName + "|" + parsed.columns.map((c) => c.name).join(",");
  return { id: `ds-${hashString(signature)}`, name: parsed.fileName };
}

export function createActiveDataset(
  parsed: ParsedCsv,
  revision: number,
  now = Date.now()
): ActiveDataset {
  return {
    identity: datasetIdentityFor(parsed),
    revision: {
      revision,
      rowCount: parsed.totalRows,
      columns: parsed.columns.map((c) => c.name),
      loadedAt: now,
    },
    data: parsed,
  };
}

export function isDateColumn(dataset: ActiveDataset, column: string): boolean {
  const meta = dataset.data.columns.find((c) => c.name === column);
  if (meta) {
    if (meta.type === "date") return true;
    if (meta.type === "number" || meta.type === "boolean" || meta.type === "empty") return false;
  }
  const sample = dataset.data.rows
    .map((row) => row[column])
    .filter((value) => value !== undefined && value !== null && String(value).trim() !== "")
    .slice(0, 20);
  if (sample.length === 0) return false;
  return sample.every((value) => /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(String(value).trim()));
}

function isNumericColumn(dataset: ActiveDataset, column: string): boolean {
  const meta = dataset.data.columns.find((c) => c.name === column);
  if (meta) {
    if (meta.type === "number") return true;
    if (meta.type !== "empty") return false;
  }
  return dataset.data.rows.some((row) => {
    const text = row[column];
    if (text === undefined || text === null || String(text).trim() === "") return false;
    return Number.isFinite(Number(String(text).trim()));
  });
}

export function dateColumnsForDataset(dataset: ActiveDataset): string[] {
  return dataset.revision.columns.filter((column) => isDateColumn(dataset, column));
}

function validSnapshotReason(reason: SnapshotPlan["reason"]): string {
  return reason;
}

/**
 * Builds a recalculable group plan only from explicit safe additive provenance.
 * Averages, ratios, distinct counts and any other non-additive measure are rejected.
 */
function safeAggregatePlan(
  aggregate: SafeAggregateProvenance | undefined,
  dataset: ActiveDataset,
  pin: PinData,
  chartType: CardChartType,
  geoConfig: DashboardGeoConfig | undefined
): GroupPlan | null {
  if (!aggregate) return null;
  if (aggregate.aggregation !== "sum" && aggregate.aggregation !== "count") return null;
  if (!Array.isArray(aggregate.measures) || aggregate.measures.length !== 1) return null;
  const known = new Set(dataset.revision.columns);
  if (!aggregate.category || !known.has(aggregate.category)) return null;
  const measure = aggregate.measures[0];
  if (!measure || !measure.column || !measure.alias || !known.has(measure.column)) return null;
  if (measure.column.length > 200 || measure.alias.length > 200) return null;
  if (aggregate.aggregation === "sum" && !isNumericColumn(dataset, measure.column)) return null;
  const categoryOut = aggregate.categoryAlias ?? aggregate.category;
  if (!categoryOut || categoryOut.length > 200 || categoryOut === measure.alias) return null;
  if (
    pin.result.columns.length !== 2 ||
    !pin.result.columns.includes(categoryOut) ||
    !pin.result.columns.includes(measure.alias)
  ) {
    return null;
  }
  if (isGeo(chartType)) {
    if (!geoConfig || geoConfig.fields.region !== categoryOut || geoConfig.fields.measure !== measure.alias) {
      return null;
    }
  } else if (GROUP_CHART_TYPES.has(chartType)) {
    const x = pin.xAxis ?? pin.chart.xAxis;
    const y = pin.yAxis ?? pin.chart.yAxis;
    if (x !== categoryOut || y !== measure.alias) return null;
  } else {
    return null;
  }
  return {
    kind: "group",
    category: aggregate.category,
    ...(aggregate.categoryAlias && aggregate.categoryAlias !== aggregate.category
      ? { categoryAlias: aggregate.categoryAlias }
      : {}),
    measures: [measure.column],
    ...(measure.alias !== measure.column
      ? { measureAliases: { [measure.column]: measure.alias } }
      : {}),
    aggregation: aggregate.aggregation,
  };
}

export function buildDashboardCard(input: BuildCardInput): DashboardCard {
  const { pin, dataset } = input;
  const title = (input.title ?? pin.chart.title ?? "").trim().slice(0, 200) || pin.activeType;
  const datasetColumns = dataset?.revision.columns ?? [];
  const known = new Set(datasetColumns);
  const hasAllResultColumns = pin.result.columns.length <= MAX_COLUMNS &&
    pin.result.columns.every((c) => known.has(c));
  const chartType: CardChartType =
    pin.activeType === "none" ? "none" : pin.activeType;

  let plan: AnalyticalPlan;
  let aggregation: DashboardCard["provenance"]["aggregation"] = null;
  let measures: string[] = [];
  let isAggregated = false;
  let staticReason: SnapshotPlan["reason"] | null = null;
  let drill: DashboardCard["drill"];

  let geo: DashboardGeoConfig | undefined;
  if (isGeo(chartType)) {
    if (pin.geo && pin.geo.type === chartType) {
      geo = { ...pin.geo, fields: { ...pin.geo.fields } };
    } else {
      const detected = detectGeo(pin.result);
      geo = {
        type: chartType,
        fields: detected,
        aggregation: chartType === "choropleth" ? "sum" : "unique",
        palette: "auto",
        intensity: 18,
      };
    }
  }

  const snapshot = (reason: SnapshotPlan["reason"]) => {
    staticReason = reason;
    plan = { kind: "snapshot", reason: validSnapshotReason(reason) as SnapshotPlan["reason"] };
  };

  if (!dataset) {
    snapshot("no-dataset");
    plan = { kind: "snapshot", reason: "no-dataset" };
  } else if (input.snapshotMode) {
    snapshot("explicit");
    plan = { kind: "snapshot", reason: "explicit" };
  } else if (chartType === "kpi") {
    if (pin.metric && isMetricDefinitionValid(pin.metric, datasetColumns)) {
      plan = { kind: "metric", metric: pin.metric };
      aggregation = pin.metric.op;
      measures = [
        pin.metric.column,
        pin.metric.weight,
        pin.metric.numerator,
        pin.metric.denominator,
      ].filter((v): v is string => Boolean(v));
      isAggregated = true;
    } else {
      snapshot("kpi-metric-required");
      plan = { kind: "snapshot", reason: "kpi-metric-required" };
    }
  } else if (chartType === "table") {
    if (hasAllResultColumns && pin.result.columns.length > 0) {
      plan = { kind: "rows", columns: [...pin.result.columns] };
      measures = [...pin.result.columns];
    } else {
      snapshot("unsupported-shape");
      plan = { kind: "snapshot", reason: "unsupported-shape" };
    }
  } else if (isGeo(chartType)) {
    const aggregatePlan = safeAggregatePlan(pin.aggregate, dataset, pin, chartType, geo);
    if (aggregatePlan) {
      plan = aggregatePlan;
      aggregation = aggregatePlan.aggregation;
      measures = [...aggregatePlan.measures];
      isAggregated = true;
    } else if (hasAllResultColumns && pin.result.columns.length > 0) {
      plan = { kind: "rows", columns: [...pin.result.columns] };
      measures = [];
    } else {
      snapshot("unsupported-shape");
      plan = { kind: "snapshot", reason: "unsupported-shape" };
    }
  } else if (GROUP_CHART_TYPES.has(chartType)) {
    const aggregatePlan = safeAggregatePlan(pin.aggregate, dataset, pin, chartType, undefined);
    if (aggregatePlan) {
      plan = aggregatePlan;
      aggregation = aggregatePlan.aggregation;
      measures = [...aggregatePlan.measures];
      isAggregated = true;
    } else {
      const x = pin.xAxis ?? pin.chart.xAxis;
      const y = pin.yAxis ?? pin.chart.yAxis;
      const validX = x && known.has(x) ? x : null;
      let candidateMeasures: string[] = [];
      if (MULTI_MEASURE_TYPES.has(chartType)) {
        candidateMeasures = pin.result.columns.filter(
          (c) => c !== validX && known.has(c) && isNumericColumn(dataset, c)
        );
      } else if (y && known.has(y) && isNumericColumn(dataset, y)) {
        candidateMeasures = [y];
      }
      if (validX && candidateMeasures.length > 0 && candidateMeasures.length <= 32) {
        const dateCategory = isDateColumn(dataset, validX);
        plan = {
          kind: "group",
          category: validX,
          measures: candidateMeasures,
          aggregation: "sum",
          ...(dateCategory ? { dateGrain: "month" as const } : {}),
        };
        if (dateCategory) {
          drill = { kind: "date", hierarchy: ["year", "quarter", "month", "day"], level: 2 };
        }
        aggregation = "sum";
        measures = candidateMeasures;
        isAggregated = true;
      } else {
        snapshot("unsupported-shape");
        plan = { kind: "snapshot", reason: "unsupported-shape" };
      }
    }
  } else {
    snapshot("chart-not-recalculable");
    plan = { kind: "snapshot", reason: "chart-not-recalculable" };
  }

  const sourceColumns = new Set<string>(measures);
  if (geo) {
    for (const column of Object.values(geo.fields)) {
      if (typeof column === "string" && known.has(column)) sourceColumns.add(column);
    }
  }
  if (plan.kind === "group") sourceColumns.add(plan.category);
  if (plan.kind === "rows") for (const c of plan.columns) sourceColumns.add(c);
  if (pin.xAxis && known.has(pin.xAxis)) sourceColumns.add(pin.xAxis);
  if (pin.yAxis && known.has(pin.yAxis)) sourceColumns.add(pin.yAxis);

  const isTruncated = pin.result.rows.length >= 5000;

  return {
    id: input.cardId ?? nextDashboardId("card"),
    title,
    chartType,
    chart: {
      ...pin.chart,
      type: chartType === "table" || chartType === "none" ? "none" : chartType,
      title,
    },
    xAxis: pin.xAxis ?? pin.chart.xAxis,
    yAxis: pin.yAxis ?? pin.chart.yAxis,
    plan,
    provenance: {
      datasetId: dataset?.identity.id ?? "",
      datasetName: dataset?.identity.name ?? "",
      datasetRevision: dataset?.revision.revision ?? 0,
      engine: pin.engine ?? null,
      question: pin.question ?? "",
      code: pin.code ?? null,
      sourceColumns: [...sourceColumns],
      measures,
      aggregation,
      isAggregated,
      isTruncated,
      resultRowCount: pin.result.rows.length,
      staticSnapshot: plan.kind === "snapshot",
      staticReason,
      createdAt: input.now ?? Date.now(),
    },
    snapshotResult: pin.result,
    ...(pin.metric ? { metric: pin.metric } : {}),
    ...(geo ? { geo } : {}),
    ...(drill ? { drill } : {}),
    layout: { size: "md" },
  };
}

export function cardFingerprint(card: DashboardCard): string {
  return JSON.stringify([
    card.provenance.datasetId,
    card.provenance.datasetRevision,
    card.chartType,
    card.title,
    card.plan,
    card.drill ?? null,
    card.xAxis ?? "",
    card.yAxis ?? "",
    card.comparison ?? null,
    card.target ?? null,
    card.geo
      ? {
          type: card.geo.type,
          fields: card.geo.fields,
          aggregation: card.geo.aggregation,
          palette: card.geo.palette,
          intensity: card.geo.intensity,
          india: card.geo.useIndiaAliases ?? false,
        }
      : null,
  ]);
}

export function compatibleCardChartTypes(card: DashboardCard): CardChartType[] {
  if (card.plan.kind === "metric") return ["kpi", "table"];
  if (card.geo) {
    return [card.geo.type, "table"];
  }
  if (card.plan.kind === "group") {
    return [
      "bar",
      "horizontalBar",
      "groupedBar",
      "stackedBar",
      "line",
      "area",
      "pie",
      "donut",
      "combination",
      "table",
    ];
  }
  if (card.chartType === "kpi") return ["kpi", "table"];
  if (card.chartType === "table") return ["table"];
  const defaults: CardChartType[] = ["bar", "line", "table"];
  return defaults.includes(card.chartType) ? defaults : [card.chartType, "table"];
}

export function isCardCompatibleWithFilters(
  card: DashboardCard,
  filtersLength: number
): boolean {
  if (card.plan.kind === "snapshot") return filtersLength === 0 || false;
  return true;
}
