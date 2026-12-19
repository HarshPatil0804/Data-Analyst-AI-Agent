import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseCsvFile } from "./csv";
import { createActiveDataset, buildDashboardCard, type PinData } from "./dashboardProvenance";
import { computeCardResult, toNumber } from "./dashboardEngine";
import { buildLocalPlan } from "./localAnalytics";
import type { DashboardCard, DashboardFilter, MetricDefinition } from "./dashboardTypes";

const csvText = readFileSync("tests/fixtures/real-world-sales.csv", "utf8");
const expected = JSON.parse(readFileSync("tests/fixtures/real-world-sales.expected.json", "utf8"));
const parsed = await parseCsvFile(new File([csvText], "real-world-sales.csv", { type: "text/csv" }));
const dataset = createActiveDataset(parsed, 1, 1000);

function card(title: string, patch: Partial<PinData> & { metric?: MetricDefinition }): DashboardCard {
  const base: PinData = {
    chart: { type: "bar", title, xAxis: "region", yAxis: "revenue" },
    result: { columns: ["region", "revenue"], rows: [] },
    activeType: "bar",
    xAxis: "region",
    yAxis: "revenue",
    question: title,
    engine: "sql",
    code: "SELECT 1",
  };
  return buildDashboardCard({
    pin: { ...base, ...patch },
    dataset,
    cardId: title,
    now: 1000,
  });
}

const revenueCard = card("Total revenue", {
  activeType: "kpi",
  chart: { type: "kpi", title: "Total revenue" },
  metric: { op: "sum", column: "revenue" },
});

const regionCard = card("Revenue by region", {});

