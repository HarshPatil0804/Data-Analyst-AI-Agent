import type {
  ActiveDataset,
  CardChartType,
  Dashboard,
  DashboardCard,
  DashboardFilter,
  DashboardState,
} from "./dashboardTypes";
import {
  MAX_CARDS_PER_DASHBOARD,
  MAX_DASHBOARD_FILTERS,
  MAX_DASHBOARDS,
} from "./dashboardTypes";
import { cardFingerprint, nextDashboardId } from "./dashboardProvenance";
import { clearDashboardCache, isFilterValid } from "./dashboardEngine";

export function createInitialDashboardState(): DashboardState {
  return { dashboards: [], activeDashboardId: null, activeDataset: null };
}

function cleanName(name: string, fallback: string): string {
  const trimmed = name.trim().slice(0, 100);
  return trimmed || fallback;
}

function uniqueDashboardName(dashboards: Dashboard[], base: string): string {
  const existing = new Set(dashboards.map((d) => d.name.toLowerCase()));
  if (!existing.has(base.toLowerCase())) return base;
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${base} (${i})`;
    if (!existing.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} (${Date.now()})`;
}

function touch(dashboard: Dashboard, now: number): Dashboard {
  return { ...dashboard, updatedAt: now };
}

export function createDashboardInState(
  state: DashboardState,
  name?: string,
  now = Date.now()
): { state: DashboardState; dashboard?: Dashboard; reason?: "limit" } {
  if (state.dashboards.length >= MAX_DASHBOARDS) {
    return { state, reason: "limit" };
  }
  const base = cleanName(name ?? "", `Dashboard ${state.dashboards.length + 1}`);
  const dashboard: Dashboard = {
    id: nextDashboardId("dash"),
    name: uniqueDashboardName(state.dashboards, base),
    cards: [],
    filters: [],
    createdAt: now,
    updatedAt: now,
  };
  return {
    state: {
      ...state,
      dashboards: [...state.dashboards, dashboard],
      activeDashboardId: dashboard.id,
    },
    dashboard,
  };
}

export function renameDashboardInState(
  state: DashboardState,
  dashboardId: string,
  name: string,
  now = Date.now()
): DashboardState {
  const cleaned = cleanName(name, "Dashboard");
  return {
    ...state,
    dashboards: state.dashboards.map((d) =>
      d.id === dashboardId ? touch({ ...d, name: cleaned }, now) : d
    ),
  };
}

export function duplicateDashboardInState(
  state: DashboardState,
  dashboardId: string,
  now = Date.now()
): { state: DashboardState; dashboard?: Dashboard; reason?: "limit" | "not-found" } {
  if (state.dashboards.length >= MAX_DASHBOARDS) return { state, reason: "limit" };
  const source = state.dashboards.find((d) => d.id === dashboardId);
  if (!source) return { state, reason: "not-found" };
  const copy: Dashboard = {
    id: nextDashboardId("dash"),
    name: uniqueDashboardName(state.dashboards, `${source.name} copy`),
    cards: source.cards.map((card) => ({
      ...card,
      id: nextDashboardId("card"),
      ...(card.drill ? { drill: { ...card.drill, hierarchy: [...card.drill.hierarchy] } } : {}),
      layout: { ...card.layout },
      ...(card.comparison ? { comparison: { ...card.comparison } } : {}),
      ...(card.target ? { target: { ...card.target } } : {}),
      provenance: { ...card.provenance },
      snapshotResult: card.snapshotResult
        ? { columns: [...card.snapshotResult.columns], rows: card.snapshotResult.rows }
        : null,
    })),
    filters: source.filters.map((filter) => ({ ...filter })),
    createdAt: now,
    updatedAt: now,
  };
  return {
    state: {
      ...state,
      dashboards: [...state.dashboards, copy],
      activeDashboardId: copy.id,
    },
    dashboard: copy,
  };
}

export function deleteDashboardInState(
  state: DashboardState,
  dashboardId: string
): DashboardState {
  const remaining = state.dashboards.filter((d) => d.id !== dashboardId);
  if (remaining.length === state.dashboards.length) return state;
  const activeDashboardId =
    state.activeDashboardId === dashboardId
      ? (remaining[0]?.id ?? null)
      : state.activeDashboardId;
  return { ...state, dashboards: remaining, activeDashboardId };
}

export function setActiveDashboardInState(
  state: DashboardState,
  dashboardId: string
): DashboardState {
  if (!state.dashboards.some((d) => d.id === dashboardId)) return state;
  return { ...state, activeDashboardId: dashboardId };
}

export function clearDashboardInState(
  state: DashboardState,
  dashboardId: string,
  now = Date.now()
): DashboardState {
  return {
    ...state,
    dashboards: state.dashboards.map((d) =>
      d.id === dashboardId ? touch({ ...d, cards: [], filters: [] }, now) : d
    ),
  };
}

export interface AddCardResult {
  state: DashboardState;
  added: boolean;
  reason?: "duplicate" | "limit" | "dashboard-required" | "card-limit";
  cardId?: string;
}

export function addCardInState(
  state: DashboardState,
  dashboardId: string | null,
  card: DashboardCard,
  now = Date.now()
): AddCardResult {
  if (!dashboardId) return { state, added: false, reason: "dashboard-required" };
  const dashboard = state.dashboards.find((d) => d.id === dashboardId);
  if (!dashboard) return { state, added: false, reason: "dashboard-required" };
  if (dashboard.cards.length >= MAX_CARDS_PER_DASHBOARD) {
    return { state, added: false, reason: "card-limit" };
  }
  const fingerprint = cardFingerprint(card);
  if (dashboard.cards.some((existing) => cardFingerprint(existing) === fingerprint)) {
    return { state, added: false, reason: "duplicate" };
  }
  const nextDashboard = touch(
    { ...dashboard, cards: [...dashboard.cards, card] },
    now
  );
  return {
    state: {
      ...state,
      dashboards: state.dashboards.map((d) =>
        d.id === dashboardId ? nextDashboard : d
      ),
    },
    added: true,
    cardId: card.id,
  };
}

