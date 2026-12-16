# Phase 1 implementation report

**Milestone C — PASS. Milestone D — CONDITIONAL PASS. Milestone E — CONDITIONAL PASS for tested scope. Phase 1 — FAIL for release pending final integration and the remaining release conditions.**

Branch feature/phase-1-multilingual-voice-bi. Milestone A c14aa69 provides language preferences and localized resources for English, Hindi, Marathi, Gujarati, Tamil, Telugu, Bengali, Kannada, Malayalam, Punjabi, Spanish and French. Milestone B and verified starting HEAD 2ce493900f0ca369bc08c02fe11849a092e33781 adds consent-gated recognition and locale-aware playback. Browser support and installed voices vary. No real audio verification this run.

## Code checkpoint 56da4a106fe9582c1a5dbc1c15d7e8c90aa3b908

- api/generate-query.ts and src/lib/{llm,chartConfig,chartTweaks}.ts extend the shared prompt, allowlist and English switching.
- src/lib/{chartRegistry,chartRenderer,chartRegistry.test}.ts add typed comparison options, a deferred ECharts module and tests.
- src/components/{ChartViewer,AnswerCard}.tsx use localized controls, preserve distinct KPI/table branches and remove a placeholder pin callback that logged result rows. Pinning is hidden pending dashboard implementation.
- Canvas inventory covers bar, horizontal bar, grouped bar, stacked bar, line, area, pie, donut, combination and scatter. Invalid measures fall back to table. Multiple series require all remaining fields to be numeric. KPI and table remain separate.
- No dependencies, services, paid features or map assets added. No deployment, provider calls or production Supabase operations requested by this code. Existing local edits to .gitignore, index.html and LanguageSelector.tsx excluded. Checks include those working-tree edits.

## Verification

Baseline 327 tests across 33 files. Checkpoint 339 across 34 files. Frontend and API project build checks passed. Lint passed with existing warnings. Vite production builds passed. Baseline full and production npm audits reported zero vulnerabilities using Windows system CAs. Dependency files unchanged. Entry JS 1000.30 kB (330.30 gzip) before, 438.42 (139.71 gzip) after. New shared lazy chart chunk 560.85 (189.55 gzip). These are bundle measurements only.

## Milestone C verification, 15 December 2026

Verified ancestry of 56da4a106fe9582c1a5dbc1c15d7e8c90aa3b908 on feature/phase-1-multilingual-voice-bi. The starting report commit was 80b02a0. Final implementation and QA commit **00ade7b8e5b37f17b3db7d9cc69dbf2d58f18ecd**. The documentation commit follows the code. Three pre-existing edits remain excluded from Git commits and present during checks.

### Inventory and interpretation

| Family | Available views | Data contract |
|---|---|---|
| Comparison | Bar, horizontal bar, grouped bar, stacked bar, line, area, pie, donut, combination | Category plus one measure, multiple measures for groups and stacks, exactly two for combination. Pie and donut need distinct labels, nonnegative values and a positive total. |
| Statistics | Scatter, bubble, histogram, box plot, correlation heatmap, radar | Scatter uses two numeric axes. Bubble area scales with a third positive measure. Radar compares one measure across 3–16 unique categories on one scale. |
| Business | KPI, gauge, funnel, waterfall, Pareto | KPI shows the first cell, intended for scalars. Gauge requires a single observation with min and max. Funnel keeps input order and requires 2–40 distinct stages. |
| Hierarchy | Tree, treemap, sunburst | id or name and parent or parent_id. Weighted views use only leaf value or weight. Reject missing parents, cycles, duplicates, depth over 20 edges and over 1,500 nodes. |
| Relationships | Sankey, network, parallel coordinates | Directed source and target edge lists define nodes. Maximum 250 nodes and 1,000 links. No self or duplicate links. Sankey requires positive weight and an acyclic graph. Parallel coordinates require 2–12 complete dimensions, up to 50 levels per categorical axis and 2,000 rows. |
| Time and finance | Calendar heatmap, candlestick, ThemeRiver | ISO calendar days without time of day. Calendar sums repeated dates within one year. Candles require unique dates and low ≤ open and close ≤ high. ThemeRiver requires all date and category pairs exactly once. Both sort by day. |
| Data | Table | Original returned result and CSV export remain available. |

