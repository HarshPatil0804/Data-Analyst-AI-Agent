# Phase 0 — Security, Stability and Data Accuracy Report

Date: 2026-12-15
Baseline commit: `e604045`
Branch: `feature/phase-0-security-stability`
Scope: review-only audit follow-up; Phase 0 remediation only. No multilingual, voice, advanced-chart, map, dashboard or Agensi work was started.

## 1. Executive summary

Phase 0 is implemented on a separate feature branch. Baseline failures are fixed, data loading now uses one normalized representation for CSV, XLSX, XLS and JSON in both engines, SQL/Python execution and API routes have stronger validation and limits, chart rendering treats model/dataset text as untrusted, privacy claims and data minimization were corrected, dependencies were upgraded to patched versions, and CI was added.

Verification summary:

| Check | Baseline | After Phase 0 |
|---|---|---|
| Tests | 246 total: 244 passed, 2 failed | **294 passed, 0 failed** (28 files) |
| TypeScript (frontend + API) | 3 errors | **0 errors** (API routes now included) |
| Lint | 0 errors, 9 warnings | **0 errors, 6 warnings** |
| `npm audit` | 12 (6 moderate, 6 high) | **0** |
| `npm audit --omit=dev` | 8 (3 moderate, 5 high) | **0** |
| Production build | 1,387.66 kB main JS / 451.12 kB gzip | **912.86 kB / 301.82 kB gzip** |

Not verified in this environment: real browser UI behaviour (desktop/mobile, light/dark), real DilckDB-WASM and Pyodide execution in a browser, live LLM provider calls, and live Supabase cross-user isolation. These are listed in sections 12–14. No live provider quota was used.

The two pre-existing uncommitted user changes (`.gitignore`, `index.html`) were preserved and were **not** staged or committed.

## 2. Confirmed issues fixed

- Missing `summarizeResultForHistory` import in `src/hooks/useAskQuestion.ts` (3 call sites: execute, cache path, caption path).
- Provider tests inherited real local API keys. `api/providers/providers.test.ts` now deletes all five provider env vars in `beforeEach`.
- API routes were not typechecked. Added `tsconfig.api.json` and referenced it from `tsconfig.json`; added `npm run typecheck`.
- Stale hook dependencies (`user`, `user.id`) in `useAskQuestion.ts` fixed; unused catch variable removed from the DuckDB loader.
- Excel/JSON files were sent to DuckDB/Python as raw CSV text. All formats now go through `parseDataFile` → normalized typed dataset → engine loaders.
- CSV parser used `header:true`, which silently overwrote duplicate headers. It now parses arrays, renames duplicate/blank headers, and reports mismatched-field rows.
- Type inference sampled only the first 100 values. It now scans all values; mixed columns become `string` instead of coercing later values to null.
- DuckDB loader used `ignore_errors=true` and `null_padding=true`, hiding row loss. Both are off; load failures surface as errors.
- DuckDB row limit could be bypassed with a large SQL `LIMIT`. Validator caps numeric LIMITs and `runQuery` slices to 5,000 rows.
- Upload/parse/load races: request-id guards added to `useCsvData`, `useDuckDb`, DuckDB load, and Pyodide load.
- Worker cleanup: Pyodide state reset now terminates the worker and rejects pending work; DuckDB query timeout tears down and recreates the worker.
- ECharts tooltips used unescaped HTML. Tooltips now use ECharts `richText` mode and plain text; model chart config is validated at runtime.
- Natural-language chart-type tweaks were parsed but not passed to `ChartViewer`. Fixed via `chartTypeOverride`; table view is now selectable.
- PNG export was a stub that assumed Recharts SVG output. It now exports the active ECharts canvas via `getDataURL`, at 2× resolution.
- `ResultChart.tsx` / Recharts were unused. Removed component and dependency.
- ECharts 5.6.0 XSS advisory and `xlsx` 0.18.5 advisories resolved (section 6).
- SQL validator rejected legitimate Unicode headers. It now supports Unicode and quoted identifiers, while blocking external file/system functions and unauthorized tables.
- Python validator used a small denylist. It now uses an import allowlist, blocks reflection/dunder patterns, and the worker also enforces restricted builtins and a custom import allowlist on a copy of `df`.
- API routes accepted unvalidated bodies, had no payload/prompt size limits, returned raw unexpected error messages, and did not separate untrusted prompt content. All three routes now validate input and size limits, wrap untrusted blocks in delimiters, validate chart output shape, and return generic 500 messages.
- Rate limiting was unlimited when Upstash was missing/unavailable. Production now uses an in-memory sliding-window fallback; Upstash failure falls back to it. Local development/test remains unlimited.
- Privacy: schema prompt included 3 raw sample rows; removed. History context reduced from 5 to 3 turns. Simple scalar results now get a local caption without an extra LLM call. Consent notice and a toggle for sending computed result previews were added.
- README, footer, landing/feature copy, and error boundary claim "data never leaves your browser" while sending questions, schema and result previews. Corrected to accurately disclose external LLM processing and optional Supabase history.
- History page now has "Clear all history" and a storage disclosure.
- `vercel.json` CSP tightened (added `frame-src 'none'`, `manifest-src 'self'`, `upgrade-insecure-requests`); microphone remains disabled.
- `.env.local.example` now documents all supported configuration (providers, Upstash, Supabase anon) with placeholders and a service-role warning.
- Added GitHub Actions CI workflow with `contents: read` permission, no provider keys, running tests, typecheck, lint, build, and production audit.
- README test-count badge (stale 208), missing screenshot references, "Recharts" mention, and privacy wording corrected.

