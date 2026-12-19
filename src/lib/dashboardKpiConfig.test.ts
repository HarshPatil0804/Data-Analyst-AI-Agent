import { describe, it, expect } from "vitest";
import { buildParsedTable } from "./csv";
import { createActiveDataset, buildDashboardCard, type PinData } from "./dashboardProvenance";
import {
  computeCardResult,
  dashboardCacheKey,
  isComparisonConfigValid,
  isTargetConfigValid,
  resolveComparisonPeriods,
} from "./dashboardEngine";
import { exportDashboardConfig, importDashboardConfig, serializeDashboardConfig } from "./dashboardIO";
import {
  createInitialDashboardState,
  createDashboardInState,
  addCardInState,
  setActiveDatasetInState,
  duplicateDashboardInState,
  updateCardInState,
} from "./dashboardState";
import type {
  DashboardCard,
  DashboardFilter,
  KpiComparisonConfig,
  MetricDefinition,
} from "./dashboardTypes";

const COLUMNS = ["Date", "Country", "Product Category", "Revenue", "Profit"];
const ROWS = [
  { Date: "2024-01-05", Country: "USA", "Product Category": "Electronics", Revenue: "1000", Profit: "400" },
  { Date: "2024-02-10", Country: "USA", "Product Category": "Furniture", Revenue: "300", Profit: "-50" },
  { Date: "2024-02-15", Country: "India", "Product Category": "Electronics", Revenue: "400", Profit: "150" },
  { Date: "2024-03-01", Country: "India", "Product Category": "Furniture", Revenue: "500", Profit: "200" },
  { Date: "2024-03-10", Country: "Canada", "Product Category": "Electronics", Revenue: "1000", Profit: "300" },
  { Date: "2024-03-20", Country: "USA", "Product Category": "Furniture", Revenue: "600", Profit: "240" },
  { Date: "2024-04-02", Country: "India", "Product Category": "Electronics", Revenue: "600", Profit: "200" },
  { Date: "2024-04-15", Country: "Canada", "Product Category": "Furniture", Revenue: "0", Profit: "0" },
  { Date: "2024-05-01", Country: "USA", "Product Category": "Electronics", Revenue: "1000", Profit: "400" },
  { Date: "", Country: "USA", "Product Category": "Electronics", Revenue: "900", Profit: "100" },
];
const dataset = createActiveDataset(buildParsedTable("sales.csv", COLUMNS, ROWS), 1, 1000);

function kpi(
  id: string,
  metric: MetricDefinition,
  patch: Partial<DashboardCard> = {}
): DashboardCard {
  const pin: PinData = {
    chart: { type: "kpi", title: id },
    result: { columns: ["value"], rows: [{ value: 100 }] },
    activeType: "kpi",
    metric,
    question: id,
    engine: "sql",
    code: "SELECT 1",
  };
  const card = buildDashboardCard({ pin, dataset, cardId: id, now: 1000 });
  return { ...card, ...patch };
}

const revenue = kpi("revenue", { op: "sum", column: "Revenue" });
const margin = kpi("margin", {
  op: "ratio",
  numerator: "Profit",
  denominator: "Revenue",
  format: "percent",
});
const profit = kpi("profit", { op: "sum", column: "Profit" });

const monthConfig: KpiComparisonConfig = {
  dateColumn: "Date",
  preset: "previous-month",
  currentStart: "2024-04-01",
  currentEnd: "2024-04-30",
};

const countryIndia: DashboardFilter = {
  id: "f-country",
  kind: "categorical",
  column: "Country",
  enabled: true,
  values: ["India"],
  mode: "include",
};