The 28 canvas charts use ECharts 6.1.0. KPI and table are separate DOM branches. Field names for specialized structures are matched case-insensitively against explicit aliases. The system does not infer arbitrary relationships or business thresholds. Advanced options reject inputs above 10,000 rows or 100 columns. Existing engine result limits still apply.

### Calculations and limitations

- Charts operate on returned rows. A localized notice warns that these may already be aggregated or limited. A switch does not silently query or extrapolate the source dataset. Request new analytical fields explicitly when needed. CSV contains the returned rows, including source observations for transformed charts.
- Histogram uses equal-width Sturges bins capped at 100 automatically, or 1–512 programmatically. Bins include their left boundary and only the final bin includes its right boundary. A constant yields one bin. Histogram and box plot exclude invalid observations and show valid and returned counts.
- Box quartiles use linear interpolation at zero-based rank (n−1)p, Hyndman–Fan type 7. Whiskers end at observed values within 1.5 IQR of the quartiles. Outliers are plotted separately.
- Pearson coefficients use shifted running means and pairwise complete observations. Undefined pairs, including constant columns or fewer than two pairs, are omitted. The heatmap supports 2–20 numeric columns. Pair counts can vary. Floating-point plotting uses JavaScript numbers. Very large integers and arbitrary precision decimal values can exceed chart precision. Arrow integer sums now decode as signed words and scaled decimals retain an exact string in the result.
- Waterfalls use floating candle bodies from prior to new balance, including zero crossings. Optional kind values change, subtotal and total distinguish deltas from zero-based totals. Inconsistent totals are rejected. Pareto sorts contributions descending with stable ties and divides running sums by the positive total. Negative contributions are rejected.
- Recommendations validate candidate options using available fields, scalar shape, cardinality, dates, numeric measures, hierarchy and edge data. Explicit requests and validated model choices take precedence. Incompatible selections retain the table and offer another view. A model cannot supply executable callbacks. Groq, Gemini, Mistral, Cerebras and Cohere share the server prompt, type allowlist and runtime validator. There are no separate provider chart schemas.
- The 12 languages listed above share localized controls, categories, chart names, loading, empty and fallback text, distribution terminology and Intl formatting. Switching recognizes explicit native and mixed English commands, loading a local language resource when needed. Parsing is heuristic. Unrecognized wording may go through the normal question flow. Original identifiers and category values remain unchanged. Translation quality has not had native-speaker review.

### Verification

| Check | Result |
|---|---|
| npm test | 339 in 34 files before this continuation, **388 in 37 files** after. All passed. |
| npm run typecheck | Frontend, Node and API project references passed. |
| npm run lint | 0 errors, 11 existing warnings in unrelated code. |
| npm run build | Passed. Vite still reports Pyodide Node module externalization and a large shared ECharts chunk. |
| npm audit and npm audit --omit=dev | Both found zero vulnerabilities with Node system CA trust enabled. No project dependency changes. |

Independent fixtures cover bin boundaries, missing values, quartiles, outliers, correlation, signs and scales, category order, financial rules and malformed graphs. Automated switching tests exercise each canvas selector in all twelve languages. Mocked lifecycle tests cover concurrent imports, a rejected load, stale completions, unmount, observer cleanup, rich-text mode and KPI transitions. Existing speech tests use mocks.

### Chrome and performance

Playwright 1.66.0 drove real headless Chrome 159.0.8154.59 on Windows x64 build 26300, AMD Ryzen 5 5600H, approximately 15 GiB available physical memory, Node 24.21.0 and Vite 8.4.3. The local harness mounts the actual viewer, result table, language selector, voice consent control and providers with synthetic data. It intercepts API routes. No live provider, production Supabase or actual microphone or speaker tests were run.

