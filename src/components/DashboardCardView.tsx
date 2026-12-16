import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  ActiveDataset,
  CardChartType,
  ComputationStatus,
  Dashboard,
  DashboardCard,
  DashboardFilter,
  DashboardGeoConfig,
} from "../lib/dashboardTypes";
import type { QueryResult } from "../lib/duckdb";
import {
  compatibleFiltersForCard,
  computeCardCached,
  dashboardCacheKey,
  effectivePlanForCard,
  metricResultValue,
} from "../lib/dashboardEngine";
import { compatibleCardChartTypes } from "../lib/dashboardProvenance";
import type { CardPatch } from "../lib/dashboardState";
import { ChartViewer, type ChartSelection, type DisplayChartType } from "./ChartViewer";
import { ResultTable } from "./ResultTable";
import { useLanguage } from "../contexts/LanguageContext";
import { downloadResultAsCsv } from "../lib/downloadCsv";
import { downloadChartDataUrl } from "../lib/downloadChartPng";

interface DashboardCardViewProps {
  card: DashboardCard;
  dashboard: Dashboard;
  dataset: ActiveDataset | null;
  filters: DashboardFilter[];
  index: number;
  total: number;
  presentationMode: boolean;
  onMove: (cardId: string, toIndex: number) => void;
  onRemove: (cardId: string) => void;
  onUpdate: (cardId: string, patch: CardPatch) => void;
  onResize: (cardId: string, size: "sm" | "md" | "lg") => void;
  onCrossFilter: (cardId: string, column: string, value: string) => void;
  onNotice: (message: string) => void;
}

const SIZE_CLASS: Record<DashboardCard["layout"]["size"], string> = {
  sm: "lg:col-span-2",
  md: "lg:col-span-3",
  lg: "lg:col-span-6",
};

const SIZE_LABEL: Record<DashboardCard["layout"]["size"], string> = {
  sm: "S",
  md: "M",
  lg: "L",
};

function sizeAfter(size: DashboardCard["layout"]["size"]): "sm" | "md" | "lg" {
  if (size === "sm") return "md";
  if (size === "md") return "lg";
  return "sm";
}