## 3. Modified and newly created files

Modified:
- `.env.local.example`
- `README.md`
- `api/_lib/rateLimit.ts`
- `api/generate-answer-summary.ts`
- `api/generate-insights.ts`
- `api/generate-query.ts`
- `api/providers/index.ts`
- `api/providers/providers.test.ts`
- `package.json`, `package-lock.json`
- `src/components/AnswerCard.tsx`, `ArchitectureVisual.tsx`, `ChartViewer.tsx`, `ErrorBoundary.tsx`, `FeatureHighlights.tsx`, `Footer.tsx`
- `src/components/ResultChart.tsx` (deleted)
- `src/hooks/useAskQuestion.ts`, `useCsvData.ts`, `useDuckDb.ts`
- `src/lib/csv.ts`, `downloadChartPng.ts`, `duckdb.ts`, `history.ts`, `llm.ts`, `pyodide.ts`, `pythonValidator.ts`, `schema.ts`, `schema.test.ts`, `sqlValidator.ts`, `xlsx.ts`
- `src/pages/HistoryPage.tsx`, `ToolPage.tsx`
- `src/pyodideWorker.ts`
- `tsconfig.json`, `vercel.json`

Created:
- `.github/workflows/ci.yml`
- `api/_lib/validation.ts`
- `api/apiSecurity.test.ts`
- `src/lib/chartConfig.ts`, `chartConfig.test.ts`
- `src/lib/datasetNormalization.ts`, `datasetNormalization.test.ts`
- `src/lib/privacy.test.ts`
- `src/lib/pyodideSandboxScripts.ts`
- `src/lib/pythonSecurity.test.ts`
- `src/lib/sqlSecurity.test.ts`
- `tsconfig.api.json`
- `docs/PHASE_0_SECURITY_STABILITY_REPORT.md`

Intentionally preserved without committing: `.gitignore`, `index.html` (pre-existing user changes).

## 4. Test counts before/after

- Before: 22 test files, 246 tests — 244 passed, 2 failed (`providers.test.ts` env leakage at lines 254 and 279).
- After: **28 test files, 294 tests — 294 passed, 0 failed.**
- Also verified with fake provider env vars injected into the process: 294 passed. Tests never read real credentials or make live provider requests.
- One existing test (`schema.test.ts`) was updated intentionally to assert the new privacy requirement (no raw sample rows), not to hide a regression.

