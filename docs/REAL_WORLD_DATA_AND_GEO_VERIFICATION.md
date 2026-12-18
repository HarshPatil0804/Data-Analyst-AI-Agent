# Real-World Data and Geographic Reliability Verification

Date: 18 December 2026
Branch: `feature/phase-1-multilingual-voice-bi`
Base remote HEAD: `9d3af6f1db31d7fd1d0eba1f9271d28b20005003`
Scope: local implementation, automated verification and offline browser acceptance. No push, merge, deployment or production setting change was performed.

## 1. Executive summary

The confirmed real-world failures were reproduced with a deterministic 1,977-row synthetic sales fixture. Root causes were fixed in shared layers instead of dataset-specific patches:

- Numeric strings and malformed currency are normalized once at ingestion into a normalized analytical representation used by DuckDB, Python, charts, KPI calculations and dashboards. Raw parsed values remain intact.
- Semantic profiling identifies currency, numeric strings, percentages, identifiers, dates, coordinates and geographic candidates with confidence, missing/invalid/ambiguous counts and normalization notes.
- Geographic detection and an offline Natural Earth city reference resolve city names and aliases without external geocoding; unmatched and ambiguous names are reported, not fabricated.
- Deterministic local planning answers raw/normalized distinct, grouped revenue, geographic identification/capability, city bubble/heatmap and IQR Python questions without calling an AI provider. A local badge and `origin: "local"` distinguish these from live provider executions.
- SQL recovery removes redundant casts around already-normalized numeric columns and returns actionable conversion errors with affected columns and invalid counts.
- Latin-script language detection no longer triggers on substrings such as `que` inside `unique` or `region`; explicit response language wins and is preserved across provider fallback.
- Dashboard aggregation uses normalized numeric parsing and case-insensitive geographic grouping/filtering.

All automated checks passed on the final tree: 512/512 unit/API tests (54 files), zero TypeScript errors (standard and Vercel-compatible), zero lint errors (11 pre-existing warnings), 3/3 security tests, 31/31 static audit checks, 0 npm vulnerabilities, production build and distribution check passed. Browser QA passed for existing chart, geographic, engine/Pyodide and dashboard suites plus a new 13-question real-world acceptance run (0 `/api/generate-query` calls). Live provider quality, deployed Vercel preview inspection and India choropleth geometry remain unverified; verdict is **CONDITIONAL PASS**.

## 2. Confirmed root causes

| Failure | Root cause found |
|---|---|
| A — Revenue conversion failure | `revenue` was inferred as string because currency/malformed values were not profiled as numeric. Generated SQL used `CAST`/`REGEXP_REPLACE`; DuckDB could not convert `'‚¹50000'`. Recovery regenerated equivalent failing SQL and returned a generic 3-attempt error. |
| B/C — Bubble map and heatmap said unanswerable | Geographic detection only handled explicit coordinates in the answer path; city-name columns had no reliable value/alias lookup, and the provider prompt lacked city-map requirements. |
| D — India choropleth said unanswerable | No city-to-state enrichment or boundary-aware explanation existed in the local path. Built-in India state geometry remains intentionally absent under the existing policy. |
| E/F — Geographic questions returned generic dataset descriptions | Question routing did not distinguish geographic identification/capability from a meta dataset overview. The meta handler returned filename/row/column/sample text. |
| G — English question answered in Spanish | Latin-script language markers used substring matching: `unique` matched Spanish `que`, and `region` matched `region`. Chart descriptions/summaries then followed the wrongly detected Spanish language. |
| H — Provider badge/attribution | Local/meta answers were displayed using provider styling instead of a distinct Local attribution. Fallback itself returned the actual provider, but local answers could look like provider executions. |
| Browser-discovered — `INITCAP` missing | DuckDB-WASM in the browser does not provide `INITCAP`; the first local normalized-distinct plan failed in the real browser. Replaced with portable `UPPER(SUBSTR(TRIM(...),1,1)) || LOWER(SUBSTR(TRIM(...),2))`. |
| Browser-discovered — categorical `invalid` counts | Categorical/geographic columns reported their non-numeric text as numeric invalid values (for example 1,934 “invalid” region values). Non-measure semantic types now report zero numeric invalid/ambiguous counts. |
| Dashboard consistency | Dashboard `toNumber` used `Number()`, rejecting currency strings, and grouped geographic dimensions by exact raw case. Normalized parsing and normalized geographic dimension keys are now used. |

