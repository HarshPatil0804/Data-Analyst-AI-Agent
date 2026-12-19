import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { QueryResult } from "../lib/duckdb";
import { downloadResultAsCsv } from "../lib/downloadCsv";
import { useLanguage } from "../contexts/LanguageContext";

interface ResultTableProps {
  result: QueryResult;
  questionForFilename: string;
}

const PAGE_SIZE = 50;

export function ResultTable({ result, questionForFilename }: ResultTableProps) {
  const { t } = useTranslation();
  const { formatValue, formatNumber } = useLanguage();
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const visibleRows = result.rows.slice(0, visibleCount);
  const hasMore = visibleCount < result.rows.length;

  return (
    <div
      className="clay-inset overflow-x-auto p-1 print:overflow-visible"
      role="region"
      tabIndex={0}
      aria-label={t("tool.showingRows", { shown: formatNumber(visibleRows.length), total: formatNumber(result.rows.length) })}
    >
      <div className="flex justify-end px-2 pt-2 print:hidden">
        <button
          onClick={() => downloadResultAsCsv(result, questionForFilename)}
          className="text-xs font-medium text-[var(--color-accent)] hover:underline"
        >
          {t("tool.downloadCsv")}
        </button>
      </div>
      <table
        className="min-w-full text-sm text-left"
        data-total-rows={result.rows.length}
        data-total-columns={result.columns.length}
      >
        <thead className="bg-[var(--color-surface-muted)]">
          <tr>
            {result.columns.map((col) => (
              <th key={col} className="px-4 py-2 whitespace-nowrap font-medium">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visibleRows.map((row, i) => (
            <tr key={i} className="border-t border-[var(--color-border)]">
              {result.columns.map((col) => (
                <td key={col} className="px-4 py-2 whitespace-nowrap">
                  {row[col] === null || row[col] === undefined ? (
                    <span className="text-[var(--color-text-muted)] italic">null</span>
                  ) : (
                    formatValue(row[col])
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center justify-between gap-3 px-4 py-2 flex-wrap print:hidden">
        <p className="text-xs text-[var(--color-text-muted)]">
          {t("tool.showingRows", { shown: formatNumber(visibleRows.length), total: formatNumber(result.rows.length) })}
        </p>
        {hasMore && (
          <button
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            className="text-xs font-medium text-[var(--color-accent)] hover:underline"
          >
            {t("table.showMore", { defaultValue: "Show {{count}} more", count: Math.min(PAGE_SIZE, result.rows.length - visibleCount) })}
          </button>
        )}
      </div>
    </div>
  );
}
