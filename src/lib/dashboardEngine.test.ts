import { describe, it, expect, beforeEach } from "vitest";
import { buildParsedTable } from "./csv";
import {
  createActiveDataset,
  buildDashboardCard,
  type PinData,
} from "./dashboardProvenance";
import {
  applyFilters,
  computeCardCached,
  computeCardResult,
  clearDashboardCache,
  effectivePlanForCard,
  parseDateMs,
} from "./dashboardEngine";
import type {
  ActiveDataset,
  DashboardCard,
  DashboardFilter,
  MetricDefinition,
} from "./dashboardTypes";

const COLUMNS = [
  "Order ID",
  "Date",
  "Country",
  "Region",
  "Product Category",
  "Product",
  "Quantity",
  "Revenue",
  "Cost",
  "Profit",
  "Customer ID",
];

const RAW_ROWS: Record<string, string>[] = [
  { "Order ID": "O1", Date: "2024-01-05", Country: "USA", Region: "North", "Product Category": "Electronics", Product: "Laptop", Quantity: "1", Revenue: "1000", Cost: "600", Profit: "400", "Customer ID": "C1" },
  { "Order ID": "O2", Date: "2024-01-20", Country: "USA", Region: "North", "Product Category": "Electronics", Product: "Phone", Quantity: "2", Revenue: "500", Cost: "300", Profit: "200", "Customer ID": "C2" },
  { "Order ID": "O3", Date: "2024-02-10", Country: "USA", Region: "South", "Product Category": "Furniture", Product: "Chair", Quantity: "1", Revenue: "300", Cost: "350", Profit: "-50", "Customer ID": "C1" },
  { "Order ID": "O4", Date: "2024-02-15", Country: "India", Region: "South", "Product Category": "Electronics", Product: "Tablet", Quantity: "1", Revenue: "400", Cost: "250", Profit: "150", "Customer ID": "C2" },
  { "Order ID": "O5", Date: "2024-03-01", Country: "India", Region: "North", "Product Category": "Furniture", Product: "Desk", Quantity: "1", Revenue: "500", Cost: "300", Profit: "200", "Customer ID": "C3" },
  { "Order ID": "O6", Date: "2024-03-10", Country: "Canada", Region: "North", "Product Category": "Electronics", Product: "Laptop", Quantity: "1", Revenue: "1000", Cost: "700", Profit: "300", "Customer ID": "C4" },
  { "Order ID": "O7", Date: "2024-03-20", Country: "USA", Region: "North", "Product Category": "Furniture", Product: "Chair", Quantity: "3", Revenue: "600", Cost: "360", Profit: "240", "Customer ID": "C1" },
  { "Order ID": "O8", Date: "2024-04-02", Country: "India", Region: "South", "Product Category": "Electronics", Product: "Phone", Quantity: "2", Revenue: "600", Cost: "400", Profit: "200", "Customer ID": "C5" },
  { "Order ID": "O9", Date: "", Country: "", Region: "", "Product Category": "", Product: "", Quantity: "", Revenue: "", Cost: "", Profit: "", "Customer ID": "" },
  { "Order ID": "O10", Date: "2024-04-15", Country: "Canada", Region: "South", "Product Category": "Furniture", Product: "Desk", Quantity: "1", Revenue: "0", Cost: "0", Profit: "0", "Customer ID": "C6" },
  { "Order ID": "O11", Date: "2024-05-01", Country: "USA", Region: "North", "Product Category": "Electronics", Product: "Laptop", Quantity: "1", Revenue: "1000", Cost: "600", Profit: "400", "Customer ID": "C2" },
  { "Order ID": "O12", Date: "2024-05-05", Country: "India", Region: "North", "Product Category": "Electronics", Product: "Tablet", Quantity: "1", Revenue: "", Cost: "100", Profit: "-100", "Customer ID": "C7" },
];

const parsed = buildParsedTable("sales.csv", COLUMNS, RAW_ROWS);
const dataset: ActiveDataset = createActiveDataset(parsed, 1, 1_700_000_000_000);

