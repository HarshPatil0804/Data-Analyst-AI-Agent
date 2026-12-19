# Milestone E verification

16 December 2026 · `feature/phase-1-multilingual-voice-bi`

**Milestone E — CONDITIONAL PASS for the tested scope.** Dashboard architecture, pinning, typed filters, genuine local cross-filtering, drill-down, geographic configuration preservation, exports/import, localization, privacy controls and browser verification passed. Some optional or asset-dependent functions remain unimplemented or unverified; they are listed below. **Phase 1 is still FAIL for release** because the carried Phase 0/1 release conditions remain open.

## 1. Starting checkpoint

- Branch: `feature/phase-1-multilingual-voice-bi`.
- Starting HEAD: `0c096c3f07731e571089c89b6f5d8a54043cd3b8` (Milestone D documentation).
- Verified milestone ancestry: Milestone A `c14aa69`, Milestone B `2ce493900f0ca369bc08c02fe11849a092e33781`, Milestone C `00ade7b8e5b37f17b3db7d9cc69dbf2d58f18ecd`, Milestone D implementation `23bc186fcf7f05b6ad70ad1c33484688f7165844`, Milestone D documentation `0c096c3`.
- The user's pre-existing edits to `.gitignore`, `index.html` and `src/components/LanguageSelector.tsx` were inspected, left intact and excluded from all Milestone E commits.

## 2. Baseline and final check results

| Check | Baseline before E | Final after E |
|---|---:|---:|
| `npm test` | 417 passed / 38 files | **452 passed / 42 files** |
| `npm run typecheck` | 0 errors | **0 errors** |
| `npm run lint` | 0 errors / 11 warnings | **0 errors / 11 pre-existing warnings** |
| `npm run build` | passed; entry 459.91 kB (148.41 gzip) | **passed**; entry 490.18 kB (157.55 gzip) |
| `npm audit` | 0 vulnerabilities | **0 vulnerabilities** |
| `npm audit --omit=dev` | 0 vulnerabilities | **0 vulnerabilities** |

Baseline was re-run with the user edits present and without changing test expectations. No dependency in `package.json` or `package-lock.json` was added or changed. There are no new mandatory operating costs.

## 3. Final implementation commits

- `2ac036c` — Milestone E1 analytical foundations: typed dashboard model, local computation engine, provenance, state updates, import/export and unit tests.
- `7d029af` — Milestone E2–E4 integration: workspace UI, pinning, filters, cross-filtering, drill-down, geographic card state, localization for all twelve languages, chart/answer/application wiring, Chrome dashboard QA and benchmark harnesses.
- The documentation commit follows `7d029af` on the same branch and contains this report, the updated Phase 1 report and README feature update.

## 4. Dashboard architecture

- `src/lib/dashboardTypes.ts` defines dashboard, card, dataset identity/revision, analytical plan, metric definition, filter selection, layout, geographic configuration, drill state, computation status and export metadata types. Limits are constants: 20 dashboards, 50 cards/dashboard, 30 filters, 1,000 values/filter, Top N 1–1,000, import file 1 MiB.
- `src/lib/dashboardEngine.ts` performs validated local recalculation on the normalized source rows (`ParsedCsv`). It parses missing values, finite numbers and UTC date-only values; applies typed filters; computes aggregates and grouped rows; resolves drill plans; marks stale cards; and caches results by dataset identity, revision, plan, drill, card ID and active filters (cache limited to 120 entries).
- `src/lib/dashboardProvenance.ts` creates active dataset identities and revisions and builds cards with provenance, compatible columns, static-snapshot reasons, date/category drill defaults, fingerprints and compatible chart-type lists.
- `src/lib/dashboardState.ts` implements pure state changes for dashboard create/rename/duplicate/delete/select/clear, card add/remove/update/move/resize, filters/reset and dataset set/clear/import append.
- `src/contexts/DashboardContext.tsx` wraps the pure state in a ref-backed synchronous commit so a pin dialog can create a dashboard and add its card in one event. State is memory-only.
- `src/lib/dashboardIO.ts` serializes and validates configuration import/export. Import rejects oversized files, invalid JSON, unsafe prototype keys, excessive nesting, wrong versions, unsupported shapes and count violations; it strips session GeoJSON and always sets imported `snapshotResult` to `null`.

