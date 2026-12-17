import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Navbar } from "../components/Navbar";
import { DashboardFilterBar } from "../components/DashboardFilterBar";
import { DashboardCardView } from "../components/DashboardCardView";
import { useDashboard } from "../contexts/DashboardContext";
import type { CardPatch } from "../lib/dashboardState";
import type { DashboardFilter } from "../lib/dashboardTypes";
import { MAX_IMPORT_BYTES } from "../lib/dashboardTypes";
import {
  importDashboardConfig,
  serializeDashboardConfig,
  type ImportErrorCode,
} from "../lib/dashboardIO";
import { regionLevel } from "../lib/geoFields";
import { formatFilterSummary } from "../lib/dashboardFormat";
import { useLanguage } from "../contexts/LanguageContext";
import {
  DashboardExportError,
  exportDashboardPng,
  type DashboardExportErrorCode,
} from "../lib/dashboardExport";

type ConfirmAction = { kind: "delete" | "clear"; dashboardId: string; name: string };

export default function DashboardPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    state,
    dashboards,
    activeDashboard,
    activeDataset,
    createDashboard,
    renameDashboard,
    duplicateDashboard,
    deleteDashboard,
    selectDashboard,
    clearDashboard,
    removeCard,
    updateCard,
    moveCard,
    resizeCard,
    setFilters,
    resetFilters,
    importDashboards,
  } = useDashboard();

  const [notice, setNotice] = useState<string | null>(null);
  const [seedError, setSeedError] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);
  const [presentationMode, setPresentationMode] = useState(false);
  const [exportingImage, setExportingImage] = useState(false);
  const [printMode, setPrintMode] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const exportRootRef = useRef<HTMLElement | null>(null);
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);
  const confirmCancelRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const { formatValue } = useLanguage();

  useEffect(() => {
    const before = () => setPrintMode(true);
    const after = () => setPrintMode(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);

  useEffect(() => {
    if (!confirm) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => confirmCancelRef.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setConfirm(null);
        return;
      }
      if (event.key !== "Tab") return;
      const root = confirmDialogRef.current;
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
      previousFocusRef.current?.focus?.();
    };
  }, [confirm]);

  const cardsById = useMemo(() => {
    const map = new Map<string, { title: string; index: number }>();
    activeDashboard?.cards.forEach((card, index) => {
      map.set(card.id, { title: card.title, index });
    });
    return map;
  }, [activeDashboard]);

  function handleNavigate(id: string) {
    if (id === "top") {
      navigate("/");
      return;
    }
    navigate("/app");
  }

  const showNotice = useCallback((message: string) => {
    setNotice(message);
  }, []);

  const handleCrossFilter = useCallback(
    (_cardId: string, column: string, value: string) => {
      if (!activeDashboard || !activeDataset) return;
      const id = `cross:${column}`;
      const existing = activeDashboard.filters.find((f) => f.id === id);
      if (
        existing &&
        (existing.kind === "categorical" || existing.kind === "geo") &&
        existing.enabled &&
        existing.values.length === 1 &&
        existing.values[0] === value &&
        existing.mode === "include"
      ) {
        setFilters(
          activeDashboard.id,
          activeDashboard.filters.filter((f) => f.id !== id)
        );
        showNotice(t("dashboard.crossFilterCleared"));
        return;
      }
      const isGeographic = Boolean(regionLevel(column));
      const nextFilter: DashboardFilter = {
        id,
        kind: isGeographic ? "geo" : "categorical",
        column,
        values: [value],
        mode: "include",
        includeMissing: false,
        enabled: true,
      };
      setFilters(activeDashboard.id, [
        ...activeDashboard.filters.filter((f) => f.id !== id),
        nextFilter,
      ]);
      showNotice(t("dashboard.crossFilterApplied", { column, value }));
    },
    [activeDashboard, activeDataset, setFilters, showNotice, t]
  );

  function handleCreateDashboard() {
    const result = createDashboard(newName.trim() || undefined);
    if (!result.ok) {
      setSeedError(
        result.reason === "limit"
          ? t("dashboard.dashboardLimit")
          : t("dashboard.createFailed")
      );
      return;
    }
    setNewName("");
    setShowNew(false);
    setSeedError(null);
    setNotice(t("dashboard.created"));
  }

  function handleDuplicate() {
    if (!activeDashboard) return;
    const result = duplicateDashboard(activeDashboard.id);
    if (!result.ok) {
      setSeedError(
        result.reason === "limit"
          ? t("dashboard.dashboardLimit")
          : t("dashboard.duplicateFailed")
      );
      return;
    }
    setSeedError(null);
    setNotice(t("dashboard.duplicated"));
  }

  function confirmAction() {
    if (!confirm) return;
    if (confirm.kind === "delete") {
      deleteDashboard(confirm.dashboardId);
      setNotice(t("dashboard.deleted"));
    } else {
      clearDashboard(confirm.dashboardId);
      setNotice(t("dashboard.cleared"));
    }
    setConfirm(null);
  }

  const activeFilterSummaries = useMemo(
    () =>
      (activeDashboard?.filters ?? [])
        .filter((filter) => filter.enabled)
        .map((filter) => formatFilterSummary(filter, t, formatValue)),
    [activeDashboard, t, formatValue]
  );

  async function handleExportDashboardImage() {
    if (!activeDashboard || !exportRootRef.current || exportingImage) return;
    setExportingImage(true);
    setSeedError(null);
    const metaLines = [
      `${t("dashboard.exportedAt")}: ${new Date().toLocaleString()}`,
      activeDataset
        ? `${t("dashboard.dataset")}: ${activeDataset.identity.name} · ${activeDataset.revision.rowCount} ${t("dashboard.rows")} · ${t("dashboard.revision")} ${activeDataset.revision.revision}`
        : t("dashboard.noDatasetExport"),
      activeFilterSummaries.length > 0
        ? `${t("dashboard.filters")}: ${activeFilterSummaries.join(" · ")}`
        : t("dashboard.noActiveFilters"),
      t("dashboard.sessionOnlyNote"),
    ];
    try {
      await exportDashboardPng(exportRootRef.current, {
        title: activeDashboard.name,
        metaLines,
      });
      setNotice(t("dashboard.imageExported"));
    } catch (error) {
      const code: DashboardExportErrorCode =
        error instanceof DashboardExportError ? error.code : "failed";
      setSeedError(t("dashboard.exportError." + code));
    } finally {
      setExportingImage(false);
    }
  }

  function handleExportConfig() {
    const json = serializeDashboardConfig(state, {
      includeSnapshots: false,
      includeSessionGeoJson: false,
    });
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "dashboard-config.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setNotice(t("dashboard.exported"));
  }

  async function handleImportFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setSeedError(t("dashboard.importError.file-too-large"));
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      setSeedError(t("dashboard.importError.invalid-json"));
      return;
    }
    const result = importDashboardConfig(text);
    if (!result.ok) {
      setSeedError(t("dashboard.importError." + (result.code as ImportErrorCode)));
      return;
    }
    const merged = importDashboards(result.dashboards);
    if (merged.added === 0) {
      setSeedError(
        merged.reason === "limit"
          ? t("dashboard.dashboardLimit")
          : t("dashboard.importFailed")
      );
      return;
    }
    setSeedError(null);
    setNotice(t("dashboard.imported", { count: merged.added }));
  }

  const activeDashboardId = activeDashboard?.id ?? null;
  const handleUpdateCard = useCallback(
    (cardId: string, patch: CardPatch) => {
      if (activeDashboardId) updateCard(activeDashboardId, cardId, patch);
    },
    [activeDashboardId, updateCard]
  );

  const handleMoveCard = useCallback(
    (cardId: string, toIndex: number) => {
      if (activeDashboardId) moveCard(activeDashboardId, cardId, toIndex);
    },
    [activeDashboardId, moveCard]
  );

  const handleResizeCard = useCallback(
    (cardId: string, size: "sm" | "md" | "lg") => {
      if (activeDashboardId) resizeCard(activeDashboardId, cardId, size);
    },
    [activeDashboardId, resizeCard]
  );

  const handleRemoveCard = useCallback(
    (cardId: string) => {
      if (!activeDashboardId) return;
      const removed = cardsById.get(cardId);
      removeCard(activeDashboardId, cardId);
      setNotice(t("dashboard.cardRemoved", { title: removed?.title ?? "" }));
    },
    [activeDashboardId, cardsById, removeCard, t]
  );

  const staleCards = activeDashboard
    ? activeDashboard.cards.filter(
        (card) =>
          !activeDataset ||
          card.provenance.datasetId !== activeDataset.identity.id ||
          card.provenance.datasetRevision !== activeDataset.revision.revision
      ).length
    : 0;

  return (
    <div className="min-h-screen flex flex-col items-center px-4 py-4 gap-4 print:p-0">
      <div className="print:hidden">
        <Navbar onNavigate={handleNavigate} variant="tool" />
      </div>

      <main className="w-full max-w-6xl flex flex-col gap-4">
        <header className="flex flex-col gap-3 print:hidden">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h1 className="text-2xl font-semibold text-[var(--color-text)]">
                {t("nav.dashboard")}
              </h1>
              <p className="text-xs text-[var(--color-text-muted)] mt-1">
                {t("dashboard.subtitle")}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap print:hidden">
              <Link
                to="/app"
                className="clay clay-pressable px-3 py-1.5 text-xs font-medium text-[var(--color-text)]"
              >
                {t("dashboard.backToTool")}
              </Link>
              <button
                type="button"
                onClick={() => setPresentationMode((v) => !v)}
                className="clay clay-pressable px-3 py-1.5 text-xs font-medium text-[var(--color-text)]"
              >
                {presentationMode ? t("dashboard.exitPresentation") : t("dashboard.presentation")}
              </button>
              <button
                type="button"
                data-export-dashboard-image
                onClick={() => void handleExportDashboardImage()}
                disabled={!activeDashboard || activeDashboard.cards.length === 0 || exportingImage}
                className="clay clay-pressable px-3 py-1.5 text-xs font-medium text-[var(--color-text)] disabled:opacity-40"
              >
                {exportingImage ? t("dashboard.exportingImage") : t("dashboard.exportImage")}
              </button>
              <button
                type="button"
                data-print-dashboard
                onClick={() => window.print()}
                disabled={!activeDashboard || activeDashboard.cards.length === 0}
                className="clay clay-pressable px-3 py-1.5 text-xs font-medium text-[var(--color-text)] disabled:opacity-40"
              >
                {t("dashboard.print")}
              </button>
            </div>
          </div>

          <p className="text-[11px] text-[var(--color-text-muted)]">
            {t("dashboard.sessionOnlyNote")}
          </p>

          {!presentationMode && (
            <div className="clay p-3 flex flex-wrap items-center gap-2 print:hidden">
              <label className="flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
                {t("dashboard.currentDashboard")}
                <select
                  aria-label={t("dashboard.currentDashboard")}
                  value={activeDashboard?.id ?? ""}
                  onChange={(e) => {
                    if (e.target.value) selectDashboard(e.target.value);
                    setSeedError(null);
                    setNotice(null);
                  }}
                  disabled={dashboards.length === 0}
                  className="clay-inset px-2 py-1.5 text-xs bg-[var(--color-surface)] text-[var(--color-text)] max-w-[14rem]"
                >
                  {dashboards.length === 0 && <option value="">{t("dashboard.none")}</option>}
                  {dashboards.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </label>

              {activeDashboard && !editingName && (
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(activeDashboard.name);
                    setEditingName(true);
                  }}
                  className="clay clay-pressable px-2.5 py-1.5 text-xs"
                >
                  {t("dashboard.rename")}
                </button>
              )}
              {activeDashboard && editingName && (
                <span className="flex items-center gap-1.5">
                  <input
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    maxLength={100}
                    aria-label={t("dashboard.dashboardName")}
                    className="clay-inset px-2 py-1.5 text-xs text-[var(--color-text)]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      renameDashboard(activeDashboard.id, nameDraft);
                      setEditingName(false);
                      setNotice(t("dashboard.renamed"));
                    }}
                    className="clay clay-pressable px-2.5 py-1.5 text-xs"
                  >
                    {t("dashboard.save")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingName(false)}
                    className="text-xs text-[var(--color-text-muted)] px-1"
                  >
                    {t("dashboard.cancel")}
                  </button>
                </span>
              )}

              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                className="clay clay-pressable px-2.5 py-1.5 text-xs"
              >
                + {t("dashboard.createDashboard")}
              </button>
              {showNew && (
                <span className="flex items-center gap-1.5">
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    maxLength={100}
                    placeholder={t("dashboard.dashboardNamePlaceholder")}
                    aria-label={t("dashboard.dashboardName")}
                    className="clay-inset px-2 py-1.5 text-xs text-[var(--color-text)] w-40"
                  />
                  <button
                    type="button"
                    onClick={handleCreateDashboard}
                    className="clay clay-pressable clay-solid-accent text-white px-2.5 py-1.5 text-xs font-semibold"
                  >
                    {t("dashboard.create")}
                  </button>
                </span>
              )}

              {activeDashboard && (
                <>
                  <button
                    type="button"
                    onClick={handleDuplicate}
                    className="clay clay-pressable px-2.5 py-1.5 text-xs"
                  >
                    {t("dashboard.duplicate")}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirm({
                        kind: "clear",
                        dashboardId: activeDashboard.id,
                        name: activeDashboard.name,
                      })
                    }
                    disabled={activeDashboard.cards.length === 0 && activeDashboard.filters.length === 0}
                    className="clay clay-pressable px-2.5 py-1.5 text-xs disabled:opacity-40"
                  >
                    {t("dashboard.clearContents")}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirm({
                        kind: "delete",
                        dashboardId: activeDashboard.id,
                        name: activeDashboard.name,
                      })
                    }
                    className="clay clay-pressable px-2.5 py-1.5 text-xs text-red-700 dark:text-red-300"
                  >
                    {t("dashboard.delete")}
                  </button>
                </>
              )}

              <span className="w-px h-5 bg-[var(--color-border)] mx-1" aria-hidden="true" />
              <button
                type="button"
                onClick={handleExportConfig}
                disabled={dashboards.length === 0}
                className="clay clay-pressable px-2.5 py-1.5 text-xs disabled:opacity-40"
              >
                {t("dashboard.exportConfig")}
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="clay clay-pressable px-2.5 py-1.5 text-xs"
              >
                {t("dashboard.importConfig")}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                aria-label={t("dashboard.importConfig")}
                onChange={(e) => {
                  void handleImportFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
          )}

          {seedError && (
            <p role="alert" className="text-xs text-red-600 dark:text-red-300">
              {seedError}
            </p>
          )}
          {notice && (
            <div role="status" className="clay-inset px-3 py-2 text-xs text-[var(--color-text)] flex items-center justify-between gap-2">
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label={t("dashboard.dismiss")}
                className="text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
              >
                ×
              </button>
            </div>
          )}
          {!activeDataset && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300">
              {t("dashboard.noDatasetWarning")}{" "}
              <Link to="/app" className="underline">{t("dashboard.uploadDataset")}</Link>
            </p>
          )}
          {activeDataset && staleCards > 0 && activeDashboard && (
            <div className="flex items-center gap-2 flex-wrap text-[11px] text-amber-700 dark:text-amber-300 print:hidden">
              <p>{t("dashboard.staleBanner", { count: staleCards })}</p>
              <button
                type="button"
                data-remove-stale-cards
                onClick={() => {
                  const staleIds = activeDashboard.cards
                    .filter(
                      (card) =>
                        card.provenance.datasetId !== activeDataset.identity.id ||
                        card.provenance.datasetRevision !== activeDataset.revision.revision
                    )
                    .map((card) => card.id);
                  staleIds.forEach((cardId) => removeCard(activeDashboard.id, cardId));
                  setNotice(t("dashboard.staleCleared"));
                }}
                className="clay clay-pressable px-2.5 py-1 text-[10px] font-semibold text-[var(--color-text)]"
              >
                {t("dashboard.removeStale")}
              </button>
            </div>
          )}
        </header>

        {activeDashboard && (
          <section className="hidden print:block mb-4 text-xs text-black" data-print-summary>
            <h2 className="text-xl font-bold">{activeDashboard.name}</h2>
            <p>{t("dashboard.exportedAt")}: {new Date().toLocaleString()}</p>
            {activeDataset && (
              <p>
                {t("dashboard.dataset")}: {activeDataset.identity.name} · {activeDataset.revision.rowCount}{" "}
                {t("dashboard.rows")} · {t("dashboard.revision")} {activeDataset.revision.revision}
              </p>
            )}
            <p>
              {t("dashboard.filters")}: {activeFilterSummaries.length > 0 ? activeFilterSummaries.join(" · ") : t("dashboard.noActiveFilters")}
            </p>
            <p>{t("dashboard.sessionOnlyNote")}</p>
            {activeDashboard.cards.some((card) => card.provenance.engine || card.provenance.datasetName) && (
              <p>
                {t("dashboard.provenance")}:{" "}
                {[...new Set(activeDashboard.cards.map((card) =>
                  [card.provenance.datasetName, card.provenance.engine, card.provenance.question].filter(Boolean).join(" · ")
                ).filter(Boolean))].join(" | ")}
              </p>
            )}
          </section>
        )}

        {!activeDashboard ? (
          <section className="clay p-8 flex flex-col items-center text-center gap-3">
            <h2 className="text-lg font-semibold text-[var(--color-text)]">
              {t("dashboard.emptyTitle")}
            </h2>
            <p className="text-sm text-[var(--color-text-muted)] max-w-xl">
              {t("dashboard.emptyBody")}
            </p>
            <div className="flex items-center gap-2 flex-wrap justify-center">
              <button
                type="button"
                onClick={() => handleCreateDashboard()}
                className="clay clay-pressable clay-solid-accent text-white px-4 py-2 text-sm font-semibold"
              >
                + {t("dashboard.createDashboard")}
              </button>
              <Link
                to="/app"
                className="clay clay-pressable px-4 py-2 text-sm text-[var(--color-text)]"
              >
                {t("dashboard.goToTool")}
              </Link>
            </div>
          </section>
        ) : (
          <>
            {!presentationMode && activeDataset && (
              <div className="print:hidden">
                <DashboardFilterBar
                  dashboard={activeDashboard}
                  dataset={activeDataset}
                  onChange={(filters) => setFilters(activeDashboard.id, filters)}
                  onReset={() => resetFilters(activeDashboard.id)}
                />
              </div>
            )}

            {activeDashboard.cards.length === 0 ? (
              <section className="clay p-8 text-center flex flex-col gap-2">
                <h2 className="text-base font-semibold text-[var(--color-text)]">
                  {t("dashboard.emptyDashboardTitle")}
                </h2>
                <p className="text-sm text-[var(--color-text-muted)]">
                  {t("dashboard.emptyDashboardBody")}
                </p>
                <div>
                  <Link to="/app" className="text-sm text-[var(--color-accent)] underline">
                    {t("dashboard.askQuestion")}
                  </Link>
                </div>
              </section>
            ) : (
              <section
                ref={exportRootRef}
                data-dashboard-export-root
                className="grid grid-cols-1 lg:grid-cols-6 gap-4 items-start print:grid-cols-2 print:gap-3"
                aria-label={t("dashboard.cards")}
              >
                {activeDashboard.cards.map((card, index) => (
                  <DashboardCardView
                    key={card.id}
                    card={card}
                    dashboard={activeDashboard}
                    dataset={activeDataset}
                    filters={activeDashboard.filters}
                    index={index}
                    total={activeDashboard.cards.length}
                    presentationMode={presentationMode}
                    printMode={printMode}
                    onMove={handleMoveCard}
                    onRemove={handleRemoveCard}
                    onUpdate={handleUpdateCard}
                    onResize={handleResizeCard}
                    onCrossFilter={handleCrossFilter}
                    onNotice={showNotice}
                  />
                ))}
              </section>
            )}

            {!presentationMode && activeDataset && (
              <p className="text-[11px] text-[var(--color-text-muted)] print:hidden">
                {t("dashboard.filterNote")}
              </p>
            )}
          </>
        )}
      </main>

      {confirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
          role="presentation"
          onClick={() => setConfirm(null)}
        >
          <div
            ref={confirmDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="dashboard-confirm-title"
            className="clay p-5 max-w-md w-full flex flex-col gap-3 text-sm"
            onClick={(e) => e.stopPropagation()}
          >
            <p id="dashboard-confirm-title" className="font-semibold text-[var(--color-text)]">
              {confirm.kind === "delete"
                ? t("dashboard.confirmDeleteTitle", { name: confirm.name })
                : t("dashboard.confirmClearTitle", { name: confirm.name })}
            </p>
            <p className="text-xs text-[var(--color-text-muted)]">
              {confirm.kind === "delete"
                ? t("dashboard.confirmDeleteBody")
                : t("dashboard.confirmClearBody")}
            </p>
            <div className="flex justify-end gap-2 flex-wrap">
              <button
                ref={confirmCancelRef}
                type="button"
                onClick={() => setConfirm(null)}
                className="clay clay-pressable px-3 py-2 text-xs"
              >
                {t("dashboard.cancel")}
              </button>
              <button
                type="button"
                onClick={confirmAction}
                className="clay clay-pressable px-3 py-2 text-xs font-semibold bg-red-600 text-white"
              >
                {confirm.kind === "delete" ? t("dashboard.delete") : t("dashboard.clearContents")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
