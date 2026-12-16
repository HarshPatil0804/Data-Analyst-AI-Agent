import type { DashboardFilter } from "./dashboardTypes";

export type FilterSummaryTranslate = (key: string) => string;

/** Shared human-readable filter summary used by the filter bar, print view and PNG export. */
export function formatFilterSummary(
  filter: DashboardFilter,
  t: FilterSummaryTranslate,
  formatValue: (value: unknown) => string
): string {
  if (filter.kind === "categorical" || filter.kind === "geo") {
    const shown = filter.values.slice(0, 3).join(", ");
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