## 5. Implemented dashboard features

- Dedicated `/dashboard` workspace in application navigation, lazy-loaded with its own 46.26 kB chunk (11.53 gzip).
- Create, rename, duplicate, switch, delete with confirmation, clear contents with confirmation, reset filters, import/export configuration, printable layout (`Print / PDF`) and presentation mode.
- Pin non-geographic charts, geographic charts, KPI answers and tables. Pin dialog supports existing/new dashboard, localized success/failure messages, duplicate prevention, metric definition selection and session-only privacy notice.
- Card title editing, compatible chart-type switching, move earlier/later, drag-and-drop reorder with keyboard buttons, three card widths, fullscreen/Escape exit, removal, individual PNG and CSV export.
- Responsive single-column mobile layout, tablet/desktop grid, light and dark themes. Browser QA confirmed no horizontal overflow at 820 px and 390 px widths and checked screenshots for desktop light/dark, presentation, mobile and Hindi.
- Local computation only. Routine filtering and chart clicks never call an LLM.

## 6. Analytical provenance

Every card records dataset ID/name, revision number, engine, original question, generated code, source columns, measures, aggregation, aggregated/truncated flags, original result row count, static-snapshot flag/reason and creation time. Cards distinguish:

- **Original dataset**: normalized source rows held by the active dataset in memory.
- **Filtered dataset**: rows selected by central filters for the active dashboard.
- **Aggregated result**: grouped or metric result computed from those rows.
- **Limited rendering**: charts reject unsafe shapes and fall back to table; warning text is preserved.
- **Static snapshot**: original pinned result kept only for unsupported shapes, KPI without a metric, missing dataset, explicit snapshots or stale dataset revision.

Changing the dataset increments the revision. Old cards become `stale` and show their last snapshot without silent recalculation. Browser QA confirmed seven stale cards after uploading a replacement dataset while the original 5,900 revenue snapshot stayed visible.

## 7. Filter engine behavior

- **Categorical**: single/multiple values, include or exclude, searchable displayed values, missing-value inclusion.
- **Numeric**: between with optional inclusive/exclusive bounds plus greater-than, greater-or-equal, less-than, less-or-equal and equality; invalid numbers are rejected.
- **Date**: start/end boundaries using UTC date-only parsing, explicit missing-date exclude/include, invalid range rejection.
- **Missing**: include missing, exclude missing, missing only.
- **Geographic**: country/region selections use categorical-style validated source-column values; typed as `geo`.
- **Top N / Bottom N**: aggregate-level filter computed after row filters on a chosen numeric measure and category column; deterministic alphabetical tie-break; N 1–1,000.
- Row-level filters run before aggregate-level Top N. Invalid filters are skipped safely. Filter values never build SQL; injection-like strings are treated as literal data.
- Filters that do not reference a card's source columns are reported as incompatible and ignored for that card without changing its original result semantics.

## 8. Cross-filtering implementation

- Typed `ChartViewer` click selections pass the category/series name and source column to the dashboard.
- A chart click creates a shared categorical/geographic filter with ID `cross:<column>`; a second click on the same selection clears it. Other chart-local interactions such as legend hiding and zoom are not propagated.
- Geographic selection applies only when the selected map name exactly matches a source value. Otherwise the UI explains that the name is unmapped; no approximate mapping is fabricated.
- Recalculation uses the original local rows. Browser QA clicked the Electronics bar and verified total revenue changed from 5,900 to 4,500, total profit from 1,940 to 1,550 and profit margin from 32.9% to 34.4%, then cleared and restored 5,900.
- Circular updates are avoided: chart click handlers do not re-fire from option updates; geographic configuration updates compare serialized values before committing; computation effects use request counters and timer cleanup; rapid filter changes are debounced by the 30 ms card computation scheduler.

