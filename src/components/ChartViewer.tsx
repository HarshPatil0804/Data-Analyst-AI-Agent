import { useEffect, useMemo, useRef, useState } from "react";
import type { ECharts } from "echarts/core";
import { useTranslation } from "react-i18next";
import { registry, buildChart } from "../lib/chartRegistry";
import { chooseChartType } from "../lib/chartSelection";
import type { ChartConfig } from "../lib/llm";
import type { QueryResult } from "../lib/duckdb";

import { useTheme } from "../contexts/ThemeContext";
import { BigNumberDisplay } from "./BigNumberDisplay";
import { validateChartConfig } from "../lib/chartConfig";
import { downloadChartDataUrl } from "../lib/downloadChartPng";

export type DisplayChartType = import("../lib/chartTweaks").ChartTypeOverride;

interface ChartViewerProps {
  chart?: ChartConfig | null;
  result: QueryResult;
  explanation?: string | null;
  /** Natural-language override parsed from a follow-up tweak ("make it a pie chart"). */
  chartTypeOverride?: DisplayChartType | null;
  onPinToDashboard?: (pinData: { chart: ChartConfig; result: QueryResult }) => void;
}

const PALETTE_LIGHT = ["#5b5fc7", "#6fae8c", "#e0a458", "#a374b5", "#d97d75", "#5aa9c9"];
const PALETTE_DARK = ["#9296f0", "#8ec6a8", "#e8bc7e", "#c199d1", "#e6a099", "#7cc3dd"];