function makeCard(
  title: string,
  patch: Partial<PinData> & { metric?: MetricDefinition; snapshotMode?: boolean; cardId?: string }
): DashboardCard {
  const base: PinData = {
    chart: { type: "bar", title, xAxis: "Product Category", yAxis: "Revenue" },
    result: { columns: ["Product Category", "Revenue"], rows: [] },
    activeType: "bar",
    xAxis: "Product Category",
    yAxis: "Revenue",
    question: title,
    engine: "sql",
    code: "SELECT 1",
  };
  const pin: PinData = { ...base, ...patch };
  return buildDashboardCard({
    pin,
    dataset,
    snapshotMode: patch.snapshotMode,
    cardId: patch.cardId ?? title,
    now: 1_700_000_000_000,
  });
}

function kpiCard(title: string, metric: MetricDefinition, id = title): DashboardCard {
  return makeCard(title, {
    activeType: "kpi",
    chart: { type: "kpi", title },
    xAxis: undefined,
    yAxis: undefined,
    metric,
    cardId: id,
  });
}

const revenueCard = kpiCard("Total revenue", { op: "sum", column: "Revenue" });
const profitCard = kpiCard("Total profit", { op: "sum", column: "Profit" });
const marginCard = kpiCard("Profit margin", {
  op: "ratio",
  numerator: "Profit",
  denominator: "Revenue",
  format: "percent",
});
const customersCard = kpiCard("Distinct customers", { op: "distinct_count", column: "Customer ID" });
const monthlyLine = makeCard("Monthly revenue", {
  activeType: "line",
  chart: { type: "line", title: "Monthly revenue", xAxis: "Date", yAxis: "Revenue" },
  xAxis: "Date",
  yAxis: "Revenue",
  cardId: "monthly",
});
const categoryBar = makeCard("Category revenue", { cardId: "category" });
const countryMap = makeCard("Revenue by country", {
  activeType: "choropleth",
  chart: { type: "choropleth", title: "Revenue by country", xAxis: "Country", yAxis: "Revenue" },
  xAxis: "Country",
  yAxis: "Revenue",
  result: { columns: ["Country", "Revenue"], rows: [] },
  geo: {
    type: "choropleth",
    fields: { region: "Country", measure: "Revenue" },
    aggregation: "sum",
    palette: "auto",
    intensity: 18,
  },
  cardId: "map",
});
const productTable = makeCard("Product detail", {
  activeType: "table",
  chart: { type: "none", title: "Product detail" },
  result: { columns: ["Order ID", "Product", "Customer ID"], rows: [] },
  cardId: "table",
});

function valueOf(card: DashboardCard, filters: DashboardFilter[] = []): unknown {
  const computed = computeCardResult(dataset, card, filters);
  expect(computed.status).toBe("ready");
  return computed.result?.rows[0]?.value;
}

function valuesOf(card: DashboardCard, filters: DashboardFilter[] = []): Record<string, unknown>[] {
  const computed = computeCardResult(dataset, card, filters);
  expect(computed.status).toBe("ready");
  return computed.result?.rows ?? [];
}

function filter(partial: Partial<DashboardFilter> & Pick<DashboardFilter, "kind" | "column">): DashboardFilter {
  return { id: "f-" + partial.kind + partial.column, enabled: true, ...partial } as DashboardFilter;
}

beforeEach(() => clearDashboardCache());