- All 28 canvases produced nonblank pixel buffers on 1280×800 light desktop and 768×850 and 390×850 dark layouts. Checked Hindi controls, rapid selector changes, KPI and table transitions, voice consent and cancel. Verified a ThemeRiver PNG signature (53,582 bytes) and CSV date content (79 bytes). No chart-run external requests, page exceptions or console errors. These are component integration checks, not a pixel-perfect review of every label or full application navigation.
- A separate Chrome run used the real CSV parser, DuckDB-WASM and Pyodide on values 1, 2, 3, 6. Both engines returned SUM 12 and AVG 3. DuckDB also returned negative sum −12 and decimal −12.35. Only cdn.jsdelivr.net served external runtime assets. The tests exposed and verified fixes for detached-node resize errors and Arrow integer sum serialization. The wider Phase 0 file-format matrix was not repeated.
- One development-server run measured 431 ms to the first nonblank bar canvas, including deferred loading. Subsequent small chart fixtures of 1–4 rows took 23–151 ms including first use of other modules. On mobile width, 30 alternating bar and line redraws with 1,000 synthetic rows had a 32.5 ms median. After forced garbage collection JS heap went from 14,006,068 to 15,009,768 bytes with one canvas remaining. This short run cannot establish long-term leak freedom. Benchmarks include React, the result table and browser frame scheduling.
- Reproduce with Chrome installed, optionally setting CHROME_PATH. Run `npm install --prefix tmp/c-qa --no-save --ignore-scripts playwright@1.66.0`, then `node eval/chart-browser/run.mjs` and `node eval/chart-browser/run.mjs engines`. The latter requires existing CDN access. QA utilities were installed only in ignored tmp. Additional mandatory operating cost is zero.

| Production JS output | kB | gzip kB |
|---|---:|---:|
| Initial before | 438.42 | 139.71 |
| Initial after | 454.99 | 146.45 |
| Shared canvas before | 560.85 | 189.55 |
| Shared canvas after | 567.25 | 192.15 |
| Business renderer | 15.96 | 6.06 |
| Statistics renderer | 16.56 | 6.38 |
| Time renderer | 24.95 | 8.91 |
| Hierarchy renderer | 50.75 | 17.46 |
| Relationships renderer | 71.74 | 23.74 |

Additional split shared chart chunks in kB (gzip) were sliderMove 0.67 (0.40), whiskerBoxCommon 1.51 (0.77), VisualMapping 4.96 (1.79), install 8.45 (3.33) and 38.05 (12.74), and linkSeriesData 11.61 (4.56). Per-family entries exclude shared imports. Browser module caching reuses shared code. Initial gzip increased 6.74 kB from the last checkpoint.

### Files in the continuation

- api/generate-query.ts, src/hooks/useAskQuestion.ts, src/components/ChartViewer.tsx and ChartViewer.test.ts
- src/i18n/locales/{bn,en,es,fr,gu,hi,kn,ml,mr,pa,ta,te}.json
- src/lib/{chartConfig,chartRegistry,chartTweaks,duckdb,advancedCharts,chartStats,chartStructures,businessRenderer,hierarchyRenderer,relationsRenderer,statsRenderer,timeRenderer}.ts
- src/lib/{advancedCharts.test,chartFixtures.testdata,chartLanguages.test,chartStats.test}.ts
- eval/chart-browser/{demo.jsx,index.html,run.mjs} and docs/PHASE_1_IMPLEMENTATION_REPORT.md

## Milestone D verification, 15 December 2026

Implementation commit `23bc186fcf7f05b6ad70ad1c33484688f7165844` follows the Milestone C report at `7510bd0`. The registry now offers 28 previous canvases and four geographic views, plus KPI and table. The new views are choropleth, geographic bubble, heatmap and directional flow. Each supports local field selection, zoom and pan, reset, PNG and CSV. Local GeoJSON imports are validated and never uploaded by the viewer.

