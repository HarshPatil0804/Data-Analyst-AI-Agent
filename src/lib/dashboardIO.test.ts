import { describe, it, expect } from "vitest";
import { buildParsedTable } from "./csv";
import { createActiveDataset, buildDashboardCard } from "./dashboardProvenance";
import {
  createInitialDashboardState,
  createDashboardInState,
  addCardInState,
  setActiveDatasetInState,
} from "./dashboardState";
import {
  exportDashboardConfig,
  serializeDashboardConfig,
  importDashboardConfig,
} from "./dashboardIO";
import { DASHBOARD_SCHEMA_VERSION } from "./dashboardTypes";

const parsed = buildParsedTable(
  "sales.csv",
  ["Country", "Product Category", "Revenue"],
  [
    { Country: "India", "Product Category": "A", Revenue: "10" },
    { Country: "USA", "Product Category": "B", Revenue: "20" },
  ]
);
const dataset = createActiveDataset(parsed, 1, 1000);

function sampleState() {
  const created = createDashboardInState(createInitialDashboardState(), "Sales");
  const state = setActiveDatasetInState(created.state, dataset);
  const card = buildDashboardCard({
    pin: {
      chart: { type: "bar", title: "Revenue by country", xAxis: "Country", yAxis: "Revenue" },
      result: { columns: ["Country", "Revenue"], rows: [{ Country: "India", Revenue: 10 }] },
      activeType: "choropleth",
      xAxis: "Country",
      yAxis: "Revenue",
      question: "Revenue by country",
      engine: "sql",
      code: "SELECT Country, SUM(Revenue) AS Revenue FROM data GROUP BY Country",
      geo: {
        type: "choropleth",
        fields: { region: "Country", measure: "Revenue" },
        aggregation: "sum",
        palette: "auto",
        intensity: 18,
        sessionGeoJson: {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: { name: "Test" },
              geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] },
            },
          ],
        },
      },
    },
    dataset,
    cardId: "c1",
  });
  const added = addCardInState(state, created.dashboard!.id, card);
  return { state: added.state, dashboardId: created.dashboard!.id };
}

describe("dashboard export", () => {
  it("exports configuration with provenance and filters but no raw dataset or snapshot rows", () => {
    const { state, dashboardId } = sampleState();
    const withFilters = {
      ...state,
      dashboards: state.dashboards.map((d) =>
        d.id === dashboardId
          ? {
              ...d,
              filters: [
                {
                  id: "f1",
                  kind: "categorical" as const,
                  column: "Country",
                  values: ["India"],
                  mode: "include" as const,
                  enabled: true,
                },
              ],
            }
          : d
      ),
    };
    const config = exportDashboardConfig(withFilters, { now: new Date("2026-01-02T03:04:05Z") });
    expect(config.metadata).toMatchObject({
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      exportedAt: "2026-01-02T03:04:05.000Z",
      includesRawDataset: false,
      includesSnapshotRows: false,
      includesSessionGeoJson: false,
      dashboardCount: 1,
      cardCount: 1,
    });
    const text = serializeDashboardConfig(withFilters);
    expect(text).not.toContain("sessionGeoJson");
    expect(text).not.toContain("ParsedCsv");
    const parsedText = JSON.parse(text);
    expect(JSON.stringify(parsedText.dashboards[0].cards[0].snapshotResult)).toBe("null");
    expect(parsedText.dashboards[0].cards[0].snapshotResult).toBeNull();
    expect(parsedText.dashboards[0].cards[0].provenance.code).toContain("SELECT");
    expect(parsedText.dashboards[0].filters[0].column).toBe("Country");
  });

  it("includes snapshots only when explicitly requested", () => {
    const { state } = sampleState();
    const config = exportDashboardConfig(state, { includeSnapshots: true });
    expect(config.metadata.includesSnapshotRows).toBe(true);
    expect(config.dashboards[0].cards[0].snapshotResult?.rows).toHaveLength(1);
  });
});

