# Production Screenshots

These screenshots were captured from the production deployment at https://data-analyst-ai-agent-nu.vercel.app on 19 December 2026 (viewports 1440 × 1100). They show only the synthetic 1,977-row fixture `tests/fixtures/real-world-sales.csv`.

Capture safeguards:

- Provider API routes (`/api/*`) were blocked during capture. No live provider inference was used.
- All four images are direct browser screenshots of the production application. No image was edited, mocked, or fabricated.
- The capture run recorded 0 API calls, 0 console or page errors, and only `cdn.jsdelivr.net` as an external runtime asset host.
- The dashboard screenshot shows a real session dashboard created by pinning a deterministic local SQL revenue-by-region chart, a geographic bubble map, and a normalized city table card from the synthetic dataset.

| File | Content |
|---|---|
| `analytics-workspace.png` | English analytics workspace with a deterministic local SQL answer, revenue-by-region bar chart, excluded-value data-quality note, `LOCAL` badge, and result table. |
| `interactive-dashboard.png` | Session dashboard with pinned local SQL revenue bar chart and offline-resolved city bubble map, plus filter controls and export/print actions. |
| `geographic-visualization.png` | Geographic bubble map for synthetic Indian city revenue using offline Natural Earth city coordinates, with matched/unmatched/ambiguous coordinate reporting. |
| `marathi-analysis.png` | Marathi localized workspace and analytical response for the same synthetic revenue question, with chart, localized analysis, and original column names preserved. |

Related documents: [README](../../README.md), [Final production verification](../FINAL_PRODUCTION_VERIFICATION.md), [Geographic data sources](../GEOGRAPHIC_DATA_SOURCES.md), [Licensing inventory](../LICENSING_INVENTORY.md).
