import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { isGeo } from "../lib/geoFields";
import type { ECharts } from "echarts/core";
import { useTranslation } from "react-i18next";
import { selectableCharts as registry, optionsFor, recommend } from "../lib/chartRegistry";
import { advanced } from "../lib/advancedCharts";
import { numberOf } from "../lib/chartStats";
import type { ChartConfig } from "../lib/llm";
import type { QueryResult } from "../lib/duckdb";

import { useTheme } from "../contexts/ThemeContext";
import { BigNumberDisplay } from "./BigNumberDisplay";
import { resolveChartConfig } from "../lib/chartConfig";
import { downloadChartDataUrl } from "../lib/downloadChartPng";
import type { DashboardGeoConfig } from "../lib/dashboardTypes";

export type DisplayChartType = import("../lib/chartTweaks").ChartTypeOverride;

export interface ChartPinRequest {
  chart: ChartConfig;
  result: QueryResult;
  activeType: DisplayChartType;
  xAxis: string;
  yAxis: string;
  geo?: DashboardGeoConfig;
}

export interface ChartSelection {
  column: string;
  name: string;
}

interface ChartViewerProps {
  chart?: ChartConfig | null;
  result: QueryResult;
  explanation?: string | null;
  /** Natural-language override parsed from a follow-up tweak ("make it a pie chart"). */
  chartTypeOverride?: DisplayChartType | null;
  onPinToDashboard?: (pinData: ChartPinRequest) => void;
  allowedTypes?: DisplayChartType[];
  onTypeChange?: (type: DisplayChartType) => void;
  onSelect?: (selection: ChartSelection | null) => void;
  geoConfig?: DashboardGeoConfig;
  onGeoConfigChange?: (config: DashboardGeoConfig) => void;
  hideTypeSelector?: boolean;
  hideExport?: boolean;
  /** Forces light palette for print-friendly output while printing. */
  forceLight?: boolean;
}

type GeoModule = typeof import("./GeoView");
function GeographicChart(props: ComponentProps<GeoModule["default"]>) {
  const { t } = useTranslation();
  const [module, setModule] = useState<GeoModule | null>();
  const [identity, setIdentity] = useState({ result: props.result, id: 0 });
  if (identity.result !== props.result) setIdentity({ result: props.result, id: identity.id + 1 });
  useEffect(() => {
    let alive = true;
    registry[props.type]
      .load()
      .then((value) => {
        if (alive) setModule(value);
      })
      .catch(() => {
        if (alive) setModule(null);
      });
    return () => {
      alive = false;
    };
  }, [props.type]);
  if (module === null)
    return (
      <button role="alert" onClick={props.fallback}>
        {t("viz.failed")}
      </button>
    );
  if (!module) return <p role="status">{t("viz.loading")}</p>;
  const View = module.default;
  return <View key={identity.id} {...props} />;
}
const PALETTE_LIGHT = ["#5b5fc7", "#6fae8c", "#e0a458", "#a374b5", "#d97d75", "#5aa9c9"];
const PALETTE_DARK = ["#9296f0", "#8ec6a8", "#e8bc7e", "#c199d1", "#e6a099", "#7cc3dd"];