## 9. Metric recalculation rules

- Supported aggregation operations: SUM, AVG, MIN, MAX, COUNT, DISTINCT COUNT, weighted average, first, ratio and percentage. Ratio/percentage are computed as sums of numerator and denominator (or percentages from ratio × 100) in the engine and formatted as percentages in KPI cards. Zero denominator returns no value instead of zero.
- Missing numeric values are excluded from numeric aggregates; they are not treated as zero. A group with no numeric measure remains missing and is not invented as zero (except COUNT semantics).
- Distinct counts are recomputed over the filtered source rows, so overlapping customers are not double-counted.
- Weighted averages use explicit weights and never average already-aggregated averages.
- Group cards created in the UI default to SUM. KPI cards require an explicit valid metric definition (sum, avg, count, distinct count, min, max, weighted avg, ratio or percent); otherwise they stay static snapshots with reason `kpi-metric-required`.
- Date grouping buckets UTC dates by year, quarter, month or day; rows with invalid/missing dates are skipped for date grouping. Category grouping skips rows with missing category labels.
- Exact JavaScript number precision is used; test fixtures verify expected values to floating-point tolerance where fractions repeat.

## 10. Unsupported analytical operations and limitations

- Arbitrary SQL/Python rewriting is not implemented and is not attempted. Cards whose chart semantics cannot be reconstructed safely become static snapshots with explicit reasons: `no-dataset`, `kpi-metric-required`, `unsupported-shape`, `chart-not-recalculable`, `explicit`.
- Older/advanced chart shapes beyond grouped/line/bar-compatible category-plus-measure charts (for example scatter or multi-series advanced views) are snapshots. The table plan requires all result columns to exist in the source dataset.
- KPI previous-period comparison, targets, growth calculations and user-defined thresholds are not implemented; no comparison periods or targets are fabricated.
- Dashboard-level combined image export is not implemented. Individual chart/card PNG, CSV, configuration JSON and browser Print/PDF are available.
- Geographic drill-down (country → region → state) is not implemented because lower-level boundary assets are absent or unapproved. Date drill-down (year/quarter/month/day) and explicit category → child-column drill-down are implemented.
- Category grouping excludes missing category rows to keep ECharts-safe results; users who need missing categories can inspect them through filters and table cards.
- A geographic card pinned from an aggregated answer with `unique` aggregation over raw rows containing repeated regions shows the existing explicit aggregation prompt; selecting `sum` or another aggregation in the card resolves it and persists that setting.
- Chart-card interactions beyond shared selection/drill/fullscreen/type switching reuse the existing viewer; no new dashboard-level cross-chart highlight brushing was added.

## 11. Geographic integration

- All four map families remain available through `GeoView`: choropleth, geographic bubble, geographic heatmap and geographic flow.
- Pin payloads preserve map type, field assignments, aggregation, palette, intensity, India-alias flag and authorized session-local GeoJSON in memory. Chart-type changes do not discard geo configuration.
- Saved session GeoJSON is excluded from configuration export by default and stripped from imports. Imported geo cards still require a local dataset and validated settings.
- Built-in world country layer remains 169 features, excluding India, Pakistan, China, Nepal, Bhutan, Myanmar, Bangladesh and Afghanistan. Physical coastlines and validated user-provided GeoJSON remain available. No new boundary assets were added and the existing coverage restrictions are unchanged.
- Browser QA pinned a choropleth from a real DuckDB answer, chose `sum` aggregation, verified canvas rendering, applied a Country=India filter and verified KPIs (1,500 revenue, 450 profit, 30% margin) while the card stayed in a clean ready state even though India is absent from the built-in world layer; after filter reset the map canvas rendered again with `sum` preserved.
- Existing harness `node eval/chart-browser/run.mjs geo` passed: all four map families rendered, world-map asset loaded on demand (first world 708 ms, cached 49 ms), matching and exports passed, no external requests or console errors.

## 12. Dashboard persistence and privacy

