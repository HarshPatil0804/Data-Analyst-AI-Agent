import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseCsvFile } from "./csv";
import { createActiveDataset, buildDashboardCard, type PinData } from "./dashboardProvenance";
import { computeCardResult, toNumber } from "./dashboardEngine";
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
});
