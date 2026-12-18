import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ThemeProvider } from "../contexts/ThemeContext";
import { LanguageProvider } from "../contexts/LanguageContext";
import { registry } from "../lib/chartRegistry";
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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

function view(type: "bar" | "table" | "kpi" | "line") {
  return React.createElement(
    ThemeProvider,
    null,
    React.createElement(
      LanguageProvider,
      null,
      React.createElement(ChartViewer, { result, chartTypeOverride: type })
    )
  );
}

it("ignores a module resolving after switching to the table", async () => {
  const init = vi.fn();
  let finish!: () => void;
  vi.spyOn(registry.bar, "load").mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ init });
      })
  );
  const el = await render(view("bar"));
  await act(async () => root!.render(view("table")));
  await act(async () => finish());
  expect(init).not.toHaveBeenCalled();
  expect(el.textContent).toContain("Showing the data table below");
});

it("disconnects and disposes once when leaving the canvas for KPI", async () => {
  const disconnect = vi.fn(),
    dispose = vi.fn(),
    setOption = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      disconnect = disconnect;
    }
  );
  vi.spyOn(registry.bar, "load").mockResolvedValue({
    init: vi.fn(() => ({ dispose, setOption })) as unknown as typeof import("echarts/core").init,
  });
  const el = await render(view("bar"));
  expect(setOption).toHaveBeenCalledWith(
    expect.objectContaining({ tooltip: expect.objectContaining({ renderMode: "richText" }) }),
    true
  );
  await act(async () => root!.render(view("kpi")));
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(el.querySelector(".clay-accent")).not.toBeNull();
});

it("renders a provider bar chart with reversed or mismatched axis hints", async () => {
  const setOption = vi.fn(), dispose = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    }
  );
  vi.spyOn(registry.bar, "load").mockResolvedValue({
    init: vi.fn(() => ({ dispose, setOption })) as unknown as typeof import("echarts/core").init,
  });
  const providerResult = {
    columns: ["Region", "total_revenue"],
    rows: [
      { Region: "Pune", total_revenue: 300 },
      { Region: "Bangalore", total_revenue: 700 },
    ],
  };
  const element = React.createElement(
    ThemeProvider,
    null,
    React.createElement(
      LanguageProvider,
      null,
      React.createElement(ChartViewer, {
        result: providerResult,
        chart: { type: "bar", title: "Revenue", xAxis: "total_revenue", yAxis: "Region" },
      })
    )
  );
  const el = await render(element);
  expect(setOption).toHaveBeenCalled();
  const option = setOption.mock.calls[0][0] as {
    xAxis?: { data?: string[] };
    series?: { data?: number[] }[];
  };
  expect(option.xAxis?.data).toEqual(["Pune", "Bangalore"]);
  expect(option.series?.[0]?.data).toEqual([300, 700]);
  expect(el.textContent).not.toContain("This chart needs different data");
});

it("allows retry after a failed load and cancels on unmount", async () => {
  const init = vi.fn();
  let finish!: () => void;
  const load = vi.spyOn(registry.bar, "load").mockRejectedValue(new Error("offline"));
  const el = await render(view("bar"));
  expect(el.textContent).toContain("Chart failed");
  load.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ init });
      })
  );
  await act(async () => root!.render(view("table")));
  await act(async () => root!.render(view("bar")));
  await act(async () => root!.unmount());
  root = null;
  await act(async () => finish());
  expect(init).not.toHaveBeenCalled();
});