describe("required analytical accuracy fixture", () => {
  it("computes aggregate KPIs with missing values not treated as zero", () => {
    expect(valueOf(revenueCard)).toBe(5900);
    expect(valueOf(profitCard)).toBe(1940);
    expect(valueOf(marginCard)).toBeCloseTo(1940 / 5900, 12);
    expect(valueOf(customersCard)).toBe(7);
  });

  it("computes distinct counts without double-counting overlapping customers", () => {
    const electronics = filter({
      id: "cat",
      kind: "categorical",
      column: "Product Category",
      values: ["Electronics"],
      mode: "include",
    });
    expect(valueOf(customersCard, [electronics])).toBe(5);
    expect(valueOf(revenueCard, [electronics])).toBe(4500);
    expect(valueOf(profitCard, [electronics])).toBe(1550);
    expect(valueOf(marginCard, [electronics])).toBeCloseTo(1550 / 4500, 12);
  });

  it("computes monthly revenue and keeps months in chronological order", () => {
    const rows = valuesOf(monthlyLine);
    expect(rows).toEqual([
      { Date: "2024-01", Revenue: 1500 },
      { Date: "2024-02", Revenue: 700 },
      { Date: "2024-03", Revenue: 2100 },
      { Date: "2024-04", Revenue: 600 },
      { Date: "2024-05", Revenue: 1000 },
    ]);
  });

  it("computes category revenue and group sums", () => {
    const rows = valuesOf(categoryBar);
    expect(rows).toHaveLength(2);
    expect(rows).toContainEqual({ "Product Category": "Electronics", Revenue: 4500 });
    expect(rows).toContainEqual({ "Product Category": "Furniture", Revenue: 1400 });
    const total = rows.reduce((sum, row) => sum + (typeof row.Revenue === "number" ? row.Revenue : 0), 0);
    expect(total).toBe(5900);
  });

  it("recalculates every compatible visualization after category, date and country filters", () => {
    const dateFilter = filter({
      id: "date",
      kind: "date",
      column: "Date",
      start: "2024-02-01",
      end: "2024-03-31",
      missing: "exclude",
    });
    expect(valueOf(revenueCard, [dateFilter])).toBe(2800);
    expect(valueOf(profitCard, [dateFilter])).toBe(840);
    expect(valueOf(customersCard, [dateFilter])).toBe(4);

    const india = filter({
      id: "country",
      kind: "geo",
      column: "Country",
      values: ["India"],
      mode: "include",
    });
    expect(valueOf(revenueCard, [india])).toBe(1500);
    expect(valueOf(profitCard, [india])).toBe(450);
    expect(valueOf(marginCard, [india])).toBeCloseTo(450 / 1500, 12);
    expect(valueOf(customersCard, [india])).toBe(4);
    const mapRows = valuesOf(countryMap, [india]);
    expect(new Set(mapRows.map((r) => r.Country))).toEqual(new Set(["India"]));
  });

  it("composes categorical, date and geographic filters", () => {
    const combined = [
      filter({
        id: "cat",
        kind: "categorical",
        column: "Product Category",
        values: ["Electronics"],
        mode: "include",
      }),
      filter({
        id: "date",
        kind: "date",
        column: "Date",
        start: "2024-01-01",
        end: "2024-03-31",
        missing: "exclude",
      }),
      filter({
        id: "country",
        kind: "geo",
        column: "Country",
        values: ["USA"],
        mode: "include",
      }),
    ];
    expect(valueOf(revenueCard, combined)).toBe(1500);
    expect(valueOf(customersCard, combined)).toBe(2);
    const table = valuesOf(productTable, combined);
    expect(table.map((r) => r["Order ID"]).sort()).toEqual(["O1", "O2"]);
  });

  it("calculates weighted averages and ratio/percentage measures correctly", () => {
    const weighted = kpiCard("Weighted quantity", {
      op: "weighted_avg",
      column: "Quantity",
      weight: "Revenue",
    });
    expect(valueOf(weighted)).toBeCloseTo(8200 / 5900, 12);

    const ratio = kpiCard("Profit ratio", { op: "ratio", numerator: "Profit", denominator: "Revenue" });
    expect(valueOf(ratio)).toBeCloseTo(1940 / 5900, 12);

    const percent = kpiCard("Profit percent", {
      op: "percent",
      numerator: "Profit",
      denominator: "Revenue",
    });
    expect(valueOf(percent)).toBeCloseTo((1940 / 5900) * 100, 10);

    const zeroDenominator = kpiCard("Zero denominator", {
      op: "ratio",
      numerator: "Profit",
      denominator: "Revenue",
    });
    const zeroRows = applyFilters(RAW_ROWS, COLUMNS, [
      filter({ id: "zero", kind: "numeric", column: "Revenue", operator: "eq", value: 0 }),
    ]);
    expect(zeroRows).toHaveLength(1);
    expect(zeroRows[0]["Order ID"]).toBe("O10");
    const computed = computeCardResult(
      { ...dataset, data: { ...dataset.data, rows: zeroRows } },
      zeroDenominator,
      []
    );
    // Profit for the zero-revenue row is 0, so 0 / 0 is undefined, not zero.
    expect(computed.result?.rows[0]?.value).toBeNull();
  });
});