describe("KPI period comparison", () => {
  it("resolves previous month, quarter, year and equivalent UTC ranges", () => {
    expect(resolveComparisonPeriods(monthConfig)).toMatchObject({
      currentStart: "2024-04-01",
      currentEnd: "2024-04-30",
      previousStart: "2024-03-01",
      previousEnd: "2024-03-31",
    });
    expect(
      resolveComparisonPeriods({ ...monthConfig, preset: "previous-quarter" })
    ).toMatchObject({ previousStart: "2024-01-01", previousEnd: "2024-03-31" });
    expect(
      resolveComparisonPeriods({
        ...monthConfig,
        preset: "previous-year",
        currentStart: "2024-02-29",
        currentEnd: "2024-03-01",
      })
    ).toMatchObject({ previousStart: "2023-02-28", previousEnd: "2023-03-01" });
    expect(
      resolveComparisonPeriods({
        dateColumn: "Date",
        preset: "equivalent",
        currentStart: "2024-03-01",
        currentEnd: "2024-03-10",
      })
    ).toMatchObject({ previousStart: "2024-02-20", previousEnd: "2024-02-29" });
    expect(
      resolveComparisonPeriods({
        dateColumn: "Date",
        preset: "custom",
        currentStart: "2024-04-01",
        currentEnd: "2024-04-30",
        previousStart: "2024-02-01",
        previousEnd: "2024-02-29",
      })
    ).toMatchObject({ previousStart: "2024-02-01", previousEnd: "2024-02-29" });
  });

  it("recomputes both periods from original rows and preserves non-date filters", () => {
    const april = computeCardResult(dataset, revenue, []);
    expect(april.result?.rows[0].value).toBe(6300);
    const compared = computeCardResult(
      dataset,
      { ...revenue, comparison: monthConfig },
      []
    );
    expect(compared.comparison).toMatchObject({
      currentValue: 600,
      previousValue: 2100,
      absoluteChange: -1500,
      currentRowCount: 2,
      previousRowCount: 3,
    });
    expect(compared.comparison?.percentChange).toBeCloseTo((-1500 / 2100) * 100, 10);

    // Non-date filter applies to both periods: India only -> Apr 600, Mar 500.
    const filtered = computeCardResult(
      dataset,
      { ...revenue, comparison: monthConfig },
      [countryIndia]
    );
    expect(filtered.comparison).toMatchObject({ currentValue: 600, previousValue: 500, absoluteChange: 100 });
    expect(filtered.comparison?.percentChange).toBeCloseTo(20, 10);
    expect(countryIndia.enabled).toBe(true);

    // A date filter on another date column is preserved; one on the comparison field is replaced.
    const dateFilters: DashboardFilter[] = [
      { id: "d1", kind: "date", column: "Date", enabled: true, start: "2024-01-01", end: "2024-01-31", missing: "exclude" },
      countryIndia,
    ];
    const replaced = computeCardResult(dataset, { ...revenue, comparison: monthConfig }, dateFilters);
    expect(replaced.comparison).toMatchObject({ currentValue: 600, previousValue: 500 });
  });

  it("never fabricates periods with no rows, zero denominators or negative values", () => {
    const empty = computeCardResult(
      dataset,
      { ...revenue, comparison: { ...monthConfig, preset: "previous-year" } },
      []
    );
    expect(empty.comparison).toMatchObject({
      currentValue: 600,
      previousValue: null,
      absoluteChange: null,
      percentChange: null,
    });

    // Current 600 vs previous single zero-revenue row -> zero denominator => percent change null.
    const zeroDenominator = computeCardResult(
      dataset,
      {
        ...revenue,
        comparison: {
          dateColumn: "Date",
          preset: "custom",
          currentStart: "2024-03-20",
          currentEnd: "2024-03-20",
          previousStart: "2024-04-15",
          previousEnd: "2024-04-15",
        },
      },
      [{ id: "f-furniture", kind: "categorical", column: "Product Category", enabled: true, values: ["Furniture"], mode: "include" }]
    );
    expect(zeroDenominator.comparison).toMatchObject({
      currentValue: 600,
      previousValue: 0,
      absoluteChange: 600,
      percentChange: null,
    });

    const negative = computeCardResult(dataset, { ...profit, comparison: monthConfig }, []);
    expect(negative.comparison?.currentValue).toBe(200);
    expect(negative.comparison?.previousValue).toBe(740);
    expect(negative.comparison?.absoluteChange).toBe(-540);
  });

  it("distinguishes percentage points from relative percentage change for percent metrics", () => {
    const result = computeCardResult(dataset, { ...margin, comparison: monthConfig }, []);
    const rawCurrent = 200 / 600;
    const rawPrevious = 740 / 2100;
    const currentPoints = rawCurrent * 100;
    const previousPoints = rawPrevious * 100;
    expect(result.comparison?.percentMetric).toBe(true);
    // ratio + format="percent" stores a fraction; percentage-point change is scaled to 0-100.
    expect(result.comparison?.currentValue).toBeCloseTo(rawCurrent, 10);
    expect(result.comparison?.previousValue).toBeCloseTo(rawPrevious, 10);
    expect(result.comparison?.percentagePointChange).toBeCloseTo(currentPoints - previousPoints, 10);
    expect(result.comparison?.percentChange).toBeCloseTo(
      ((rawCurrent - rawPrevious) / Math.abs(rawPrevious)) * 100,
      10
    );
    const raw = computeCardResult(dataset, { ...revenue, comparison: monthConfig }, []);
    expect(raw.comparison?.percentagePointChange).toBeNull();
  });

  it("validates date fields and refuses truncated cards", () => {
    expect(isComparisonConfigValid(monthConfig, COLUMNS, ["Date"])).toBe(true);
    expect(isComparisonConfigValid({ ...monthConfig, dateColumn: "Country" }, COLUMNS, ["Date"])).toBe(false);
    expect(isComparisonConfigValid({ ...monthConfig, currentEnd: "2024-04-01", currentStart: "2024-04-30" }, COLUMNS, ["Date"])).toBe(false);
    expect(
      isComparisonConfigValid(
        { dateColumn: "Date", preset: "custom", currentStart: "2024-04-01", currentEnd: "2024-04-30" },
        COLUMNS,
        ["Date"]
      )
    ).toBe(false);
    const truncated = kpi("truncated", { op: "sum", column: "Revenue" }, {
      comparison: monthConfig,
      provenance: { ...revenue.provenance, isTruncated: true },
    });
    expect(computeCardResult(dataset, truncated, []).comparison).toBeNull();
    const snapshot = kpi("snapshot", { op: "sum", column: "Revenue" }, {
      comparison: monthConfig,
      plan: { kind: "snapshot", reason: "explicit" },
    });
    expect(computeCardResult(dataset, snapshot, []).comparison).toBeUndefined();
  });
});

