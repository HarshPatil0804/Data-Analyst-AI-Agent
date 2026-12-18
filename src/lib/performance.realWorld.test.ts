import { describe, it, expect } from "vitest";
import { buildParsedTable } from "./csv";
import { toNormalizedDataset } from "./datasetNormalization";
import { profileDataset } from "./semanticProfiling";
import { loadCityIndex, resolveLocationValues } from "./geoCityLookup";
import { createActiveDataset, buildDashboardCard, type PinData } from "./dashboardProvenance";
import { computeCardResult } from "./dashboardEngine";

const COLUMNS = ["order_id", "order_date", "customer_id", "product", "category", "region", "quantity", "revenue", "profit"];
const CITIES = ["Delhi", "delhi", "DELHI", "Mumbai", "mumbai", "MUMBAI", "Bangalore", "bangalore", "BANGALORE", "Chennai", "chennai", "CHENNAI", "Kolkata", "kolkata", "KOLKATA", "Hyderabad", "hyderabad", "HYDERABAD", "Pune", "pune", "PUNE"];

function rowsFor(count: number): Record<string, string>[] {
  const rows: Record<string, string>[] = [];
  for (let i = 0; i < count; i++) {
    const variant = i % 23;
    const region = variant === 22 ? "" : CITIES[variant % CITIES.length];
    let revenue = `₹${(1000 + (i % 5000) * 1.25).toFixed(2)}`;
    if (variant === 21) revenue = "TBD";
    else if (variant === 20) revenue = "1,23,45";
    else if (variant === 19) revenue = `(₹${(500 + (i % 100)).toFixed(2)})`;
    else if (variant === 18) revenue = `‚¹${Math.round(1000 + (i % 5000) * 1.25)}`;
    rows.push({
      order_id: `ORD-${String(i).padStart(6, "0")}`,
      order_date: `2025-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`,
      customer_id: `CUST-${1000 + (i % 500)}`,
      product: ["Starter Kit", "Pro Plan", "Enterprise License", "Support Plan", "Analytics Add-on"][i % 5],
      category: ["Software", "Services", "Add-on"][i % 3],
      region,
      quantity: String((i % 20) + 1),
      revenue,
      profit: `₹${(100 + (i % 700) * 0.75).toFixed(2)}`,
    });
  }
  return rows;
}

describe("real-world performance measurements", () => {
  it("measures ingestion, normalization, profiling, geo lookup and dashboard aggregation at 2k/10k/100k rows", async () => {
    const index = await loadCityIndex();
    for (const count of [2_000, 10_000, 100_000]) {
      const rows = rowsFor(count);
      const tp0 = performance.now();
      const parsed = buildParsedTable(`perf-${count}.csv`, COLUMNS, rows);
      const tp1 = performance.now();
      const t0 = performance.now();
      const normalized = toNormalizedDataset(parsed);
      const t1 = performance.now();
      const profiles = profileDataset(parsed);
      const t2 = performance.now();
      const values = rows.map((r) => r.region);
      const resolved = resolveLocationValues(index, values, { inferCountry: true });
      const t3 = performance.now();
      const dataset = createActiveDataset(parsed, 1, 1000);
      const base: PinData = {
        chart: { type: "bar", title: "Revenue by region", xAxis: "region", yAxis: "revenue" },
        result: { columns: ["region", "revenue"], rows: [] },
        activeType: "bar",
        xAxis: "region",
        yAxis: "revenue",
        question: "Revenue by region",
        engine: "sql",
        code: "SELECT 1",
      };
      const card = buildDashboardCard({ pin: base, dataset, cardId: "perf", now: 1000 });
      const t4 = performance.now();
      const computed = computeCardResult(dataset, card, []);
      const t5 = performance.now();
      const timings = {
        rows: count,
        ingestMs: Math.round(tp1 - tp0),
        normalizeMs: Math.round(t1 - t0),
        profileMs: Math.round(t2 - t1),
        geoLookupMs: Math.round(t3 - t2),
        dashboardMs: Math.round(t5 - t4),
        normalizedColumns: normalized.columns.length,
        profileColumns: profiles.columns.length,
        resolvedMatched: resolved.matched.length,
        resolvedUnmatched: resolved.unmatched.length,
        dashboardStatus: computed.status,
      };
      console.log(`[perf] ${JSON.stringify(timings)}`);
      expect(normalized.rows).toHaveLength(count);
      expect(Number.isFinite(timings.normalizeMs)).toBe(true);
      expect(timings.normalizeMs + timings.profileMs + timings.geoLookupMs + timings.dashboardMs).toBeLessThan(15000);
      expect(computed.status).toBe("ready");
      expect(resolved.matched.length).toBe(7);
    }
  }, 120_000);
});
