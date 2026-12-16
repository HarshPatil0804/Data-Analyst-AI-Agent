import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import i18n from "../../src/i18n";
import "../../src/index.css";
import { ThemeProvider } from "../../src/contexts/ThemeContext";
import { LanguageProvider } from "../../src/contexts/LanguageContext";
import { DashboardProvider, useDashboard } from "../../src/contexts/DashboardContext";
import { DashboardCardView } from "../../src/components/DashboardCardView";
import { buildParsedTable } from "../../src/lib/csv";
import { buildDashboardCard } from "../../src/lib/dashboardProvenance";
import { clearDashboardCache } from "../../src/lib/dashboardEngine";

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

const CATEGORIES = ["Electronics", "Furniture", "Clothing", "Food"];
const PRODUCTS = ["Laptop", "Phone", "Chair", "Desk", "Shirt", "Jacket", "Bread", "Tea"];
const COUNTRIES = ["USA", "India", "Canada", "Germany", "Brazil", "France"];
const REGIONS = ["North", "South", "East", "West"];

function syntheticRows(count) {
  const rows = [];
  const customers = Math.max(50, Math.floor(count / 8));
  for (let i = 0; i < count; i++) {
    const day = i % 365;
    const date = new Date(Date.UTC(2024, 0, 1 + day)).toISOString().slice(0, 10);
    const qty = (i % 5) + 1;
    const revenue = 20 + ((i * 37) % 980);
    const cost = Math.round(revenue * 0.62);
    const profit = revenue - cost;
    rows.push({
      "Order ID": "O" + i,
      Date: i % 97 === 0 ? "" : date,
      Country: i % 89 === 0 ? "" : COUNTRIES[i % COUNTRIES.length],
      Region: REGIONS[i % REGIONS.length],
      "Product Category": CATEGORIES[i % CATEGORIES.length],
      Product: PRODUCTS[i % PRODUCTS.length],
      Quantity: String(qty),
      Revenue: i % 131 === 0 ? "" : String(revenue),
      Cost: String(cost),
      Profit: String(profit),
      "Customer ID": "C" + (i % customers),
    });
  }
  return rows;
}

function specs() {
  const pin = (extra) => ({
    engine: "sql",
    question: "benchmark card",
    code: "SELECT 1",
    ...extra,
  });
  const group = (id, title, type, x, y) =>
    ({
      id,
      pin: pin({
        chart: { type, title, xAxis: x, yAxis: y },
        result: { columns: [x, y], rows: [] },
        activeType: type,
        xAxis: x,
        yAxis: y,
      }),
    });
  const kpi = (id, title, metric) =>
    ({
      id,
      pin: pin({
        chart: { type: "kpi", title },
        result: { columns: [], rows: [] },
        activeType: "kpi",
        metric,
      }),
    });
  const table = {
    id: "bench-table",
    pin: pin({
      chart: { type: "none", title: "Order detail" },
      result: { columns: ["Order ID", "Product", "Customer ID"], rows: [] },
      activeType: "none",
    }),
  };
  const geo = {
    id: "bench-geo",
    pin: pin({
      chart: { type: "choropleth", title: "Revenue by country", xAxis: "Country", yAxis: "Revenue" },
      result: { columns: ["Country", "Revenue"], rows: [] },
      activeType: "choropleth",
      xAxis: "Country",
      yAxis: "Revenue",
      geo: {
        type: "choropleth",
        fields: { region: "Country", measure: "Revenue" },
        aggregation: "sum",
        palette: "auto",
        intensity: 18,
      },
    }),
  };
  return [
    kpi("bench-revenue", "Total revenue", { op: "sum", column: "Revenue" }),
    kpi("bench-profit", "Total profit", { op: "sum", column: "Profit" }),
    kpi("bench-margin", "Profit margin", {
      op: "ratio",
      numerator: "Profit",
      denominator: "Revenue",
      format: "percent",
    }),
    kpi("bench-customers", "Distinct customers", { op: "distinct_count", column: "Customer ID" }),
    group("bench-category", "Revenue by category", "bar", "Product Category", "Revenue"),
    group("bench-month", "Monthly revenue", "line", "Date", "Revenue"),
    table,
    geo,
    group("bench-country", "Revenue by country bar", "bar", "Country", "Revenue"),
    group("bench-region", "Revenue by region", "bar", "Region", "Revenue"),
    group("bench-product", "Quantity by product", "bar", "Product", "Quantity"),
    group("bench-month-profit", "Monthly profit", "line", "Date", "Profit"),
  ];
}

