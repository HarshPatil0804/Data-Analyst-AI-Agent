import type { ParsedCsv } from "./csv";
import type { QueryResult } from "./duckdb";
import type { ChartConfig, Engine } from "./llm";
import type { ChartTypeOverride } from "./chartTweaks";
import type { GeoConfig } from "./geoAnalysis";
import type { GeoType } from "./geoFields";
import type { Boundaries } from "./geoData";

export const DASHBOARD_SCHEMA_VERSION = 1;
export const MAX_DASHBOARDS = 20;
export const MAX_CARDS_PER_DASHBOARD = 50;
export const MAX_IMPORT_BYTES = 1024 * 1024;
export const MAX_FILTER_VALUES = 1000;
export const MAX_DASHBOARD_FILTERS = 30;
export const MAX_TOP_N = 1000;

export interface DatasetIdentity {
  id: string;
  name: string;
}

export interface DatasetRevision {
  revision: number;
  rowCount: number;
  columns: string[];
  loadedAt: number;
}

export interface ActiveDataset {
  identity: DatasetIdentity;
  revision: DatasetRevision;
  data: ParsedCsv;
}

export type Aggregation =
  | "sum"
  | "avg"
  | "min"
  | "max"
  | "count"
  | "distinct_count"
  | "weighted_avg"
  | "first";

export type MetricOperation = Aggregation | "ratio" | "percent";

export interface MetricDefinition {
  op: MetricOperation;
  column?: string;
  weight?: string;
  numerator?: string;
  denominator?: string;
  format?: "number" | "percent";
}

export type DateGrain = "year" | "quarter" | "month" | "day";

export interface GroupPlan {
  kind: "group";
  category: string;
  /** Optional output column label when the pinned result used an alias or a normalized label. */
  categoryAlias?: string;
  measures: string[];
  /** Optional output labels keyed by source measure column. */
  measureAliases?: Record<string, string>;
  aggregation: Aggregation;
  weight?: string;
  dateGrain?: DateGrain;
}

/**
 * Provenance for deterministic local SQL results that can be recalculated
 * safely from source rows. Only plain sum/count aggregates are additive.
 */
export interface SafeAggregateProvenance {
  category: string;
  categoryAlias?: string;
  aggregation: "sum" | "count";
  measures: Array<{ column: string; alias: string }>;
}

export interface MetricPlan {
  kind: "metric";
  metric: MetricDefinition;
}

export interface RowsPlan {
  kind: "rows";
  columns: string[];
}

export interface SnapshotPlan {
  kind: "snapshot";
  reason: "no-dataset" | "kpi-metric-required" | "unsupported-shape" | "chart-not-recalculable" | "explicit";
}

export type AnalyticalPlan = GroupPlan | MetricPlan | RowsPlan | SnapshotPlan;

export type CardChartType = ChartTypeOverride | "none";

export interface DashboardGeoConfig extends Omit<GeoConfig, "type"> {
  type: GeoType;
  useIndiaAliases?: boolean;
  /** Session-only user geometry. Never exported unless the user explicitly chooses to. */
  sessionGeoJson?: Boundaries;
  sessionGeoJsonProperty?: string;
}

export interface CategoricalFilter {
  id: string;
  kind: "categorical" | "geo";
  column: string;
  enabled: boolean;
  values: string[];
  mode: "include" | "exclude";
  includeMissing?: boolean;
}

export interface NumericFilter {
  id: string;
  kind: "numeric";
  column: string;
  enabled: boolean;
  operator: "gt" | "gte" | "lt" | "lte" | "eq" | "between";
  value?: number;
  min?: number;
  max?: number;
  minInclusive?: boolean;
  maxInclusive?: boolean;
}

export interface DateFilter {
  id: string;
  kind: "date";
  column: string;
  enabled: boolean;
  start?: string;
  end?: string;
  startInclusive?: boolean;
  endInclusive?: boolean;
  missing: "include" | "exclude";
}

