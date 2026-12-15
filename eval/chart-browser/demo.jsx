import React from "react";
import { createRoot } from "react-dom/client";
import "/src/index.css";
import { ThemeProvider, useTheme } from "/src/contexts/ThemeContext";
import { LanguageProvider } from "/src/contexts/LanguageContext";
import { ChartViewer } from "/src/components/ChartViewer";
import { ResultTable } from "/src/components/ResultTable";
import { LanguageSelector } from "/src/components/LanguageSelector";
import { VoiceInputButton } from "/src/components/VoiceInputButton";
import { allCharts } from "/src/lib/chartRegistry";
import { fixture } from "/src/lib/chartFixtures.testdata";
const root = createRoot(document.getElementById("app"));
export function Toggle() {
  return (
    <button id="theme" onClick={useTheme().toggleTheme}>
      Theme
    </button>
  );
}
window.types = Object.keys(allCharts);
window.chart = async () =>
  (await import("echarts/core")).getInstanceByDom(document.querySelector("[data-geo-canvas]"));
window.draw = (type, n = 0, custom) => {
  const result =
    custom ??
    (n
      ? { columns: ["x", "y"], rows: Array.from({ length: n }, (_, x) => ({ x, y: Math.sin(x) })) }
      : fixture(type));
  root.render(
    <ThemeProvider>
      <LanguageProvider>
        <Toggle />
        <LanguageSelector kind="ui" />
        <div id="voice">
          <VoiceInputButton value="" onChange={() => {}} locale="en-US" />
        </div>
        <ChartViewer result={result} chartTypeOverride={type} />
        <ResultTable result={result} questionForFilename="qa" />
      </LanguageProvider>
    </ThemeProvider>
  );
};
window.engines = async () => {
  const csv = await import("/src/lib/csv");
  const sql = await import("/src/lib/duckdb");
  const py = await import("/src/lib/pyodide");
  const table = await csv.parseCsvFile(new File(["v\n1\n2\n3\n6\n"], "numbers.csv"));
  const a = sql
    .loadDatasetAsTable(table, "numbers")
    .then(() =>
      sql.runQuery(
        "SELECT SUM(v) AS s, AVG(v) AS a, SUM(-v) AS neg, CAST(-12.35 AS DECIMAL(10,2)) AS d FROM numbers"
      )
    );
  const b = py
    .loadDatasetIntoDataframe(table)
    .then(() => py.runPythonCode("result = pd.DataFrame({'s':[df['v'].sum()],'a':[df['v'].mean()]})"));
  return Promise.all([a.catch(String), b.catch(String)]);
};
