import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ActiveDataset, Dashboard, DashboardFilter } from "../lib/dashboardTypes";
import { isFilterValid } from "../lib/dashboardEngine";
import { nextDashboardId } from "../lib/dashboardProvenance";
import { useLanguage } from "../contexts/LanguageContext";

interface DashboardFilterBarProps {
  dashboard: Dashboard;
  dataset: ActiveDataset;
  onChange: (filters: DashboardFilter[]) => void;
  onReset: () => void;
}

type AddKind = "categorical" | "numeric" | "date" | "missing" | "geo" | "topN";

const DISPLAY_LIMIT = 100;

export function DashboardFilterBar({
  dashboard,
  dataset,
  onChange,
  onReset,
}: DashboardFilterBarProps) {
  const { t, i18n } = useTranslation();
  const { formatValue } = useLanguage();
  const columns = dataset.revision.columns;
  const [column, setColumn] = useState(columns[0] ?? "");
  const [kind, setKind] = useState<AddKind>("categorical");
  const [values, setValues] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState<"include" | "exclude">("include");
  const [includeMissing, setIncludeMissing] = useState(false);
  const [operator, setOperator] = useState<"gt" | "gte" | "lt" | "lte" | "eq" | "between">("between");
  const [minValue, setMinValue] = useState("");
  const [maxValue, setMaxValue] = useState("");
  const [exactValue, setExactValue] = useState("");
  const [minInclusive, setMinInclusive] = useState(true);
  const [maxInclusive, setMaxInclusive] = useState(true);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [dateMissing, setDateMissing] = useState<"include" | "exclude">("exclude");
  const [missingMode, setMissingMode] = useState<"includeMissing" | "excludeMissing" | "missingOnly">("excludeMissing");
  const [measure, setMeasure] = useState(
    dataset.data.columns.find((c) => c.type === "number")?.name ?? columns[0] ?? ""
  );
  const [n, setN] = useState("5");
  const [direction, setDirection] = useState<"top" | "bottom">("top");
  const [error, setError] = useState<string | null>(null);

  const columnMeta = dataset.data.columns.find((c) => c.name === column);
  const columnType = columnMeta?.type ?? "string";
  const kindOptions: AddKind[] = useMemo(() => {
    if (columnType === "number") return ["numeric", "missing", "topN"];
    if (columnType === "date") return ["date", "missing", "topN"];
    return ["categorical", "geo", "missing", "topN"];
  }, [columnType]);
  const activeKind: AddKind = kindOptions.includes(kind) ? kind : kindOptions[0];

  const language = i18n.language;
  const distinctValues = useMemo(() => {
    const set = new Set<string>();
    for (const row of dataset.data.rows) {
      const value = row[column];
      if (value !== undefined && value !== null && String(value).trim() !== "") {
        set.add(String(value));
      }
      if (set.size > 5000) break;
    }
    return [...set].sort((a, b) => a.localeCompare(b, language));
  }, [dataset, column, language]);

  const filteredValues = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return distinctValues;
    return distinctValues.filter((value) => value.toLowerCase().includes(term));
  }, [distinctValues, search]);
  const shownValues = filteredValues.slice(0, DISPLAY_LIMIT);

  function changeColumn(next: string) {
    setColumn(next);
    const meta = dataset.data.columns.find((c) => c.name === next);
    setKind(meta?.type === "number" ? "numeric" : meta?.type === "date" ? "date" : "categorical");
    setValues([]);
    setSearch("");
    setError(null);
  }

  function buildFilter(): DashboardFilter | null {
    if (!column) return null;
    const id = nextDashboardId("filter");
    if (activeKind === "categorical" || activeKind === "geo") {
      return {
        id,
        kind: activeKind,
        column,
        enabled: true,
        values,
        mode,
        includeMissing,
      };
    }
    if (activeKind === "numeric") {
      if (operator === "between") {
        const min = minValue === "" ? undefined : Number(minValue);
        const max = maxValue === "" ? undefined : Number(maxValue);
        return {
          id,
          kind: "numeric",
          column,
          enabled: true,
          operator,
          min,
          max,
          minInclusive,
          maxInclusive,
        };
      }
      return {
        id,
        kind: "numeric",
        column,
        enabled: true,
        operator,
        value: exactValue === "" ? Number.NaN : Number(exactValue),
      };
    }
    if (activeKind === "date") {
      if (!startDate && !endDate) return null;
      return {
        id,
        kind: "date",
        column,
        enabled: true,
        ...(startDate ? { start: startDate } : {}),
        ...(endDate ? { end: endDate } : {}),
        missing: dateMissing,
      };
    }
    if (activeKind === "missing") {
      return { id, kind: "missing", column, enabled: true, mode: missingMode };
    }
    const count = Number(n);
    return {
      id,
      kind: "topN",
      column,
      enabled: true,
      measure,
      n: Number.isInteger(count) ? count : Number.NaN,
      direction,
    };
  }

  function addFilter() {
    const filter = buildFilter();
    if (!filter || !isFilterValid(filter, columns)) {
      setError(t("dashboard.invalidFilter"));
      return;
    }
    setError(null);
    onChange([...dashboard.filters, filter]);
    setValues([]);
    setSearch("");
  }

  function removeFilter(id: string) {
    onChange(dashboard.filters.filter((f) => f.id !== id));
  }

  function toggleFilter(id: string, enabled: boolean) {
    onChange(dashboard.filters.map((f) => (f.id === id ? { ...f, enabled } : f)));
  }

  function filterSummary(filter: DashboardFilter): string {
    if (filter.kind === "categorical" || filter.kind === "geo") {
      const shown = filter.values.slice(0, 3).map((v) => v).join(", ");
      const more = filter.values.length > 3 ? ` +${filter.values.length - 3}` : "";
      const relation = filter.mode === "include" ? "in" : "not in";
      return `${filter.column} ${relation} [${shown}${more}]${filter.includeMissing ? " + missing" : ""}`;
    }
    if (filter.kind === "numeric") {
      if (filter.operator === "between") {
        return `${filter.column} ${filter.min ?? "…"} ${filter.minInclusive === false ? "<" : "≤"} x ${filter.maxInclusive === false ? "<" : "≤"} ${filter.max ?? "…"}`;
      }
      const symbols: Record<string, string> = { gt: ">", gte: "≥", lt: "<", lte: "≤", eq: "=" };
      return `${filter.column} ${symbols[filter.operator]} ${formatValue(filter.value)}`;
    }
    if (filter.kind === "date") {
      return `${filter.column} ${filter.start ?? "…"} – ${filter.end ?? "…"}`;
    }
    if (filter.kind === "missing") {
      return `${filter.column}: ${t("dashboard.missing." + filter.mode)}`;
    }
    if (filter.kind === "topN") {
      return `${t("dashboard." + filter.direction)} ${filter.n} ${filter.column} · ${filter.measure}`;
    }
    return "";
  }

  const numericColumns = dataset.data.columns
    .filter((c) => c.type === "number")
    .map((c) => c.name);
  const inputClass = "clay-inset px-2 py-1.5 text-xs bg-[var(--color-surface)] text-[var(--color-text)] max-w-full";

  return (
    <section
      className="clay p-4 flex flex-col gap-3 text-xs"
      aria-label={t("dashboard.filters")}
      data-dashboard-filters
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="font-semibold text-sm text-[var(--color-text)]">
          {t("dashboard.filters")} ({dashboard.filters.length})
        </p>
        <button
          type="button"
          onClick={onReset}
          disabled={dashboard.filters.length === 0}
          className="clay clay-pressable px-2.5 py-1.5 text-xs disabled:opacity-40"
        >
          {t("dashboard.resetFilters")}
        </button>
      </div>

      <div className="flex flex-wrap gap-2 items-end">
        <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
          <span>{t("dashboard.filterColumn")}</span>
          <select
            data-filter-column
            aria-label={t("dashboard.filterColumn")}
            value={column}
            onChange={(e) => changeColumn(e.target.value)}
            className={inputClass}
          >
            {columns.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
          <span>{t("dashboard.filterType")}</span>
          <select
            data-filter-kind
            aria-label={t("dashboard.filterType")}
            value={activeKind}
            onChange={(e) => {
              setKind(e.target.value as AddKind);
              setError(null);
            }}
            className={inputClass}
          >
            {kindOptions.map((k) => (
              <option key={k} value={k}>{t("dashboard.filterKind." + k)}</option>
            ))}
          </select>
        </label>

        {(activeKind === "categorical" || activeKind === "geo") && (
          <>
            <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
              <span>{t("dashboard.searchValues")}</span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("dashboard.searchValues")}
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
              <span>{t("dashboard.values")}</span>
              <select
                multiple
                data-filter-values
                aria-label={t("dashboard.values")}
                value={values}
                onChange={(e) =>
                  setValues([...e.target.selectedOptions].map((option) => option.value))
                }
                className={inputClass}
                size={Math.min(4, Math.max(2, shownValues.length))}
              >
                {shownValues.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
              <span>{t("dashboard.matchMode")}</span>
              <select
                data-filter-mode
                aria-label={t("dashboard.matchMode")}
                value={mode}
                onChange={(e) => setMode(e.target.value as "include" | "exclude")}
                className={inputClass}
              >
                <option value="include">{t("dashboard.include")}</option>
                <option value="exclude">{t("dashboard.exclude")}</option>
              </select>
            </label>
            <label className="flex items-center gap-1.5 pb-1.5 text-[var(--color-text-muted)]">
              <input
                type="checkbox"
                checked={includeMissing}
                onChange={(e) => setIncludeMissing(e.target.checked)}
              />
              {t("dashboard.includeMissing")}
            </label>
            {filteredValues.length > DISPLAY_LIMIT && (
              <span className="text-[11px] text-[var(--color-text-muted)] pb-1.5">
                {t("dashboard.valueLimit", { shown: DISPLAY_LIMIT, total: filteredValues.length })}
              </span>
            )}
          </>
        )}

        {activeKind === "numeric" && (
          <>
            <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
              <span>{t("dashboard.operator")}</span>
              <select
                data-filter-operator
                aria-label={t("dashboard.operator")}
                value={operator}
                onChange={(e) => setOperator(e.target.value as typeof operator)}
                className={inputClass}
              >
                <option value="between">{t("dashboard.op.between")}</option>
                <option value="gt">{t("dashboard.op.gt")}</option>
                <option value="gte">{t("dashboard.op.gte")}</option>
                <option value="lt">{t("dashboard.op.lt")}</option>
                <option value="lte">{t("dashboard.op.lte")}</option>
                <option value="eq">{t("dashboard.op.eq")}</option>
              </select>
            </label>
            {operator === "between" ? (
              <>
                <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
                  <span>{t("dashboard.min")}</span>
                  <input
                    type="number"
                    data-filter-min
                    value={minValue}
                    onChange={(e) => setMinValue(e.target.value)}
                    className={inputClass}
                  />
                </label>
                <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
                  <span>{t("dashboard.max")}</span>
                  <input
                    type="number"
                    data-filter-max
                    value={maxValue}
                    onChange={(e) => setMaxValue(e.target.value)}
                    className={inputClass}
                  />
                </label>
                <label className="flex items-center gap-1.5 pb-1.5 text-[var(--color-text-muted)]">
                  <input type="checkbox" checked={minInclusive} onChange={(e) => setMinInclusive(e.target.checked)} />
                  {t("dashboard.minInclusive")}
                </label>
                <label className="flex items-center gap-1.5 pb-1.5 text-[var(--color-text-muted)]">
                  <input type="checkbox" checked={maxInclusive} onChange={(e) => setMaxInclusive(e.target.checked)} />
                  {t("dashboard.maxInclusive")}
                </label>
              </>
            ) : (
              <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
                <span>{t("dashboard.value")}</span>
                <input
                  type="number"
                  data-filter-value
                  value={exactValue}
                  onChange={(e) => setExactValue(e.target.value)}
                  className={inputClass}
                />
              </label>
            )}
          </>
        )}

        {activeKind === "date" && (
          <>
            <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
              <span>{t("dashboard.startDate")}</span>
              <input
                type="date"
                data-filter-date-start
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
              <span>{t("dashboard.endDate")}</span>
              <input
                type="date"
                data-filter-date-end
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
              <span>{t("dashboard.missingDates")}</span>
              <select
                value={dateMissing}
                onChange={(e) => setDateMissing(e.target.value as "include" | "exclude")}
                className={inputClass}
              >
                <option value="exclude">{t("dashboard.missing.excludeMissing")}</option>
                <option value="include">{t("dashboard.missing.includeMissing")}</option>
              </select>
            </label>
          </>
        )}

        {activeKind === "missing" && (
          <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
            <span>{t("dashboard.missingMode")}</span>
            <select
              value={missingMode}
              onChange={(e) => setMissingMode(e.target.value as typeof missingMode)}
              className={inputClass}
            >
              <option value="excludeMissing">{t("dashboard.missing.excludeMissing")}</option>
              <option value="includeMissing">{t("dashboard.missing.includeMissing")}</option>
              <option value="missingOnly">{t("dashboard.missing.missingOnly")}</option>
            </select>
          </label>
        )}

        {activeKind === "topN" && (
          <>
            <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
              <span>{t("dashboard.measure")}</span>
              <select
                data-filter-measure
                value={measure}
                onChange={(e) => setMeasure(e.target.value)}
                className={inputClass}
              >
                {numericColumns.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
              <span>{t("dashboard.topN")}</span>
              <input
                type="number"
                data-filter-topn
                min={1}
                max={1000}
                value={n}
                onChange={(e) => setN(e.target.value)}
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
              <span>{t("dashboard.direction")}</span>
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value as "top" | "bottom")}
                className={inputClass}
              >
                <option value="top">{t("dashboard.top")}</option>
                <option value="bottom">{t("dashboard.bottom")}</option>
              </select>
            </label>
          </>
        )}

        <button
          type="button"
          data-filter-add
          onClick={addFilter}
          className="clay clay-pressable clay-solid-accent text-white px-3 py-1.5 font-semibold"
        >
          {t("dashboard.addFilter")}
        </button>
      </div>

      {error && (
        <p role="alert" className="text-red-600 dark:text-red-300">{error}</p>
      )}

      {dashboard.filters.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {dashboard.filters.map((filter) => (
            <li
              key={filter.id}
              className="clay-inset flex items-center gap-2 px-2 py-1.5 text-[11px] text-[var(--color-text)]"
            >
              <input
                type="checkbox"
                checked={filter.enabled}
                aria-label={t("dashboard.toggleFilter")}
                onChange={(e) => toggleFilter(filter.id, e.target.checked)}
              />
              <span className="break-all max-w-[16rem]">{filterSummary(filter)}</span>
              <button
                type="button"
                aria-label={t("dashboard.removeFilter")}
                onClick={() => removeFilter(filter.id)}
                className="text-[var(--color-text-muted)] hover:text-red-500 px-1"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
