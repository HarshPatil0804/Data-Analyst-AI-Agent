# Phase 0 — Final Integration and Security Verification

Date: 2026-12-15
Branch: `feature/phase-0-security-stability`
Baseline commit: `be7366ccb9bfbf469b7bd5c3dfb0b964f968b9b3`
Final code/fix commit: `13579d650abcf0b7d4f2037297d71cc57caf63c9`
Report commit: the commit that adds this file (see `git log -1 -- docs/PHASE_0_FINAL_VERIFICATION.md`).

## 1. Verdict

**CONDITIONAL PASS**

Phase 0 is verified for the areas covered below: real-browser upload, normalization, DuckDB-WASM and Pyodide execution, analytical accuracy, ECharts 6.1.0 rendering/export, security restrictions, privacy behavior, and automated checks all pass. Two verification items could not be executed safely in this environment: Supabase cross-user isolation / history clear-all, and live LLM provider calls. Distributed rate limiting also requires Upstash in production. These are documented conditions, not Phase 0 failures.

Conditions before production/commercial release:

1. Configure Upstash Redis in Vercel for distributed rate limiting; the in-memory fallback is per serverless instance only.
2. Test Supabase RLS and history clear-all against a safe local or staging Supabase project.
3. Add a project `LICENSE` file and confirm rights to the repository sample datasets before redistribution.
4. Run one live-provider smoke test with approval when provider quota may be used.
5. Keep the pre-release DuckDB-WASM and SheetJS CDN tarball under review until stable/registry alternatives are available.

No push, merge, deployment, production Supabase access, or live LLM provider call was performed. `.gitignore` and `index.html` remain uncommitted user changes.

## 2. Method and environment

- Browser automation: Playwright 1.66.0, headless system Chrome (`C:/Program Files/Google/Chrome/Application/chrome.exe`). The cached Playwright Chromium build did not match the installed Playwright version, so system Chrome was used.
- Dev server: Vite on `http://127.0.0.1:5173`.
- No live services: `GROQ_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `CEREBRAS_API_KEY`, `COHERE_API_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `UPSTASH_REDIS_REST_URL`, and `UPSTASH_REDIS_REST_TOKEN` were forced empty when starting the server. All `/api/**` requests were mocked in the browser harness.
- Synthetic fixtures: generated in the harness under the OS temp folder; common fixture had 5 rows and columns `région`, `order date`, `revenue`, `units`, `in_stock`, `note`, `mixed`. Values: revenue `100, 200, 300, null, 500.5`; units `1..5`; regions `Nord, Nord, Sud, Sud, Est`; dates Jan–Mar 2025.
- Playwright was installed with `npm install --no-save --package-lock=false playwright@1.66.0`; `package.json` and `package-lock.json` stayed unchanged.

## 3. Real browser test results

### 3.1 Landing page and navigation

- Landing title: `AI Data Analyst Agent — ask your CSV questions, get real verified answers`.
- Hero, features, architecture, and footer disclosure were present.
- `Try the live demo` and direct `/app` navigation worked; `← Home` returned to `/`.
- No console errors were recorded across the browser run.

### 3.2 Upload, preview, and normalization

- CSV upload preview: **5 rows · 7 columns**.
- Headers with types: `région STRING`, `order date DATE`, `revenue NUMBER`, `units NUMBER`, `in_stock BOOLEAN`, `note STRING`, `mixed STRING`.
- First row: `Nord | 2025-01-05 | 100 | 1 | true | alpha | 1`.
- Missing revenue value was accepted and treated as null by both engines.
- `mixed` column was typed as string after scanning all values.
- Consent gate appeared before the AskBar; after `I understand, continue`, the AskBar became available and consent was stored as `1`.
- XLSX, XLS, and JSON uploads each showed **2 rows · 3 columns** and returned SQL result **`2 | 30`**.
- Duplicate headers: `revenue` was renamed `revenue_2`, with warning: `Duplicate column name(s) were renamed so no data is lost: "revenue" -> "revenue_2".` SQL returned `Nord 10 20`, `Sud 30 40`.

### 3.3 Dataset replacement and worker behavior

