import type { QueryResult } from "./duckdb";
import type {
  ActiveDataset,
  Aggregation,
  DashboardCard,
  DashboardFilter,
  DateGrain,
  ComparisonPreset,
  ComparisonResult,
  GroupPlan,
  KpiComparisonConfig,
  KpiTargetConfig,
  MetricDefinition,
  MetricPlan,
  RowsPlan,
  TargetResult,
  TopNFilter,
} from "./dashboardTypes";
import { MAX_FILTER_VALUES, MAX_TOP_N } from "./dashboardTypes";
import { parseNumericLike } from "./numericNormalization";
import {
  isGeographicDimensionColumn,
  normalizedDimensionDisplay,
  normalizedDimensionKey,
} from "./analyticalNormalization";

export interface ComputationResult {
  status: "ready" | "snapshot" | "stale" | "error";
  result: QueryResult | null;
  message?: string;
  comparison?: ComparisonResult | null;
  target?: TargetResult | null;
}

const DAY_MS = 86_400_000;
export const COMPARISON_PRESETS: ComparisonPreset[] = [
  "previous-month",
  "previous-quarter",
  "previous-year",
  "equivalent",
  "custom",
];

function parseDateOnlyUtc(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const d = new Date(ms);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return ms;
}

function formatDateOnlyUtc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(
    d.getUTCDate()
  ).padStart(2, "0")}`;
}

function shiftYearBack(ms: number): number {
  const d = new Date(ms);
  const year = d.getUTCFullYear() - 1;
  const month = d.getUTCMonth();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return Date.UTC(year, month, Math.min(d.getUTCDate(), lastDay));
}

export interface ResolvedComparisonPeriods {
  currentStartMs: number;
  currentEndExclusiveMs: number;
  previousStartMs: number;
  previousEndExclusiveMs: number;
  currentStart: string;
  currentEnd: string;
  previousStart: string;
  previousEnd: string;
}

/** Resolves UTC date-only inclusive ranges into half-open millisecond ranges. */
export function resolveComparisonPeriods(
  config: KpiComparisonConfig
): ResolvedComparisonPeriods | null {
  const start = parseDateOnlyUtc(config.currentStart);
  const end = parseDateOnlyUtc(config.currentEnd);
  if (start === null || end === null || start > end) return null;
  let prevStart: number | null = null;
  let prevEnd: number | null = null;
  if (config.preset === "previous-month") {
    prevStart = Date.UTC(new Date(start).getUTCFullYear(), new Date(start).getUTCMonth() - 1, 1);
    prevEnd = Date.UTC(new Date(start).getUTCFullYear(), new Date(start).getUTCMonth(), 0);
  } else if (config.preset === "previous-quarter") {
    const d = new Date(start);
    const quarterStartMonth = Math.floor(d.getUTCMonth() / 3) * 3;
    const prevQuarterStartMonth = quarterStartMonth - 3;
    prevStart = Date.UTC(d.getUTCFullYear(), prevQuarterStartMonth, 1);
    prevEnd = Date.UTC(d.getUTCFullYear(), prevQuarterStartMonth + 3, 0);
  } else if (config.preset === "previous-year") {
    prevStart = shiftYearBack(start);
    prevEnd = shiftYearBack(end);
  } else if (config.preset === "equivalent") {
    const length = end - start + DAY_MS;
    prevEnd = start - DAY_MS;
    prevStart = prevEnd - length + DAY_MS;
  } else if (config.preset === "custom") {
    if (!config.previousStart || !config.previousEnd) return null;
    prevStart = parseDateOnlyUtc(config.previousStart);
    prevEnd = parseDateOnlyUtc(config.previousEnd);
    if (prevStart === null || prevEnd === null || prevStart > prevEnd) return null;
  }
  if (prevStart === null || prevEnd === null) return null;
  return {
    currentStartMs: start,
    currentEndExclusiveMs: end + DAY_MS,
    previousStartMs: prevStart,
    previousEndExclusiveMs: prevEnd + DAY_MS,
    currentStart: formatDateOnlyUtc(start),
    currentEnd: formatDateOnlyUtc(end),
    previousStart: formatDateOnlyUtc(prevStart),
    previousEnd: formatDateOnlyUtc(prevEnd),
  };
}

export function isComparisonConfigValid(
  config: KpiComparisonConfig,
  columns: string[],
  dateColumns: string[]
): boolean {
  if (!config || typeof config.dateColumn !== "string") return false;
  if (!columns.includes(config.dateColumn) || !dateColumns.includes(config.dateColumn)) return false;
  if (!COMPARISON_PRESETS.includes(config.preset)) return false;
  return resolveComparisonPeriods(config) !== null;
}

export function isTargetConfigValid(config: KpiTargetConfig): boolean {
  return (
    Boolean(config) &&
    typeof config.value === "number" &&
    Number.isFinite(config.value) &&
    (config.direction === "higher-better" || config.direction === "lower-better")
  );
}

export function isMissing(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim() === "";
  if (typeof value === "number") return Number.isNaN(value);
  return false;
}

export function toNumber(value: unknown): number | null {
  if (isMissing(value)) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean") return null;
  const parsed = parseNumericLike(String(value));
  return parsed.status === "number" && parsed.value !== null && Number.isFinite(parsed.value) ? parsed.value : null;
}

function normalizeText(value: unknown): string {
  return String(value ?? "");
}

function isGeoDimension(column: string): boolean {
  return isGeographicDimensionColumn(column);
}

function dateOnlyMs(value: string): number | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const d = new Date(ms);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return ms;
}

/** Converts date-like values to UTC milliseconds. Invalid or missing values return null. */
export function parseDateMs(value: unknown): number | null {
  if (isMissing(value)) return null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  const text = String(value).trim();
  const dateOnly = dateOnlyMs(text);
  if (dateOnly !== null) return dateOnly;
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

function isDateOnlyString(value: string): boolean {
  return /^\d{4}-\d{1,2}-\d{1,2}$/.test(value.trim());
}

function filterNumeric(value: unknown, filter: Extract<DashboardFilter, { kind: "numeric" }>): boolean {
  const n = toNumber(value);
  if (n === null) return false;
  switch (filter.operator) {
    case "gt":
      return filter.value !== undefined && n > filter.value;
    case "gte":
      return filter.value !== undefined && n >= filter.value;
    case "lt":
      return filter.value !== undefined && n < filter.value;
    case "lte":
      return filter.value !== undefined && n <= filter.value;
    case "eq":
      return filter.value !== undefined && n === filter.value;
    case "between": {
      const min = filter.min;
      const max = filter.max;
      const minOk =
        min === undefined ||
        (filter.minInclusive === false ? n > min : n >= min);
      const maxOk =
        max === undefined ||
        (filter.maxInclusive === false ? n < max : n <= max);
      return minOk && maxOk;
    }
    default:
      return false;
  }
}

function filterDate(value: unknown, filter: Extract<DashboardFilter, { kind: "date" }>): boolean {
  const ms = parseDateMs(value);
  if (ms === null) return filter.missing === "include";
  if (filter.start) {
    const start = parseDateMs(filter.start);
    if (start !== null) {
      const ok = filter.startInclusive === false ? ms > start : ms >= start;
      if (!ok) return false;
    }
  }
  if (filter.end) {
    const end = parseDateMs(filter.end);
    if (end !== null) {
      const endExclusive = filter.endInclusive === false;
      const effectiveEnd =
        isDateOnlyString(filter.end) && !endExclusive ? end + DAY_MS - 1 : end;
      const ok = endExclusive ? ms < effectiveEnd : ms <= effectiveEnd;
      if (!ok) return false;
    }
  }
  return true;
}

function rowMatchesFilter(
  row: Record<string, string>,
  filter: DashboardFilter,
  columns: Set<string>
): boolean {
  if (!filter.enabled) return true;
  if (!columns.has(filter.column)) return true;
  const raw = row[filter.column];

  switch (filter.kind) {
    case "categorical":
    case "geo": {
      if (isMissing(raw)) return filter.includeMissing === true;
      // Geographic/categorical filters compare normalized keys so "Delhi",
      // "delhi" and " DELHI " select the same group after normalization.
      const selected = new Set(filter.values.map((v) => normalizedDimensionKey(filter.column, v)));
      const inSet = selected.has(normalizedDimensionKey(filter.column, raw));
      return filter.mode === "exclude" ? !inSet : inSet;
    }
    case "numeric":
      return filterNumeric(raw, filter);
    case "date":
      return filterDate(raw, filter);
    case "missing": {
      const missing = isMissing(raw);
      if (filter.mode === "missingOnly") return missing;
      if (filter.mode === "includeMissing") return true;
      return !missing;
    }
    case "topN":
      // Aggregate-level filters run after row-level filters.
      return true;
    default:
      return true;
  }
}

function validNumericFilter(filter: Extract<DashboardFilter, { kind: "numeric" }>): boolean {
  const check = (n: number | undefined) => n === undefined || Number.isFinite(n);
  if (!check(filter.value) || !check(filter.min) || !check(filter.max)) return false;
  if (filter.operator === "between") {
    if (filter.min === undefined && filter.max === undefined) return false;
    if (filter.min !== undefined && filter.max !== undefined && filter.min > filter.max) return false;
    return true;
  }
  return filter.value !== undefined;
}

export function isFilterValid(filter: DashboardFilter, columns: string[]): boolean {
  if (!filter || typeof filter !== "object") return false;
  if (typeof filter.id !== "string" || !filter.id) return false;
  if (typeof filter.column !== "string" || !columns.includes(filter.column)) return false;
  switch (filter.kind) {
    case "categorical":
    case "geo":
      return (
        (filter.mode === "include" || filter.mode === "exclude") &&
        Array.isArray(filter.values) &&
        filter.values.length <= MAX_FILTER_VALUES &&
        filter.values.every((v) => typeof v === "string")
      );
    case "numeric":
      return validNumericFilter(filter);
    case "date": {
      if (filter.start !== undefined && parseDateMs(filter.start) === null) return false;
      if (filter.end !== undefined && parseDateMs(filter.end) === null) return false;
      if (
        filter.start !== undefined &&
        filter.end !== undefined &&
        (parseDateMs(filter.start) as number) > (parseDateMs(filter.end) as number)
      ) {
        return false;
      }
      return filter.missing === "include" || filter.missing === "exclude";
    }
    case "missing":
      return ["includeMissing", "excludeMissing", "missingOnly"].includes(filter.mode);
    case "topN":
      return (
        typeof filter.measure === "string" &&
        columns.includes(filter.measure) &&
        Number.isInteger(filter.n) &&
        filter.n > 0 &&
        filter.n <= MAX_TOP_N &&
        (filter.direction === "top" || filter.direction === "bottom")
      );
    default:
      return false;
  }
}

function applyTopN(
  rows: Record<string, string>[],
  filter: TopNFilter,
  columns: string[]
): Record<string, string>[] {
  if (!isFilterValid(filter, columns)) return rows;
  const totals = new Map<string, number>();
  for (const row of rows) {
    const key = normalizeText(row[filter.column]);
    const value = toNumber(row[filter.measure]);
    if (!totals.has(key)) totals.set(key, 0);
    if (value !== null) totals.set(key, (totals.get(key) ?? 0) + value);
  }
  const sorted = [...totals.entries()].sort((a, b) => {
    if (a[1] !== b[1]) {
      return filter.direction === "top" ? b[1] - a[1] : a[1] - b[1];
    }
    return a[0].localeCompare(b[0]);
  });
  const keep = new Set(sorted.slice(0, filter.n).map(([key]) => key));
  return rows.filter((row) => keep.has(normalizeText(row[filter.column])));
}

/** Applies row-level filters, then deterministic aggregate-level Top N filters. */
export function applyFilters(
  rows: Record<string, string>[],
  columns: string[],
  filters: DashboardFilter[]
): Record<string, string>[] {
  const columnSet = new Set(columns);
  let out = rows;
  for (const filter of filters) {
    if (!filter.enabled) continue;
    if (!isFilterValid(filter, columns)) continue;
    if (filter.kind === "topN") continue;
    out = out.filter((row) => rowMatchesFilter(row, filter, columnSet));
  }
  for (const filter of filters) {
    if (!filter.enabled || filter.kind !== "topN") continue;
    out = applyTopN(out, filter, columns);
  }
  return out;
}

interface AggInput {
  values: Array<number | null>;
  raw?: unknown[];
  weights?: Array<number | null>;
}

function aggregateNumeric(
  entries: AggInput[],
  op: Aggregation
): number | string | null {
  if (op === "count" || op === "distinct_count") {
    let count = 0;
    const distinct = new Set<string>();
    for (const entry of entries) {
      const raw = entry.raw ? entry.raw[0] : entry.values[0];
      if (isMissing(raw)) continue;
      count += 1;
      distinct.add(String(raw));
    }
    return op === "count" ? count : distinct.size;
  }
  const numbers: number[] = [];
  let weightedSum = 0;
  let weightTotal = 0;

  for (const entry of entries) {
    const value = entry.values[0];
    if (value === null || !Number.isFinite(value)) continue;
    numbers.push(value);
    if (op === "weighted_avg") {
      const weight = entry.weights?.[0];
      if (weight === null || weight === undefined || !Number.isFinite(weight)) continue;
      weightedSum += value * weight;
      weightTotal += weight;
    }
  }
  if (numbers.length === 0) return null;
  if (op === "weighted_avg") {
    if (weightTotal === 0) return null;
    return weightedSum / weightTotal;
  }
  switch (op) {
    case "sum":
      return numbers.reduce((a, b) => a + b, 0);
    case "avg":
      return numbers.reduce((a, b) => a + b, 0) / numbers.length;
    case "min": {
      let min = numbers[0];
      for (let i = 1; i < numbers.length; i += 1) {
        if (numbers[i] < min) min = numbers[i];
      }
      return min;
    }
    case "max": {
      let max = numbers[0];
      for (let i = 1; i < numbers.length; i += 1) {
        if (numbers[i] > max) max = numbers[i];
      }
      return max;
    }
    case "first":
      return numbers[0];
    default:
      return null;
  }
}

const DATE_GRAINS: DateGrain[] = ["year", "quarter", "month", "day"];

function bucketDate(ms: number, grain: DateGrain): string {
  const d = new Date(ms);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const monthText = String(month).padStart(2, "0");
  if (grain === "year") return String(year);
  if (grain === "quarter") return `${year}-Q${Math.floor((month - 1) / 3) + 1}`;
  if (grain === "month") return `${year}-${monthText}`;
  return `${year}-${monthText}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function effectivePlanForCard(card: DashboardCard): DashboardCard["plan"] {
  const plan = card.plan;
  if (plan.kind !== "group" || !card.drill) return plan;
  const drill = card.drill;
  const levelKey = drill.hierarchy[drill.level];
  if (!levelKey) return plan;
  if (drill.kind === "date" && DATE_GRAINS.includes(levelKey as DateGrain)) {
    return { ...plan, dateGrain: levelKey as DateGrain };
  }
  if (drill.kind === "category" && levelKey !== plan.category) {
    return { ...plan, category: levelKey };
  }
  return plan;
}

