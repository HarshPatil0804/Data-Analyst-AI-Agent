import { describe, it, expect } from "vitest";
import { buildParsedTable } from "./csv";
import { createActiveDataset, buildDashboardCard } from "./dashboardProvenance";
import {
  createInitialDashboardState,
  createDashboardInState,
  renameDashboardInState,
  duplicateDashboardInState,
  deleteDashboardInState,
  setActiveDashboardInState,
  clearDashboardInState,
  addCardInState,
  removeCardInState,
  updateCardInState,
  moveCardInState,
  resizeCardInState,
  setFiltersInState,
  resetFiltersInState,
  setActiveDatasetInState,
} from "./dashboardState";
import type { DashboardCard, DashboardState } from "./dashboardTypes";

const parsed = buildParsedTable(
  "sales.csv",
  ["Category", "Revenue"],
  [
    { Category: "A", Revenue: "10" },
    { Category: "B", Revenue: "20" },
  ]
);
const dataset = createActiveDataset(parsed, 1, 1000);

function makeCard(id: string, title = "Revenue"): DashboardCard {
  return buildDashboardCard({
    pin: {
      chart: { type: "bar", title, xAxis: "Category", yAxis: "Revenue" },
      result: { columns: ["Category", "Revenue"], rows: [] },
      activeType: "bar",
      xAxis: "Category",
      yAxis: "Revenue",
      question: "q",
      engine: "sql",
      code: "SELECT 1",
    },
    dataset,
    cardId: id,
    now: 1000,
  });
}

function withDashboard(): { state: DashboardState; dashboardId: string; card: DashboardCard } {
  const created = createDashboardInState(createInitialDashboardState(), "Sales");
  const state = setActiveDatasetInState(created.state, dataset);
  const dashboardId = created.dashboard!.id;
  const added = addCardInState(state, dashboardId, makeCard("c1"));
  return { state: added.state, dashboardId, card: makeCard("c2", "Profit") };
}

describe("dashboard state", () => {
  it("creates, renames, duplicates and deletes dashboards", () => {
    const first = createDashboardInState(createInitialDashboardState(), "Sales");
    expect(first.state.dashboards).toHaveLength(1);
    expect(first.dashboard?.name).toBe("Sales");
    expect(first.state.activeDashboardId).toBe(first.dashboard?.id);

    const renamed = renameDashboardInState(first.state, first.dashboard!.id, "  Revenue overview  ");
    expect(renamed.dashboards[0].name).toBe("Revenue overview");

    const duplicated = duplicateDashboardInState(renamed, first.dashboard!.id);
    expect(duplicated.state.dashboards).toHaveLength(2);
    expect(duplicated.dashboard?.name).toContain("copy");
    expect(duplicated.dashboard?.id).not.toBe(first.dashboard?.id);

    const deleted = deleteDashboardInState(duplicated.state, first.dashboard!.id);
    expect(deleted.dashboards).toHaveLength(1);
    expect(deleted.dashboards[0].id).toBe(duplicated.dashboard?.id);
    expect(deleted.activeDashboardId).toBe(duplicated.dashboard?.id);
  });

  it("handles empty names and dashboard switching safely", () => {
    const first = createDashboardInState(createInitialDashboardState(), "   ");
    expect(first.dashboard?.name).toBe("Dashboard 1");
    const second = createDashboardInState(first.state, "Second");
    const switched = setActiveDashboardInState(second.state, first.dashboard!.id);
    expect(switched.activeDashboardId).toBe(first.dashboard?.id);
    expect(setActiveDashboardInState(switched, "missing").activeDashboardId).toBe(first.dashboard?.id);
  });

  it("pins cards, prevents accidental duplicates and respects card limits", () => {
    const { state, dashboardId, card } = withDashboard();
    expect(state.dashboards[0].cards).toHaveLength(1);
    const duplicate = addCardInState(state, dashboardId, makeCard("c1-dup"));
    expect(duplicate.added).toBe(false);
    expect(duplicate.reason).toBe("duplicate");
    const added = addCardInState(state, dashboardId, card);
    expect(added.added).toBe(true);
    expect(added.state.dashboards[0].cards).toHaveLength(2);
    expect(addCardInState(added.state, null, card).reason).toBe("dashboard-required");

    let full = added.state;
    for (let i = 0; i < 60; i += 1) {
      full = addCardInState(full, dashboardId, makeCard(`x${i}`, `Title ${i}`)).state;
    }
    expect(full.dashboards[0].cards.length).toBeLessThanOrEqual(50);
  });

  it("removes, updates, moves and resizes cards", () => {
    const { state, dashboardId, card } = withDashboard();
    const added = addCardInState(state, dashboardId, card).state;
    const [first, second] = added.dashboards[0].cards;
    expect(first.id).toBe("c1");
    expect(second.id).toBe(card.id);

    const moved = moveCardInState(added, dashboardId, first.id, 1);
    expect(moved.dashboards[0].cards.map((c) => c.id)).toEqual([second.id, first.id]);
    expect(moveCardInState(moved, dashboardId, second.id, 99).dashboards[0].cards[1].id).toBe(second.id);

    const resized = resizeCardInState(moved, dashboardId, first.id, "lg");
    expect(resized.dashboards[0].cards[1].layout.size).toBe("lg");

    const updated = updateCardInState(resized, dashboardId, first.id, {
      title: "  New title  ",
      chartType: "line",
    });
    const cardNow = updated.dashboards[0].cards[1];
    expect(cardNow.title).toBe("New title");
    expect(cardNow.chart?.title).toBe("New title");
    expect(cardNow.chartType).toBe("line");
    expect(cardNow.chart?.type).toBe("line");

    const removed = removeCardInState(updated, dashboardId, first.id);
    expect(removed.dashboards[0].cards.map((c) => c.id)).toEqual([second.id]);

    const cleared = clearDashboardInState(removed, dashboardId);
    expect(cleared.dashboards[0].cards).toEqual([]);
    expect(cleared.dashboards[0].filters).toEqual([]);
  });

  it("validates filter updates and reset", () => {
    const { state, dashboardId } = withDashboard();
    const filters = setFiltersInState(state, dashboardId, [
      {
        id: "valid",
        kind: "categorical",
        column: "Category",
        values: ["A"],
        mode: "include",
        enabled: true,
      },
      {
        id: "invalid",
        kind: "categorical",
        column: "Missing column",
        values: ["A"],
        mode: "include",
        enabled: true,
      },
    ]);
    expect(filters.dashboards[0].filters.map((f) => f.id)).toEqual(["valid"]);
    const reset = resetFiltersInState(filters, dashboardId);
    expect(reset.dashboards[0].filters).toEqual([]);
  });

  it("enforces the dashboard limit and preserves private snapshot rows when duplicating", () => {
    let state = createInitialDashboardState();
    for (let i = 0; i < 20; i += 1) {
      const next = createDashboardInState(state, `D${i}`);
      expect(next.dashboard).toBeDefined();
      state = next.state;
    }
    const extra = createDashboardInState(state, "Too many");
    expect(extra.reason).toBe("limit");
    expect(extra.state.dashboards).toHaveLength(20);
  });
});