New regression coverage: normalization across CSV/JSON/XLSX, duplicate/Unicode headers, mixed types, malformed rows, nulls, SQL Unicode/quoted identifiers, external-function/table blocking, LIMIT cap, Python import/reflection blocking, chart-config validation, API malformed/oversized requests, missing configuration, provider fallback with mocked fetch, prompt delimiter safety, rate-limit window and production fallback, and outbound request payload contents.

## 5. TypeScript and lint results

- `npx tsc -b --pretty false`: **0 errors** across `tsconfig.app.json`, `tsconfig.node.json`, and new `tsconfig.api.json`.
- `npm run lint`: **0 errors, 6 warnings** (baseline 9 warnings). Fixed: stale `useAskQuestion` deps (2), unused `fallbackErr` (1). Remaining warnings are pre-existing non-functional style warnings: 4× `react(set-state-in-effect)` (`useScrollReveal`, `useWelcomeSummary`, `TerminalDemo`, `HistoryPage`) and 2× `react(only-export-components)` (`ThemeContext`, `AuthContext`).

## 6. Dependency audit before/after

Before: 12 vulnerabilities (6 moderate, 6 high); production 8 (3 moderate, 5 high).

Changes:
- `echarts` 5.6.0 → **6.1.0** (XSS fixed). Removed `echarts-for-react` and use ECharts 6 directly with modular `echarts/core` imports.
- `react-router-dom` 7.18.1 → **7.18.7** (high advisories fixed).
- `vite` 8.1.1 → **8.4.3**, `vitest` 4.1.10 → **5.1.2**, `@vitest/ui` → **5.1.2**.
- `xlsx` 0.18.5 → **0.20.3** from the official SheetJS distribution tarball (`https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`), Apache-2.0. XLSX and XLS support preserved. Note: this is a vendor-hosted tarball, pinned with integrity in `package-lock.json`; npm audit does not track the advisory database for CDN distributions, so future updates require checking SheetJS releases.
- Removed unused `recharts`.
- `npm audit fix` (no `--force`) updated transitive packages (`qs`, `ws`, `undici`, `source-map-js`, etc.).

After: **`npm audit`: 0 vulnerabilities. `npm audit --omit=dev`: 0 vulnerabilities.** No advisories were suppressed.

DuckDB-WASM evaluation: npm dist-tags show only `latest: 1.33.1-dev57.0` and `next: 1.33.1-dev136.0`; there is no stable tag on the current major line. Kept the current latest for API compatibility and documented it as a remaining pre-release dependency.

## 7. Bundle sizes before/after

| Asset | Before | After |
|---|---|---|
| Main JS | 1,387.66 kB min / 451.12 kB gzip | **912.86 kB / 301.82 kB gzip** |
| ECharts portion | part of main bundle | modular imports (no separate chunk) |
| `xlsx` chunk | 331.00 kB | 358.17 kB / 121.77 kB gzip (newer SheetJS) |
| DuckDB chunk | 187.06 kB | 188.86 kB / 43.90 kB gzip |
| Pyodide worker | 20.02 kB | 22.77 kB |
| CSS | 25.49 kB | 25.23 kB / 6.09 kB gzip |

Main JS decreased by ~475 kB minified (~34%) mainly from removing Recharts/echarts-for-react and using ECharts 6 modular imports. Build time: Vite 8.4.3, ~0.6 s.

## 8. SQL/Python data accuracy verification

Implemented:
- Single normalized typed representation (`datasetNormalization.ts`) converts `""` → `null`, numbers → finite numbers, booleans → booleans, dates → canonical ISO (`YYYY-MM-DD`, invalid values reported), strings unchanged.
- CSV, XLSX, XLS, and JSON all pass through the same parsers and representation. A test confirms CSV, JSON, and XLSX equivalents produce identical normalized columns/rows.
- Duplicate headers are renamed (`name_2`, `name_3`) with a warning; blank headers get `column_<n>`; Unicode names are preserved; mixed-type columns are typed as string; malformed row counts are reported instead of silently dropped.
- Both engine payloads are built from the same normalized rows: DuckDB receives normalized CSV with `ignore_errors=false`, `null_padding=false`, `sample_size=-1`; Python receives normalized JSON with explicit types.
- Row limits enforced in validator and DuckDB execution; Python worker caps DataFrame results at 5,000 rows.
- 15 s execution timeout for both engines; timeout terminates/reset the worker.