describe("KPI targets", () => {
  it("computes difference, percent of target and explicit direction semantics", () => {
    const higher = computeCardResult(dataset, { ...revenue, target: { value: 6000, direction: "higher-better" } }, []);
    expect(higher.target).toMatchObject({ actual: 6300, difference: 300, met: true });
    expect(higher.target?.percentOfTarget).toBeCloseTo((6300 / 6000) * 100, 10);
    // Percent targets use percentage points: 200/600 = 33.33 pp against a 35 pp target.
    const percentTarget = computeCardResult(dataset, { ...margin, target: { value: 35, direction: "higher-better" } }, [
      { id: "f-apr", kind: "date", column: "Date", enabled: true, start: "2024-04-01", end: "2024-04-30", missing: "exclude" },
    ]);
    expect(percentTarget.target?.actual).toBeCloseTo((200 / 600) * 100, 10);
    expect(percentTarget.target?.difference).toBeCloseTo((200 / 600) * 100 - 35, 10);
    expect(percentTarget.target?.met).toBe(false);

    const lower = computeCardResult(dataset, { ...profit, target: { value: 1500, direction: "lower-better" } }, []);
    expect(lower.target).toMatchObject({ actual: 1940, difference: 440, met: false });
    expect(computeCardResult(dataset, { ...profit, target: { value: 2000, direction: "lower-better" } }, []).target?.met).toBe(true);
    expect(computeCardResult(dataset, { ...profit, target: { value: 2000, direction: "higher-better" } }, []).target?.met).toBe(false);
  });

  it("handles zero, negative and missing actual values safely", () => {
    expect(computeCardResult(dataset, { ...revenue, target: { value: 0, direction: "higher-better" } }, []).target).toMatchObject({
      difference: 6300,
      percentOfTarget: null,
    });
    expect(computeCardResult(dataset, { ...revenue, target: { value: -100, direction: "higher-better" } }, []).target?.percentOfTarget).toBeNull();
    const empty = computeCardResult(
      dataset,
      { ...revenue, target: { value: 100, direction: "higher-better" } },
      [{ id: "f", kind: "categorical", column: "Country", enabled: true, values: ["Nowhere"], mode: "include" }]
    );
    expect(empty.target).toMatchObject({ actual: null, difference: null, percentOfTarget: null, met: null });
    expect(isTargetConfigValid({ value: Number.NaN, direction: "higher-better" })).toBe(false);
    expect(isTargetConfigValid({ value: 10, direction: "up" as "higher-better" })).toBe(false);
    expect(isTargetConfigValid({ value: 0, direction: "lower-better" })).toBe(true);
  });

  it("includes comparison and target configuration in the computation cache key", () => {
    const base = kpi("key", { op: "sum", column: "Revenue" });
    const withCompare = { ...base, comparison: monthConfig };
    const withTarget = { ...base, target: { value: 100, direction: "higher-better" as const } };
    expect(dashboardCacheKey(dataset, base, [])).not.toBe(dashboardCacheKey(dataset, withCompare, []));
    expect(dashboardCacheKey(dataset, base, [])).not.toBe(dashboardCacheKey(dataset, withTarget, []));
  });
});