## 3. Changes implemented

- `numericNormalization.ts`: deterministic parser supporting currency symbols/words, known UTF-8 mojibake prefixes (`‚¹`, `â‚¹`, etc.), Indian/international grouping validation, accounting parentheses, whitespace/NBSP normalization, percentages as percent points, locale forms, and conservative rejection of ambiguous grouping/signs. No invalid value becomes zero.
- `semanticProfiling.ts`: value- and name-based semantic detection plus confidence, missing/invalid/ambiguous counts, notes and normalized-numeric flags. Prompt schema profiling samples deterministically at 5,000 rows on large datasets and discloses the sample; targeted single-column profiling remains exact.
- `datasetNormalization.ts` / `csv.ts` / `schema.ts`: numeric normalization with per-column provenance, warning summaries for invalid and ambiguous values, raw-value preservation, normalized engine CSV/Python payload and prompt metadata.
- `geoCityLookup.ts` + `geoCityData.json`: offline Natural Earth populated-places lookup, aliases, country/state context inference, ambiguity handling, explicit coordinate range validation and capability assessment.
- `geoAnalysis.ts` / `GeoView.tsx`: city-name resolution for bubble/heatmap points with approximate city-center coordinates, unresolved/ambiguous reporting and country context.
- `localAnalytics.ts` + `queryOrchestrator.ts`: deterministic local plans for raw/normalized distinct, localized bar charts, geographic identification/capability, bubble/heatmap, India state aggregation with boundary explanation, flow requirements and validated Python IQR. `origin: "local"` reaches the UI.
- `sqlRecovery.ts`: deterministic redundant cast/`TRY_CAST`/`::` removal and actionable errors with column, category, counts and corrective action.
- `language.ts` + `api/_lib/validation.ts` + `api/generate-query.ts`: whole-token Latin markers and stronger response-language instruction.
- `dashboardEngine.ts`: numeric normalization through shared parser; case/whitespace-normalized grouping and filters for geographic dimension columns while preserving non-geographic labels and short acronyms.
- `useAskQuestion.ts`, `answerCache.ts`, `AnswerCard.tsx`: local-plan wiring, cache key/result metadata, local attribution badge.
- Post-verification hardening: tightened local intent matching so compound/non-geographic/non-IQR questions are not intercepted, explicit column name selection for distinct queries, and replaced the unmocked invalid-key Groq request in `tests/api/apiSecurity.test.ts` with a mocked route-429 test that asserts the provider is never called.

## 4. Files modified

Modified: `api/_lib/validation.ts`, `api/generate-query.ts`, `src/components/AnswerCard.tsx`, `src/components/GeoView.tsx`, `src/hooks/useAskQuestion.ts`, `src/lib/answerCache.ts`, `src/lib/csv.ts`, `src/lib/dashboardEngine.ts`, `src/lib/datasetNormalization.ts`, `src/lib/geoAnalysis.ts`, `src/lib/geoFields.ts`, `src/lib/language.ts`, `src/lib/queryOrchestrator.ts`, `src/lib/schema.ts`, `docs/GEOGRAPHIC_DATA_SOURCES.md`, plus this report.