Limitations: real DuckDB-WASM and Pyodide runtime execution could not be run in this environment (no browser). Actual SQL-vs-Python result equivalence and browser worker behaviour still need a browser run. Python sandbox scripts were moved to a testable module; a Node Pyodide attempt failed because the Pyodide ESM loader does not accept a remote `indexURL`. Unit tests cover normalization, validators, and mocked orchestration.

## 9. Security regression test results

All added security tests pass:
- `src/lib/sqlSecurity.test.ts`: Unicode/quoted identifiers, qualified `data.col`, unknown quoted column, external functions (`read_csv`, `read_parquet`, `getenv`), system catalogs, unauthorized JOIN, LIMIT cap, non-numeric LIMIT.
- `src/lib/pythonSecurity.test.ts`: allowed scientific imports, blocked disallowed/from-imports (`os`, `importlib`, `js`, `pyodide.http`), reflection/dunder/builtins/globals, compile/input.
- `src/lib/chartConfig.test.ts`: unsupported types, invalid axes, non-object/bad field types, malicious title accepted only as plain text.
- `src/lib/privacy.test.ts`: exact outbound request keys for all three client calls, no sample rows in schema, invalid chart dropped.
- `api/apiSecurity.test.ts`: malformed JSON, non-POST, oversized body, wrong types, oversized history, safe no-provider error, no internal error leakage, mocked fallback, prompt delimiter wrapping, prompt tag neutralization, sliding-window limiting, in-memory production fallback, route 429.
- `api/providers/providers.test.ts`: env isolation fixed (2 former failures now pass).

## 10. Privacy improvements and remaining external data flows

Fixed:
- `buildSchemaDescription` no longer sends raw sample rows; it sends table name, row count, column names and inferred types.
- History sent to `/api/generate-query` reduced from 5 to 3 prior turns.
- Scalar/single-row results get a local caption and skip `/api/generate-answer-summary`.
- Explicit consent notice shown before first question; users can opt out of sending computed result previews for captions.
- Footer/landing/feature/error-boundary/README claims corrected.
- History page discloses Supabase storage and adds "Clear all history".
- API routes log event metadata only (no prompt bodies/keys); generic 500 responses; provider config details not returned.
- Supabase RLS policies reviewed in `supabase/migrations/001_conversation_history.sql` (select/insert/delete restricted to `auth.uid() = user_id`). No update policy.

Remaining external flows (disclosed to users):
- Question text, schema metadata (column names/types, row count), bounded conversation history, and computed result previews (when captions are enabled) are sent to the selected/failover LLM provider via the API routes.
- Insights questions send computed dataset statistics (min/max/avg/stddev/top categorical values/correlations) and the question.
- If logged in and Supabase configured, question, dataset file name, engine, generated code, result summary, and answer caption are stored in Supabase under RLS.
- Provider calls originate server-side from Vercel Edge; the browser sends only to `/api/*` and Supabase.

## 11. Credential exposure findings

- Scanned tracked files, all Git history/branches (`git log --all -p`) for common key/token patterns (`gsk_`, `AIza`, `sk-`, `service_role`, JWT-like tokens, Upstash token assignments): **no matches**.
- Scanned production `dist/` for provider/Upstash/service-role patterns: **no matches**.
- `.env` and `.env.local` exist locally and are ignored; values were not read or printed.
- `.env.local.example` contains placeholders only, including new Upstash and Supabase entries.
- No credentials were logged, committed, or included in this report. No repository visibility or history changes were made.

## 12. Remaining vulnerabilities and limitations