- Replacing the dataset with dataset B (2 rows): Python returned `2`, SQL returned `2 | 16`.
- Large result cap: 6,000-row dataset produced `Showing 50 of 5,000 row(s)` in both SQL and Python.
- Pyodide timeout: hanging `while True: pass` recovered after **31.36 s** (two attempts), with `SELF-CORRECTED AFTER 2 ATTEMPTS` and a valid result `2`.
- Worker cancellation: starting a hanging Python run, resetting/uploading dataset B mid-run, then asking Python returned **`2`** with no error.
- Worker reset after dataset replacement also worked (Python saw the new 2-row dataset).

## 4. Analytical accuracy (SQL vs Python)

Both engines ran against the same normalized 5-row fixture. Actual values are the displayed results from the browser.

| Check | SQL actual | Python actual | Expected | Result |
|---|---|---|---|---|
| Basic stats: COUNT, SUM, AVG, MIN, MAX, non-null count | `5 \| 1,100.50 \| 275.13 \| 100 \| 500.50 \| 4` | `5 \| 1,100.50 \| 275.13 \| 100 \| 500.50 \| 4` | same; raw avg 275.125 | Pass |
| Group-by region SUM | `Est 500.50`, `Nord 300`, `Sud 300` | `Est 500.50`, `Nord 300`, `Sud 300` | same | Pass |
| Date filter `>= 2025-02-01`: count, SUM | `3 \| 800.50` | `3 \| 800.50` | same | Pass |
| Stddev and correlation | `171.00 \| 1` | `171.00 \| 1` | raw sd 171.002132; corr 0.999999756 | Pass |
| Numeric precision: SUM, MAX | `1,100.50 \| 500.50` | `1,100.50 \| 500.50` | same | Pass |

- Unicode column reference `"région"` worked in both SQL and Python.
- Duplicate-header dataset: SQL handled `revenue` and renamed `revenue_2` and returned Nord `10 | 20`, Sud `30 | 40`.
- Missing-value handling: SQL `COUNT(*)` = 5 and `COUNT(revenue)` = 4; Python `len(df)` = 5 and `revenue.count()` = 4.
- One initial Python date-filter difference was a harness code-shape error (returning two rows instead of one); using a single-row DataFrame produced `3 | 800.50`, matching SQL. No application bug.

## 5. Visualization verification

ECharts 6.1.0 rendered in the browser from the group-by result.

- Initial Bar canvas: **764 × 320**, 613 non-transparent sampled pixels.
- Chart-type switching:
  - Bar, Line, Pie, Scatter each rendered a canvas with a distinct canvas signature.
  - KPI rendered the value card **`Est / REGION`** and no canvas.
  - Table showed the fallback note `Showing the data table below.` and no canvas.
- **Regression found and fixed:** switching from a chart to KPI initially produced an empty card. React reused the ECharts container DOM node for the KPI wrapper, and ECharts `dispose()` cleared its children. `ChartViewer` now uses distinct keys for the KPI, table, and chart branches; the KPI card renders correctly and a regression test was added (`src/components/ChartViewer.test.ts`).
- Natural-language override with mocked API:
  - `"make it a pie chart"` activated Pie, rendered a canvas, and made **0 API calls**.
  - `"just show me the table"` showed the table fallback note and no canvas.
- PNG export: `total-by-region.png`, **43,355 bytes**, valid PNG signature.
- CSV export: `chart-group-data.csv`, content `region,total / Est,500.5 / Nord,300 / Sud,300`.
- Theme toggle: light → dark changed body background to `rgb(28, 26, 46)`; result table remained visible.
- Responsive overflow checks:
  - App: 390×844, 820×1180, 1440×900 — no horizontal overflow; nav visible.
  - Landing: 390×844, 820×1180, 1440×900 — no horizontal overflow.
- Screenshots were captured in `tmp/` (not committed) and inspected for desktop landing, desktop app light/dark, mobile light, and mobile/tablet chart dark. The mobile chart scaled to the viewport; the data table scrolls horizontally inside its container.
- Malicious labels: no `window.__xss`, no `img` or `script` inside the answer card, malicious title/label rendered as plain text, no HTML tooltip element. Tooltips use ECharts `richText`.

## 6. Security verification

### 6.1 SQL and Python restrictions

Browser-verified with mocked model output:

- SQL `DROP TABLE data` was rejected after 3 attempts: `Only plain SELECT queries are allowed — this one started with "DROP".`
- SQL `read_csv('/etc/passwd')` was rejected: `Query uses a disallowed function: read_csv.`
- Python `import os` rejected: `Generated code imports a disallowed module: os.`
- Python `open(...)` rejected: `Generated code uses a disallowed pattern: open(...).`
- Python `import js` rejected: `Generated code uses a disallowed pattern: JavaScript interop.`
- Python `import urllib.request` rejected: `Generated code imports a disallowed module: urllib.`
- Python restricted builtin: `help()` passed the regex validator but failed inside the worker scope after 3 attempts (restricted builtins enforced in the Pyodide worker).
- Unit coverage also exercises disallowed `importlib`, `pyodide.http`, reflection/dunder patterns, `eval`/`exec`, external SQL functions, system catalogs, unauthorized joins, and LIMIT caps.

### 6.2 Execution limits and isolation

- SQL result limit is enforced by the validator and by DuckDB execution; numeric LIMITs are capped and results are sliced to 5,000 rows.
- Python results are capped at 5,000 rows in the worker.
- Execution timeout: 15 s, with worker teardown/recreation; browser timeout test recovered after two attempts (~31 s).
- Python runs in a Web Worker with Pyodide/WASM, restricted builtins, an import allowlist, and a copy of `df`.
- **Do not treat this as a complete security sandbox.** Builtins/import restrictions are defense in depth alongside Web Worker/WASM isolation; a browser/WASM runtime compromise or future Pyodide JS bridge change could expand risk. SQL validation is regex/token-based, not a full SQL parser, and limits are time/row limits, not memory quotas.

### 6.3 Prompt injection

- The browser sends the question to our own `/api/generate-query`; the API wraps schema, question, history, and previous attempt in explicit `<untrusted_...>` blocks and removes embedded closing tags.
- Handler-level test: a question containing `</untrusted_question>` was sent to the mocked provider with `[end-tag removed]`, and the raw closing-tag injection sequence was absent from the provider request.
- Prompt-injection defenses reduce but cannot eliminate model-level injection risk; generated SQL/Python/chart output remains untrusted and is validated.

### 6.4 API validation and error redaction

HTTP checks against the local Vite dev server:

| Request | Status | Body |
|---|---|---|
| `/api/generate-query` malformed JSON | 400 | `Invalid request body.` |
| `/api/generate-query` missing question | 400 | `Missing question.` |
| `/api/generate-query` oversized body (~70 KB) | 400 | `Request body is too large.` |
| `/api/generate-answer-summary` missing resultSummary | 400 | `Missing resultSummary.` |
| `/api/generate-query` valid body, no provider keys | 500 | `The AI service is not configured on this server.` |
| `/api/generate-answer-summary` valid body, no provider keys | 500 | `The AI service is not configured on this server.` |

- Unit tests cover non-POST 405, wrong types, oversized arrays, malformed history, provider failure/fallback with mocked fetch, invalid chart config dropping, and generic 500 error redaction without internal details or API key names.
- No raw dataset values appeared in server stdout/stderr logs during the browser runs.

### 6.5 Rate limiting and serverless limitation

- Shared budget: 20 requests / 60 s per IP across the three API routes.
- Concurrency test: 25 concurrent `checkRateLimit` calls with the in-memory limiter allowed exactly **20** and limited **5**.
- Upstash-unavailable test: with a configured but unreachable Upstash URL and failing fetch, 21 concurrent calls allowed **20** and limited **1**, using the in-memory fallback. The test took ~4.3 s because the Upstash client retries.
- Route-level test: after exhausting the budget, `/api/generate-query` returned **429**.
- Local development is intentionally unlimited when `NODE_ENV !== "production"` and Upstash is not configured. Therefore the dev-server HTTP run did not produce a 429; the 429 route path is verified by the unit test with forced memory limiting.
- **Vercel serverless limitation:** the in-memory fallback is per instance and is not shared across serverless instances or regions. It prevents unlimited requests within one warm instance during an Upstash outage, but it does not provide a reliable global limit. Production should configure Upstash (`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`). If Upstash is unavailable, expect approximate per-instance protection only.
- IP extraction prefers `x-vercel-forwarded-for`, then `x-forwarded-for`, then `x-real-ip`. Self-hosting must use a trusted proxy that overwrites these headers; otherwise clients can spoof them.

## 7. Privacy verification

### 7.1 Outbound requests