export function DashboardCardView({
  card,
  dashboard: _dashboard,
  dataset,
  filters,
  index,
  total,
  presentationMode,
  onMove,
  onRemove,
  onUpdate,
  onResize,
  onCrossFilter,
  onNotice,
}: DashboardCardViewProps) {
  const { t } = useTranslation();
  const { formatValue, formatPercent, formatNumber } = useLanguage();
  const [computed, setComputed] = useState<{
    key: string;
    status: ComputationStatus["status"];
    result: QueryResult | null;
    message?: string;
  }>(() => ({
    key: "",
    status: "idle",
    result: card.snapshotResult,
  }));
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(card.title);
  const [fullscreen, setFullscreen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const requestRef = useRef(0);
  const effectivePlan = useMemo(() => effectivePlanForCard(card), [card]);
  const cardDrill = card.drill;
  const planCategory = effectivePlan.kind === "group" ? effectivePlan.category : null;
  const columns = useMemo(() => dataset?.revision.columns ?? [], [dataset]);
  const filterInfo = useMemo(
    () => compatibleFiltersForCard(card, filters, columns),
    [card, filters, columns]
  );

  const cacheKey = dataset ? dashboardCacheKey(dataset, card, filters) : `stale:${card.id}`;

  useEffect(() => {
    const request = ++requestRef.current;
    if (!dataset) {
      queueMicrotask(() => {
        if (request !== requestRef.current) return;
        setComputed({ key: cacheKey, status: "stale", result: card.snapshotResult });
      });
      return;
    }
    queueMicrotask(() => {
      if (request !== requestRef.current) return;
      setComputed((current) =>
        current.key === cacheKey
          ? current
          : {
              key: cacheKey,
              status: "computing",
              result: current.result ?? card.snapshotResult,
            }
      );
    });
    const timer = setTimeout(() => {
      if (request !== requestRef.current) return;
      const output = computeCardCached(dataset, card, filters);
      if (request !== requestRef.current) return;
      setComputed({
        key: cacheKey,
        status: output.status,
        result: output.result,
        message: output.message,
      });
    }, 30);
    return () => {
      clearTimeout(timer);
      requestRef.current += 1;
    };
  }, [cacheKey, dataset, card, filters]);

  useEffect(() => {
    if (!fullscreen) return;
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") setFullscreen(false);
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [fullscreen]);

  const displayResult = computed.result ?? card.snapshotResult;
  const status = computed.key === cacheKey ? computed.status : dataset ? "computing" : "stale";
  const stale = status === "stale" && (Boolean(dataset) || Boolean(card.provenance.datasetId));
  const snapshot = status === "snapshot" || card.plan.kind === "snapshot";
  const failed = status === "error";
  const effectiveChartType: CardChartType = card.chartType === "none" ? "table" : card.chartType;
  const compatibleTypes = compatibleCardChartTypes(card);
  const handleSelect = useCallback(
    (selection: ChartSelection | null) => {
      if (!selection || !dataset) return;
      if (card.plan.kind === "group") {
        if (planCategory && selection.column === planCategory) {
          onCrossFilter(card.id, selection.column, selection.name);
        } else {
          onNotice(t("dashboard.selectionNotFilterable"));
        }
        return;
      }
      if (card.geo?.fields.region && selection.column === card.geo.fields.region) {
        const matches = dataset.data.rows.some(
          (row) => String(row[selection.column] ?? "") === selection.name
        );
        if (matches) {
          onCrossFilter(card.id, selection.column, selection.name);
        } else {
          onNotice(t("dashboard.geoSelectionUnmapped"));
        }
        return;
      }
      onNotice(t("dashboard.selectionNotFilterable"));
    },
    [card, dataset, planCategory, onCrossFilter, onNotice, t]
  );

  const handleGeoConfigChange = useCallback(
    (geo: DashboardGeoConfig) => {
      const current = JSON.stringify(card.geo ?? null);
      if (current === JSON.stringify(geo)) return;
      onUpdate(card.id, { geo });
    },
    [card.geo, card.id, onUpdate]
  );

  const handleExportPng = useCallback(() => {
    const canvas = contentRef.current?.querySelector("canvas");
    if (!canvas) {
      onNotice(t("dashboard.pngUnavailable"));
      return;
    }
    try {
      const dataUrl = canvas.toDataURL("image/png");
      downloadChartDataUrl(dataUrl, card.title);
    } catch {
      onNotice(t("dashboard.pngUnavailable"));
    }
  }, [card.title, onNotice, t]);

  function handleExportCsv() {
    if (!displayResult) return;
    downloadResultAsCsv(displayResult, card.title);
  }

  function startTitleEdit() {
    setTitleDraft(card.title);
    setEditingTitle(true);
  }

  function saveTitle() {
    const title = titleDraft.trim();
    if (title) onUpdate(card.id, { title });
    setEditingTitle(false);
  }

  function handleChartTypeChange(next: CardChartType) {
    if (next === "none") return;
    onUpdate(card.id, { chartType: next });
  }

  function handleDropCard(event: React.DragEvent) {
    event.preventDefault();
    setDragOver(false);
    const draggedId = event.dataTransfer.getData("text/dashboard-card");
    if (draggedId) onMove(draggedId, index);
  }

  function setDrillLevel(level: number) {
    if (!card.drill) return;
    if (level < 0 || level >= card.drill.hierarchy.length) return;
    onUpdate(card.id, { drill: { ...card.drill, level } });
  }

  function startCategoryDrill(child: string) {
    if (card.plan.kind !== "group" || !child) return;
    onUpdate(card.id, {
      drill: {
        kind: "category",
        hierarchy: [card.plan.category, child],
        level: 0,
      },
    });
  }

  const metric = effectivePlan.kind === "metric" ? effectivePlan.metric : card.metric;
  const isTable = card.chartType === "table" || card.chartType === "none";
  const isKpi = !isTable && (card.chartType === "kpi" || effectivePlan.kind === "metric");
  const metricValue = isKpi
    ? effectivePlan.kind === "metric"
      ? metricResultValue(displayResult)
      : displayResult &&
          displayResult.rows.length === 1 &&
          displayResult.columns.length === 1
        ? displayResult.rows[0][displayResult.columns[0]]
        : null
    : null;
  const isGeoCard = Boolean(card.geo);
  const datasetColumns = dataset?.revision.columns ?? [];

  const cardContent = (
    <article
      className={`clay p-4 flex flex-col gap-3 min-w-0 ${
        fullscreen
          ? "fixed inset-3 z-50 overflow-auto bg-[var(--color-surface)] shadow-2xl"
          : `col-span-1 ${SIZE_CLASS[card.layout.size]}`
      } ${dragOver ? "ring-2 ring-[var(--color-accent)]" : ""} print:break-inside-avoid`}
      data-dashboard-card={card.id}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("text/dashboard-card")) {
          event.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDropCard}
    >
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--color-surface-muted)] pb-2">
        <div className="min-w-[10rem] flex-1">
          {editingTitle ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              <input
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                maxLength={200}
                aria-label={t("dashboard.editTitle")}
                className="clay-inset px-2 py-1 text-sm text-[var(--color-text)]"
              />
              <button
                type="button"
                onClick={saveTitle}
                className="clay clay-pressable px-2 py-1 text-xs"
              >
                {t("dashboard.save")}
              </button>
              <button
                type="button"
                onClick={() => setEditingTitle(false)}
                className="text-xs text-[var(--color-text-muted)] px-1"
              >
                {t("dashboard.cancel")}
              </button>
            </div>
          ) : (
            <h3 className="text-sm font-semibold text-[var(--color-text)] break-words">
              {card.title}
            </h3>
          )}
          {!presentationMode && (
            <p className="text-[10px] text-[var(--color-text-muted)] mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
              <span data-card-status={status}>
                {t("dashboard.status." + (stale ? "stale" : snapshot ? "snapshot" : failed ? "error" : status))}
              </span>
              {card.provenance.datasetName && (
                <span>{card.provenance.datasetName}</span>
              )}
              {card.provenance.engine && <span>{card.provenance.engine}</span>}
              {card.provenance.sourceColumns.length > 0 && (
                <span>
                  {t("dashboard.columns")}: {card.provenance.sourceColumns.join(", ")}
                </span>
              )}
              {card.provenance.isAggregated && card.provenance.aggregation && (
                <span>
                  {t("dashboard.aggregation")}: {card.provenance.aggregation}
                </span>
              )}
              {displayResult && (
                <span>
                  {formatNumber(displayResult.rows.length)} {t("dashboard.rows")}
                </span>
              )}
            </p>
          )}
        </div>

        {!presentationMode && (
          <div className="flex items-center gap-1 flex-wrap justify-end print:hidden">
            {!fullscreen && (
              <>
                <span
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.setData("text/dashboard-card", card.id);
                    event.dataTransfer.effectAllowed = "move";
                  }}
                  role="button"
                  tabIndex={-1}
                  aria-label={t("dashboard.dragCard")}
                  title={t("dashboard.dragCard")}
                  className="cursor-grab px-1.5 py-1 text-xs text-[var(--color-text-muted)]"
                >
                  ⋮⋮
                </span>
                <button
                  type="button"
                  onClick={() => onMove(card.id, index - 1)}
                  disabled={index === 0}
                  aria-label={t("dashboard.moveUp")}
                  title={t("dashboard.moveUp")}
                  className="px-1.5 py-1 text-xs text-[var(--color-text-muted)] hover:text-[var(--color-accent)] disabled:opacity-30"
                >
                  ↑
                </button>
                <button
                  type="button"
                  onClick={() => onMove(card.id, index + 1)}
                  disabled={index === total - 1}
                  aria-label={t("dashboard.moveDown")}
                  title={t("dashboard.moveDown")}
                  className="px-1.5 py-1 text-xs text-[var(--color-text-muted)] hover:text-[var(--color-accent)] disabled:opacity-30"
                >
                  ↓
                </button>
                <button
                  type="button"
                  onClick={() => onResize(card.id, sizeAfter(card.layout.size))}
                  aria-label={t("dashboard.resize")}
                  title={t("dashboard.resize")}
                  className="clay clay-pressable px-2 py-1 text-[10px] font-semibold text-[var(--color-text-muted)]"
                >
                  {SIZE_LABEL[card.layout.size]}
                </button>
                <button
                  type="button"
                  onClick={startTitleEdit}
                  aria-label={t("dashboard.editTitle")}
                  title={t("dashboard.editTitle")}
                  className="px-1.5 py-1 text-xs text-[var(--color-text-muted)] hover:text-[var(--color-accent)]"
                >
                  ✎
                </button>
              </>
            )}
            {effectivePlan.kind === "group" && (
              <select
                aria-label={t("dashboard.chartType")}
                title={t("dashboard.chartType")}
                value={effectiveChartType}
                onChange={(e) => handleChartTypeChange(e.target.value as CardChartType)}
                className="clay-inset px-1.5 py-1 text-[11px] bg-[var(--color-surface)] text-[var(--color-text)] max-w-[9rem]"
              >
                {compatibleTypes.map((type) => (
                  <option key={type} value={type}>
                    {t("chart." + type)}
                  </option>
                ))}
              </select>
            )}
            {(card.chartType === "kpi" || card.chartType === "table" || card.chartType === "none") && (
              <select
                aria-label={t("dashboard.chartType")}
                title={t("dashboard.chartType")}
                value={effectiveChartType}
                onChange={(e) => handleChartTypeChange(e.target.value as CardChartType)}
                className="clay-inset px-1.5 py-1 text-[11px] bg-[var(--color-surface)] text-[var(--color-text)] max-w-[9rem]"
              >
                {compatibleTypes.map((type) => (
                  <option key={type} value={type}>
                    {t("chart." + type)}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={handleExportPng}
              disabled={isTable || isKpi || !displayResult}
              className="clay clay-pressable px-2 py-1 text-[10px] font-semibold text-[var(--color-text-muted)] disabled:opacity-30"
              title={t("answer.downloadPng")}
            >
              PNG
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!displayResult}
              className="clay clay-pressable px-2 py-1 text-[10px] font-semibold text-[var(--color-text-muted)] disabled:opacity-30"
              title={t("tool.downloadCsv")}
            >
              CSV
            </button>
            <button
              type="button"
              onClick={() => setFullscreen((value) => !value)}
              aria-label={fullscreen ? t("dashboard.exitFullscreen") : t("dashboard.fullscreen")}
              title={fullscreen ? t("dashboard.exitFullscreen") : t("dashboard.fullscreen")}
              className="px-1.5 py-1 text-xs text-[var(--color-text-muted)] hover:text-[var(--color-accent)]"
            >
              {fullscreen ? "✕" : "⛶"}
            </button>
            {!fullscreen && (
              <button
                type="button"
                onClick={() => onRemove(card.id)}
                aria-label={t("dashboard.removeCard")}
                title={t("dashboard.removeCard")}
                className="px-1.5 py-1 text-xs text-[var(--color-text-muted)] hover:text-red-500"
              >
                🗑
              </button>
            )}
          </div>
        )}
      </header>

      {stale && (
        <p role="alert" className="text-[11px] text-amber-700 dark:text-amber-300">
          {t("dashboard.staleWarning")}
        </p>
      )}
      {snapshot && !stale && (
        <p className="text-[11px] text-amber-700 dark:text-amber-300">
          {t("dashboard.snapshotWarning")}
          {card.provenance.staticReason ? ` (${t("dashboard.reason." + card.provenance.staticReason)})` : ""}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-[11px] text-red-600 dark:text-red-300">
          {t("dashboard.computeError")}
        </p>
      )}
      {status === "computing" && (
        <p role="status" className="text-[11px] text-[var(--color-text-muted)]">
          {t("dashboard.computing")}
        </p>
      )}
      {filterInfo.ignored.length > 0 && !snapshot && (
        <p className="text-[11px] text-amber-700 dark:text-amber-300">
          {t("dashboard.incompatibleFilters", { count: filterInfo.ignored.length })}
        </p>
      )}

      {!presentationMode && cardDrill && effectivePlan.kind === "group" && (
        <nav aria-label={t("dashboard.drillBreadcrumb")} className="flex items-center gap-1 flex-wrap text-[11px]">
          {cardDrill.hierarchy.map((step, level) => (
            <span key={step} className="flex items-center gap-1">
              {level > 0 && <span className="text-[var(--color-text-muted)]">/</span>}
              <button
                type="button"
                disabled={level > cardDrill.level}
                onClick={() => setDrillLevel(level)}
                className={`px-1.5 py-0.5 rounded ${
                  level === cardDrill.level
                    ? "bg-[var(--color-accent)] text-white"
                    : "text-[var(--color-text-muted)] hover:text-[var(--color-accent)] disabled:opacity-40"
                }`}
              >
                {cardDrill.kind === "date" ? t("dashboard.grain." + step) : step}
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => setDrillLevel(cardDrill.level - 1)}
            disabled={cardDrill.level <= 0}
            className="clay clay-pressable px-2 py-0.5 text-[10px] disabled:opacity-40"
          >
            ↑ {t("dashboard.drillUp")}
          </button>
          <button
            type="button"
            onClick={() => setDrillLevel(cardDrill.level + 1)}
            disabled={cardDrill.level >= cardDrill.hierarchy.length - 1}
            className="clay clay-pressable px-2 py-0.5 text-[10px] disabled:opacity-40"
          >
            ↓ {t("dashboard.drillDown")}
          </button>
          <button
            type="button"
            onClick={() => onUpdate(card.id, { drill: null })}
            className="clay clay-pressable px-2 py-0.5 text-[10px]"
          >
            {t("dashboard.resetDrill")}
          </button>
        </nav>
      )}
      {!presentationMode && card.plan.kind === "group" && !cardDrill && card.chartType !== "kpi" && (
        <label className="text-[11px] text-[var(--color-text-muted)] flex items-center gap-1.5">
          {t("dashboard.drillDownField")}
          <select
            aria-label={t("dashboard.drillDownField")}
            value=""
            onChange={(e) => startCategoryDrill(e.target.value)}
            className="clay-inset px-1.5 py-1 text-[11px] bg-[var(--color-surface)] text-[var(--color-text)]"
          >
            <option value="">—</option>
            {datasetColumns
              .filter((column) => column !== planCategory)
              .map((column) => (
                <option key={column} value={column}>{column}</option>
              ))}
          </select>
        </label>
      )}

      <div ref={contentRef} className="min-w-0">
        {isKpi ? (
          <div className="clay clay-accent px-5 py-7 text-center" data-kpi-card>
            {metricValue === null || metricValue === undefined ? (
              <p className="text-2xl font-semibold text-[var(--color-text-muted)]">
                {t("dashboard.noData")}
              </p>
            ) : metric?.format === "percent" && typeof metricValue === "number" ? (
              <p className="text-4xl font-semibold text-[var(--color-accent)]">
                {formatPercent(metricValue)}
              </p>
            ) : (
              <p className="text-4xl font-semibold text-[var(--color-accent)]">
                {typeof metricValue === "number" ? formatValue(metricValue) : formatValue(metricValue)}
              </p>
            )}
            {metric && (
              <p className="mt-2 text-[11px] text-[var(--color-text-muted)]">
                {t("dashboard.op." + metric.op)}
                {metric.column ? ` · ${metric.column}` : ""}
                {metric.numerator && metric.denominator
                  ? ` · ${metric.numerator} / ${metric.denominator}`
                  : ""}
              </p>
            )}
            {!displayResult && <p className="mt-2 text-xs">{t("dashboard.noData")}</p>}
          </div>
        ) : isTable ? (
          displayResult ? (
            <div key="table" className="max-h-[420px] overflow-auto">
              <ResultTable result={displayResult} questionForFilename={card.title} />
            </div>
          ) : (
            <p className="text-xs text-[var(--color-text-muted)]">{t("dashboard.noData")}</p>
          )
        ) : displayResult ? (
          <ChartViewer
            key={card.geo ? `${card.id}-${card.geo.type}` : card.id}
            chart={card.chart}
            result={displayResult}
            chartTypeOverride={effectiveChartType as DisplayChartType}
            allowedTypes={[effectiveChartType as DisplayChartType]}
            hideTypeSelector
            hideExport
            onTypeChange={(type) => handleChartTypeChange(type)}
            onSelect={snapshot || stale ? undefined : handleSelect}
            geoConfig={isGeoCard ? card.geo : undefined}
            onGeoConfigChange={isGeoCard ? handleGeoConfigChange : undefined}
          />
        ) : (
          <p className="text-xs text-[var(--color-text-muted)]" role={failed ? "alert" : "status"}>
            {status === "computing" ? t("dashboard.computing") : t("dashboard.noData")}
          </p>
        )}
      </div>
    </article>
  );

  return cardContent;
}