- Dashboards, cards, snapshots, filters, dataset references and session GeoJSON exist only in browser memory; no `localStorage`, `sessionStorage`, IndexedDB or server persistence was added for dashboard data.
- Dataset rows are not logged by dashboard actions. Pin dialog clearly states what remains in session memory.
- Configuration export includes titles, chart choices, fields, filters and provenance (including questions/generated code where present), but excludes raw dataset rows, snapshot results and session GeoJSON by default. Browser export was 11,022 bytes, contained no `Laptop` or `O1` fixture values, and had `includesRawDataset=false`, `includesSnapshotRows=false`, `includesSessionGeoJson=false`.
- Imported configuration is treated as untrusted: browser import with injected snapshot value `999999` did not restore that value; the card recalculated from the current matching dataset revision to 5,900. No imported SQL/Python/JavaScript executes.
- Existing consent, result-preview opt-out, history redaction, CSP and geographic asset restrictions were not weakened.
- Browser QA mock LLM endpoints received 11 mocked API requests (question/schema/summary flow); none contained raw dataset values such as `Laptop` or `O1`. Only external host observed was `cdn.jsdelivr.net` for DuckDB runtime assets. No live LLM provider was called.

## 13. Export functionality

- Individual chart/card PNG: browser download `revenue-by-category.png` (10,728 bytes) with valid PNG signature.
- Individual CSV: browser download `total-revenue.csv` containing the filtered/recomputed result, not unrelated raw dataset rows.
- Dashboard configuration JSON: browser download `dashboard-config.json` with safe metadata flags and no raw/snapshot/session-map data.
- Dashboard import: browser file input imported a modified configuration, showed recalculation from local data, rejected restoring injected snapshot rows, then clear/delete confirmation flows passed.
- Print/PDF: browser UI exposes `Print / PDF`; actual print dialog/PDF output was not automated or visually verified in headless Chrome.
- Unicode titles/categories are preserved; browser Hindi dashboard labels and localized number formatting were checked.

## 14. Multilingual support

- All twelve locale files (`en`, `hi`, `mr`, `gu`, `ta`, `te`, `bn`, `kn`, `ml`, `pa`, `es`, `fr`) have 362 keys and every English key exists in each locale; all dashboard/nav keys are translated or use identical valid technical terms (`N`, `PNG`, `JSON`, etc.).
- Dashboard navigation, workspace actions, pin dialog, filters, drill controls, exports, confirmations, errors, KPI labels, snapshot warnings and incompatibility messages use the existing i18next architecture.
- Existing `Intl`-based number/date/percent formatting is reused; dataset identifiers and original category values are not translated.
- Automated test `src/i18n/dashboardLocales.test.ts` checks key coverage across all twelve locales and verifies core dashboard controls are localized in every non-English locale. Browser QA rendered the dashboard in Hindi with localized headings/actions.
- Translation quality has not received native-speaker review; this remains a carried Phase 1 condition.

## 15. Automated test results

- Final: **452 passed in 42 files**, zero failed/skipped.
- Added 35 tests: 20 in `dashboardEngine.test.ts` (8-card fixture calculations, filters, Top N, invalid inputs/injection, malicious labels, drill, stale detection, snapshots, cache/revocation, unsupported shape), 6 in `dashboardState.test.ts` (dashboard CRUD, limits, pinning/duplicates, card layout/update/removal, filters/reset, private snapshot preservation on duplicate), 6 in `dashboardIO.test.ts` (safe export, explicit snapshot export, round-trip stripping snapshots/session geo, invalid/oversized/unsafe/version rejection, resource limits and malformed sections, script-like inert data), 3 in `dashboardLocales.test.ts`.
- All 417 baseline tests still pass without weakened assertions.

## 16. Real browser verification