export function BenchApp({ parsed, cardCount }) {
  const dash = useDashboard();
  const [seeded, setSeeded] = useState(false);
  useEffect(() => {
    const dataset = dash.registerDataset(parsed);
    const created = dash.createDashboard("Benchmark");
    const id = created.dashboard.id;
    for (const spec of specs().slice(0, cardCount)) {
      const card = buildDashboardCard({
        pin: {
          chart: spec.pin.chart,
          result: spec.pin.result,
          activeType: spec.pin.activeType,
          xAxis: spec.pin.xAxis,
          yAxis: spec.pin.yAxis,
          metric: spec.pin.metric,
          geo: spec.pin.geo,
          question: spec.pin.question,
          engine: spec.pin.engine,
          code: spec.pin.code,
        },
        dataset,
        cardId: spec.id,
      });
      dash.addCard(id, card);
    }
    setSeeded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = document.getElementById("root");
    if (!el) return;
    el.__benchBridge = {
      setCategoryFilter: (values) => {
        const active = dash.activeDashboard;
        if (!active) return;
        dash.setFilters(
          active.id,
          values && values.length
            ? [
                {
                  id: "bench-filter",
                  kind: "categorical",
                  column: "Product Category",
                  values,
                  mode: "include",
                  enabled: true,
                  includeMissing: false,
                },
              ]
            : []
        );
      },
    };
  }, [dash]);

  if (!seeded || !dash.activeDashboard || !dash.activeDataset) return null;
  const active = dash.activeDashboard;
  const dataset = dash.activeDataset;
  const noop = () => {};
  return (
    <div className="grid grid-cols-1 lg:grid-cols-6 gap-4 p-4" data-bench-grid>
      {active.cards.map((card, index) => (
        <DashboardCardView
          key={card.id}
          card={card}
          dashboard={active}
          dataset={dataset}
          filters={active.filters}
          index={index}
          total={active.cards.length}
          presentationMode={false}
          onMove={noop}
          onRemove={noop}
          onUpdate={(cardId, patch) => dash.updateCard(active.id, cardId, patch)}
          onResize={noop}
          onCrossFilter={noop}
          onNotice={noop}
        />
      ))}
    </div>
  );
}

let root = null;
window.benchRun = async ({ rows, cardCount }) => {
  if (root) {
    root.unmount();
    root = null;
  }
  clearDashboardCache();
  document.getElementById("root").innerHTML = "";
  const datasetStart = performance.now();
  const parsed = buildParsedTable("bench.csv", COLUMNS, syntheticRows(rows));
  const datasetMs = performance.now() - datasetStart;
  const container = document.getElementById("root");
  let peak = performance.memory ? performance.memory.usedJSHeapSize : 0;
  const before = performance.memory ? performance.memory.usedJSHeapSize : 0;
  const timer = setInterval(() => {
    if (performance.memory) peak = Math.max(peak, performance.memory.usedJSHeapSize);
  }, 20);
  const start = performance.now();
  root = createRoot(container);
  root.render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <LanguageProvider>
          <DashboardProvider>
            <BenchApp parsed={parsed} cardCount={cardCount} />
          </DashboardProvider>
        </LanguageProvider>
      </ThemeProvider>
    </I18nextProvider>
  );
  const initialMs = await new Promise((resolve, reject) => {
    const started = performance.now();
    const check = () => {
      const cards = [...document.querySelectorAll("[data-dashboard-card]")];
      const statuses = cards.map((card) => card.querySelector("[data-card-status]")?.getAttribute("data-card-status"));
      if (
        cards.length === cardCount &&
        statuses.every((s) => s === "ready" || s === "snapshot") &&
        document.querySelectorAll('[aria-busy="true"]').length === 0
      ) {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - start)));
        return;
      }
      if (performance.now() - started > 120000) {
        reject(new Error("timeout: cards=" + cards.length + " statuses=" + statuses.join(",")));
        return;
      }
      setTimeout(check, 16);
    };
    check();
  });
  clearInterval(timer);
  if (performance.memory) peak = Math.max(peak, performance.memory.usedJSHeapSize);
  const afterRender = performance.memory ? performance.memory.usedJSHeapSize : 0;
  const resourceEntries = performance
    .getEntriesByType("resource")
    .filter((entry) => /geo|GeoView|geoData|geoWorld|land/i.test(entry.name))
    .map((entry) => ({ name: entry.name.split("/").slice(-1)[0].split("?")[0], duration: Math.round(entry.duration), transferSize: entry.transferSize }));
  return { datasetMs, initialMs, before, afterRender, peak, resourceEntries };
};

window.benchFilter = async (values) => {
  const readKpi = () =>
    [...document.querySelectorAll("[data-dashboard-card]")]
      .find((el) => el.querySelector("h3")?.textContent === "Total revenue")
      ?.querySelector("[data-kpi-card] p")?.textContent ?? "";
  const beforeText = readKpi();
  const rootEl = document.getElementById("root");
  const bridge = rootEl.__benchBridge;
  if (!bridge) throw new Error("bench bridge missing");
  const start = performance.now();
  bridge.setCategoryFilter(values);
  await new Promise((resolve, reject) => {
    const started = performance.now();
    let sawPending = false;
    const check = () => {
      const cards = [...document.querySelectorAll("[data-dashboard-card]")];
      const statuses = cards.map((card) => card.querySelector("[data-card-status]")?.getAttribute("data-card-status"));
      if (statuses.some((s) => s === "computing")) sawPending = true;
      const text = readKpi();
      if (
        cards.length &&
        statuses.every((s) => s === "ready" || s === "snapshot") &&
        document.querySelectorAll('[aria-busy="true"]').length === 0 &&
        (sawPending || text !== beforeText)
      ) {
        requestAnimationFrame(() => resolve());
        return;
      }
      if (performance.now() - started > 60000) {
        reject(new Error("filter timeout " + statuses.join(",") + " text=" + text + " before=" + beforeText));
        return;
      }
      setTimeout(check, 8);
    };
    check();
  });
  return performance.now() - start;
};
