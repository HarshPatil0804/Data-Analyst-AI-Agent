import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { parseCsvFile } from "./csv";
import { toNormalizedDataset, toEngineCsv, toPythonPayload } from "./datasetNormalization";
import { loadCityIndex, assessGeography, resolveCityName, resolveLocationValues } from "./geoCityLookup";
import { buildLocalPlan } from "./localAnalytics";
import { validateSql } from "./sqlValidator";
import { detectLanguage, resolveResponseLanguage } from "./language";
import { analyzeGeo } from "./geoAnalysis";
import { geoOptions } from "./geoRenderer";
import { localAnalyticsNote, type LocalAnalyticsNote } from "./localAnalyticsMessages";
import type { LanguageCode } from "./language";

const fixturePath = path.join(process.cwd(), "tests", "fixtures", "real-world-sales.csv");
const expected = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "tests", "fixtures", "real-world-sales.expected.json"), "utf8")
);
const csvText = fs.readFileSync(fixturePath, "utf8");
const loaded = parseCsvFile(new File([csvText], "real-world-sales.csv", { type: "text/csv" }));

describe("real-world sales fixture — ingestion and normalization", () => {
  it("infers revenue as numeric after normalization and preserves raw rows", async () => {
    const parsed = await loaded;
    expect(parsed.totalRows).toBe(expected.totalRows);
    const revenueCol = parsed.columns.find((c) => c.name === "revenue");
    expect(revenueCol?.type).toBe("number");
    // Raw values are not modified by parsing or normalization.
    expect(parsed.rows.some((r) => r.revenue.includes("‚¹"))).toBe(true);
    expect(new Set(parsed.rows.map((r) => (r.region === "" ? null : r.region))).size).toBe(
      expected.rawRegionDistinctCount
    );
    const normalized = toNormalizedDataset(parsed);
    const revenueIndex = normalized.columns.findIndex((c) => c.name === "revenue");
    const normalizedRevenue = normalized.rows.map((r) => r[revenueIndex]).filter((v): v is number => typeof v === "number");
    expect(normalizedRevenue).toHaveLength(expected.totalRows - expected.missingRevenueCount - expected.invalidRevenueCount - expected.ambiguousRevenueCount);
    const sum = normalizedRevenue.reduce((a, b) => a + b, 0);
    expect(Math.round(sum * 100) / 100).toBeCloseTo(expected.totalValidRevenue, 2);
    const prov = normalized.provenance.find((p) => p.name === "revenue")!;
    expect(prov.invalidCount).toBe(expected.invalidRevenueCount);
    expect(prov.ambiguousCount).toBe(expected.ambiguousRevenueCount);
    expect(prov.missingCount).toBeGreaterThanOrEqual(expected.missingRevenueCount);
    expect(prov.numericKinds.currency).toBeGreaterThan(0);
    expect(normalized.warnings.some((w) => w.includes("ambiguous numeric format"))).toBe(true);
    expect(parsed.rows[0].revenue).toBe("");
  });

  it("uses the same normalized values for DuckDB CSV and Python payload", async () => {
    const parsed = await loaded;
    const payload = JSON.parse(toPythonPayload(parsed));
    const revenueIndex = payload.columns.findIndex((c: { name: string }) => c.name === "revenue");
    const pySum = payload.rows
      .map((r: unknown[]) => r[revenueIndex])
      .filter((v: unknown): v is number => typeof v === "number")
      .reduce((a: number, b: number) => a + b, 0);
    expect(Math.round(pySum * 100) / 100).toBeCloseTo(expected.totalValidRevenue, 2);
    const engineCsv = toEngineCsv(parsed);
    expect(engineCsv.split("\n")).toHaveLength(expected.totalRows + 1);
    expect(engineCsv).not.toContain("₹");
    expect(engineCsv).not.toContain("‚¹");
    const firstNumeric = payload.rows.map((r: unknown[]) => r[revenueIndex]).find((v: unknown) => typeof v === "number");
    expect(engineCsv).toContain(String(firstNumeric));
  });
});

