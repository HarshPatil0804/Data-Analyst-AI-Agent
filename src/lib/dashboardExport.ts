import { slugifyForFilename } from "./downloadCsv";

export const EXPORT_TABLE_MAX_ROWS = 20;
export const EXPORT_TABLE_MAX_COLUMNS = 12;
export const EXPORT_MAX_CANVAS_DIMENSION = 16_000;

export type DashboardExportErrorCode =
  | "no-cards"
  | "loading"
  | "card-error"
  | "blank"
  | "too-large"
  | "failed";

export class DashboardExportError extends Error {
  code: DashboardExportErrorCode;
  constructor(code: DashboardExportErrorCode, message?: string) {
    super(message ?? code);
    this.code = code;
  }
}

export interface DashboardExportOptions {
  title: string;
  metaLines: string[];
  /** Waits until cards finish computing and chart canvases stop reporting busy. */
  timeoutMs?: number;
}

export interface DashboardExportSummary {
  width: number;
  height: number;
  canvasCount: number;
  tableRows: number;
  cards: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Waits for local recalculation and lazy chart canvases without exporting stale/loading cards. */
export async function waitForDashboardReady(
  root: HTMLElement,
  timeoutMs = 8000
): Promise<void> {
  const started = Date.now();
  for (;;) {
    const cards = root.querySelectorAll("[data-dashboard-card]");
    if (cards.length === 0) throw new DashboardExportError("no-cards");
    const computing = root.querySelector(
      '[data-card-status="computing"], [data-card-status="idle"], [aria-busy="true"]'
    );
    if (!computing) return;
    if (Date.now() - started > timeoutMs) throw new DashboardExportError("loading");
    await sleep(100);
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (current && ctx.measureText(candidate).width > maxWidth) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function drawWrapped(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 4
): number {
  const lines = wrapLines(ctx, text, maxWidth).slice(0, maxLines);
  lines.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight));
  return lines.length;
}

function assertNotBlank(canvas: HTMLCanvasElement): void {
  if (canvas.width <= 0 || canvas.height <= 0) throw new DashboardExportError("blank");
  const probe = document.createElement("canvas");
  probe.width = 24;
  probe.height = 24;
  const pctx = probe.getContext("2d");
  if (!pctx) throw new DashboardExportError("failed");
  try {
    pctx.drawImage(canvas, 0, 0, probe.width, probe.height);
    const data = pctx.getImageData(0, 0, probe.width, probe.height).data;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 0) return;
    }
  } catch {
    // A tainted canvas (external geometry image) cannot happen for local chart
    // canvases; refuse to export rather than silently producing an empty card.
    throw new DashboardExportError("blank");
  }
  throw new DashboardExportError("blank");
}

/**
 * Composes the visible active-dashboard cards into one canvas using the current
 * grid geometry. Charts and geographic maps come from their live local canvases;
 * tables are capped at 20 rows and 12 columns and marked as truncated in the image.
 */