describe("dashboard import validation", () => {
  it("round-trips valid configuration and strips snapshots and session geometry", () => {
    const { state } = sampleState();
    const text = serializeDashboardConfig(state, { includeSnapshots: true, includeSessionGeoJson: true });
    const result = importDashboardConfig(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dashboards).toHaveLength(1);
    const card = result.dashboards[0].cards[0];
    expect(card.snapshotResult).toBeNull();
    expect(card.geo?.sessionGeoJson).toBeUndefined();
    expect(card.geo?.fields).toEqual({ region: "Country", measure: "Revenue" });
    expect(card.provenance.datasetId).toBe(dataset.identity.id);
    expect(result.dashboards[0].id).not.toBe(state.dashboards[0].id);
    expect(card.id).not.toBe("c1");
  });

  it("rejects invalid JSON, oversized files, unsafe keys and wrong versions", () => {
    expect(importDashboardConfig("{not json")).toEqual({ ok: false, code: "invalid-json" });
    expect(importDashboardConfig("x".repeat(1_048_577))).toEqual({
      ok: false,
      code: "file-too-large",
    });
    expect(
      importDashboardConfig('{"dashboards":[],"__proto__":{"polluted":true}}')
    ).toEqual({ ok: false, code: "unsafe-key" });
    expect(
      importDashboardConfig(JSON.stringify({ schemaVersion: 99, dashboards: [] }))
    ).toEqual({ ok: false, code: "unsupported-version" });
    expect(importDashboardConfig(JSON.stringify({ schemaVersion: 1, dashboards: "x" }))).toEqual({
      ok: false,
      code: "invalid-shape",
    });
  });

  it("rejects resource-limit violations and malformed cards, plans, filters and geo", () => {
    const tooManyDashboards = {
      schemaVersion: 1,
      dashboards: Array.from({ length: 21 }, (_, i) => ({ name: `D${i}`, cards: [], filters: [] })),
    };
    expect(importDashboardConfig(JSON.stringify(tooManyDashboards))).toEqual({
      ok: false,
      code: "too-many-dashboards",
    });
    const manyCards = {
      schemaVersion: 1,
      dashboards: [{ name: "D", cards: Array.from({ length: 51 }, () => ({})), filters: [] }],
    };
    expect(importDashboardConfig(JSON.stringify(manyCards))).toEqual({
      ok: false,
      code: "too-many-cards",
    });

    const exported = exportDashboardConfig(sampleState().state);
    const valid = JSON.parse(JSON.stringify(exported));
    const card = valid.dashboards[0].cards[0];

    const withCard = (patch: Record<string, unknown>) => {
      const copy = JSON.parse(JSON.stringify(valid));
      Object.assign(copy.dashboards[0].cards[0], patch);
      return importDashboardConfig(JSON.stringify(copy));
    };
    expect(withCard({ chartType: "javascript" })).toEqual({ ok: false, code: "invalid-card" });
    expect(withCard({ plan: { kind: "group", category: "Country", measures: ["Revenue"], aggregation: "eval" } })).toEqual({
      ok: false,
      code: "invalid-card",
    });
    expect(withCard({ plan: { kind: "metric", metric: { op: "sum" } } })).toEqual({
      ok: false,
      code: "invalid-card",
    });
    expect(
      withCard({ geo: { ...card.geo, type: "custom", fields: {}, aggregation: "sum", palette: "auto", intensity: 18 } })
    ).toEqual({ ok: false, code: "invalid-card" });

    const badFilter = JSON.parse(JSON.stringify(exported));
    badFilter.dashboards[0].filters = [
      { id: "f", kind: "numeric", column: "Revenue", enabled: true, operator: "gt", value: "1; DROP TABLE" },
    ];
    expect(importDashboardConfig(JSON.stringify(badFilter))).toEqual({
      ok: false,
      code: "invalid-filter",
    });

    const validFilter = JSON.parse(JSON.stringify(exported));
    validFilter.dashboards[0].filters = [
      { id: "f", kind: "categorical", column: "Country", enabled: true, values: ["India"], mode: "include" },
    ];
    expect(importDashboardConfig(JSON.stringify(validFilter)).ok).toBe(true);
  });

  it("treats script-like strings as inert data", () => {
    const exported = JSON.parse(JSON.stringify(exportDashboardConfig(sampleState().state)));
    exported.dashboards[0].cards[0].title = "<script>alert(1)</script>";
    exported.dashboards[0].cards[0].provenance.question = "javascript:alert(1)";
    const result = importDashboardConfig(JSON.stringify(exported));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.dashboards[0].cards[0].title).toBe("<script>alert(1)</script>");
      expect(result.dashboards[0].cards[0].provenance.question).toBe("javascript:alert(1)");
    }
  });
});