describe("offline geographic reference and capability assessment", () => {
  it("resolves city aliases, casing, ambiguity and missing values deterministically", async () => {
    const index = await loadCityIndex();
    expect(resolveCityName(index, "DELHI").match?.n).toBe("Delhi");
    expect(resolveCityName(index, "  bangalore ").match?.n).toBe("Bengaluru");
    expect(resolveCityName(index, "Hyderabad").status).toBe("ambiguous");
    expect(resolveCityName(index, "Hyderabad", { country: "India" }).match?.s).toBe("Telangana");
    expect(resolveCityName(index, "Atlantis").status).toBe("unmatched");
    expect(resolveCityName(index, "").status).toBe("missing");
    expect(index.reference.license).toBe("Public domain");
    expect(index.reference.version).toBe("v5.1.2");
  });

  it("assesses the real fixture as seven Indian cities with correct map requirements", async () => {
    const parsed = await loaded;
    const geography = await assessGeography(parsed);
    const cities = geography.cityColumns.find((c) => c.name.toLowerCase() === "region")!;
    expect(geography.countryContext).toBe("India");
    expect(cities.distinctValues).toBe(expected.rawRegionDistinctCount - 1);
    expect(cities.missing).toBeGreaterThan(0);
    expect(cities.matchedLocations).toBe(expected.normalizedCityCount);
    expect(cities.unmatchedValues).toEqual([]);
    expect(cities.ambiguousValues).toEqual([]);
    expect(geography.supportedMaps.geoBubble.supported).toBe(true);
    expect(geography.supportedMaps.geoHeatmap.supported).toBe(true);
    expect(geography.supportedMaps.geoHeatmap.reason).toMatch(/not transaction-level/i);
    expect(geography.supportedMaps.choropleth.reason).toMatch(/GeoJSON|boundary/i);
    expect(geography.supportedMaps.choropleth.reason).toMatch(/India/);
    expect(geography.supportedMaps.geoFlow.supported).toBe(false);
    expect(geography.supportedMaps.geoFlow.reason).toMatch(/origin and destination/i);
    expect(geography.summary).toContain("Natural Earth");
  });

  it("treats business regions as non-geographic", async () => {
    const index = await loadCityIndex();
    const result = resolveLocationValues(index, ["North", "South", "Zone A", "Sales Territory 1"]);
    expect(result.matched).toHaveLength(0);
    expect(result.unmatched).toContain("North");
  });
});

describe("deterministic map rendering from resolved city values", () => {
  it("renders city-wise bubble and weighted heatmap marks with verified coordinates", async () => {
    const parsed = await loaded;
    const normalized = toNormalizedDataset(parsed);
    const regionIdx = normalized.columns.findIndex((c) => c.name === "region");
    const revenueIdx = normalized.columns.findIndex((c) => c.name === "revenue");
    const totals = new Map<string, number>();
    for (const row of normalized.rows) {
      const raw = row[regionIdx];
      const val = row[revenueIdx];
      if (typeof raw !== "string" || !raw.trim() || typeof val !== "number") continue;
      const key = raw.trim().toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase());
      totals.set(key, (totals.get(key) ?? 0) + val);
    }
    const result = {
      columns: ["City", "Total Revenue"],
      rows: [...totals.entries()].map(([City, value]) => ({ City, "Total Revenue": Math.round(value * 100) / 100 })),
    };
    const index = await loadCityIndex();
    const config = {
      type: "geoBubble" as const,
      fields: { region: "City", measure: "Total Revenue" },
      aggregation: "unique" as const,
      palette: "auto" as const,
      intensity: 18,
    };
    const info = analyzeGeo(result, config, new Map(), new Map(), false, {
      index,
      context: { country: "India" },
    });
    expect(info.matched).toBe(expected.normalizedCityCount);
    expect(info.unmatched).toBe(0);
    expect(info.missing).toBe(false);
    expect(info.marks.map((m) => m.name).sort()).toEqual(
      expected.normalizedCities.map((c: string) => (c === "Bangalore" ? "Bengaluru" : c)).sort()
    );
    const bangalore = info.marks.find((m) => m.name === "Bengaluru")!;
    expect(bangalore.point?.[0]).toBeCloseTo(77.558064, 3);
    expect(bangalore.point?.[1]).toBeCloseTo(12.971941, 3);
    const opts = geoOptions("land", info.marks, config, false, "en", "Total Revenue");
    expect(JSON.stringify(opts)).toContain('"coordinateSystem":"geo"');
    const heat = analyzeGeo(result, { ...config, type: "geoHeatmap" }, new Map(), new Map(), false, {
      index,
      context: { country: "India" },
    });
    expect(heat.marks.every((m) => m.value > 0)).toBe(true);
  });
});