Added: `src/lib/numericNormalization.ts`, `semanticProfiling.ts`, `geoCityLookup.ts`, `geoCityData.json`, `localAnalytics.ts`, `sqlRecovery.ts`; tests `numericNormalization.test.ts`, `semanticProfiling.test.ts`, `realWorldRegression.test.ts`, `sqlRecovery.test.ts`, `queryOrchestrator.realWorld.test.ts`, `dashboardRealWorld.test.ts`, `performance.realWorld.test.ts`, `tests/api/languageFallback.test.ts`; fixtures/generator `eval/fixtures/generate-real-world-sales.mjs`, `sample-data/synthetic-real-world-sales.csv`, `tests/fixtures/real-world-sales.csv`, `tests/fixtures/real-world-sales.expected.json`; browser acceptance `eval/chart-browser/real-world.mjs`.

## 5. Before-and-after analytical results

Synthetic fixture: 1,977 rows, 9 columns, 22 raw region distinct values including null, 7 identifiable cities, malformed currency, `TBD`, ambiguous grouping and accounting negatives. Expected values are computed independently in the generator.

| Check | Before | After (verified) |
|---|---|---|
| Revenue column type | string | number after ingestion normalization |
| Raw distinct regions | provider/SQL error or inconsistent handling | 22 distinct values including null category |
| Normalized cities | not normalized | 7 cities: Bangalore, Chennai, Delhi, Hyderabad, Kolkata, Mumbai, Pune |
| Total valid revenue | conversion failure | 25,145,220.00 across all valid rows |
| Revenue exclusions | silent/unavailable | 40 missing, 7 invalid (`TBD`), 3 ambiguous (`1,23,45`) — kept NULL and disclosed |
| Regional revenue | 3 failed attempts | 7 case-normalized city totals; grouped SQL excludes NULL region rows and discloses exclusions |
| IQR Python (actual browser) | not verified | 2 result rows; revenue valid_count 1,927, Q1 4,722.00, Q3 19,558.50, IQR 14,836.50, fences -17,532.75 / 41,813.25, 12 outliers, min 41,942.50, max 44,780.00 |

## 6. Numeric normalization rules

- Empty/whitespace-only values → missing/NULL, never zero.
- Known currency prefixes/suffixes and verified encoding mojibake are stripped; unknown characters or multiple/embedded currencies are invalid or ambiguous.
- Indian and international grouping are validated rather than blindly stripping commas. `1,23,45` does not match a valid 5-digit grouping and is marked ambiguous/excluded instead of guessed.
- Parentheses with a single amount → negative accounting value.
- Decimals and negative signs supported; conflicting signs are ambiguous; overflow is invalid.
- Percentages are stored as percent points and tagged with percentage semantics.
- Leading-zero and identifier-like columns remain text; identifiers are not measures.
- Raw values are never rewritten. Normalized values, decisions, counts and transformation kinds are recorded per column.

## 7. Data cleaning provenance

`toNormalizedDataset` keeps the original `ParsedCsv` rows untouched and returns normalized rows plus per-column provenance: non-empty/empty/missing, valid, invalid, ambiguous counts, numeric kinds (currency, percentage, accounting, localized) and transformations. Warnings are capped per column, with summary warnings ensuring invalid and ambiguous categories are disclosed even when the cap is reached. DuckDB and Python receive the same normalized payload. Dashboards use the shared numeric parser and normalized geographic dimension keys; invalid values are skipped by aggregations, not added as zero.

## 8. Geographic reference sources and licenses

All bundled sources are Natural Earth v5.1.2 derivatives (public domain, commercial use and redistribution allowed, no required attribution; credited voluntarily):

- Admin-0 countries restricted layer: 169 features; excludes India, Pakistan, China, Nepal, Bhutan, Myanmar, Bangladesh and Afghanistan.
- Physical land: 127 features.
- Populated places: compacted 1,251-city subset from `ne_50m_populated_places_simple.geojson`; local file 138,190 bytes, SHA-256 `f4cb3c823a3dae23bd773b989061a4879a9d1b136f3384adcba0b87d439b1b3e`; upstream file 850,767 bytes, SHA-256 `8e70756b39fae9bcdc1e332bfc510c024c5edd3a13203ffd20092ee37b61d978`. Lazy Vite chunk 120.75 kB (38.38 kB gzip).
- Exact URLs, digests and India policy are recorded in `docs/GEOGRAPHIC_DATA_SOURCES.md`. No India state/district/city polygon dataset was added because commercial redistribution rights and alignment with Survey of India boundaries remain unverified. User-supplied GeoJSON workflow is preserved.