function validateGroupPlan(plan: GroupPlan, columns: string[]): boolean {
  if (!columns.includes(plan.category)) return false;
  if (plan.dateGrain !== undefined && !DATE_GRAINS.includes(plan.dateGrain)) return false;
  if (!Array.isArray(plan.measures) || plan.measures.length === 0 || plan.measures.length > 32) {
    return false;
  }
  if (plan.measures.some((m) => !columns.includes(m))) return false;
  if (
    plan.categoryAlias !== undefined &&
    (typeof plan.categoryAlias !== "string" || plan.categoryAlias.length === 0 || plan.categoryAlias.length > 200)
  ) {
    return false;
  }
  if (plan.measureAliases !== undefined) {
    if (typeof plan.measureAliases !== "object" || plan.measureAliases === null || Array.isArray(plan.measureAliases)) {
      return false;
    }
    for (const [key, value] of Object.entries(plan.measureAliases)) {
      if (!plan.measures.includes(key)) return false;
      if (typeof value !== "string" || value.length === 0 || value.length > 200) return false;
    }
  }
  const outputNames = [
    plan.categoryAlias ?? plan.category,
    ...plan.measures.map((m) => plan.measureAliases?.[m] ?? m),
  ];
  if (new Set(outputNames).size !== outputNames.length) return false;
  const allowed: Aggregation[] = [
    "sum",
    "avg",
    "min",
    "max",
    "count",
    "distinct_count",
    "weighted_avg",
    "first",
  ];
  if (!allowed.includes(plan.aggregation)) return false;
  if (plan.aggregation === "weighted_avg") {
    if (!plan.weight || !columns.includes(plan.weight)) return false;
    if (plan.measures.length !== 1) return false;
  }
  return true;
}

