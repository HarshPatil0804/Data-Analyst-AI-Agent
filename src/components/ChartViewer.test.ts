import { describe, it, expect, afterEach, beforeAll } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ThemeProvider } from "../contexts/ThemeContext";
import { LanguageProvider } from "../contexts/LanguageContext";
import { ChartViewer } from "./ChartViewer";

// Regression test for the KPI/table branch DOM reuse bug: switching away from
// the ECharts canvas must not leave an empty card after ECharts disposes.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
});

afterEach(async () => {
  if (root) {
    await act(async () => root!.unmount());
    root = null;
  }
  container?.remove();
  container = null;
});

async function render(element: React.ReactElement) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(element);
  });
  return container;
}

const result = {
  columns: ["region", "total"],
  rows: [
    { region: "Est", total: 500.5 },
    { region: "Nord", total: 300 },
  ],
};

describe("ChartViewer KPI and table branches", () => {
  it("renders the KPI value instead of an empty chart container", async () => {
    const el = await render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(
          LanguageProvider,
          null,
          React.createElement(ChartViewer, { result, chartTypeOverride: "kpi" })
        )
      )
    );
    expect(el.textContent).toContain("Est");
    expect(el.textContent).toContain("region");
    expect(el.querySelector(".clay-accent")).not.toBeNull();
  });

  it("renders the table fallback message", async () => {
    const el = await render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(
          LanguageProvider,
          null,
          React.createElement(ChartViewer, { result, chartTypeOverride: "table" })
        )
      )
    );
    expect(el.textContent).toContain("Showing the data table below");
  });
});
