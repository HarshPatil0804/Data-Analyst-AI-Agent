import type { QueryResult } from "./duckdb";
import type {
  ActiveDataset,
  Aggregation,
  DashboardCard,
  DashboardFilter,
  DateGrain,
  GroupPlan,
  MetricDefinition,
  MetricPlan,
  RowsPlan,
  TopNFilter,
} from "./dashboardTypes";
import { MAX_FILTER_VALUES, MAX_TOP_N } from "./dashboardTypes";

export interface ComputationResult {
  status: "ready" | "snapshot" | "stale" | "error";
  result: QueryResult | null;
  message?: string;
}

const DAY_MS = 86_400_000;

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
  const n = Number(String(value).trim());
  return Number.isFinite(n) ? n : null;
}

function normalizeText(value: unknown): string {
  return String(value ?? "");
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
      const effectiveEnd =
        isDateOnlyString(filter.end) && filter.endInclusive !== false
          ? end + DAY_MS - 1
          : end;
      const ok = filter.endInclusive === false ? ms >= effectiveEnd : ms <= effectiveEnd;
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
      const selected = new Set(filter.values.map((v) => String(v)));
      const inSet = selected.has(normalizeText(raw));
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
    case "min":
      return Math.min(...numbers);
    case "max":
      return Math.max(...numbers);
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
  for (const row of rows) {
    let key: string;
    if (plan.dateGrain) {
      const ms = parseDateMs(row[plan.category]);
      if (ms === null) continue;
      key = bucketDate(ms, plan.dateGrain);
    } else {
      if (isMissing(row[plan.category])) continue;
      key = normalizeText(row[plan.category]);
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
  const resultRows: Record<string, unknown>[] = [];
  for (const [key, groupRows] of groups) {
    const out: Record<string, unknown> = { [plan.category]: key };
    for (const measure of plan.measures) {
      const entries: AggInput[] = groupRows.map((row) => ({
        values: [toNumber(row[measure])],
        raw: [row[measure]],
        weights: plan.weight ? [toNumber(row[plan.weight])] : undefined,
      }));
      out[measure] = aggregateNumeric(entries, plan.aggregation);
    }
    resultRows.push(out);
  }
  return { columns: [plan.category, ...plan.measures], rows: resultRows };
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
    return { status: "ready", result };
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