describe("deterministic local plans and language consistency", () => {
  it("builds a safe raw distinct query and a normalized distinct query", async () => {
    const parsed = await loaded;
    const raw = await buildLocalPlan(parsed, "List all unique values in the Region column.", "en");
    expect(raw?.engine).toBe("sql");
    if (raw?.engine === "sql") {
      expect(raw.code).toContain("SELECT DISTINCT");
      expect(raw.chart?.type).toBe("none");
      expect(validateSql(raw.code, parsed).valid).toBe(true);
    }
    const normalized = await buildLocalPlan(
      parsed,
      "List all unique cities after normalizing capitalization and excluding null values.",
      "en"
    );
    expect(normalized?.engine).toBe("sql");
    if (normalized?.engine === "sql") {
      expect(normalized.code).toContain("UPPER(SUBSTR(TRIM");
      expect(normalized.code).not.toContain("INITCAP");
      expect(normalized.code).toContain("IS NOT NULL");
      expect(validateSql(normalized.code, parsed).valid).toBe(true);
    }
  });

  it("builds a normalized revenue grouping query without ad hoc CAST", async () => {
    const parsed = await loaded;
    const plan = await buildLocalPlan(
      parsed,
      "Calculate total revenue grouped by the Region column and display it as a bar chart.",
      "en"
    );
    expect(plan?.engine).toBe("sql");
    if (plan?.engine === "sql") {
      expect(plan.code).toContain('SUM("revenue")');
      expect(plan.code).not.toContain("CAST");
      expect(plan.code).not.toContain("REGEXP_REPLACE");
      expect(plan.chart?.type).toBe("bar");
      expect(plan.explanation).toContain("normalized numeric");
      expect(validateSql(plan.code, parsed).valid).toBe(true);
    }
  });

  it("answers geographic identification and capability questions specifically", async () => {
    const parsed = await loaded;
    const identify = await buildLocalPlan(
      parsed,
      "Identify whether the Region column contains geographic city names.",
      "en"
    );
    expect(identify?.engine).toBe("meta");
    if (identify?.engine === "meta") {
      expect(identify.narrative).toContain("7 identifiable city");
      expect(identify.narrative).toMatch(/offline/i);
      expect(identify.narrative).not.toMatch(/This dataset .* has .* rows/);
    }
    const capability = await buildLocalPlan(
      parsed,
      "Explain which geographic map types are supported by this dataset and what additional columns are required.",
      "en"
    );
    expect(capability?.engine).toBe("meta");
    if (capability?.engine === "meta") {
      expect(capability.narrative).toContain("bubble map = yes");
      expect(capability.narrative).toContain("heatmap = yes");
      expect(capability.narrative).toContain("flow map = no");
      expect(capability.narrative).toMatch(/GeoJSON/);
      expect(capability.narrative).toContain("Natural Earth");
    }
  });

  it("plans city bubble and heatmap queries with localized output", async () => {
    const parsed = await loaded;
    const bubble = await buildLocalPlan(
      parsed,
      "Show total revenue across Indian cities using a geographic bubble map. Scale the bubble size according to total revenue.",
      "en"
    );
    expect(bubble?.engine).toBe("sql");
    if (bubble?.engine === "sql") {
      expect(bubble.chart?.type).toBe("geoBubble");
      expect(bubble.chart?.title).toContain("revenue");
      expect(bubble.code).not.toContain("CAST");
      expect(validateSql(bubble.code, parsed).valid).toBe(true);
    }
    const heat = await buildLocalPlan(
      parsed,
      "Create a geographic heatmap showing the concentration of sales revenue across Indian cities.",
      "en"
    );
    expect(heat?.engine).toBe("sql");
    if (heat?.engine === "sql") {
      expect(heat.chart?.type).toBe("geoHeatmap");
      expect(heat.explanation).toMatch(/city-level|city level|city-центр|city/i);
      expect(validateSql(heat.code, parsed).valid).toBe(true);
    }
  });

  it("aggregates by state but refuses to claim an India choropleth without geometry", async () => {
    const parsed = await loaded;
    const plan = await buildLocalPlan(
      parsed,
      "Aggregate revenue by state using the available city information and display it on an India choropleth map.",
      "en"
    );
    expect(plan?.engine).toBe("sql");
    if (plan?.engine === "sql") {
      expect(plan.chart?.type).toBe("bar");
      expect(plan.narrative).toMatch(/Choropleth map unavailable/i);
      expect(plan.narrative).toMatch(/GeoJSON/);
      expect(plan.code).toContain("CASE UPPER(SUBSTR(TRIM");
      expect(plan.code).not.toContain("INITCAP");
      expect(validateSql(plan.code, parsed).valid).toBe(true);
    }
  });

  it("explains missing origin/destination fields for a flow map", async () => {
    const parsed = await loaded;
    const plan = await buildLocalPlan(parsed, "Create a geographic flow map.", "en");
    expect(plan?.engine).toBe("meta");
    if (plan?.engine === "meta") {
      expect(plan.narrative).toMatch(/origin and destination/i);
      expect(plan.narrative).toMatch(/no routes/i);
      expect(plan.narrative).toMatch(/region/i);
    }
  });

  it("does not intercept compound, non-geographic or non-IQR questions with local plans", async () => {
    const csv = await loaded;
    expect(await buildLocalPlan(csv, "Show monthly revenue by region and profit margin.", "en")).toBeNull();
    expect(await buildLocalPlan(csv, "Create a map of the relationship between price and demand.", "en")).toBeNull();
    expect(await buildLocalPlan(csv, "Use Python to find outliers using a z-score method.", "en")).toBeNull();
    expect(await buildLocalPlan(csv, "List unique product names and their total revenue.", "en")).toBeNull();
    expect(
      await buildLocalPlan(csv, "प्रदेशानुसार एकूण महसूल मोजा आणि बार चार्ट दाखवा.", "mr")
    ).toBeNull();
    expect(
      await buildLocalPlan(csv, "क्षेत्र के अनुसार कुल राजस्व की गणना करें और बार चार्ट बनाएं।", "hi")
    ).toBeNull();
    const productDistinct = await buildLocalPlan(csv, "List all unique product names.", "en");
    expect(productDistinct?.engine).toBe("sql");
    if (productDistinct?.engine === "sql") {
      expect(productDistinct.code).toContain('DISTINCT "product"');
      expect(productDistinct.code).not.toContain('"region"');
    }
    const quantityIqr = await buildLocalPlan(csv, "Use Python to detect quantity outliers using the IQR method.", "en");
    expect(quantityIqr?.engine).toBe("python");
    if (quantityIqr?.engine === "python") {
      expect(quantityIqr.code).toContain('["quantity"]');
      expect(quantityIqr.code).not.toContain('"revenue"');
    }
  });

  it("keeps English detection for English questions and explicit language overrides", async () => {
    const question = "List all unique values in the Region column.";
    expect(detectLanguage(question)).toBe("en");
    expect(resolveResponseLanguage("auto", question)).toBe("en");
    expect(resolveResponseLanguage("en", "¿Cuál es el total de ventas por región?")).toBe("en");
    expect(resolveResponseLanguage("hi", "total revenue by region")).toBe("hi");
    expect(resolveResponseLanguage("auto", "¿Cuál es el total de ventas por región?")).toBe("es");
    expect(detectLanguage("unique values in region")).toBe("en");

    const parsed = await loaded;
    const en = await buildLocalPlan(parsed, question, "en");
    const hi = await buildLocalPlan(parsed, question, "hi");
    const mr = await buildLocalPlan(parsed, question, "mr");
    expect(en?.engine).toBe("sql");
    expect(hi?.engine).toBe("sql");
    expect(mr?.engine).toBe("sql");
    if (en?.engine === "sql" && hi?.engine === "sql" && mr?.engine === "sql") {
      expect(en.chart?.title).toContain("Unique values");
      expect(hi.chart?.title).toMatch(/[\u0900-\u097F]/);
      expect(mr.chart?.title).toMatch(/[\u0900-\u097F]/);
      expect(hi.explanation).toMatch(/[\u0900-\u097F]/);
      expect(mr.explanation).toMatch(/[\u0900-\u097F]/);
    }
  });

  it("emits safe additive provenance only for deterministic local sum groups", async () => {
    const parsed = await loaded;
    const revenue = await buildLocalPlan(
      parsed,
      "Calculate total revenue grouped by the Region column and display it as a bar chart.",
      "en"
    );
    expect(revenue?.engine).toBe("sql");
    if (revenue?.engine === "sql") {
      expect(revenue.aggregate).toEqual({
        category: "region",
        aggregation: "sum",
        measures: [{ column: "revenue", alias: "Total revenue" }],
      });
    }
    const city = await buildLocalPlan(
      parsed,
      "Show total revenue across Indian cities using a geographic bubble map. Scale the bubble size according to total revenue.",
      "en"
    );
    expect(city?.engine).toBe("sql");
    if (city?.engine === "sql") {
      expect(city.aggregate).toEqual({
        category: "region",
        categoryAlias: "City",
        aggregation: "sum",
        measures: [{ column: "revenue", alias: "Total revenue" }],
      });
    }
    const distinct = await buildLocalPlan(parsed, "List all unique values in the Region column.", "en");
    expect(distinct?.engine).toBe("sql");
    if (distinct?.engine === "sql") expect(distinct.aggregate).toBeUndefined();
    const iqr = await buildLocalPlan(parsed, "Use Python to detect quantity outliers using the IQR method.", "en");
    expect(iqr?.engine).toBe("python");
    if (iqr?.engine === "python") expect("aggregate" in iqr).toBe(false);
    const choropleth = await buildLocalPlan(
      parsed,
      "Aggregate revenue by state using the available city information and display it on an India choropleth map.",
      "en"
    );
    expect(choropleth?.engine).toBe("sql");
    if (choropleth?.engine === "sql") expect(choropleth.aggregate).toBeUndefined();
  });

  it("localizes analytical notes for all 12 languages while preserving dataset column names", () => {
    const languages: LanguageCode[] = ["en", "hi", "mr", "gu", "ta", "te", "bn", "kn", "ml", "pa", "es", "fr"];
    const keys: LocalAnalyticsNote[] = [
      "invalidExcluded",
      "missingExcluded",
      "iqrExplanation",
      "choroplethUnavailableExplanation",
      "choroplethUnavailableNarrative",
      "choroplethStateExplanation",
      "choroplethStateNarrative",
    ];
    for (const language of languages) {
      for (const key of keys) {
        const value = localAnalyticsNote(language, key, {
          invalid: "3",
          ambiguous: "2",
          metric: "revenue",
          reason: "reason",
        });
        expect(value.length).toBeGreaterThan(10);
        if (key === "invalidExcluded") {
          expect(value).toContain("3");
          expect(value).toContain("2");
          expect(value).toContain("revenue");
        }
        if (language !== "en") {
          expect(value).not.toBe(localAnalyticsNote("en", key, { invalid: "3", ambiguous: "2", metric: "revenue", reason: "reason" }));
        }
      }
    }
    expect(localAnalyticsNote("hi", "iqrExplanation")).toContain("SQL");
    expect(localAnalyticsNote("mr", "choroplethUnavailableNarrative")).toContain("GeoJSON");
  });
});