**CONDITIONAL PASS.** Chrome verified all four maps and the earlier chart suite. Tests increased from 388 to 417 across 38 files. TypeScript and build passed, lint returned no errors and 11 existing warnings, and both audits found zero vulnerabilities. Initial JS is 459.91 kB (148.41 gzip). GeoView is a separate 73.97 kB chunk (26.19 gzip) with on-demand assets and shared modules. There are no new mandatory operating costs.

The [geographic source audit](GEOGRAPHIC_DATA_SOURCES.md) documents the public-domain Natural Earth derivatives and their limitations. The country layer has 169 features and omits India and seven adjoining countries. Physical coastlines are available for actual coordinates. Built-in Indian administrative geometry and drill-down remain blocked. See the [Milestone D verification report](MILESTONE_D_VERIFICATION.md) for test scope, performance, import limits, privacy and coverage.

### Files added or updated in D

- api/generate-query.ts, src/components/{ChartViewer,GeoView}.tsx, src/lib/{chartConfig,chartRegistry,chartTweaks,geo.test,geoAnalysis,geoData,geoFields,geoRenderer}.ts
- src/lib/{geoLand,geoWorld}.json and src/i18n/locales/{bn,en,es,fr,gu,hi,kn,ml,mr,pa,ta,te}.json
- eval/chart-browser/{demo.jsx,geo.mjs,run.mjs} and docs/{GEOGRAPHIC_DATA_SOURCES,MILESTONE_D_VERIFICATION,PHASE_1_IMPLEMENTATION_REPORT}.md

## Milestone E verification, 16 December 2026

Implementation commits `2ac036c` (typed analytics, provenance, state and import/export) and `7d029af` (dashboard workspace, pinning, filters, cross-filtering, drill-down, geographic state, localization, browser QA and benchmark harnesses) follow Milestone D documentation `0c096c3f07731e571089c89b6f5d8a54043cd3b8`. The working tree retained the user's edits to `.gitignore`, `index.html` and `src/components/LanguageSelector.tsx`; all three were excluded from E commits.

**CONDITIONAL PASS for tested scope.** Chrome verified upload → ask → local DuckDB-WASM execution → render → pin → dashboard filters → cross-filtering → drill-down → export/import → responsive/theme/localization → dataset replacement using seven pinned cards and mocked LLM routes. Tests increased from baseline 417/38 files to **452/42 files**. TypeScript passed, lint returned 0 errors and 11 pre-existing warnings, build passed, and both audits reported zero vulnerabilities. Initial JS is 490.18 kB (157.55 gzip) from 459.91 kB (148.41 gzip); dashboard page (46.26 kB / 11.53 gzip) and pin dialog (6.76 kB / 1.93 gzip) are lazy chunks. No dependency changes and zero additional mandatory operating costs.

Milestone E adds typed dashboard architecture, analytical provenance and dataset revisions, a lazy `/dashboard` workspace, pinning for charts/KPIs/tables/maps, typed categorical/numeric/date/missing/geographic/Top N filters, genuine local cross-filtering, date and category drill-down, memory-only privacy, safe configuration import/export, and localized dashboard resources for all twelve languages. Unsupported analytic shapes become static snapshots with explicit reasons; no generated SQL/Python is rewritten. Carried limitations: no dashboard-level combined image export or automated PDF verification, no previous-period/target KPI comparisons, no geographic drill-down (boundary assets absent), non-native translation review, and no live provider, production Supabase, real microphone/speaker or long-duration leak testing. See the [Milestone E verification report](MILESTONE_E_VERIFICATION.md) for architecture, accuracy fixture results, browser evidence, benchmarks, bundle measurements, file inventory and limitations.

## Remaining Phase 1 work

Milestone E implementation has landed locally on the feature branch. Phase 1 is still not release-ready. Carry forward the unresolved conditions: Supabase cross-user isolation verification, history clear-all verification in a safe environment, approved live-provider smoke testing, distributed Upstash rate limiting, project license decision, sample dataset redistribution rights, geographic boundary compliance, real microphone and speaker verification, native-speaker translation review, comprehensive final Phase 1 integration testing, and final README publication review (a basic feature overview update for dashboards was made in E).
