import { slugifyForFilename } from "./downloadCsv";

// PNG export for the active ECharts canvas renderer. The chart instance
// produces a PNG data URL directly from its own canvas, so what is exported
// is exactly what is rendered on screen (ECharts 6, canvas renderer).

export class ChartExportError extends Error {}

export function downloadChartDataUrl(dataUrl: string, questionForFilename: string): void {
  if (!dataUrl.startsWith("data:image/png")) {
    throw new ChartExportError("Chart export did not produce a PNG image.");
  }
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = `${slugifyForFilename(questionForFilename)}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