describe("comparison and target persistence", () => {
  it("round-trips valid configuration without snapshot rows and rejects invalid shapes", () => {
    const created = createDashboardInState(createInitialDashboardState(), "Sales");
    const state = setActiveDatasetInState(created.state, dataset);
    const configured = { ...revenue, comparison: monthConfig, target: { value: 6000, direction: "higher-better" as const } };
    const added = addCardInState(state, created.dashboard!.id, configured);
    const exported = exportDashboardConfig(added.state);
    const card = exported.dashboards[0].cards[0];
    expect(card.comparison).toEqual(monthConfig);
    expect(card.target).toEqual({ value: 6000, direction: "higher-better" });
    expect(card.snapshotResult).toBeNull();

    const text = serializeDashboardConfig(added.state);
    const imported = importDashboardConfig(text);
    expect(imported.ok).toBe(true);
    if (imported.ok) {
      expect(imported.dashboards[0].cards[0].comparison).toEqual(monthConfig);
      expect(imported.dashboards[0].cards[0].target).toEqual({ value: 6000, direction: "higher-better" });
    }

    const parsed = JSON.parse(text);
    parsed.dashboards[0].cards[0].comparison.currentEnd = "2024-13-40";
    expect(importDashboardConfig(JSON.stringify(parsed))).toEqual({ ok: false, code: "invalid-card" });
    const parsed2 = JSON.parse(text);
    parsed2.dashboards[0].cards[0].target.value = "100";
    expect(importDashboardConfig(JSON.stringify(parsed2))).toEqual({ ok: false, code: "invalid-card" });
    const parsed3 = JSON.parse(text);
    parsed3.dashboards[0].cards[0].target.direction = "automatic";
    expect(importDashboardConfig(JSON.stringify(parsed3))).toEqual({ ok: false, code: "invalid-card" });
  });

  it("updates, duplicates and clears comparison/target configuration immutably", () => {
    const created = createDashboardInState(createInitialDashboardState(), "Sales");
    const added = addCardInState(created.state, created.dashboard!.id, revenue);
    const did = created.dashboard!.id;
    const updated = updateCardInState(
      updateCardInState(added.state, did, revenue.id, {
        comparison: monthConfig,
        target: { value: 100, direction: "lower-better" },
      }),
      did,
      revenue.id,
      { title: "Renamed" }
    );
    expect(updated.dashboards[0].cards[0].comparison).toEqual(monthConfig);
    const duplicated = duplicateDashboardInState(updated, did);
    const copy = duplicated.dashboard!.cards[0];
    expect(copy.comparison).toEqual(monthConfig);
    expect(copy.comparison).not.toBe(monthConfig);
    expect(copy.comparison).toBeDefined();
    expect(copy.comparison).not.toBe(updated.dashboards[0].cards[0].comparison);
    const cleared = updateCardInState(updated, did, revenue.id, { comparison: null, target: null });
    expect(cleared.dashboards[0].cards[0].comparison).toBeUndefined();
    expect(cleared.dashboards[0].cards[0].target).toBeUndefined();
  });
});