- Observed outbound hosts: `127.0.0.1:5173` (app/API) and `cdn.jsdelivr.net` (static DuckDB/Pyodide assets). No other hosts.
- `generate-query` request keys: exactly `history`, `previousAttempt`, `provider`, `question`, `schemaDescription`.
- `generate-answer-summary` request keys: exactly `provider`, `question`, `resultSummary`.
- No API request contained the full dataset rows.
- Default schema description contains only:
  ```
  Table name: data
  Total rows: 5
  Columns:
    - région (string)
    - order date (date)
    - revenue (number)
    - units (number)
    - in_stock (boolean)
    - note (string)
    - mixed (string)
  ```
  No raw sample values were present.
- With consent enabled, one caption request was made for a group-by result. With result sharing disabled, **0** caption requests were made. A scalar result used a local caption and made **0** API requests for its caption.
- Source text and footer/README now disclose questions, column metadata, bounded history, and computed result previews sent to the configured AI provider.

### 7.2 Result-preview opt-out and history

- The checkbox is now labeled `Send computed result previews to AI`.
- Verification sequence: ask a raw-list query with consent on, disable the checkbox, then ask a follow-up.
- Follow-up history result summary was replaced with `Result preview hidden by user privacy setting.`; raw fixture values were absent from the outbound history (`rawInHistory: []`) and from `localStorage` (`rawInStorage: []`).
- Caption calls after opt-out: **0**.
- Saved Supabase history entries also redact `resultSummary` and omit `answerSummary` when sharing is disabled.

### 7.3 Consent, local storage, and history page

- Consent gate appears before the AskBar and is stored as `ai-data-analyst:ai-consent=1`.
- `localStorage` after queries contained only theme and consent keys; no raw dataset values or local conversation history.
- Logged-out `/history` shows the login prompt (`Login isn't set up for this deployment yet.`) and did not show a clear-all control.
- **Unverified:** Supabase cross-user isolation and history `Clear all history` could not be executed because no safe local/staging Supabase environment is configured. RLS policies in `supabase/migrations/001_conversation_history.sql` restrict select/insert/delete to `auth.uid() = user_id` and have no update policy, but policy inspection is not runtime verification.
- Optional history in Supabase is stored only when logged in; the UI discloses this and allows deletion.

## 8. Credential scan findings

Scans were run against tracked files, all Git history (`git log --all -p`), and the production `dist/` bundle. Complete credential values were not printed.

- Tracked files scanned: **134**.
- Pattern hits in tracked files: **3**, all non-secret:
  - `.env.local.example`: placeholder `UPSTASH_REDIS_REST_TOKEN=your_upstash_redis_rest_token_here`.
  - `api/apiSecurity.test.ts`: test value `test-token`.
  - `docs/PHASE_0_SECURITY_STABILITY_REPORT.md`: the word `service_role` in documentation.
- Git history hits: **4**, all placeholders/docs/test text:
  - `be7366c`: `.env.local.example` placeholder and `service_role` documentation.
  - `4dea700`: `README.md` placeholder `UPSTASH_REDIS_REST_TOKEN=<your token>`.
  - `b51afe2`: `README_RATE_LIMITING.md` placeholder `UPSTASH_REDIS_REST_TOKEN=<your token>`.
- Production `dist/` hits: **0**.
- No provider keys, JWTs, private keys, Upstash tokens, or service-role credentials were found. No rotation is required based on these scans.
- `.env` and `.env.local` exist locally, are ignored, and were not read or printed.
- Note: the earlier Phase 0 report said "no matches" for token assignment patterns. The precise result is no **real credentials**; placeholder, test, and documentation hits exist as listed above.

## 9. License and intellectual-property findings

- Repository root has **no `LICENSE` file** (no LICENSE/LICENCE/COPYING/NOTICE tracked). `package.json` declares `"license": "MIT"`. No license was added and repository visibility was not changed.
- Direct dependency license fields:
  - MIT: `@duckdb/duckdb-wasm` 1.33.1-dev57.0, `@supabase/supabase-js` 2.120.0, `@tailwindcss/vite` 4.3.5, `@upstash/ratelimit` 2.2.4, `@upstash/redis` 1.41.1, `papaparse` 5.7.2, `react` 19.3.1, `react-dom` 19.3.1, `react-router-dom` 7.18.7, `tailwindcss` 4.3.5, `vite` 8.4.3, `vitest` 5.1.2, `jsdom` 29.1.1, `oxlint` 1.98.0, and `@types/*` packages.
  - Apache-2.0: `echarts` 6.1.0 (includes LICENSE and NOTICE files), `typescript` 6.0.3, `xlsx` 0.20.3 (installed from the SheetJS CDN tarball, includes LICENSE).
  - MPL-2.0: `pyodide` 314.0.3 (license declared in package metadata; no LICENSE file in the installed package folder).