- Harness: `eval/chart-browser/dashboard.mjs` (Playwright 1.66.0, real headless Chrome 159.0.8154.59, Windows x64, AMD Ryzen 5 5600H, ~15 GiB RAM, Node 24.21.0). It starts Vite on `127.0.0.1:5198`, opens the real application `/app`, mocks only LLM endpoints, and uses real CSV parsing, DuckDB-WASM SQL execution, React/ECharts rendering and local dashboard computation.
- Workflow verified: upload 12-row sales fixture → ask seven questions (revenue, profit, margin, category, monthly, country, table) → execute through real DuckDB-WASM → render → pin all seven answer cards (three KPIs, bar, line, choropleth, table) → open `/dashboard` → baseline KPI values → filters and recalculation → cross-filter click and clear → date filter → numeric filter → geographic filter → Top N → rapid toggle → drill down/up/reset → resize/move/fullscreen/chart type switch → title edit → PNG/CSV/config export → import/clear/delete → duplicate/rename/delete → presentation mode → dark theme → tablet/mobile layouts → Hindi UI → dataset replacement stale behavior.
- Results: baseline 5,900 revenue / 1,940 profit / 32.9% margin; Electronics 4,500 / 1,550 / 34.4%; February 2024 700 / 100; numeric Revenue ≥ 600 4,200 / 1,540; India 1,500 / 30%; Top N 4,500; rapid toggle ended consistent; drill-down to day computed 11 rows; desktop 1366×900, tablet 820 px and mobile 390 px had 7 cards and no horizontal overflow; all seven old cards became stale after dataset replacement; no page exceptions/console errors; no unexpected external host.
- Existing QA also re-passed after E changes: `node eval/chart-browser/run.mjs` (28 canvas charts, PNG/CSV, responsive, Hindi, errors `[]`, external `[]`) and `node eval/chart-browser/run.mjs geo` (all four maps, matching, exports, errors `[]`, external `[]`).
- **Not verified by browser:** real microphone/speaker, live LLM providers, production Supabase, print dialog/PDF output, every language visually, and long-duration memory leaks.

## 17. Analytical accuracy fixture results

Synthetic fixture columns: Order ID, Date, Country, Region, Product Category, Product, Quantity, Revenue, Cost, Profit, Customer ID. It has 12 rows including overlapping customers C1/C2 across categories, missing row O9, zero-revenue row O10, missing-revenue row O12, negative profit O3/O12, dates Jan–May 2024, countries USA/India/Canada and categories Electronics/Furniture.

| Metric / view | Expected (independent) | Actual (engine tests) |
|---|---:|---:|
| Total revenue KPI | 5,900 | 5,900 |
| Total profit KPI | 1,940 | 1,940 |
| Profit margin KPI | 1,940 / 5,900 ≈ 32.9% | ratio 0.328813…, browser 32.9% |
| Distinct customers KPI | 7 | 7 |
| Monthly revenue line | Jan 1,500; Feb 700; Mar 2,100; Apr 600; May 1,000 | identical |
| Category revenue bar | Electronics 4,500; Furniture 1,400 | identical (missing category row excluded) |
| Geographic revenue map (row projection) | Country totals; India 1,500 | recomputed rows; India filter 1,500 |
| Product-level/result table | source row projection | 12 rows projected from source |
| Weighted average Quantity by Revenue | 8,200 / 5,900 ≈ 1.38983 | 1.38983… |
| Distinct customers under Top 1 category Electronics | 5 | 5 |
| Date Feb–Mar 2024 | revenue 2,800; profit 840; customers 4 | identical |
| India filter | revenue 1,500; profit 450; margin 450/1,500 = 0.3; customers 4 | identical |
| Electronics cross-filter | revenue 4,500; profit 1,550; margin 1,550/4,500 = 0.3444; customers 5 | identical; browser 4,500 / 1,550 / 34.4% |
| Zero-denominator ratio | undefined/null, not 0 | null |
| Tie Top 1 by equal sum | alphabetical A | A |

## 18. Performance benchmarks