describe("filters", () => {
  it("applies numeric boundaries inclusively and exclusively", () => {
    const gte = filter({ id: "n1", kind: "numeric", column: "Revenue", operator: "gte", value: 600 });
    expect(valueOf(revenueCard, [gte])).toBe(4200);
    const gt = filter({ id: "n2", kind: "numeric", column: "Revenue", operator: "gt", value: 600 });
    expect(valueOf(revenueCard, [gt])).toBe(3000);
    const between = filter({
      id: "n3",
      kind: "numeric",
      column: "Revenue",
      operator: "between",
      min: 400,
      max: 600,
      minInclusive: true,
      maxInclusive: false,
    });
    expect(applyFilters(RAW_ROWS, COLUMNS, [between]).map((r) => r["Order ID"]).sort()).toEqual([
      "O2",
      "O4",
      "O5",
    ]);
  });

  it("supports include/exclude categorical filters and missing handling", () => {
    const exclude = filter({
      id: "ex",
      kind: "categorical",
      column: "Product Category",
      values: ["Electronics"],
      mode: "exclude",
      includeMissing: false,
    });
    expect(valueOf(revenueCard, [exclude])).toBe(1400);
    const withMissing = filter({
      id: "exm",
      kind: "categorical",
      column: "Product Category",
      values: ["Electronics"],
      mode: "exclude",
      includeMissing: true,
    });
    expect(applyFilters(RAW_ROWS, COLUMNS, [withMissing]).some((r) => r["Order ID"] === "O9")).toBe(true);
  });

  it("handles date ranges, missing dates and UTC date-only boundaries", () => {
    const feb = filter({
      id: "d1",
      kind: "date",
      column: "Date",
      start: "2024-02-01",
      end: "2024-02-29",
      missing: "include",
    });
    expect(applyFilters(RAW_ROWS, COLUMNS, [feb]).map((r) => r["Order ID"]).sort()).toEqual([
      "O3",
      "O4",
      "O9",
    ]);
    expect(parseDateMs("2024-02-29")).toBe(Date.UTC(2024, 1, 29));
    expect(parseDateMs("not-a-date")).toBeNull();
  });

  it("filters missing values explicitly", () => {
    const missingOnly = filter({ id: "m1", kind: "missing", column: "Country", mode: "missingOnly" });
    expect(applyFilters(RAW_ROWS, COLUMNS, [missingOnly]).map((r) => r["Order ID"])).toEqual(["O9"]);
    const excludeMissing = filter({
      id: "m2",
      kind: "missing",
      column: "Country",
      mode: "excludeMissing",
    });
    expect(applyFilters(RAW_ROWS, COLUMNS, [excludeMissing])).toHaveLength(11);
  });

  it("applies deterministic Top N filters at the aggregate level", () => {
    const top1 = filter({
      id: "t1",
      kind: "topN",
      column: "Product Category",
      measure: "Revenue",
      n: 1,
      direction: "top",
    });
    expect(valueOf(revenueCard, [top1])).toBe(4500);
    expect(valueOf(customersCard, [top1])).toBe(5);
    const rows = valuesOf(monthlyLine, [top1]);
    expect(rows.map((r) => r.Date)).toEqual([
      "2024-01",
      "2024-02",
      "2024-03",
      "2024-04",
      "2024-05",
    ]);

    const tieDataset = buildParsedTable(
      "ties.csv",
      ["Group", "Value"],
      [
        { Group: "B", Value: "10" },
        { Group: "A", Value: "10" },
        { Group: "C", Value: "5" },
      ]
    );
    const tieRows = applyFilters(
      tieDataset.rows,
      ["Group", "Value"],
      [
        {
          id: "tie",
          kind: "topN",
          column: "Group",
          measure: "Value",
          n: 1,
          direction: "top",
          enabled: true,
        },
      ]
    );
    expect(tieRows.map((r) => r.Group)).toEqual(["A"]);
  });

  it("ignores invalid filter inputs and treats injection text as data", () => {
    const valid = filter({
      id: "c",
      kind: "categorical",
      column: "Product Category",
      values: ["Electronics"],
      mode: "include",
    });
    const invalid = [
      { ...valid, id: "bad-col", column: "nope" },
      { id: "bad-num", kind: "numeric", column: "Revenue", operator: "gt", value: Number.NaN, enabled: true },
      { id: "bad-date", kind: "date", column: "Date", start: "nope", missing: "exclude", enabled: true },
      { id: "bad-top", kind: "topN", column: "Product Category", measure: "Revenue", n: 0, direction: "top", enabled: true },
    ] as DashboardFilter[];
    expect(applyFilters(RAW_ROWS, COLUMNS, invalid)).toHaveLength(RAW_ROWS.length);
    const injection = filter({
      id: "inj",
      kind: "categorical",
      column: "Product Category",
      values: ["Electronics'; DROP TABLE data; --"],
      mode: "include",
    });
    expect(applyFilters(RAW_ROWS, COLUMNS, [injection])).toHaveLength(0);
    expect(applyFilters(RAW_ROWS, COLUMNS, [invalid[0], valid])).toHaveLength(7);
  });

  it("preserves malicious labels and Unicode values without executing markup", () => {
    const evil = buildParsedTable(
      "evil.csv",
      ["Category", "Revenue"],
      [
        { Category: "<img src=x onerror=alert(1)>", Revenue: "25" },
        { Category: "इलेक्ट्रॉनिक्स", Revenue: "75" },
      ]
    );
    const evilDataset = createActiveDataset(evil, 1);
    const card = buildDashboardCard({
      pin: {
        chart: { type: "bar", title: "Evil", xAxis: "Category", yAxis: "Revenue" },
        result: { columns: ["Category", "Revenue"], rows: [] },
        activeType: "bar",
        xAxis: "Category",
        yAxis: "Revenue",
        question: "q",
        engine: "sql",
        code: "select",
      },
      dataset: evilDataset,
      cardId: "evil",
    });
    const rows = computeCardResult(evilDataset, card, []).result?.rows ?? [];
    expect(rows.map((r) => r.Category)).toEqual([
      "<img src=x onerror=alert(1)>",
      "इलेक्ट्रॉनिक्स",
    ]);
  });
});