## 9. Geographic coverage and limitations

- Offline coverage is 1,251 populated places with verified aliases and country/state metadata; it is not a complete global gazetteer.
- City coordinates are approximate city centers, not customer/transaction/street precision.
- Ambiguous names without context (for example standalone Hyderabad, London, Paris, Springfield) remain ambiguous; India context resolves the fixture to Telangana.
- Unmatched values are reported. Business regions such as North/South are not confirmed as cities merely because the column is named `region`.
- No external geocoding calls are made. Pyodide itself uses the existing jsDelivr CDN (`cdn.jsdelivr.net`) for runtime assets; that is unrelated to geographic lookup.

## 10. Map capability matrix

| Dataset condition | Bubble | Heatmap | Choropleth | Flow |
|---|---|---|---|---|
| Explicit valid lat + lon | Supported | Supported (weighted points) | Only with matching boundary geometry | Requires origin + destination fields |
| City/location names resolved by offline reference | Supported with approximate city centers | Supported; explains city-level aggregation, not transaction density | Only when state/country aggregation has matching geometry | Requires genuine origin + destination fields and resolvable locations |
| City names only, India choropleth requested | Supported | Supported | State aggregation is shown with explicit boundary/GeoJSON explanation; no India map claimed | Not applicable |
| Origin/destination absent | Not applicable | Not applicable | Not applicable | Clear explanation of missing fields; no fabricated routes |
| Built-in country choropleth | — | — | Supported only for the 169 included countries; India excluded by policy | — |

## 11. Language consistency results

- Root cause fixed: Latin markers match whole tokens; `unique` no longer matches `que` and `region` no longer matches the Spanish marker.
- Explicit response language is validated and takes precedence over question language; unknown language codes return HTTP 400 before provider fetch.
- Local chart titles, descriptions and explanations exist for all 12 languages. Browser checks confirmed English, Hindi and Marathi answers for the same English question after explicit language selection, then English again.
- Provider fallback tests assert the resolved language instruction appears in both the failed and fallback provider prompts.
- Raw dataset values are not translated.

## 12. Provider fallback and attribution results

- Mocked 4-test suite (`tests/api/languageFallback.test.ts`): fallback from Groq (429) to Gemini preserves response language and returns `provider: "gemini"`; explicit English wins over a Spanish question; unsupported language rejected before fetch; failed-provider chain reports attempts and status 429.
- Browser real-world run: every local answer displayed the Local badge; 0 `/api/generate-query` calls; no API key was needed.
- Existing `apiSecurity.test.ts` performs one request with an invalid test Groq key and receives 401 (no successful or paid execution). No live provider quality evaluation or preview credential check was performed. The existing Groq auto-switch UI is consistent with server-returned `provider`, but a badge alone is not treated as proof of live success.

## 13. SQL and Python consistency results

- DuckDB table CSV and Pyodide DataFrame payload are built from the same normalized dataset.
- Browser real-world run executed local SQL and actual Pyodide Python for IQR; the revenue `valid_count` 1,927 equals 1,977 − 40 missing − 7 invalid − 3 ambiguous, and Python and SQL both treat invalid/ambiguous values as NULL.
- Existing browser engines test passed: DuckDB and Pyodide produced matching aggregation rows; external host was only `cdn.jsdelivr.net` for Pyodide.
- Vite still prints `node:fs/promises` (and other Node builtin) externalization warnings from `pyodide/pyodide.mjs`; browser worker execution works and was verified. Pyodide runs in a Web Worker, keeping heavy Python off the main thread.

## 14. Dashboard and export verification