export function composeDashboardImage(
  root: HTMLElement,
  options: DashboardExportOptions
): { canvas: HTMLCanvasElement; summary: DashboardExportSummary } {
  const cards = [...root.querySelectorAll<HTMLElement>("[data-dashboard-card]")];
  if (cards.length === 0) throw new DashboardExportError("no-cards");
  if (root.querySelector('[data-card-status="error"]')) {
    throw new DashboardExportError("card-error");
  }
  const rootRect = root.getBoundingClientRect();
  const rootStyle = getComputedStyle(root);
  const bodyStyle = getComputedStyle(document.body);
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  const background = dark ? "#1c1a2e" : "#f4f2fa";
  const surface = dark ? "#2a2740" : "#ffffff";
  const surfaceMuted = dark ? "#1c1a2e" : "#ececf7";
  const accentSoft = dark ? "#322f52" : "#eceafc";
  const text = dark ? "#ede9f7" : "#2e2b45";
  const muted = dark ? "#a29cc2" : "#6b6785";
  const border = dark ? "#3d3958" : "#ddd9ee";
  const fontFamily = bodyStyle.fontFamily || "sans-serif";
  const padding = 24;
  const headerBase = 36 + options.metaLines.length * 16 + 16;
  let maxBottom = 0;
  let maxRight = 0;
  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    maxBottom = Math.max(maxBottom, rect.bottom - rootRect.top);
    maxRight = Math.max(maxRight, rect.right - rootRect.left);
  }
  const cssWidth = Math.max(rootRect.width || root.scrollWidth, maxRight + padding * 2);
  const cssHeight = Math.max(rootRect.height, maxBottom) + headerBase + padding;
  if (!Number.isFinite(cssWidth) || !Number.isFinite(cssHeight) || cssWidth <= 0 || cssHeight <= 0) {
    throw new DashboardExportError("failed");
  }
  let scale = 2;
  if (cssWidth * scale > EXPORT_MAX_CANVAS_DIMENSION || cssHeight * scale > EXPORT_MAX_CANVAS_DIMENSION) {
    scale = 1;
  }
  if (cssWidth * scale > EXPORT_MAX_CANVAS_DIMENSION || cssHeight * scale > EXPORT_MAX_CANVAS_DIMENSION) {
    throw new DashboardExportError("too-large");
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(cssWidth * scale);
  canvas.height = Math.ceil(cssHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new DashboardExportError("failed");
  ctx.scale(scale, scale);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, cssWidth, cssHeight);
  ctx.textBaseline = "top";

  // Header: title, metadata and active filters/provenance lines.
  ctx.fillStyle = text;
  ctx.font = `700 24px ${fontFamily}`;
  ctx.fillText(options.title, padding, padding);
  ctx.fillStyle = muted;
  ctx.font = `400 12px ${fontFamily}`;
  let metaY = padding + 34;
  for (const line of options.metaLines) {
    drawWrapped(ctx, line, padding, metaY, cssWidth - padding * 2, 16, 2);
    metaY += 16;
  }
  ctx.strokeStyle = border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padding, headerBase - 8);
  ctx.lineTo(cssWidth - padding, headerBase - 8);
  ctx.stroke();

  let canvasCount = 0;
  let tableRowsDrawn = 0;

  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    const x = rect.left - rootRect.left;
    const y = rect.top - rootRect.top + headerBase;
    const w = rect.width;
    const h = rect.height;
    ctx.save();
    roundRect(ctx, x, y, w, h, 18);
    ctx.fillStyle = surface;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.stroke();
    ctx.clip();
    // All card content below uses card-local coordinates.
    ctx.translate(x, y);

    // Card title.
    const heading = card.querySelector("h3");
    ctx.fillStyle = text;
    ctx.font = `600 14px ${fontFamily}`;
    const titleText = (heading?.textContent || "").trim();
    if (titleText) drawWrapped(ctx, titleText, 16, 14, w - 32, 18, 2);
    ctx.strokeStyle = surfaceMuted;
    ctx.beginPath();
    ctx.moveTo(16, 48);
    ctx.lineTo(w - 16, 48);
    ctx.stroke();

    // Chart or geographic canvas captures.
    const canvases = [...card.querySelectorAll<HTMLCanvasElement>("canvas")];
    for (const source of canvases) {
      const cr = source.getBoundingClientRect();
      if (cr.width <= 0 || cr.height <= 0) continue;
      assertNotBlank(source);
      ctx.drawImage(
        source,
        cr.left - rect.left,
        cr.top - rect.top,
        cr.width,
        cr.height
      );
      canvasCount += 1;
    }

    // KPI accent surface and exportable text blocks (value, metric label, comparison, target).
    const kpi = card.querySelector<HTMLElement>("[data-kpi-card]");
    if (kpi) {
      const kr = kpi.getBoundingClientRect();
      roundRect(
        ctx,
        kr.left - rect.left,
        kr.top - rect.top,
        kr.width,
        kr.height,
        16
      );
      ctx.fillStyle = accentSoft;
      ctx.fill();
    }
    for (const block of card.querySelectorAll<HTMLElement>("[data-export-text]")) {
      const br = block.getBoundingClientRect();
      if (br.width <= 0 || br.height <= 0) continue;
      const style = getComputedStyle(block);
      const size = Number.parseFloat(style.fontSize) || 12;
      const weight = style.fontWeight || "400";
      ctx.font = `${weight} ${size}px ${fontFamily}`;
      ctx.fillStyle = style.color && style.color !== "rgba(0, 0, 0, 0)" ? style.color : text;
      const bx = br.left - rect.left;
      const by = br.top - rect.top;
      const maxWidth = Math.max(20, Math.min(w - 16, br.width + 40));
      const content = (block.textContent || "").trim();
      if (!content) continue;
      if (style.textAlign === "center") {
        ctx.textAlign = "center";
        const centerX = bx + br.width / 2;
        const lines = wrapLines(ctx, content, maxWidth);
        lines.forEach((line, i) => ctx.fillText(line, centerX, by + i * size * 1.25));
        ctx.textAlign = "left";
      } else {
        drawWrapped(ctx, content, bx, by, maxWidth, size * 1.25, 4);
      }
    }

    // Table content within documented limits, with an explicit truncation note.
    const table = card.querySelector<HTMLTableElement>("table");
    if (table) {
      const tr = table.getBoundingClientRect();
      const rows = [...table.querySelectorAll<HTMLTableRowElement>("tr")].slice(
        0,
        EXPORT_TABLE_MAX_ROWS + 1
      );
      const totalRows = Number(table.dataset.totalRows) || Math.max(0, rows.length - 1);
      const headerCells = rows[0] ? [...rows[0].children] : [];
      const colCount = Math.min(headerCells.length, EXPORT_TABLE_MAX_COLUMNS);
      const totalCols = Number(table.dataset.totalColumns) || headerCells.length;
      if (colCount > 0) {
        const startX = tr.left - rect.left;
        const startY = tr.top - rect.top;
        const tableWidth = Math.max(tr.width, w - 32);
        const colWidth = tableWidth / colCount;
        const rowHeight = 20;
        const fontSize = Math.max(8, Math.min(11, colWidth / 7));
        ctx.font = `400 ${fontSize}px ${fontFamily}`;
        rows.forEach((row, rowIndex) => {
          if (rowIndex > EXPORT_TABLE_MAX_ROWS) return;
          const ry = startY + rowIndex * rowHeight;
          if (ry + rowHeight > h) return;
          ctx.fillStyle = rowIndex === 0 ? surfaceMuted : surface;
          ctx.fillRect(startX, ry, tableWidth, rowHeight);
          ctx.strokeStyle = border;
          ctx.beginPath();
          ctx.moveTo(startX, ry + rowHeight);
          ctx.lineTo(startX + tableWidth, ry + rowHeight);
          ctx.stroke();
          const cells = [...row.children];
          for (let c = 0; c < colCount; c += 1) {
            const cell = cells[c];
            const value = (cell?.textContent || "").trim();
            ctx.save();
            ctx.beginPath();
            ctx.rect(startX + c * colWidth, ry, colWidth, rowHeight);
            ctx.clip();
            ctx.fillStyle = rowIndex === 0 ? text : muted;
            ctx.font = `${rowIndex === 0 ? "600" : "400"} ${fontSize}px ${fontFamily}`;
            ctx.fillText(value, startX + c * colWidth + 4, ry + 4);
            ctx.restore();
          }
          if (rowIndex > 0) tableRowsDrawn += 1;
        });
        const moreRows = totalRows > EXPORT_TABLE_MAX_ROWS;
        const moreCols = totalCols > EXPORT_TABLE_MAX_COLUMNS;
        if (moreRows || moreCols) {
          ctx.fillStyle = muted;
          ctx.font = `italic 10px ${fontFamily}`;
          ctx.fillText(
            `… ${Math.max(0, totalRows - EXPORT_TABLE_MAX_ROWS)} more rows, ${Math.max(0, totalCols - EXPORT_TABLE_MAX_COLUMNS)} more columns not shown`,
            startX,
            Math.min(h - 16, startY + (EXPORT_TABLE_MAX_ROWS + 1) * rowHeight + 4)
          );
        }
      }
    }

    // Snapshot/stale notice printed on the card so the export never hides it.
    const status = card.querySelector<HTMLElement>("[data-card-status]")?.dataset.cardStatus;
    if (status === "stale" || status === "snapshot") {
      ctx.fillStyle = dark ? "#f3c677" : "#9a5b00";
      ctx.font = `600 10px ${fontFamily}`;
      ctx.fillText(
        status === "stale" ? "Stale result — dataset changed" : "Static snapshot",
        16,
        h - 18
      );
    }
    ctx.restore();
  }

  void rootStyle;
  return {
    canvas,
    summary: {
      width: canvas.width,
      height: canvas.height,
      canvasCount,
      tableRows: tableRowsDrawn,
      cards: cards.length,
    },
  };
}

export async function exportDashboardPng(
  root: HTMLElement,
  options: DashboardExportOptions
): Promise<DashboardExportSummary> {
  await waitForDashboardReady(root, options.timeoutMs);
  const { canvas, summary } = composeDashboardImage(root, options);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob || blob.size === 0) throw new DashboardExportError("failed");
  if (blob.type !== "image/png") throw new DashboardExportError("failed");
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = `${slugifyForFilename(options.title || "dashboard")}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    // Revoke on the next tick so the browser can start the download.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return summary;
}