Method: `eval/chart-browser/benchmark.mjs` with real Chrome 159.0.8154.59 on Windows x64, AMD Ryzen 5 5600H (12 logical cores), ~15 GB RAM, Node 24.21.0, Vite dev server on 127.0.0.1:5199. Synthetic sales rows were built with the real CSV parser and rendered through real `DashboardProvider`, `DashboardCardView` and ECharts. Each run unmounts the previous tree and clears the engine cache. One warm-up run (1,000 rows × 4 cards) ran before measurements. Initial render includes card seeding, 30 ms computation scheduling, local recomputation and first chart frames. Filter timing is from `setFilters()` through recomputation and ECharts update frames; cross-filter uses the same local filter path and is reported as the same measured latency. "Page heap peak" is approximate `performance.memory.usedJSHeapSize` (Chrome heap, not full process memory; GC timing is uncontrolled). This is a short benchmark, not a leak test.

| Rows | Cards | Dataset build ms | Initial render ms | Filter apply ms | Cross-filter/recalc ms | Repeated switch avg ms | Page heap peak MB |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 4 | 2 | 64 | 44 | 44 | 45.6 | 9.8 |
| 1,000 | 8 | 2 | 400 | 277 | 277 | 141.1 | 28.6 |
| 1,000 | 12 | 2 | 160 | 158 | 158 | 191.7 | 103.8 |
| 10,000 | 4 | 13 | 57 | 42 | 42 | 40.7 | 50.8 |
| 10,000 | 8 | 16 | 140 | 143 | 143 | 146.1 | 71.7 |
| 10,000 | 12 | 13 | 172 | 163 | 163 | 189.8 | 85.2 |
| 100,000 | 4 | 160 | 98 | 82 | 82 | 72.3 | 77.1 |
| 100,000 | 8 | 130 | 277 | 283 | 283 | 292.4 | 138.8 |
| 100,000 | 12 | 167 | 375 | 357 | 357 | 372.3 | 172.3 |

- First-use module/world-map loading made the 1,000-row × 8-card initial time 400 ms; later runs benefit from Vite module and browser caches. All runs completed with no console or page errors.
- Geographic asset loading observed in the benchmark: GeoView lazy module and supporting modules loaded on first geo-card render; `geoWorld.json` transfer 261,501 bytes (22 ms) and the shared `parseGeoJson` chunk 2,676,129 bytes unminified (163 ms) in the dev server. The production build reports `GeoView` 75.17 kB (26.56 gzip), `geoWorld` 257.95 kB (98.65 gzip) and `geoLand` 126.32 kB (49.82 gzip), all lazy chunks.
- Existing geo harness measured first world map render at 708 ms and cached world at 49 ms.
- Benchmark raw JSON is in ignored `tmp/e-bench-results.json`; results are machine-specific and not a general performance guarantee.

## 19. Bundle measurements

Production `npm run build` output (Vite 8):

| Asset | kB | gzip kB |
|---|---:|---:|
| Initial JS before E | 459.91 | 148.41 |
| Initial JS after E (`index`) | **490.18** | **157.55** |
| Lazy dashboard page | 46.26 | 11.53 |
| Lazy pin dialog | 6.76 | 1.93 |
| Lazy GeoView | 75.17 | 26.56 |
| Lazy world map | 257.95 | 98.65 |
| Lazy land map | 126.32 | 49.82 |

Initial JS increased by 30.27 kB raw (+9.14 kB gzip, about +6.6% raw / +6.2% gzip). The workspace and pin dialog are lazy chunks; ECharts renderers and maps remain lazy. The initial increase comes from dashboard state/context/engine needed for pinning registration and the chart viewer integration. No new npm dependency was added.

## 20. Modified and newly created files

**New source and tests**

- `src/lib/dashboardTypes.ts`, `src/lib/dashboardEngine.ts`, `src/lib/dashboardProvenance.ts`, `src/lib/dashboardState.ts`, `src/lib/dashboardIO.ts`
- `src/lib/dashboardEngine.test.ts`, `src/lib/dashboardState.test.ts`, `src/lib/dashboardIO.test.ts`
- `src/contexts/DashboardContext.tsx`
- `src/components/DashboardCardView.tsx`, `src/components/DashboardFilterBar.tsx`, `src/components/PinToDashboardDialog.tsx`
- `src/pages/DashboardPage.tsx`
- `src/i18n/dashboardLocales.test.ts`
- `eval/chart-browser/dashboard.mjs`, `eval/chart-browser/bench.html`, `eval/chart-browser/bench.jsx`, `eval/chart-browser/benchmark.mjs`
- `docs/MILESTONE_E_VERIFICATION.md`