- New real-world dashboard tests: currency parsing, KPI total equals 25,145,220.00, grouped region revenue produces 7 normalized groups matching independent totals, and a `Delhi` geographic filter includes all capitalization variants.
- Existing dashboard browser suite passed: 7 pinned cards, KPI values 5,900 / 1,940 / 32.9%, categorical/date/geographic/Top-N filters, cross-filtering, drill-down, layout, PNG/CSV/config export/import, deletion/duplication/rename, dark mode, responsive widths, Hindi dashboard labels, stale snapshots on dataset replacement and mocked privacy checks (`DASHBOARD QA PASS`).
- The app uses chart pinning to build dashboards; it does not automatically generate a complete executive dashboard from one prompt. Export config excludes raw rows and snapshots by default.
- Automated headless browser assertions verified DOM/canvas/export behavior; manual visual design review was not performed.

## 15. Automated test counts before and after

| Suite | Before | After |
|---|---:|---:|
| Application/API Vitest tests | 473 passed | 512 passed (54 files) |
| New regression tests | 0 | 39 (numeric 7, semantic 3, real-world regression 14, SQL recovery 3, orchestrator local/recovery 4, provider/language fallback 4, dashboard real-world 3, performance 1) |
| Security verification tests | 3 passed | 3 passed |
| Static security audit | 31/31 | 31/31 |
| Browser chart/geo/engines/dashboard/real-world | passed | all passed |

No existing assertion was deleted or weakened; two planned new assertions were updated to match the portable non-`INITCAP` SQL expression and the absence of an exact `50000` value in the synthetic fixture.

## 16. Security audit results

- `node --test eval/security/verification.test.mjs`: 3/3 passed.
- `node eval/security/static-audit.mjs`: 31/31 passed (static inspection only; live Supabase/Upstash not tested).
- `npm audit`: 0 vulnerabilities; `npm audit --omit=dev`: 0 vulnerabilities.
- Local browser run made 0 `/api/generate-query` calls and 0 external hosts except Pyodide CDN during Python. Geographic suite made 0 external hosts. No secrets exposed, no new API routes, SQL validation still enforced, read-only/timeouts/retry limits preserved.
- `npm ci` completed with exit 0.

## 17. Performance measurements

Node/Vitest local machine, single run, synthetic fixture-shaped rows:

| Rows | Ingest build ms | Normalize ms | Full profile ms | Geo lookup ms | Dashboard group ms |
|---:|---:|---:|---:|---:|---:|
| 2,000 | 96 | 24 | 61 | 7 | 6 |
| 10,000 | 131 | 80 | 236 | 20 | 33 |
| 100,000 | 1,373 | 794 | 2,061 | 191 | 226 |

- Full profile of 100k rows is ~2.1 s; to avoid blocking prompt construction, schema metadata profiling samples 5,000 rows deterministically and discloses the sample. Local revenue disclosure profiles only the revenue column.
- Normalization at 100k is ~0.8 s synchronous; ingestion remains in the existing upload flow. Workers are used for Pyodide; no new worker was added for normalization given measurements. Browser memory was not profiled with a dedicated heap trace; this remains a manual/DevTools check.

## 18. Initial and deferred bundle-size comparison

Baseline was rebuilt from previous verified commit `9d3af6f` in an isolated temporary worktree with the same Node.js version, `npm ci` dependencies and build configuration. Active branch files were not modified during that build.