export function ChartViewer({
  chart,
  result,
  explanation,
  chartTypeOverride,
  onPinToDashboard,
  allowedTypes,
  onTypeChange,
  onSelect,
  geoConfig,
  onGeoConfigChange,
  hideTypeSelector = false,
  hideExport = false,
  forceLight = false,
}: ChartViewerProps) {
  const { t, i18n } = useTranslation();
  const { theme } = useTheme();
  const isDark = theme === "dark" && !forceLight;
  const colors = isDark ? PALETTE_DARK : PALETTE_LIGHT;
  const textColor = isDark ? "#ede9f7" : "#2e2b45";
  const mutedTextColor = isDark ? "#a29cc2" : "#6b6785";
  const splitLineColor = isDark ? "#3d3958" : "#e5e1f2";

  const [isPinned, setIsPinned] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ECharts | null>(null);

  // Model-authored chart config is untrusted. Structural validation stays strict;
  // axis hints are resolved against real result columns and real data roles so a
  // swapped/case-mismatched provider binding cannot suppress a valid bar chart.
  const safeChart = useMemo(
    () => resolveChartConfig(chart, result.columns, result.rows),
    [chart, result.columns, result.rows]
  );

  const alternative = useMemo(() => recommend(result), [result]);
  const initialType = useMemo<DisplayChartType>(() => {
    if (chartTypeOverride) return chartTypeOverride;
    if (result.rows.length === 1 && result.columns.length === 1) {
      return !safeChart || safeChart.type === "none" ? "kpi" : safeChart.type;
    }
    if (safeChart?.type && safeChart.type !== "none") {
      return safeChart.type;
    }
    return safeChart?.type === "none" ? "table" : alternative;
  }, [chartTypeOverride, safeChart, result, alternative]);

  // A manual selection only applies to the current initial type; when the
  // model config or a natural-language override changes, the derived type
  // resets automatically without a state-syncing effect.
  const [manualType, setManualType] = useState<{
    base: DisplayChartType;
    result: QueryResult;
    type: DisplayChartType;
  } | null>(null);
  const [geoFallback, setGeoFallback] = useState<{
    base: DisplayChartType;
    result: QueryResult;
  } | null>(null);
  const [showGeoPanel, setShowGeoPanel] = useState(false);
  const requestedType =
    manualType && manualType.base === initialType && manualType.result === result
      ? manualType.type
      : initialType;
  const fallbackApplies = Boolean(
    geoFallback && geoFallback.base === initialType && geoFallback.result === result
  );
  const geoFallbackActive = fallbackApplies && requestedType === "choropleth" && !showGeoPanel;
  const activeType: DisplayChartType = geoFallbackActive ? "bar" : requestedType;
  const setActiveType = (type: DisplayChartType) => {
    setShowGeoPanel(type === "choropleth");
    setManualType({ base: initialType, type, result });
    onTypeChange?.(type);
  };

  const { xAxisKey, yAxisKey } = useMemo(() => {
    const cols = result.columns;
    if (cols.length === 0) return { xAxisKey: "", yAxisKey: "" };
    if (cols.length === 1) return { xAxisKey: cols[0], yAxisKey: cols[0] };

    const rows = result.rows;
    const numericCols = cols.filter((c) => rows.some((row) => Number.isFinite(numberOf(row[c]))));
    const labelCols = cols.filter((c) => !numericCols.includes(c));
    const measureOrderTypes = [
      "scatter",
      "bubble",
      "heatmap",
      "parallel",
      "candlestick",
      "gauge",
      "geoBubble",
      "geoHeatmap",
      "geoFlow",
    ];
    const keepsMeasureOrder = measureOrderTypes.includes(activeType);

    let x = safeChart?.xAxis && cols.includes(safeChart.xAxis) ? safeChart.xAxis : "";
    let y = safeChart?.yAxis && cols.includes(safeChart.yAxis) ? safeChart.yAxis : "";

    if (!keepsMeasureOrder && labelCols.length > 0 && numericCols.length > 0) {
      // Standard categorical charts always bind a label column to x and a numeric
      // measure to y, even if a provider reversed or misnamed the axis hints.
      if (!x || !labelCols.includes(x)) x = labelCols[0];
      if (!y || !numericCols.includes(y) || y === x) y = numericCols.find((c) => c !== x) ?? numericCols[0];
      return { xAxisKey: x, yAxisKey: y };
    }

    if (!x) {
      x = labelCols[0] || cols[0];
    }

    if (!y) {
      y = numericCols.find((c) => c !== x) || cols.find((c) => c !== x) || cols[1] || cols[0];
    }

    return { xAxisKey: x, yAxisKey: y };
  }, [safeChart, result, activeType]);

  const handleChoroplethFallback = useCallback(() => {
    // Only switch when a real bar chart can be built from the same result.
    if (!optionsFor("bar", result, xAxisKey, yAxisKey)) return;
    setGeoFallback((previous) =>
      previous && previous.base === initialType && previous.result === result
        ? previous
        : { base: initialType, result }
    );
  }, [initialType, result, xAxisKey, yAxisKey]);

  const handleChoroplethAvailable = useCallback(() => {
    setGeoFallback(null);
    setShowGeoPanel(false);
  }, []);

  const [measure, setMeasure] = useState<{ result: QueryResult; key: string }>();
  const distribution = activeType === "histogram" || activeType === "boxplot";
  const measureKey = distribution && measure?.result === result ? measure.key : yAxisKey;
  const label =
    (safeChart?.type === activeType || geoFallbackActive) && safeChart?.title
      ? safeChart.title
      : t("chart." + activeType);
  const validCount = distribution
    ? result.rows.filter((r) => Number.isFinite(numberOf(r[measureKey]))).length
    : 0;
  const echartsOption = useMemo(() => {
    if (isGeo(activeType) || activeType === "table" || activeType === "kpi") return null;
    const spec = optionsFor(activeType, result, xAxisKey, measureKey, i18n.language);
    if (!spec) return null;
    const numbers = new Intl.NumberFormat(i18n.language, { maximumSignificantDigits: 12 });
    function tooltip({
      value,
      seriesIndex,
      name,
      dataIndex,
    }: {
      value: number[] | number;
      seriesIndex: number;
      name: string;
      dataIndex: number;
    }) {
      if (activeType === "histogram")
        return name + "\n" + t("viz.frequency") + "  " + numbers.format(Number(value));
      if (!Array.isArray(value)) return numbers.format(value);
      if (activeType === "waterfall")
        return [
          name,
          numbers.format(value[0]) + " → " + numbers.format(value[1]),
          "Δ " + numbers.format(numberOf(result.rows[dataIndex]?.[yAxisKey])),
        ].join("\n");
      if (seriesIndex !== 0) return numbers.format(value[1]);
      return ["↓", t("viz.quartile") + " 1", t("viz.median"), t("viz.quartile") + " 3", "↑"]
        .map((k, i) => k + "  " + numbers.format(value[i]))
        .join("\n");
    }
    return {
      animation: false,
      useUTC: true,
      color: colors,
      textStyle: { color: textColor },
      title: {
        text: label,
        subtext: distribution
          ? measureKey +
            " · " +
            t("viz.valid") +
            " " +
            numbers.format(validCount) +
            " / " +
            numbers.format(result.rows.length)
          : undefined,
        textStyle: { color: textColor, fontSize: 14 },
      },
      legend: {
        show: ["groupedBar", "stackedBar", "combination", "pie", "donut", "themeRiver", "pareto"].includes(
          activeType
        ),
        type: "scroll",
        bottom: 0,
        textStyle: { color: mutedTextColor },
      },
      grid: { top: distribution ? 72 : 54, left: "4%", right: "5%", bottom: 55, containLabel: true },
      ...spec,
      tooltip: {
        ...(distribution || activeType === "waterfall" ? { formatter: tooltip } : {}),
        renderMode: "richText",
        backgroundColor: isDark ? "#2a2740" : "#ffffff",
        borderColor: splitLineColor,
        textStyle: { color: textColor },
        valueFormatter: (v: unknown) => (typeof v === "number" ? numbers.format(v) : String(v)),
      },
    };
  }, [
    activeType,
    distribution,
    validCount,
    measureKey,
    label,
    result,
    xAxisKey,
    yAxisKey,
    isDark,
    colors,
    textColor,
    mutedTextColor,
    splitLineColor,
    t,
    i18n.language,
  ]);

  const [status, setStatus] = useState<{ option: typeof echartsOption; failed: boolean }>();
  const ready = status?.option === echartsOption && !status?.failed;
  const failed = status?.option === echartsOption && status?.failed;
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el || !echartsOption || isGeo(activeType) || activeType === "table" || activeType === "kpi") return;
    let cancelled = false;
    let instance: ECharts | undefined;
    let observer: ResizeObserver | undefined;
    function dispose() {
      observer?.disconnect();
      if (chartRef.current === instance) chartRef.current = null;
      instance?.dispose();
      instance = undefined;
    }
    registry[activeType]
      .load()
      .then(({ init }) => {
        if (cancelled || !el.isConnected) return;
        instance = init(el, isDark ? "dark" : undefined, { renderer: "canvas" });
        instance.setOption(echartsOption, true);
        if (onSelect) {
          instance.on("click", (event) => {
            const name = (event as { name?: unknown }).name;
            if (name !== undefined && name !== null && String(name) !== "") {
              onSelect({ column: xAxisKey, name: String(name) });
            }
          });
        }
        observer = new ResizeObserver(() => {
          if (cancelled || !instance || !el.isConnected || !el.clientWidth || !el.clientHeight) return;
          if (el.clientWidth === instance.getWidth() && el.clientHeight === instance.getHeight()) return;
          try {
            instance.resize();
          } catch {
            dispose();
            setStatus({ option: echartsOption, failed: true });
          }
        });
        observer.observe(el);
        chartRef.current = instance;
        setStatus({ option: echartsOption, failed: false });
      })
      .catch(() => {
        dispose();
        if (!cancelled) setStatus({ option: echartsOption, failed: true });
      });
    return () => {
      cancelled = true;
      dispose();
    };
  }, [echartsOption, activeType, isDark, onSelect, xAxisKey]);

  function handleExportPng() {
    const instance = chartRef.current;
    if (!instance) return;
    const dataUrl = instance.getDataURL({
      type: "png",
      pixelRatio: 2,
      backgroundColor: isDark ? "#1e1b2e" : "#ffffff",
    });
    downloadChartDataUrl(dataUrl, `${measureKey}_by_${xAxisKey}`);
  }

  function pinPayload(geo?: DashboardGeoConfig): ChartPinRequest {
    const fallbackType = activeType === "table" ? "none" : activeType;
    return {
      chart: {
        type: fallbackType,
        title: safeChart?.title || t("chart." + activeType),
        xAxis: geo?.fields.region ?? xAxisKey,
        yAxis: geo?.fields.measure ?? yAxisKey,
      },
      result,
      activeType,
      xAxis: geo?.fields.region ?? xAxisKey,
      yAxis: geo?.fields.measure ?? yAxisKey,
      ...(geo ? { geo } : {}),
    };
  }

  function handlePin() {
    setIsPinned(true);
    onPinToDashboard?.(pinPayload());
    setTimeout(() => setIsPinned(false), 2500);
  }

  function handleGeoPin(geo: DashboardGeoConfig) {
    setIsPinned(true);
    onPinToDashboard?.(pinPayload(geo));
    setTimeout(() => setIsPinned(false), 2500);
  }

  const allTypes = [...Object.keys(registry), "kpi", "table"] as DisplayChartType[];
  const chartTypes = allowedTypes
    ? allTypes.filter((type) => allowedTypes.includes(type) || type === activeType)
    : allTypes;

  return (
    <div className="clay p-5 mb-4 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--color-surface-muted)]">
        <div>
          <h3 className="text-sm font-semibold text-[var(--color-text)]">{label}</h3>
          {explanation && <p className="text-xs text-[var(--color-text-muted)] mt-0.5">{explanation}</p>}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            hidden={hideTypeSelector}
            aria-label={t("viz.select")}
            value={activeType}
            className="max-w-full rounded-xl p-2 text-sm bg-[var(--color-surface-muted)] text-[var(--color-text)]"
            onChange={(e) => setActiveType(e.target.value as DisplayChartType)}
          >
            {[
              "comparison",
              "statistics",
              "business",
              "hierarchy",
              "relationships",
              "time",
              "geography",
              "data",
            ].map((group) => (
              <optgroup key={group} label={t("viz." + group)}>
                {chartTypes
                  .filter((ct) => (ct === "table" || ct === "kpi" ? "data" : registry[ct].category) === group)
                  .map((ct) => (
                    <option key={ct} value={ct}>
                      {t("chart." + ct)}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>

          {!hideExport && echartsOption && activeType !== "table" && activeType !== "kpi" && (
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

          {onPinToDashboard && !isGeo(activeType) && (
            <button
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
            </button>
          )}
        </div>
      </div>

      {fallbackApplies && (
        <div
          data-geo-fallback
          role="status"
          className="clay-inset p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span>{t(geoFallbackActive ? "geo.showingBar" : "geo.fallbackOpen")}</span>
          <button
            type="button"
            className="clay clay-pressable px-2.5 py-1 text-xs"
            onClick={() => setShowGeoPanel((value) => !value)}
          >
            {t(showGeoPanel ? "geo.preferBar" : "geo.openMap")}
          </button>
        </div>
      )}
      {distribution && (
        <label className="text-xs">
          {t("viz.measure")}{" "}
          <select
            className="rounded p-1 bg-[var(--color-surface-muted)]"
            value={measureKey}
            onChange={(e) => setMeasure({ result, key: e.target.value })}
          >
            {result.columns.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </label>
      )}
      {Object.hasOwn(advanced, activeType) && (
        <p className="text-xs">
          {t("viz.scope")} · {t("viz.requires")} — {registry[activeType as keyof typeof advanced].fields}
        </p>
      )}
      {isGeo(activeType) ? (
        <GeographicChart
          hint={safeChart?.type === activeType ? safeChart : undefined}
          key={activeType}
          result={result}
          type={activeType}
          dark={isDark}
          presetGeo={geoConfig}
          onConfigChange={onGeoConfigChange}
          onPin={onPinToDashboard ? handleGeoPin : undefined}
          onChoroplethFallback={handleChoroplethFallback}
          onChoroplethAvailable={handleChoroplethAvailable}
          onSelection={(selection) => {
            if (!onSelect) return;
            if (!selection) {
              onSelect(null);
              return;
            }
            onSelect({
              column: geoConfig?.fields.region ?? xAxisKey,
              name: selection.name,
            });
          }}
          fallback={() => setActiveType("table")}
        />
      ) : activeType === "kpi" ? (
        // Distinct keys stop React from reusing the ECharts container DOM
        // node for these branches. Reuse let ECharts' dispose() clear the
        // KPI card's children, leaving an empty card.
        <div key="kpi" className="py-4">
          {result.rows.length > 1 && (
            <p className="text-xs">
              {t("viz.data")} · 1 / {result.rows.length} · {result.columns[0]}
            </p>
          )}
          <BigNumberDisplay result={result} />
        </div>
      ) : activeType === "table" ? (
        <p key="table" className="text-xs text-[var(--color-text-muted)] py-2">
          {t("answer.tableNote", "Showing the data table below.")}
        </p>
      ) : !echartsOption ? (
        <p key="fallback" role="alert">
          {result.rows.length ? t("answer.chartUnavailable") : t("viz.empty")}{" "}
          <button
            className="underline"
            onClick={() => setActiveType(alternative === activeType ? "table" : alternative)}
          >
            {t("viz.suggest")} {t("chart." + (alternative === activeType ? "table" : alternative))}
          </button>
        </p>
      ) : (
        <div key={activeType}>
          {!ready && !failed && <span role="status">{t("viz.loading")}</span>}
          {failed && <button onClick={() => setActiveType("table")}>{t("viz.failed")}</button>}
          <div
            hidden={failed}
            ref={containerRef}
            aria-busy={!ready && !failed}
            className="w-full h-[320px]"
          />
        </div>
      )}
    </div>
  );
}