function computeGroupPlan(
  rows: Record<string, string>[],
  plan: GroupPlan
): QueryResult {
  const groups = new Map<string, Record<string, string>[]>();
  const displayLabels = new Map<string, string>();
  for (const row of rows) {
    let key: string;
    if (plan.dateGrain) {
      const ms = parseDateMs(row[plan.category]);
      if (ms === null) continue;
      key = bucketDate(ms, plan.dateGrain);
    } else {
      if (isMissing(row[plan.category])) continue;
      key = normalizedDimensionKey(plan.category, row[plan.category]);
      if (!displayLabels.has(key)) {
        displayLabels.set(
          key,
          isGeoDimension(plan.category) ? normalizedDimensionDisplay(row[plan.category]) : normalizeText(row[plan.category])
        );
      }
    }
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  if (plan.dateGrain) {
    const sorted = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    groups.clear();
    for (const [key, groupRows] of sorted) groups.set(key, groupRows);
  }
  const categoryColumn = plan.categoryAlias ?? plan.category;
  const measureColumns = plan.measures.map((m) => plan.measureAliases?.[m] ?? m);
  const resultRows: Record<string, unknown>[] = [];
  for (const [key, groupRows] of groups) {
    const out: Record<string, unknown> = {
      [categoryColumn]: plan.dateGrain ? key : (displayLabels.get(key) ?? key),
    };
    plan.measures.forEach((measure, index) => {
      const entries: AggInput[] = groupRows.map((row) => ({
        values: [toNumber(row[measure])],
        raw: [row[measure]],
        weights: plan.weight ? [toNumber(row[plan.weight])] : undefined,
      }));
      out[measureColumns[index]] = aggregateNumeric(entries, plan.aggregation);
    });
    resultRows.push(out);
  }
  return { columns: [categoryColumn, ...measureColumns], rows: resultRows };
}

export function isMetricDefinitionValid(metric: MetricDefinition | undefined, columns: string[]): boolean {
  return Boolean(metric && validateMetric(metric, columns));
}

function validateMetric(metric: MetricDefinition, columns: string[]): boolean {
  const ops: MetricDefinition["op"][] = [
    "sum",
    "avg",
    "min",
    "max",
    "count",
    "distinct_count",
    "weighted_avg",
    "first",
    "ratio",
    "percent",
  ];
  if (!ops.includes(metric.op)) return false;
  if (metric.op === "ratio" || metric.op === "percent") {
    return Boolean(
      metric.numerator &&
        metric.denominator &&
        columns.includes(metric.numerator) &&
        columns.includes(metric.denominator)
    );
  }
  if (!metric.column || !columns.includes(metric.column)) return false;
  if (metric.op === "weighted_avg") {
    return Boolean(metric.weight && columns.includes(metric.weight));
  }
  return true;
}

function computeMetricPlanValue(rows: Record<string, string>[], metric: MetricDefinition): number | null {
  const result = computeMetricPlan(rows, metric);
  const value = result.rows[0]?.value;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function computeMetricPlan(
  rows: Record<string, string>[],
  metric: MetricDefinition
): QueryResult {
  let value: number | null;
  if (metric.op === "ratio" || metric.op === "percent") {
    const numerator = rows.map((row) => toNumber(row[metric.numerator as string]));
    const denominator = rows.map((row) => toNumber(row[metric.denominator as string]));
    const numValues = numerator.filter((v): v is number => v !== null);
    const denValues = denominator.filter((v): v is number => v !== null);
    const numTotal = numValues.reduce((a, b) => a + b, 0);
    const denTotal = denValues.reduce((a, b) => a + b, 0);
    if (numValues.length === 0 || denValues.length === 0 || denTotal === 0) value = null;
    else value = metric.op === "percent" ? (numTotal / denTotal) * 100 : numTotal / denTotal;
  } else {
    const entries: AggInput[] = rows.map((row) => ({
      values: [toNumber(row[metric.column as string])],
      raw: [row[metric.column as string]],
      weights: metric.weight ? [toNumber(row[metric.weight])] : undefined,
    }));
    const computed = aggregateNumeric(entries, metric.op);
    value = typeof computed === "number" ? computed : null;
  }
  return { columns: ["value"], rows: [{ value }] };
}

function computeRowsPlan(rows: Record<string, string>[], plan: RowsPlan): QueryResult {
  const columns = plan.columns;
  return {
    columns,
    rows: rows.map((row) => {
      const out: Record<string, unknown> = {};
      for (const col of columns) out[col] = row[col] ?? null;
      return out;
    }),
  };
}

export function computePlanResult(
  sourceRows: Record<string, string>[],
  columns: string[],
  card: DashboardCard
): QueryResult {
  const plan = card.plan;
  if (plan.kind === "snapshot") {
    return card.snapshotResult ?? { columns: [], rows: [] };
  }
  const filtered = applyFilters(sourceRows, columns, []);
  if (plan.kind === "rows") {
    const cols = plan.columns.filter((c) => columns.includes(c));
    return computeRowsPlan(filtered, { ...plan, columns: cols });
  }
  if (plan.kind === "metric") {
    return computeMetricPlan(filtered, plan.metric);
  }
  return computeGroupPlan(filtered, plan);
}

export function cardMatchesDataset(dataset: ActiveDataset, card: DashboardCard): boolean {
  return (
    card.provenance.datasetId === dataset.identity.id &&
    card.provenance.datasetRevision === dataset.revision.revision
  );
}

function computeComparison(
  dataset: ActiveDataset,
  card: DashboardCard,
  metric: MetricDefinition,
  filters: DashboardFilter[],
  config: KpiComparisonConfig
): ComparisonResult | null {
  if (card.provenance.isTruncated) return null;
  const columns = dataset.revision.columns;
  const dateMeta = dataset.data.columns.find((c) => c.name === config.dateColumn);
  const looksDate =
    dateMeta?.type === "date" ||
    dataset.data.rows.some((row) => {
      const text = row[config.dateColumn];
      return text !== undefined && /^\d{4}-\d{1,2}-\d{1,2}/.test(String(text).trim());
    });
  if (!looksDate) return null;
  const periods = resolveComparisonPeriods(config);
  if (!periods) return null;
  // Preserve every applicable filter, but replace date bounds on the comparison date field.
  const baseFilters = filters.filter(
    (filter) => !(filter.kind === "date" && filter.column === config.dateColumn)
  );
  const baseRows = applyFilters(dataset.data.rows, columns, baseFilters);
  const inRange = (startMs: number, endExclusiveMs: number) =>
    baseRows.filter((row) => {
      const ms = parseDateMs(row[config.dateColumn]);
      return ms !== null && ms >= startMs && ms < endExclusiveMs;
    });
  const currentRows = inRange(periods.currentStartMs, periods.currentEndExclusiveMs);
  const previousRows = inRange(periods.previousStartMs, periods.previousEndExclusiveMs);
  const currentValue = computeMetricPlanValue(currentRows, metric);
  const previousValue = computeMetricPlanValue(previousRows, metric);
  const absoluteChange =
    currentValue !== null && previousValue !== null ? currentValue - previousValue : null;
  const percentChange =
    absoluteChange !== null && previousValue !== null && previousValue !== 0
      ? (absoluteChange / Math.abs(previousValue)) * 100
      : null;
  const percentMetric = metric.format === "percent" || metric.op === "percent";
  return {
    dateColumn: config.dateColumn,
    currentStart: periods.currentStart,
    currentEnd: periods.currentEnd,
    previousStart: periods.previousStart,
    previousEnd: periods.previousEnd,
    currentValue,
    previousValue,
    absoluteChange,
    percentChange,
    // `ratio` with format="percent" returns a fraction; op="percent" returns percentage points.
    percentagePointChange:
      percentMetric && absoluteChange !== null
        ? metric.op === "percent"
          ? absoluteChange
          : absoluteChange * 100
        : null,
    percentMetric,
    currentRowCount: currentRows.length,
    previousRowCount: previousRows.length,
  };
}

function computeTarget(
  metric: MetricDefinition,
  value: number | null,
  config: KpiTargetConfig
): TargetResult | null {
  if (!isTargetConfigValid(config)) return null;
  // Targets for percent metrics are entered in percentage points (0-100 scale).
  const percentMetric = metric.format === "percent" || metric.op === "percent";
  const actual =
    value !== null && Number.isFinite(value)
      ? percentMetric && metric.op !== "percent"
        ? value * 100
        : value
      : null;
  const difference = actual !== null ? actual - config.value : null;
  const percentOfTarget =
    actual !== null && config.value > 0 ? (actual / config.value) * 100 : null;
  let met: boolean | null = null;
  if (actual !== null) {
    met = config.direction === "higher-better" ? actual >= config.value : actual <= config.value;
  }
  return {
    target: config.value,
    direction: config.direction,
    actual,
    difference,
    percentOfTarget,
    met,
  };
}

export function computeCardResult(
  dataset: ActiveDataset,
  card: DashboardCard,
  filters: DashboardFilter[]
): ComputationResult {
  if (!cardMatchesDataset(dataset, card)) {
    return {
      status: "stale",
      result: card.snapshotResult,
      message: "dataset-mismatch",
    };
  }
  const plan = effectivePlanForCard(card);
  if (plan.kind === "snapshot") {
    return { status: "snapshot", result: card.snapshotResult };
  }
  const columns = dataset.revision.columns;
  if (plan.kind === "group" && !validateGroupPlan(plan, columns)) {
    return { status: "error", result: card.snapshotResult, message: "invalid-plan" };
  }
  if (plan.kind === "metric" && !validateMetric(plan.metric, columns)) {
    return { status: "error", result: card.snapshotResult, message: "invalid-plan" };
  }
  if (plan.kind === "rows" && plan.columns.some((c) => !columns.includes(c))) {
    return { status: "error", result: card.snapshotResult, message: "invalid-plan" };
  }
  try {
    const filteredRows = applyFilters(dataset.data.rows, columns, filters);
    let result: QueryResult;
    if (plan.kind === "group") result = computeGroupPlan(filteredRows, plan);
    else if (plan.kind === "metric") result = computeMetricPlan(filteredRows, plan.metric as MetricDefinition);
    else result = computeRowsPlan(filteredRows, plan);
    let comparison: ComparisonResult | null = null;
    let target: TargetResult | null = null;
    if (plan.kind === "metric") {
      const metric = plan.metric;
      if (card.comparison) {
        comparison = computeComparison(dataset, card, metric, filters, card.comparison);
      }
      if (card.target) {
        target = computeTarget(metric, computeMetricPlanValue(filteredRows, metric), card.target);
      }
    }
    return {
      status: "ready",
      result,
      ...(card.comparison ? { comparison } : {}),
      ...(card.target ? { target } : {}),
    };
  } catch {
    return { status: "error", result: card.snapshotResult, message: "calculation-failed" };
  }
}

const resultCache = new Map<string, ComputationResult>();
const CACHE_LIMIT = 120;

export function dashboardCacheKey(
  dataset: ActiveDataset,
  card: DashboardCard,
  filters: DashboardFilter[]
): string {
  return JSON.stringify([
    dataset.identity.id,
    dataset.revision.revision,
    card.plan,
    card.drill,
    card.id,
    card.comparison ?? null,
    card.target ?? null,
    filters.filter((f) => f.enabled),
  ]);
}

export function computeCardCached(
  dataset: ActiveDataset,
  card: DashboardCard,
  filters: DashboardFilter[]
): ComputationResult {
  const key = dashboardCacheKey(dataset, card, filters);
  const hit = resultCache.get(key);
  if (hit) return hit;
  const result = computeCardResult(dataset, card, filters);
  if (resultCache.size >= CACHE_LIMIT) {
    const first = resultCache.keys().next().value;
    if (first !== undefined) resultCache.delete(first);
  }
  resultCache.set(key, result);
  return result;
}

export function clearDashboardCache(): void {
  resultCache.clear();
}

export function compatibleFiltersForCard(
  card: DashboardCard,
  filters: DashboardFilter[],
  columns: string[]
): { compatible: DashboardFilter[]; ignored: DashboardFilter[] } {
  if (card.plan.kind === "snapshot") return { compatible: [], ignored: filters };
  const compatible: DashboardFilter[] = [];
  const ignored: DashboardFilter[] = [];
  for (const filter of filters) {
    if (!filter.enabled) continue;
    if (!isFilterValid(filter, columns)) {
      ignored.push(filter);
      continue;
    }
    if (card.plan.kind === "metric" && filter.kind === "topN") {
      // Top N filtering still restricts source rows, so it is compatible.
      compatible.push(filter);
    } else {
      compatible.push(filter);
    }
  }
  return { compatible, ignored };
}

export function metricResultValue(result: QueryResult | null): unknown {
  if (!result || result.rows.length !== 1 || result.columns.length !== 1) return undefined;
  return result.rows[0][result.columns[0]];
}

export function metricPlans(metric: MetricDefinition): MetricPlan {
  return { kind: "metric", metric };
}
