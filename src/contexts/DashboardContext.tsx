import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { ParsedCsv } from "../lib/csv";
import type {
  ActiveDataset,
  Dashboard,
  DashboardCard,
  DashboardFilter,
  DashboardState,
} from "../lib/dashboardTypes";
import { createActiveDataset } from "../lib/dashboardProvenance";
import {
  addCardInState,
  appendImportedDashboards,
  clearDashboardInState,
  createDashboardInState,
  createInitialDashboardState,
  deleteDashboardInState,
  duplicateDashboardInState,
  moveCardInState,
  removeCardInState,
  renameDashboardInState,
  resetFiltersInState,
  resizeCardInState,
  setActiveDashboardInState,
  setActiveDatasetInState,
  setFiltersInState,
  updateCardInState,
  type AddCardResult,
  type CardPatch,
} from "../lib/dashboardState";

interface DashboardContextValue {
  state: DashboardState;
  dashboards: Dashboard[];
  activeDashboard: Dashboard | null;
  activeDataset: ActiveDataset | null;
  registerDataset: (parsed: ParsedCsv, revision?: number) => ActiveDataset;
  clearActiveDataset: () => void;
  createDashboard: (name?: string) => { ok: boolean; dashboard?: Dashboard; reason?: string };
  renameDashboard: (id: string, name: string) => void;
  duplicateDashboard: (id: string) => { ok: boolean; reason?: string };
  deleteDashboard: (id: string) => void;
  selectDashboard: (id: string) => void;
  clearDashboard: (id: string) => void;
  addCard: (dashboardId: string | null, card: DashboardCard) => AddCardResult;
  removeCard: (dashboardId: string, cardId: string) => void;
  updateCard: (dashboardId: string, cardId: string, patch: CardPatch) => void;
  moveCard: (dashboardId: string, cardId: string, toIndex: number) => void;
  resizeCard: (dashboardId: string, cardId: string, size: "sm" | "md" | "lg") => void;
  setFilters: (dashboardId: string, filters: DashboardFilter[]) => void;
  resetFilters: (dashboardId: string) => void;
  importDashboards: (dashboards: Dashboard[]) => { added: number; reason?: string };
}

const DashboardContext = createContext<DashboardContextValue | null>(null);

export function DashboardProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DashboardState>(createInitialDashboardState);
  const stateRef = useRef(state);
  const revisionRef = useRef(0);

  const commit = useCallback((next: DashboardState): DashboardState => {
    stateRef.current = next;
    setState(next);
    return next;
  }, []);

  const registerDataset = useCallback(
    (parsed: ParsedCsv, revision?: number): ActiveDataset => {
      revisionRef.current = revision ?? revisionRef.current + 1;
      const dataset = createActiveDataset(parsed, revisionRef.current);
      commit(setActiveDatasetInState(stateRef.current, dataset));
      return dataset;
    },
    [commit]
  );

  const clearActiveDataset = useCallback(() => {
    revisionRef.current += 1;
    commit(setActiveDatasetInState(stateRef.current, null));
  }, [commit]);

  const createDashboard = useCallback(
    (name?: string) => {
      const next = createDashboardInState(stateRef.current, name);
      if (!next.dashboard) return { ok: false, reason: next.reason };
      commit(next.state);
      return { ok: true, dashboard: next.dashboard };
    },
    [commit]
  );

  const renameDashboard = useCallback(
    (id: string, name: string) => {
      commit(renameDashboardInState(stateRef.current, id, name));
    },
    [commit]
  );

  const duplicateDashboard = useCallback(
    (id: string) => {
      const next = duplicateDashboardInState(stateRef.current, id);
      if (!next.dashboard) return { ok: false, reason: next.reason };
      commit(next.state);
      return { ok: true };
    },
    [commit]
  );

  const deleteDashboard = useCallback(
    (id: string) => {
      commit(deleteDashboardInState(stateRef.current, id));
    },
    [commit]
  );

  const selectDashboard = useCallback(
    (id: string) => {
      commit(setActiveDashboardInState(stateRef.current, id));
    },
    [commit]
  );

  const clearDashboard = useCallback(
    (id: string) => {
      commit(clearDashboardInState(stateRef.current, id));
    },
    [commit]
  );

  const addCard = useCallback(
    (dashboardId: string | null, card: DashboardCard): AddCardResult => {
      const result = addCardInState(stateRef.current, dashboardId, card);
      if (result.state !== stateRef.current) commit(result.state);
      return result;
    },
    [commit]
  );

  const removeCard = useCallback(
    (dashboardId: string, cardId: string) => {
      commit(removeCardInState(stateRef.current, dashboardId, cardId));
    },
    [commit]
  );

  const updateCard = useCallback(
    (dashboardId: string, cardId: string, patch: CardPatch) => {
      commit(updateCardInState(stateRef.current, dashboardId, cardId, patch));
    },
    [commit]
  );

  const moveCard = useCallback(
    (dashboardId: string, cardId: string, toIndex: number) => {
      commit(moveCardInState(stateRef.current, dashboardId, cardId, toIndex));
    },
    [commit]
  );

  const resizeCard = useCallback(
    (dashboardId: string, cardId: string, size: "sm" | "md" | "lg") => {
      commit(resizeCardInState(stateRef.current, dashboardId, cardId, size));
    },
    [commit]
  );

  const setFilters = useCallback(
    (dashboardId: string, filters: DashboardFilter[]) => {
      commit(setFiltersInState(stateRef.current, dashboardId, filters));
    },
    [commit]
  );

  const resetFilters = useCallback(
    (dashboardId: string) => {
      commit(resetFiltersInState(stateRef.current, dashboardId));
    },
    [commit]
  );

  const importDashboards = useCallback(
    (dashboards: Dashboard[]) => {
      const next = appendImportedDashboards(stateRef.current, dashboards);
      if (next.state !== stateRef.current) commit(next.state);
      return { added: next.added, reason: next.reason };
    },
    [commit]
  );

  const value = useMemo<DashboardContextValue>(() => {
    const activeDashboard =
      state.dashboards.find((d) => d.id === state.activeDashboardId) ?? null;
    return {
      state,
      dashboards: state.dashboards,
      activeDashboard,
      activeDataset: state.activeDataset,
      registerDataset,
      clearActiveDataset,
      createDashboard,
      renameDashboard,
      duplicateDashboard,
      deleteDashboard,
      selectDashboard,
      clearDashboard,
      addCard,
      removeCard,
      updateCard,
      moveCard,
      resizeCard,
      setFilters,
      resetFilters,
      importDashboards,
    };
  }, [
    state,
    registerDataset,
    clearActiveDataset,
    createDashboard,
    renameDashboard,
    duplicateDashboard,
    deleteDashboard,
    selectDashboard,
    clearDashboard,
    addCard,
    removeCard,
    updateCard,
    moveCard,
    resizeCard,
    setFilters,
    resetFilters,
    importDashboards,
  ]);

  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}

// oxlint-disable-next-line react/only-export-components -- hook shares the provider's private context.
export function useDashboard(): DashboardContextValue {
  const ctx = useContext(DashboardContext);
  if (!ctx) throw new Error("useDashboard must be used inside DashboardProvider");
  return ctx;
}