export function removeCardInState(
  state: DashboardState,
  dashboardId: string,
  cardId: string,
  now = Date.now()
): DashboardState {
  return {
    ...state,
    dashboards: state.dashboards.map((d) =>
      d.id === dashboardId
        ? touch({ ...d, cards: d.cards.filter((c) => c.id !== cardId) }, now)
        : d
    ),
  };
}

export interface CardPatch {
  title?: string;
  chartType?: CardChartType;
  layout?: { size: "sm" | "md" | "lg" };
  plan?: DashboardCard["plan"];
  drill?: DashboardCard["drill"] | null;
  geo?: DashboardCard["geo"];
  comparison?: DashboardCard["comparison"] | null;
  target?: DashboardCard["target"] | null;
}

export function updateCardInState(
  state: DashboardState,
  dashboardId: string,
  cardId: string,
  patch: CardPatch,
  now = Date.now()
): DashboardState {
  return {
    ...state,
    dashboards: state.dashboards.map((d) => {
      if (d.id !== dashboardId) return d;
      return touch(
        {
          ...d,
          cards: d.cards.map((card) => {
            if (card.id !== cardId) return card;
            const next: DashboardCard = { ...card };
            if (patch.title !== undefined) {
              const title = patch.title.trim().slice(0, 200);
              if (title) {
                next.title = title;
                if (next.chart) next.chart = { ...next.chart, title };
              }
            }
            if (patch.chartType !== undefined && patch.chartType !== "none") {
              next.chartType = patch.chartType;
              if (next.chart)               next.chart = {
                ...next.chart,
                type: patch.chartType === "table" ? "none" : patch.chartType,
              };
            }
            if (patch.layout && ["sm", "md", "lg"].includes(patch.layout.size)) {
              next.layout = { size: patch.layout.size };
            }
            if (patch.plan) next.plan = patch.plan;
            if (patch.drill !== undefined) {
              if (patch.drill === null) delete next.drill;
              else next.drill = patch.drill;
            }
            if (patch.geo !== undefined) next.geo = patch.geo;
            if (patch.comparison !== undefined) {
              if (patch.comparison === null) delete next.comparison;
              else next.comparison = { ...patch.comparison };
            }
            if (patch.target !== undefined) {
              if (patch.target === null) delete next.target;
              else next.target = { ...patch.target };
            }
            return next;
          }),
        },
        now
      );
    }),
  };
}

export function moveCardInState(
  state: DashboardState,
  dashboardId: string,
  cardId: string,
  toIndex: number,
  now = Date.now()
): DashboardState {
  return {
    ...state,
    dashboards: state.dashboards.map((d) => {
      if (d.id !== dashboardId) return d;
      const from = d.cards.findIndex((c) => c.id === cardId);
      if (from < 0) return d;
      const clamped = Math.max(0, Math.min(d.cards.length - 1, toIndex));
      if (clamped === from) return d;
      const cards = [...d.cards];
      const [moved] = cards.splice(from, 1);
      cards.splice(clamped, 0, moved);
      return touch({ ...d, cards }, now);
    }),
  };
}

export function resizeCardInState(
  state: DashboardState,
  dashboardId: string,
  cardId: string,
  size: "sm" | "md" | "lg",
  now = Date.now()
): DashboardState {
  return updateCardInState(state, dashboardId, cardId, { layout: { size } }, now);
}

export function setFiltersInState(
  state: DashboardState,
  dashboardId: string,
  filters: DashboardFilter[],
  now = Date.now()
): DashboardState {
  const columns = state.activeDataset?.revision.columns ?? [];
  const valid = filters
    .filter((filter) => columns.length === 0 || isFilterValid(filter, columns))
    .slice(0, MAX_DASHBOARD_FILTERS);
  clearDashboardCache();
  return {
    ...state,
    dashboards: state.dashboards.map((d) =>
      d.id === dashboardId ? touch({ ...d, filters: valid }, now) : d
    ),
  };
}

export function resetFiltersInState(
  state: DashboardState,
  dashboardId: string,
  now = Date.now()
): DashboardState {
  return setFiltersInState(state, dashboardId, [], now);
}

export function setActiveDatasetInState(
  state: DashboardState,
  dataset: ActiveDataset | null
): DashboardState {
  clearDashboardCache();
  return { ...state, activeDataset: dataset };
}

export function appendImportedDashboards(
  state: DashboardState,
  imported: Dashboard[],
  now = Date.now()
): { state: DashboardState; added: number; reason?: "limit" } {
  const room = MAX_DASHBOARDS - state.dashboards.length;
  if (room <= 0) return { state, added: 0, reason: "limit" };
  const accepted = imported.slice(0, room).map((d) => ({
    ...d,
    id: nextDashboardId("dash"),
    name: uniqueDashboardName(state.dashboards, cleanName(d.name, "Imported dashboard")),
    cards: d.cards.map((card) => ({ ...card, id: nextDashboardId("card") })),
    createdAt: now,
    updatedAt: now,
  }));
  if (accepted.length === 0) return { state, added: 0 };
  return {
    state: {
      ...state,
      dashboards: [...state.dashboards, ...accepted],
      activeDashboardId: accepted[0].id,
    },
    added: accepted.length,
  };
}