- **DuckDB-WASM** remains a pre-release npm build (`1.33.1-dev57.0`); no stable dist-tag is published for the current line.
- **xlsx 0.20.3** comes from SheetJS's official CDN tarball, not the npm registry; supply-chain updates need manual review, and npm audit does not cover CDN tarball advisories.
- **Python isolation**: Pyodide runs in a Web Worker/WASM with restricted builtins and an import allowlist, but this is not a certified security sandbox. No network module is exposed by default, yet browser/WASM runtime compromise or future Pyodide JS bridge changes could expand risk. Browser execution isolation limitations remain documented.
- **SQL validation** is regex/token-based, not a full parser. It blocks destructive keywords, external functions, schemas, and non-`data` tables, but complex SQL edge cases could exist. DuckDB execution also has a 15 s timeout and row cap, not a memory quota.
- **API is anonymous** by design (demo). Abuse protection is rate limiting only; no user authentication/authorization on API routes. In-memory fallback is per-instance and not shared across serverless instances.
- **Trusted proxy IP handling**: `x-vercel-forwarded-for` → `x-forwarded-for` → `x-real-ip`. For self-hosting, a trusted proxy must overwrite these headers; otherwise clients can spoof them.
- **LLM prompt-injection defense** uses explicit untrusted delimiters and system instruction, which reduces but cannot eliminate model-level injection risk; generated SQL/Python/chart output remains untrusted and validated.
- **Supabase cross-user isolation** verified by policy inspection only; no live Supabase environment was available.
- **CI** workflow file added; it has not run on GitHub until the branch is pushed (push was not authorized).
- No `LICENSE` file exists at repository root even though `package.json` declares `"license": "MIT"`. Before commercial distribution, add the chosen license and confirm third-party notices.
- Dependency licenses: mostly MIT; ECharts, TypeScript, xlsx are Apache-2.0; Pyodide is MPL-2.0 (file-level copyleft obligations if distributing modified Pyodide files). Sample datasets in `public/` and `sample-data/` have no separate license statement; clarify ownership before commercial use.
- `docs/screenshots/` has no image assets; README now says so instead of linking broken images.

## 13. Browser verification results

Not run in this session:
- No real browser session was opened, so desktop/mobile layout, light/dark themes, chart rendering/switching, PNG/CSV downloads, consent UI, and worker behaviour are **not visually or interactively verified**.
- No live LLM provider requests were made; provider fallback is verified with mocked `fetch` only.
- Real DuckDB-WASM and Pyodide execution in-browser was not run.
- Production build and TypeScript/lint/tests pass locally. A dev-server smoke test and manual browser checklist are recommended before merging.

## 14. License and commercialization findings

- Project declares MIT in `package.json` but has no LICENSE file; no new license was added (per instruction).
- Third-party licenses are compatible with commercial use (MIT/Apache-2.0/MPL-2.0), subject to Apache NOTICE requirements and MPL-2.0 file-level obligations for Pyodide.
- Sample data files are repository-owned with no explicit license; confirm rights.
- External LLM providers' terms and data-processing policies apply to data sent to them; users are now informed via consent notice and documentation.
- Optional Supabase and Upstash are free-tier capable, not mandatory; production fallback rate limiting works without paid infrastructure.

## 15. Final readiness assessment for Phase 1

Phase 0 fixes are implemented and verified by tests, typecheck, lint, build, and dependency audit. The repository is in a substantially better security, privacy, and data-correctness state and is ready for Phase 1 work **after** the user reviews this report and approves.

Before or during early Phase 1:
1. Run a real browser verification pass (CSV/XLSX/XLS/JSON upload, DuckDB/Pyodide results, chart switching, PNG/CSV export, consent UI, light/dark, mobile).
2. Confirm license file and sample-data rights.
3. Decide whether to keep the pre-release DuckDB-WASM or pin a stable release when published, and establish a SheetJS update process.
4. Configure Upstash in production for cross-instance rate limiting.
5. Push the branch/CI only after explicit approval; merge and deploy only after approval.

No merge, push, or deployment was performed.