**Modified**

- `src/App.tsx`, `src/pages/ToolPage.tsx`, `src/components/AnswerCard.tsx`, `src/components/ChartViewer.tsx`, `src/components/GeoView.tsx`, `src/components/Navbar.tsx`
- `src/i18n/locales/{en,hi,mr,gu,ta,te,bn,kn,ml,pa,es,fr}.json`
- `docs/PHASE_1_IMPLEMENTATION_REPORT.md`, `README.md`

**Retained uncommitted user edits:** `.gitignore`, `index.html`, `src/components/LanguageSelector.tsx` (not part of any E commit).

## 21. Dependencies and licenses

- No npm dependencies added or upgraded; package and lock files unchanged. Both audits report zero vulnerabilities.
- Existing key dependencies remain: React (MIT), Apache ECharts 6.1.0 (Apache-2.0), DuckDB-WASM (MIT), Pyodide (MPL-2.0), PapaParse (MIT), SheetJS/xlsx (Apache-2.0), i18next/react-i18next (MIT), Vite/Vitest/Playwright tooling as development dependencies.
- Geographic data remains the Natural Earth public-domain derivatives documented in `docs/GEOGRAPHIC_DATA_SOURCES.md`; no new boundary or map asset was added.
- The repository itself still has no approved project license; this remains a carried release condition.

## 22. Actual additional operating costs

**Zero mandatory additional operating costs.** No paid API, subscription, hosted dashboard backend, database migration or new infrastructure was added. Live LLM/provider use remains subject to the existing provider keys and approval conditions. Browser QA and benchmarks ran locally against mocked API routes and local DuckDB-WASM assets.

## 23. Remaining limitations and carried conditions

**Milestone E limitations**

- Dashboard-level combined image export and automated PDF verification are not implemented/verified; individual PNG, CSV and Print/PDF UI exist.
- Optional previous-period/target KPI comparisons, growth calculations, dashboard-level chart image export and geographic drill-down are not implemented.
- Native-speaker review of new translations has not occurred.
- Browser QA used mocked LLM responses and local DuckDB-WASM; no live provider, real microphone/speaker, production Supabase or long-running memory-leak test was performed.
- Browser QA pinned seven cards for the end-to-end workflow; the eight-card accuracy fixture (including distinct customers and product table) is verified by automated engine tests.
- Geographic card aggregation `unique` on raw repeated-region data requires explicit aggregation choice; built-in India boundaries remain unavailable.

**Carried Phase 0/1 release conditions (Milestone E does not close these)**

- Supabase cross-user isolation verification.
- History clear-all verification in a safe environment.
- Approved live-provider smoke testing.
- Distributed Upstash rate limiting.
- Project software license decision.
- Sample dataset redistribution rights.
- Geographic boundary compliance for excluded regions.
- Real microphone and speaker verification.
- Native-speaker translation review.
- Comprehensive Phase 1 integration testing beyond tested scope.
- Final README publication review/updates (basic feature overview updated for E).

## 24. Milestone E readiness verdict

**CONDITIONAL PASS for tested scope.** Core Milestone E functionality is implemented, unit-tested and verified in real Chrome with real local computation: typed architecture and provenance, pinning, dashboard workspace, typed filters, genuine cross-filtering, accurate non-additive KPI recalculation, drill-down, geographic configuration preservation, exports/import, memory-only privacy, localization resources and responsive layouts. Remaining unimplemented optional/asset-dependent items and unverified environments are documented above. **Phase 1 remains FAIL for release** until the carried release conditions are closed and final integration is re-verified.