describe("drill-down, staleness and cache", () => {
  it("recalculates date hierarchy levels from year down to day", () => {
    expect(effectivePlanForCard(monthlyLine)).toMatchObject({ dateGrain: "month" });
    const yearCard = { ...monthlyLine, drill: { kind: "date" as const, hierarchy: ["year", "quarter", "month", "day"], level: 0 } };
    expect(valuesOf(yearCard)).toEqual([{ Date: "2024", Revenue: 5900 }]);
    const quarterCard = { ...monthlyLine, drill: { kind: "date" as const, hierarchy: ["year", "quarter", "month", "day"], level: 1 } };
    expect(valuesOf(quarterCard)).toEqual([
      { Date: "2024-Q1", Revenue: 4300 },
      { Date: "2024-Q2", Revenue: 1600 },
    ]);
    const dayCard = { ...monthlyLine, drill: { kind: "date" as const, hierarchy: ["year", "quarter", "month", "day"], level: 3 } };
    expect(valuesOf(dayCard).length).toBe(11);
  });

  it("supports explicit category hierarchies and recalculation at each level", () => {
    const categoryDrill = {
      ...categoryBar,
      drill: { kind: "category" as const, hierarchy: ["Product Category", "Product"], level: 0 },
    };
    expect(valuesOf(categoryDrill).some((r) => r["Product Category"] === "Electronics")).toBe(true);
    const productDrill = {
      ...categoryDrill,
      drill: { kind: "category" as const, hierarchy: ["Product Category", "Product"], level: 1 },
    };
    const productRows = valuesOf(productDrill);
    expect(productRows).toContainEqual({ Product: "Laptop", Revenue: 3000 });
    expect(productRows).toContainEqual({ Product: "Phone", Revenue: 1100 });
    expect(productRows).toContainEqual({ Product: "Desk", Revenue: 500 });
    expect(productRows).toContainEqual({ Product: "Tablet", Revenue: 400 });
  });

  it("marks cards stale after dataset replacement and never recalculates across revisions", () => {
    const revised: ActiveDataset = {
      ...dataset,
      revision: { ...dataset.revision, revision: 2 },
    };
    expect(computeCardResult(revised, revenueCard, [])).toMatchObject({
      status: "stale",
      message: "dataset-mismatch",
    });
    const replaced = createActiveDataset(
      buildParsedTable("other.csv", ["Revenue"], [{ Revenue: "5" }]),
      3,
      Date.now()
    );
    expect(computeCardResult(replaced, revenueCard, [])).toMatchObject({
      status: "stale",
      message: "dataset-mismatch",
    });
  });

  it("returns static snapshot status for snapshot plans and KPIs without metrics", () => {
    const snapshot = makeCard("Static", {
      activeType: "candlestick",
      chart: { type: "candlestick", title: "Static" },
      result: { columns: ["Date", "Open", "Close"], rows: [{ Date: "2024-01-01", Open: 1, Close: 2 }] },
      cardId: "static",
    });
    expect(snapshot.plan.kind).toBe("snapshot");
    expect(computeCardResult(dataset, snapshot, []).status).toBe("snapshot");
    const noMetric = makeCard("No metric", {
      activeType: "kpi",
      chart: { type: "kpi", title: "No metric" },
      metric: undefined,
      cardId: "nometric",
    });
    expect(noMetric.plan).toEqual({ kind: "snapshot", reason: "kpi-metric-required" });
  });

  it("caches by dataset revision and invalidates cached results on revision change", () => {
    const first = computeCardCached(dataset, revenueCard, []);
    expect(first.status).toBe("ready");
    const again = computeCardCached(dataset, revenueCard, []);
    expect(again).toBe(first);
    const revised: ActiveDataset = {
      ...dataset,
      revision: { ...dataset.revision, revision: 2 },
      data: {
        ...dataset.data,
        rows: dataset.data.rows.map((row) => ({ ...row, Revenue: "1" })),
      },
    };
    const next = computeCardCached(revised, revenueCard, []);
    expect(next.status).toBe("stale");
    expect(valueOf(revenueCard)).toBe(5900);
  });

  it("keeps unsupported chart shapes as static snapshots with an explicit reason", () => {
    const scatter = makeCard("Quantity vs profit", {
      activeType: "scatter",
      chart: { type: "scatter", title: "Quantity vs profit", xAxis: "Quantity", yAxis: "Profit" },
      xAxis: "Quantity",
      yAxis: "Profit",
      cardId: "scatter",
    });
    expect(scatter.chartType).toBe("scatter");
    expect(scatter.plan).toEqual({ kind: "snapshot", reason: "chart-not-recalculable" });
    expect(scatter.provenance.staticSnapshot).toBe(true);
    const computed = computeCardResult(dataset, scatter, []);
    expect(computed.status).toBe("snapshot");
    expect(computed.result).toEqual({ columns: ["Product Category", "Revenue"], rows: [] });
  });
});