- Sample datasets/assets: `public/sample-sales-data.csv`, `sample-data/sample-clean.csv`, `sample-data/sample-malformed.csv`, and `sample-data/not-a-csv.txt` have **no separate license statement**. Confirm ownership/rights before commercial redistribution.
- Commercial redistribution notes:
  - MIT and Apache-2.0 dependencies are generally compatible with commercial use; keep copyright/license notices and satisfy Apache-2.0 NOTICE obligations for ECharts.
  - MPL-2.0 is file-level copyleft: distributing modified Pyodide files requires making those modified files available under MPL-2.0; unmodified use in a larger application is generally compatible with commercial distribution.
  - The project's own license is declared only in `package.json`; add an actual `LICENSE` file before redistribution.
  - External LLM providers' terms and data-processing policies apply to data sent through them.
  - SheetJS is installed from a vendor CDN tarball; `npm audit` does not cover that distribution channel.

## 10. Remaining limitations and unverified items

- **Supabase cross-user isolation** and **history clear-all**: unverified at runtime; no safe Supabase environment was configured. RLS policy text was inspected only.
- **Live LLM provider calls**: not executed, to avoid spending quota. Provider fallback, validation, redaction, and prompt wrapping were verified with mocked fetch and browser-mocked `/api/**`.
- **Distributed rate limiting**: not guaranteed without Upstash. In-memory fallback is per serverless instance and per process; it is not shared across Vercel instances. Configure Upstash for production.
- **Python isolation**: restricted builtins/imports and worker isolation are defense in depth, not a certified sandbox. Browser/WASM compromise or Pyodide JS-bridge changes are outside this verification.
- **SQL validation**: regex/token-based, not a complete SQL parser. Time and row limits exist; memory quota is not enforced.
- **DuckDB-WASM** remains a pre-release build (`1.33.1-dev57.0`); no stable dist-tag was available for the current major line.
- **xlsx 0.20.3** comes from the SheetJS CDN tarball and is not tracked by npm audit advisories; manual update review is required.
- **Browser test coverage**: screenshots were inspected for representative desktop/mobile/tablet views, not every screen/state. No horizontal overflow was measured at 390, 820, and 1440 widths.
- **CI**: workflow exists but has not run on GitHub because the branch was not pushed.

## 11. Final automated checks

All commands were run after the final fixes.

| Check | Command | Result |
|---|---|---|
| Tests | `npm test` | **300 passed, 0 failed**, 29 test files |
| TypeScript frontend + API | `npx tsc -b --pretty false` | **0 errors** |
| Lint | `npm run lint` | **0 errors, 7 warnings** |
| Production build | `npm run build` | **Success**, main JS `942.88 kB` / `310.68 kB` gzip; CSS `25.52 kB` / `6.13 kB`; DuckDB `188.86 kB`; xlsx `358.17 kB`; worker `22.77 kB` |
| Audit | `npm audit` | **0 vulnerabilities** |
| Production audit | `npm audit --omit=dev` | **0 vulnerabilities** |

- Test count increase from the 294 baseline: +2 ChartViewer KPI/table regression tests, +1 concurrent in-memory rate-limit test, +1 Upstash-unavailable fallback test, +1 handler-level prompt-injection test, +1 result-preview redaction test = **300**.
- Lint reports 7 non-functional warnings: 4 `react(set-state-in-effect)`, 2 `react(only-export-components)`, and 1 `react(purity)` in `Footer.tsx` (`new Date()` during render). None are errors; the verification changes did not introduce a new warning.
- Main JS bundle measured 942.88 kB, versus 912.87 kB reported for `be7366c`. The verification fixes add only the chart branch keys, opt-out handling, label text, and tests; no new production dependency was added. Actual measured build output is reported here.
- `package.json` and `package-lock.json` were not changed by browser verification.
- Final code/fix commit: `13579d650abcf0b7d4f2037297d71cc57caf63c9`.
- Uncommitted preserved user changes: `.gitignore`, `index.html`.
- No push, merge, deploy, or Phase 1 feature implementation was performed.
