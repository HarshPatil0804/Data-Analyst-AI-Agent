import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDashboard } from "../contexts/DashboardContext";
import { buildDashboardCard, nextDashboardId } from "../lib/dashboardProvenance";
import type { ChartPinRequest } from "./ChartViewer";
import type {
  ActiveDataset,
  MetricDefinition,
  MetricOperation,
  SafeAggregateProvenance,
} from "../lib/dashboardTypes";
import { isMetricDefinitionValid } from "../lib/dashboardEngine";

interface PinToDashboardDialogProps {
  request: ChartPinRequest;
  provenance: {
    question: string;
    engine: import("../lib/llm").Engine | null;
    code: string | null;
    aggregate?: SafeAggregateProvenance;
  };
  onClose: () => void;
  onResult: (message: string) => void;
}

const METRIC_OPS: MetricOperation[] = [
  "sum",
  "avg",
  "count",
  "distinct_count",
  "min",
  "max",
  "weighted_avg",
  "ratio",
  "percent",
];

function numericColumns(dataset: ActiveDataset | null): string[] {
  if (!dataset) return [];
  return dataset.data.columns
    .filter((c) => c.type === "number")
    .map((c) => c.name);
}

export function PinToDashboardDialog({
  request,
  provenance,
  onClose,
  onResult,
}: PinToDashboardDialogProps) {
  const { t } = useTranslation();
  const { dashboards, activeDashboard, activeDataset, createDashboard, addCard } = useDashboard();
  const isKpi = request.activeType === "kpi";
  const scalarKpi =
    request.result.rows.length === 1 && request.result.columns.length === 1;
  const canPinKpi = !isKpi || scalarKpi;
  const nums = useMemo(() => numericColumns(activeDataset), [activeDataset]);
  const allColumns = activeDataset?.revision.columns ?? [];

  const [target, setTarget] = useState<string>(
    activeDashboard?.id ?? dashboards[0]?.id ?? "__new"
  );
  const [newName, setNewName] = useState("");
  const [op, setOp] = useState<MetricOperation>("sum");
  const [column, setColumn] = useState<string>(nums[0] ?? allColumns[0] ?? "");
  const [weight, setWeight] = useState<string>(nums[0] ?? allColumns[0] ?? "");
  const [numerator, setNumerator] = useState<string>(nums[0] ?? allColumns[0] ?? "");
  const [denominator, setDenominator] = useState<string>(
    nums.find((c) => c !== (nums[0] ?? "")) ?? nums[1] ?? nums[0] ?? allColumns[0] ?? ""
  );
  const [percentFormat, setPercentFormat] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => cancelRef.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const items = [...root.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      )].filter((el) => !el.hasAttribute("disabled"));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown);
      previous?.focus?.();
    };
  }, []);

  function buildMetric(): MetricDefinition | undefined {
    if (!isKpi) return undefined;
    if (op === "ratio" || op === "percent") {
      return {
        op,
        numerator,
        denominator,
        format: "percent",
      };
    }
    if (!column) return undefined;
    if (op === "weighted_avg") {
      if (!weight) return undefined;
      return { op, column, weight };
    }
    return {
      op,
      column,
      ...(op === "avg" && percentFormat ? { format: "percent" as const } : {}),
    };
  }

  function handlePin() {
    if (!canPinKpi) {
      setError(t("dashboard.kpiNeedsScalar"));
      return;
    }
    const metric = buildMetric();
    if (isKpi && !isMetricDefinitionValid(metric, allColumns)) {
      setError(t("dashboard.metricInvalid"));
      return;
    }
    if (!request.result || !activeDataset) {
      setError(t("dashboard.pinUnavailable"));
      return;
    }
    let dashboardId = target;
    if (target === "__new") {
      const created = createDashboard(newName || undefined);
      if (!created.ok || !created.dashboard) {
        setError(
          created.reason === "limit"
            ? t("dashboard.dashboardLimit")
            : t("dashboard.pinFailed")
        );
        return;
      }
      dashboardId = created.dashboard.id;
    }
    const card = buildDashboardCard({
      pin: {
        chart: request.chart,
        result: request.result,
        activeType: request.activeType,
        xAxis: request.xAxis,
        yAxis: request.yAxis,
        metric,
        geo: request.geo,
        question: provenance.question,
        engine: provenance.engine,
        code: provenance.code,
        aggregate: provenance.aggregate,
      },
      dataset: activeDataset,
      cardId: nextDashboardId("card"),
    });
    const result = addCard(dashboardId, card);
    if (result.added) {
      onResult(t("dashboard.pinSuccess"));
      onClose();
      return;
    }
    if (result.reason === "duplicate") {
      setError(t("dashboard.duplicatePin"));
    } else if (result.reason === "card-limit") {
      setError(t("dashboard.cardLimit"));
    } else {
      setError(t("dashboard.pinFailed"));
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pin-dialog-title"
        className="clay p-5 max-w-md w-full max-h-[85vh] overflow-y-auto flex flex-col gap-3 text-sm"
        onClick={(e) => e.stopPropagation()}
      >
        <p id="pin-dialog-title" className="font-semibold text-[var(--color-text)]">
          {t("dashboard.pinDialogTitle")}
        </p>

        {!activeDataset && (
          <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
            {t("dashboard.pinUnavailable")}
          </p>
        )}

        {isKpi && !scalarKpi && (
          <p role="alert" className="text-xs text-red-700 dark:text-red-300">
            {t("dashboard.kpiNeedsScalar")}
          </p>
        )}

        <label className="flex flex-col gap-1 text-xs text-[var(--color-text-muted)]">
          <span>{t("dashboard.destination")}</span>
          <select
            data-pin-destination
            className="clay-inset px-2 py-2 text-sm bg-[var(--color-surface)] text-[var(--color-text)]"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            {dashboards.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
            <option value="__new">+ {t("dashboard.createDashboard")}</option>
          </select>
        </label>

        {target === "__new" && (
          <label className="flex flex-col gap-1 text-xs text-[var(--color-text-muted)]">
            <span>{t("dashboard.dashboardName")}</span>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              maxLength={100}
              placeholder={t("dashboard.dashboardNamePlaceholder")}
              className="clay-inset px-2 py-2 text-sm text-[var(--color-text)]"
            />
          </label>
        )}

        {isKpi && (
          <div className="clay-inset p-3 flex flex-col gap-2">
            <p className="text-xs font-semibold text-[var(--color-text)]">
              {t("dashboard.metricDefinition")}
            </p>
            <label className="flex flex-col gap-1 text-xs text-[var(--color-text-muted)]">
              <span>{t("dashboard.metricOperation")}</span>
              <select
                data-pin-op
                aria-label={t("dashboard.metricOperation")}
                value={op}
                onChange={(e) => setOp(e.target.value as MetricOperation)}
                className="clay-inset px-2 py-1.5 bg-[var(--color-surface)] text-[var(--color-text)]"
              >
                {METRIC_OPS.map((key) => (
                  <option key={key} value={key}>
                    {t("dashboard.op." + key)}
                  </option>
                ))}
              </select>
            </label>
            {op === "ratio" || op === "percent" ? (
              <>
                <label className="flex flex-col gap-1 text-xs text-[var(--color-text-muted)]">
                  <span>{t("dashboard.numerator")}</span>
                  <select
                    data-pin-numerator
                    value={numerator}
                    onChange={(e) => setNumerator(e.target.value)}
                    className="clay-inset px-2 py-1.5 bg-[var(--color-surface)] text-[var(--color-text)]"
                  >
                    {allColumns.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-[var(--color-text-muted)]">
                  <span>{t("dashboard.denominator")}</span>
                  <select
                    data-pin-denominator
                    value={denominator}
                    onChange={(e) => setDenominator(e.target.value)}
                    className="clay-inset px-2 py-1.5 bg-[var(--color-surface)] text-[var(--color-text)]"
                  >
                    {allColumns.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </label>
              </>
            ) : (
              <>
                <label className="flex flex-col gap-1 text-xs text-[var(--color-text-muted)]">
                  <span>{t("dashboard.metricColumn")}</span>
                  <select
                    data-pin-column
                    value={column}
                    onChange={(e) => setColumn(e.target.value)}
                    className="clay-inset px-2 py-1.5 bg-[var(--color-surface)] text-[var(--color-text)]"
                  >
                    {allColumns.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </label>
                {op === "weighted_avg" && (
                  <label className="flex flex-col gap-1 text-xs text-[var(--color-text-muted)]">
                    <span>{t("dashboard.weightColumn")}</span>
                    <select
                      data-pin-weight
                      value={weight}
                      onChange={(e) => setWeight(e.target.value)}
                      className="clay-inset px-2 py-1.5 bg-[var(--color-surface)] text-[var(--color-text)]"
                    >
                      {allColumns.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                )}
                {op === "avg" && (
                  <label className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
                    <input
                      type="checkbox"
                      checked={percentFormat}
                      onChange={(e) => setPercentFormat(e.target.checked)}
                    />
                    {t("dashboard.formatAsPercent")}
                  </label>
                )}
              </>
            )}
          </div>
        )}

        <p className="text-[11px] text-[var(--color-text-muted)] leading-relaxed">
          {t("dashboard.pinPrivacy")}
        </p>

        {error && (
          <p role="alert" className="text-xs text-red-700 dark:text-red-300">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 flex-wrap">
          <button
            ref={cancelRef}
            type="button"
            onClick={onClose}
            className="clay clay-pressable px-3 py-2 text-xs font-medium text-[var(--color-text)]"
          >
            {t("dashboard.cancel")}
          </button>
          <button
            type="button"
            data-pin-submit
            onClick={handlePin}
            disabled={!canPinKpi || !activeDataset}
            className="clay clay-pressable clay-solid-accent text-white px-3 py-2 text-xs font-semibold disabled:opacity-40"
          >
            {t("answer.pin")}
          </button>
        </div>
      </div>
    </div>
  );
}
