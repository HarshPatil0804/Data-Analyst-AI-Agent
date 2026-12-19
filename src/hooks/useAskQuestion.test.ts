import { describe, it, expect, vi, afterEach } from "vitest";
import React, { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";

const generateQueryMock = vi.fn();
const runQueryMock = vi.fn();
const saveHistoryMock = vi.fn();

vi.mock("../lib/llm", () => ({
  generateQuery: (...args: unknown[]) => generateQueryMock(...args),
  generateInsight: vi.fn(async () => ({ narrative: "mock", provider: "groq" })),
  generateAnswerSummary: vi.fn(async () => null),
}));
vi.mock("../lib/duckdb", () => ({
  runQuery: (...args: unknown[]) => runQueryMock(...args),
}));
vi.mock("../lib/history", () => ({
  saveHistoryEntry: (...args: unknown[]) => saveHistoryMock(...args),
}));
vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));
vi.mock("../lib/pyodide", () => ({
  loadDatasetIntoDataframe: vi.fn(async () => {}),
  runPythonCode: vi.fn(async () => ({ columns: [], rows: [] })),
  isDataFrameLoaded: vi.fn(() => true),
  resetPythonState: vi.fn(),
}));

import { useAskQuestion } from "./useAskQuestion";
import type { ParsedCsv } from "../lib/csv";
import type { LanguageSetting } from "../lib/language";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type HookApi = ReturnType<typeof useAskQuestion>;
const hookState: { api: HookApi | null } = { api: null };
let root: Root | null = null;
let container: HTMLDivElement | null = null;

function Harness({
  data,
  file,
  language = "auto",
  onApi,
}: {
  data: ParsedCsv;
  file: File;
  language?: LanguageSetting;
  onApi: (api: HookApi) => void;
}) {
  const ask = useAskQuestion(data, file, { responseLanguage: language });
  useEffect(() => {
    onApi(ask);
  });
  return React.createElement("div", { "data-turns": ask.turns.length });
}

function expose(api: HookApi) {
  hookState.api = api;
}

function fixture(fileName: string, revenue: number): ParsedCsv {
  return {
    fileName,
    columns: [{ name: "Revenue", type: "number" }],
    rows: [{ Revenue: String(revenue) }],
    totalRows: 1,
    warnings: [],
  };
}

async function render(data: ParsedCsv, file: File, language: LanguageSetting = "auto") {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(React.createElement(Harness, { data, file, language, onApi: expose }));
  });
}

const SQL = 'SELECT SUM("Revenue") AS "Revenue" FROM data';
const generated = {
  engine: "sql",
  code: SQL,
  explanation: "",
  chart: null,
  provider: "groq",
};

afterEach(async () => {
  if (root) {
    await act(async () => root!.unmount());
    root = null;
  }
  container?.remove();
  container = null;
  hookState.api = null;
  vi.restoreAllMocks();
  generateQueryMock.mockReset();
  runQueryMock.mockReset();
  saveHistoryMock.mockReset();
});

describe("useAskQuestion dataset and language isolation", () => {
  it("cancels an in-flight answer after reset and does not pollute the answer cache", async () => {
    let fakeNow = 1_000;
    vi.spyOn(Date, "now").mockImplementation(() => fakeNow);
    let resolveQuery!: (value: typeof generated) => void;
    generateQueryMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveQuery = resolve;
        })
    );
    const fileA = new File(["Revenue\n100"], "a.csv", { type: "text/csv" });
    const fileB = new File(["Revenue\n200"], "b.csv", { type: "text/csv" });
    await render(fixture("a.csv", 100), fileA);

    let pendingAsk!: Promise<void>;
    await act(async () => {
      pendingAsk = hookState.api!.ask("total revenue");
      await Promise.resolve();
    });
    expect(generateQueryMock).toHaveBeenCalledTimes(1);

    // Simulate replacing the dataset (ToolPage calls reset before loading the new file).
    await act(async () => {
      hookState.api!.reset();
      root!.render(
        React.createElement(Harness, {
          data: fixture("b.csv", 200),
          file: fileB,
          language: "auto",
          onApi: expose,
        })
      );
      await Promise.resolve();
    });
    await act(async () => {
      resolveQuery(generated);
      await pendingAsk;
      await Promise.resolve();
    });
    expect(runQueryMock).not.toHaveBeenCalled();
    expect(hookState.api!.turns).toHaveLength(0);

    fakeNow += 10_000;
    generateQueryMock.mockResolvedValueOnce(generated);
    runQueryMock.mockResolvedValueOnce({ columns: ["Revenue"], rows: [{ Revenue: 200 }] });
    await act(async () => {
      await hookState.api!.ask("total revenue");
    });
    expect(generateQueryMock).toHaveBeenCalledTimes(2);
    expect(runQueryMock).toHaveBeenCalledTimes(1);
    expect(hookState.api!.turns[0]?.stage).toBe("done");
    expect(hookState.api!.turns[0]?.result?.rows[0].Revenue).toBe(200);
  });

  it("clears cached answers when the response language changes", async () => {
    let fakeNow = 1_000;
    vi.spyOn(Date, "now").mockImplementation(() => fakeNow);
    generateQueryMock.mockResolvedValue(generated);
    runQueryMock.mockResolvedValue({ columns: ["Revenue"], rows: [{ Revenue: 100 }] });
    const file = new File(["Revenue\n100"], "a.csv", { type: "text/csv" });
    await render(fixture("a.csv", 100), file, "en");

    await act(async () => {
      await hookState.api!.ask("total revenue");
    });
    expect(generateQueryMock).toHaveBeenCalledTimes(1);
    expect(hookState.api!.turns[0]?.stage).toBe("done");

    fakeNow += 10_000;
    await act(async () => {
      root!.render(
        React.createElement(Harness, {
          data: fixture("a.csv", 100),
          file,
          language: "hi",
          onApi: expose,
        })
      );
    });
    await act(async () => {
      await hookState.api!.ask("total revenue");
    });
    expect(generateQueryMock).toHaveBeenCalledTimes(2);
  });
});