| Asset | Baseline raw / gzip | Current raw / gzip | Delta |
|---|---:|---:|---:|
| Initial `index-*.js` | 499,006 / 158,901 B | 562,756 / 179,256 B | +63,750 B (+12.8%) raw; +20,355 B (+12.8%) gzip |
| Lazy `GeoView-*.js` | 75,171 / 26,350 B | 70,983 / 24,497 B | -4,188 B (-5.6%) raw; -1,853 B gzip |
| Lazy `geoCityData-*.js` | none | 120,758 / 37,929 B | +120,758 B raw; +37,929 B gzip deferred |
| Lazy `geoLand-*.js` | 126,323 / 48,856 B | 126,323 / 48,856 B | unchanged |
| Lazy `geoWorld-*.js` | 257,959 / 97,027 B | 257,959 / 97,027 B | unchanged |
| Lazy `DashboardPage-*.js` | 66,735 / 16,903 B | 66,742 / 16,912 B | +7 B raw; +9 B gzip |
| Total distribution (41 vs 40 files) | 3,095,969 / 1,129,374 B | 3,274,799 / 1,185,831 B | +178,830 B (+5.8%) raw; +56,457 B (+5.0%) gzip |
| Total JavaScript | 2,770,438 / 884,616 B | 2,950,765 / 941,094 B | +180,327 B raw; +56,478 B gzip |

Gzip values in the table are measured by compressing each built file with Node zlib default level; the build log reports slightly different rounded figures. The city reference is isolated in its own lazy chunk and is not part of the initial entry. Initial entry growth is +12.8% from the new normalization, profiling, SQL recovery and local planning modules; no large mandatory initial download was added.

## 19. Remaining known limitations

- India built-in choropleth remains blocked pending verified boundary rights and official alignment; only state aggregation with explanation and user GeoJSON workflow are available.
- Offline city reference covers 1,251 places with approximate centers and limited aliases; it is not comprehensive.
- Local IQR Python loads Pyodide assets from jsDelivr and needs network access; offline Python is not available without bundling runtime assets.
- Full 100k profiling (~2.1 s) remains synchronous when explicitly requested; schema prompting samples to bound main-thread work.
- No new worker/batching was added for ingestion normalization; measured ~0.8 s at 100k.
- Dashboard auto-generation from an executive prompt is not implemented; chart pinning is the supported workflow.
- Existing Vite Pyodide Node-builtin externalization warnings remain; browser execution verified.
- Pre-existing 11 lint warnings remain (0 errors).
- Natural-language provider SQL/Python quality on arbitrary real datasets was not live-tested.

## 20. Remaining manual verification requirements

- Live provider smoke tests with owner authorization and eligible keys (Groq, Gemini, Mistral, Cerebras, Cohere), including quota/rate-limit fallback behavior and provider attribution in the deployed preview.
- Inspect the Vercel Preview deployment/build logs and probe routes with authenticated access; previous preview inspection was blocked by CLI auth/SSO.
- Verify production Supabase cross-user isolation and distributed Upstash rate limiting with authorized test accounts.
- Manual visual review of the new Local badge, geographic explanations, mobile layout and exported PNG/PDF dashboards in a real browser.
- Confirm project licensing and original sample/static-asset redistribution rights before publication.
- If desired, obtain verified India state geometry with documented commercial redistribution and official alignment, then implement and validate the choropleth.

## 21. Local commit SHAs

- `b8b3cce` — `fix: normalize real-world numeric values and profile semantics deterministically`
- `247778f` — `feat: resolve offline city coordinates and plan local analyses safely`
- `f066946` — `test: add synthetic real-world sales regressions and browser acceptance`
- `cfff866` — `docs: record real-world data, geography and verification results`
- `8ef1fae` — `fix: tighten local intent matching and isolate rate-limit test`
- Documentation update commit containing the bundle comparison and 512-test count: branch HEAD after this report update (SHA reported in the final handoff message).
- Previous remote HEAD before the approved feature-branch push: `9d3af6f1db31d7fd1d0eba1f9271d28b20005003` (no merge, no force-push).

## 22. Release readiness verdict

**CONDITIONAL PASS**

All locally executable analytical, regression, type, lint, build, distribution, security, performance and headless browser checks passed, including actual browser Pyodide IQR execution and 13 local real-world questions without provider calls. Full production readiness is not claimed because live provider quality, deployed preview inspection, production Supabase/Upstash isolation, manual visual review, licensing confirmations and verified India boundary geometry remain outstanding.