export function ChartViewer({
  chart,
  result,
  explanation,
  chartTypeOverride,
  onPinToDashboard,
}: ChartViewerProps) {
  const { t, i18n } = useTranslation();
  const { theme } = useTheme();
  const isDark = theme === "dark";
  const colors = isDark ? PALETTE_DARK : PALETTE_LIGHT;
  const textColor = isDark ? "#ede9f7" : "#2e2b45";
  const mutedTextColor = isDark ? "#a29cc2" : "#6b6785";
  const splitLineColor = isDark ? "#3d3958" : "#e5e1f2";

  const [isPinned, setIsPinned] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ECharts | null>(null);

  // Treat model-generated chart config as untrusted and validate it against
  // the real result columns.
  const safeChart = useMemo(
    () => validateChartConfig(chart, result.columns),
    [chart, result.columns]
  );

  const initialType = useMemo<DisplayChartType>(() => {
    if (chartTypeOverride) return chartTypeOverride;
    if (result.rows.length === 1 && result.columns.length === 1) {
      return "kpi";
    }
    if (safeChart?.type && safeChart.type !== "none") {
      return safeChart.type as DisplayChartType;
    }
    if (result.columns.length >= 2) {
      return safeChart?.type === "none" ? "table" : chooseChartType(result)?.type ?? "bar";
    }
    return "table";
  }, [chartTypeOverride, safeChart, result]);

  // A manual selection only applies to the current initial type; when the
  // model config or a natural-language override changes, the derived type
  // resets automatically without a state-syncing effect.
  const [manualType, setManualType] = useState<{
    base: DisplayChartType;
    type: DisplayChartType;
  } | null>(null);
  const activeType =
    manualType && manualType.base === initialType ? manualType.type : initialType;
  const setActiveType = (type: DisplayChartType) => setManualType({ base: initialType, type });

  const { xAxisKey, yAxisKey } = useMemo(() => {
    const cols = result.columns;
    if (cols.length === 0) return { xAxisKey: "", yAxisKey: "" };
    if (cols.length === 1) return { xAxisKey: cols[0], yAxisKey: cols[0] };

    let x = safeChart?.xAxis && cols.includes(safeChart.xAxis) ? safeChart.xAxis : "";
    let y = safeChart?.yAxis && cols.includes(safeChart.yAxis) ? safeChart.yAxis : "";

    if (!x) {
      const firstSample = result.rows[0] || {};
      const nonNumeric = cols.find((c) => typeof firstSample[c] !== "number");
      x = nonNumeric || cols[0];
    }

    if (!y) {
      const numeric = cols.find((c) => c !== x && typeof (result.rows[0]?.[c]) === "number");
      y = numeric || cols.find((c) => c !== x) || cols[1] || cols[0];
    }

    return { xAxisKey: x, yAxisKey: y };
  }, [safeChart, result]);

  const echartsOption = useMemo(() => {
    if (activeType === "table" || activeType === "kpi") return null;
    const spec = buildChart(activeType, result, xAxisKey, yAxisKey);
    if (!spec) return null;
    const numbers = new Intl.NumberFormat(i18n.language, { maximumSignificantDigits: 12 });
    return {
      ...spec,
      color: colors,
      textStyle: { color: textColor },
      title: { text: safeChart?.title || t("chart." + activeType), textStyle: { color: textColor, fontSize: 14 } },
      legend: { bottom: 0, textStyle: { color: mutedTextColor } },
      grid: { left: "4%", right: "5%", bottom: 55, containLabel: true },
      tooltip: {
        renderMode: "richText",
        backgroundColor: isDark ? "#2a2740" : "#ffffff",
        borderColor: splitLineColor,
        textStyle: { color: textColor },
        valueFormatter: (v: unknown) => typeof v === "number" ? numbers.format(v) : String(v),
      },
    };
  }, [activeType, safeChart, result, xAxisKey, yAxisKey, isDark, colors, textColor, mutedTextColor, splitLineColor, t, i18n.language]);

  const [status, setStatus] = useState<{ option: typeof echartsOption; failed: boolean }>();
  const ready = status?.option === echartsOption && !status?.failed;
  const failed = status?.option === echartsOption && status?.failed;
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !echartsOption || activeType === "table" || activeType === "kpi") return;
    let cancelled = false;
    let instance: ECharts | undefined;
    let observer: ResizeObserver | undefined;
    function dispose() {
      observer?.disconnect();
      if (chartRef.current === instance) chartRef.current = null;
      instance?.dispose();
      instance = undefined;
    }
    registry[activeType].load().then(({ init }) => {
      if (cancelled) return;
      instance = init(el, isDark ? "dark" : undefined, { renderer: "canvas" });
      instance.setOption(echartsOption, true);
      observer = new ResizeObserver(() => instance?.resize());
      observer.observe(el);
      chartRef.current = instance;
      setStatus({ option: echartsOption, failed: false });
    }).catch(() => {
      dispose();
      if (!cancelled) setStatus({ option: echartsOption, failed: true });
    });
    return () => {
      cancelled = true;
      dispose();
    };
  }, [echartsOption, activeType, isDark]);

  function handleExportPng() {
    const instance = chartRef.current;
    if (!instance) return;
    const dataUrl = instance.getDataURL({
      type: "png",
      pixelRatio: 2,
      backgroundColor: isDark ? "#1e1b2e" : "#ffffff",
    });
    downloadChartDataUrl(dataUrl, `${yAxisKey}_by_${xAxisKey}`);
  }

  function handlePin() {
    setIsPinned(true);
    if (onPinToDashboard) {
      const fallbackType = activeType === "table" ? "none" : activeType;
      onPinToDashboard({
        chart: { type: fallbackType, title: safeChart?.title || t("chart." + activeType), xAxis: xAxisKey, yAxis: yAxisKey },
        result,
      });
    }
    setTimeout(() => setIsPinned(false), 2500);
  }

  const chartTypes = [...Object.keys(registry), "kpi", "table"] as DisplayChartType[];

  return (
    <div className="clay p-5 mb-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--color-surface-muted)]">
        <div>
          <h3 className="text-sm font-semibold text-[var(--color-text)]">
            {safeChart?.title || t("chart." + activeType)}
          </h3>
          {explanation && (
            <p className="text-xs text-[var(--color-text-muted)] mt-0.5">{explanation}</p>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex flex-wrap items-center p-1 rounded-xl bg-[var(--color-surface-muted)]">
            {chartTypes.map((ct) => (
              <button
                key={ct}
                onClick={() => setActiveType(ct)}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-all ${
                  activeType === ct
                    ? "bg-[var(--color-accent)] text-white shadow-sm"
                    : "text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                }`}
              >
                {t("chart." + ct)}
              </button>
            ))}
          </div>

          {echartsOption && activeType !== "table" && activeType !== "kpi" && (
            <button
              disabled={!ready}
              onClick={handleExportPng}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl clay clay-pressable text-[var(--color-text-muted)] hover:text-[var(--color-accent)]"
              title={t("answer.downloadPng")}
            >
              <span>⬇</span>
              <span>PNG</span>
            </button>
          )}

          {onPinToDashboard && (<button
            onClick={handlePin}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl clay clay-pressable transition-all ${
              isPinned
                ? "bg-green-100 text-green-700 dark:bg-green-950 dark:text-green-300"
                : "text-[var(--color-text-muted)] hover:text-[var(--color-accent)]"
            }`}
            title={t("answer.pin")}
          >
            <span>📌</span>
            <span>{t(isPinned ? "answer.pinned" : "answer.pin")}</span>
          </button>)}
        </div>
      </div>

      {activeType === "kpi" ? (
        // Distinct keys stop React from reusing the ECharts container DOM
        // node for these branches. Reuse let ECharts' dispose() clear the
        // KPI card's children, leaving an empty card.
        <div key="kpi" className="py-4">
          <BigNumberDisplay result={result} />
        </div>
      ) : activeType === "table" ? (
        <p key="table" className="text-xs text-[var(--color-text-muted)] py-2">
          {t("answer.tableNote", "Showing the data table below.")}
        </p>
      ) : !echartsOption ? (
        <p key="fallback" role="alert">{t("answer.chartUnavailable")}</p>
      ) : (
        <div key={activeType}>
          {failed && <p role="alert">{t("answer.tableNote")}</p>}
          <div hidden={failed} ref={containerRef} aria-busy={!ready && !failed} className="w-full h-[320px]" />
        </div>
      )}
    </div>
  );
}