describe("dashboard consistency on real-world fixture", () => {
  it("parses normalized currency strings and does not treat TBD/ambiguous values as zero", () => {
    expect(toNumber("₹50000")).toBe(50000);
    expect(toNumber("‚¹50000")).toBe(50000);
    expect(toNumber("(1234.50)")).toBe(-1234.5);
    expect(toNumber("TBD")).toBeNull();
    expect(toNumber("1,23,45")).toBeNull();
    expect(toNumber("")).toBeNull();
  });

  it("computes KPI totals with normalized numeric values and groups city capitalization variants", () => {
    const kpi = computeCardResult(dataset, revenueCard, []);
    expect(kpi.status).toBe("ready");
    expect(kpi.result?.rows[0]?.value).toBeCloseTo(expected.totalValidRevenue, 2);

    const grouped = computeCardResult(dataset, regionCard, []);
    expect(grouped.status).toBe("ready");
    const rows = grouped.result?.rows ?? [];
    const byRegion = new Map(rows.map((r) => [String(r.region), Number(r.revenue)]));
    expect(byRegion.size).toBe(7);
    for (const [city, total] of Object.entries(expected.regionTotals as Record<string, number>)) {
      expect(byRegion.get(city)).toBeCloseTo(total, 2);
    }
  });

  it("matches all capitalization variants through a geographic dashboard filter", () => {
    const filter: DashboardFilter = {
      id: "f1",
      kind: "geo",
      column: "region",
      mode: "include",
      values: ["Delhi"],
      enabled: true,
      includeMissing: false,
    };
    const filtered = computeCardResult(dataset, regionCard, [filter]);
    expect(filtered.status).toBe("ready");
    expect(filtered.result?.rows).toHaveLength(1);
    expect(filtered.result?.rows[0]?.region).toBe("Delhi");
    expect(Number(filtered.result?.rows[0]?.revenue)).toBeCloseTo(expected.regionTotals.Delhi, 2);
  });

  it("recalculates a pinned deterministic local SQL GROUP BY SUM result and applies compatible filters", async () => {
    const local = await buildLocalPlan(
      parsed,
      "Calculate total revenue grouped by the Region column and display it as a bar chart.",
      "en"
    );
    expect(local?.engine).toBe("sql");
    if (!local || local.engine !== "sql") return;
    expect(local.aggregate).toEqual({
      category: "region",
      aggregation: "sum",
      measures: [{ column: "revenue", alias: "Total revenue" }],
    });
    const localCard = buildDashboardCard({
      pin: {
        chart: local.chart!,
        result: { columns: ["region", "Total revenue"], rows: [] },
        activeType: "bar",
        xAxis: "region",
        yAxis: "Total revenue",
        question: "Total revenue by region",
        engine: "sql",
        code: local.code,
        aggregate: local.aggregate,
      },
      dataset,
      cardId: "local-region",
      now: 1000,
    });
    expect(localCard.plan).toMatchObject({
      kind: "group",
      category: "region",
      measures: ["revenue"],
      measureAliases: { revenue: "Total revenue" },
      aggregation: "sum",
    });
    const unfiltered = computeCardResult(dataset, localCard, []);
    expect(unfiltered.status).toBe("ready");
    expect(unfiltered.result?.columns).toEqual(["region", "Total revenue"]);
    expect(unfiltered.result?.rows).toHaveLength(7);
    const byRegion = new Map(
      (unfiltered.result?.rows ?? []).map((r) => [String(r.region), Number(r["Total revenue"])])
    );
    for (const [city, total] of Object.entries(expected.regionTotals as Record<string, number>)) {
      expect(byRegion.get(city)).toBeCloseTo(total, 2);
    }
    const filter: DashboardFilter = {
      id: "f-local",
      kind: "geo",
      column: "region",
      mode: "include",
      values: ["Delhi"],
      enabled: true,
      includeMissing: false,
    };
    const filtered = computeCardResult(dataset, localCard, [filter]);
    expect(filtered.status).toBe("ready");
    expect(filtered.result?.rows).toHaveLength(1);
    expect(filtered.result?.rows[0]?.region).toBe("Delhi");
    expect(Number(filtered.result?.rows[0]?.["Total revenue"])).toBeCloseTo(expected.regionTotals.Delhi, 2);
  });

  it("recalculates a pinned local city map plan with an aliased category column", async () => {
    const local = await buildLocalPlan(
      parsed,
      "Show total revenue across Indian cities using a geographic bubble map. Scale the bubble size according to total revenue.",
      "en"
    );
    expect(local?.engine).toBe("sql");
    if (!local || local.engine !== "sql") return;
    const card = buildDashboardCard({
      pin: {
        chart: local.chart!,
        result: { columns: ["City", "Total revenue"], rows: [] },
        activeType: "geoBubble",
        xAxis: "City",
        yAxis: "Total revenue",
        question: "Total revenue by city",
        engine: "sql",
        code: local.code,
        aggregate: local.aggregate,
        geo: {
          type: "geoBubble",
          fields: { region: "City", measure: "Total revenue" },
          aggregation: "unique",
          palette: "auto",
          intensity: 18,
        },
      },
      dataset,
      cardId: "local-city",
      now: 1000,
    });
    expect(card.plan).toMatchObject({
      kind: "group",
      category: "region",
      categoryAlias: "City",
      measures: ["revenue"],
      measureAliases: { revenue: "Total revenue" },
      aggregation: "sum",
    });
    const computed = computeCardResult(dataset, card, []);
    expect(computed.status).toBe("ready");
    expect(computed.result?.columns).toEqual(["City", "Total revenue"]);
    expect(computed.result?.rows).toHaveLength(7);
  });

  it("rejects non-additive or mismatched aggregate provenance instead of guessing", () => {
    const base = {
      chart: { type: "bar" as const, title: "Revenue by region", xAxis: "region", yAxis: "Total revenue" },
      result: { columns: ["region", "Total revenue"], rows: [] },
      activeType: "bar" as const,
      xAxis: "region",
      yAxis: "Total revenue",
      question: "Revenue by region",
      engine: "sql" as const,
      code: "SELECT 1",
    };
    const avgCard = buildDashboardCard({
      pin: {
        ...base,
        aggregate: {
          category: "region",
          aggregation: "avg",
          measures: [{ column: "revenue", alias: "Total revenue" }],
        } as unknown as NonNullable<PinData["aggregate"]>,
      },
      dataset,
      cardId: "avg",
      now: 1000,
    });
    expect(avgCard.plan.kind).toBe("snapshot");
    const nonNumeric = buildDashboardCard({
      pin: {
        ...base,
        aggregate: {
          category: "region",
          aggregation: "sum",
          measures: [{ column: "region", alias: "Total revenue" }],
        },
      },
      dataset,
      cardId: "non-numeric",
      now: 1000,
    });
    expect(nonNumeric.plan.kind).toBe("snapshot");
    const wrongShape = buildDashboardCard({
      pin: {
        ...base,
        result: { columns: ["region", "Other"], rows: [] },
        aggregate: {
          category: "region",
          aggregation: "sum",
          measures: [{ column: "revenue", alias: "Total revenue" }],
        },
      },
      dataset,
      cardId: "wrong-shape",
      now: 1000,
    });
    expect(wrongShape.plan.kind).toBe("snapshot");
    const distinctCard = buildDashboardCard({
      pin: {
        ...base,
        aggregate: {
          category: "region",
          aggregation: "distinct_count",
          measures: [{ column: "revenue", alias: "Total revenue" }],
        } as unknown as NonNullable<PinData["aggregate"]>,
      },
      dataset,
      cardId: "distinct",
      now: 1000,
    });
    expect(distinctCard.plan.kind).toBe("snapshot");
  });
});