export interface MissingFilter {
  id: string;
  kind: "missing";
  column: string;
  enabled: boolean;
  mode: "includeMissing" | "excludeMissing" | "missingOnly";
}

/** Aggregate-level filter: keeps source rows in the selected top/bottom categories. */
export interface TopNFilter {
  id: string;
  kind: "topN";
  column: string;
  enabled: boolean;
  measure: string;
  n: number;
  direction: "top" | "bottom";
}

export type DashboardFilter =
  | CategoricalFilter
  | NumericFilter
  | DateFilter
  | MissingFilter
  | TopNFilter;

export interface AnalyticalProvenance {
  datasetId: string;
  datasetName: string;
  datasetRevision: number;
  engine: Engine | null;
  question: string;
  code: string | null;
  sourceColumns: string[];
  measures: string[];
  aggregation: Aggregation | MetricOperation | null;
  isAggregated: boolean;
  isTruncated: boolean;
  resultRowCount: number;
  staticSnapshot: boolean;
  staticReason: SnapshotPlan["reason"] | null;
  createdAt: number;
}

export type ComparisonPreset =
  | "previous-month"
  | "previous-quarter"
  | "previous-year"
  | "equivalent"
  | "custom";

export interface KpiComparisonConfig {
  dateColumn: string;
  preset: ComparisonPreset;
  /** UTC date-only YYYY-MM-DD, inclusive. */
  currentStart: string;
  currentEnd: string;
  /** Required only for the custom preset; UTC date-only, inclusive. */
  previousStart?: string;
  previousEnd?: string;
}

export interface KpiTargetConfig {
  value: number;
  direction: "higher-better" | "lower-better";
}

export interface ComparisonResult {
  dateColumn: string;
  currentStart: string;
  currentEnd: string;
  previousStart: string;
  previousEnd: string;
  currentValue: number | null;
  previousValue: number | null;
  absoluteChange: number | null;
  percentChange: number | null;
  /** Only set for percent-formatted metrics; percentage points, not percent change. */
  percentagePointChange: number | null;
  percentMetric: boolean;
  currentRowCount: number;
  previousRowCount: number;
}

export interface TargetResult {
  target: number;
  direction: "higher-better" | "lower-better";
  actual: number | null;
  difference: number | null;
  /** actual / target * 100; null when the target is zero or negative. */
  percentOfTarget: number | null;
  met: boolean | null;
}

export interface DashboardCard {
  id: string;
  title: string;
  chartType: CardChartType;
  chart: ChartConfig | null;
  xAxis?: string;
  yAxis?: string;
  plan: AnalyticalPlan;
  provenance: AnalyticalProvenance;
  snapshotResult: QueryResult | null;
  metric?: MetricDefinition;
  comparison?: KpiComparisonConfig;
  target?: KpiTargetConfig;
  geo?: DashboardGeoConfig;
  drill?: {
    kind: "date" | "category";
    hierarchy: string[];
    level: number;
  };
  layout: { size: "sm" | "md" | "lg" };
}

export interface Dashboard {
  id: string;
  name: string;
  cards: DashboardCard[];
  filters: DashboardFilter[];
  createdAt: number;
  updatedAt: number;
}

export interface DashboardState {
  dashboards: Dashboard[];
  activeDashboardId: string | null;
  activeDataset: ActiveDataset | null;
}

export interface DrillState {
  cardId: string;
  hierarchy: string[];
  path: string[];
}

export interface ComputationStatus {
  status: "idle" | "computing" | "ready" | "error" | "snapshot" | "stale";
  message?: string;
}

export interface ExportMetadata {
  schemaVersion: number;
  exportedAt: string;
  application: string;
  includesRawDataset: boolean;
  includesSnapshotRows: boolean;
  includesSessionGeoJson: boolean;
  dashboardCount: number;
  cardCount: number;
}

export interface DashboardExport {
  metadata: ExportMetadata;
  activeDashboardId: string | null;
  dashboards: Dashboard[];
}
