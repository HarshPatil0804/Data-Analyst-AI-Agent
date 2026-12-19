# Final release approval

## 17 December update · BLOCKED

Use the [current decision record and promotion procedure](CODEX_FINAL_HANDOVER.md) for this checkpoint. No A–M approvals recorded. The prior implementation evidence below remains historical. The local distribution check rejects the original assets and incomplete social metadata. Preserve all three unstaged edits pending explicit approval.

Date: 17 December 2026

Branch: `feature/phase-1-multilingual-voice-bi`

Starting checkpoint: `84348b791d7719b2cb22ba48eddbd4f8ea7fcee3` (verified HEAD at start; previous implementation commit `52f6f8aaf9a27894f1af7e75cac33eed3229d4a1`)

Final implementation commit: **`e171d9af836876165d96218d8933246646728dc2`** (local only)

Documentation commit: the local HEAD commit that adds/updates this document (reported in the final handoff; not pushed).

Overall status: **LOCAL RELEASE CANDIDATE — CONDITIONAL PASS. PRODUCTION RELEASE — BLOCKED** until the owner completes the external, manual, native-speaker, licensing/asset and deployment approval gates below. No push, merge, deploy, history rewrite, visibility change, root `LICENSE` addition, paid resource, production Supabase access, live LLM request or real microphone activation was performed. Mocked/static checks are not classified as live external-service verification. The three pre-existing user edits in `.gitignore`, `index.html` and `src/components/LanguageSelector.tsx` remain uncommitted and preserved; exact proposed corrections are in `docs/proposed-changes/`.

## 1. Final automated, build and static results — PASS

| Check | Actual result |
|---|---|
| `npm test` | **473 passed / 46 files** (0 failed; all 464 existing tests preserved, plus 9 new regression tests) |
| `npm run typecheck` | 0 errors |
| `npm run lint` | 0 errors, 11 pre-existing warnings (no new warnings) |
| `npm run build` | Passed in 955 ms; entry `index-Br2ykP5N.js` 498.93 kB / 160.29 kB gzip; `DashboardPage-xVejID21.js` 66.73 kB / 16.97 kB gzip; CSS `index-CLEwP5LM.css` 30.88 kB / 7.17 kB gzip; `GeoView-CIYEMa6A.js` 75.17 kB / 26.57 kB gzip; `geoWorld-Bg2LvG23.js` 257.95 kB / 98.65 kB gzip; `geoLand-CBKIDDqf.js` 126.32 kB / 49.82 kB gzip; `xlsx-lsaUQp_6.js` 358.18 kB / 121.77 kB gzip |
| `npm audit` | 0 vulnerabilities |
| `npm audit --omit=dev` | 0 vulnerabilities |
| `node eval/security/static-audit.mjs` | **30/30 checks passed** (static only; live external checks are not covered) |
| `node eval/chart-browser/run.mjs` | Pass (standard chart QA; all chart families, exports, no errors) |
| `node eval/chart-browser/run.mjs geo` | Pass (four geographic views, local boundary import, cached world reuse, no errors) |
| `node eval/chart-browser/run.mjs engines` | Pass (real DuckDB-WASM and Pyodide agreement) |
| `node eval/chart-browser/dashboard.mjs` | Pass (`DASHBOARD QA PASS`; mocked LLM, real local engines, stale replacement, privacy) |
| `node eval/chart-browser/final-dashboard.mjs` | Pass (`FINAL DASHBOARD QA PASS`; comparison/target values, PNG, print PDF, stale clearing, privacy) |
| `node eval/chart-browser/final-release.mjs` | Pass (`FINAL RELEASE VERIFICATION PASS`, 0 console errors; dark/light PNG, 100k export, print mode, axe, dialog focus, 12-language mobile checks) |
| `node eval/chart-browser/a11y-pages.mjs` | Pass (axe 0 violations on landing, analyst page and pin dialog; focus/Escape; 390 px layouts) |
| `node eval/chart-browser/benchmark.mjs` | Pass (`BENCHMARK PASS no console errors`; 1k/10k/100k rows × 4/8/12 cards) |

New regression coverage (9 tests): 6 in `src/lib/finalCleanupRegression.test.ts` (exclusive date filter end; large min/max without spread overflow; SQL LIMIT literal/quoted identifier handling and cap; read-only `REPLACE()` function; prepared synthetic parse/types/regions/malformed; contrast class check), 2 in `src/hooks/useAskQuestion.test.ts` (reset/dataset replacement invalidates in-flight answer and cache; response-language change clears answer cache), 1 in `src/components/VoiceInputButton.test.ts` (consent dialog initial focus, Escape close, focus restore). Full code review findings are in `docs/FINAL_CODE_REVIEW.md`.

## 2. Legacy geographic asset removal and production build audit — PASS

- Repository-wide search found no app, test, runtime, documentation or browser-QA dependency on `public/geo/world-countries.geojson` and `public/geo/india-states.geojson`; the only references were the licensing inventory script and licensing/checklist docs. Both files were removed in commit `e171d9af...`.
- Preserved unchanged: the built-in restricted 169-feature country layer (`src/lib/geoWorld.json`), background land layer, exclusion of India/Pakistan/China/Nepal/Bhutan/Myanmar/Bangladesh/Afghanistan, worldwide coordinate maps, user-provided GeoJSON, all four geographic chart families, geographic filtering, dashboard state and validation. No new geometry was added.
- Fresh `npm run build` emptied `dist/` (previous `dist/geo` is gone). Actual `dist` audit:
  - Files: `index.html`, `favicon.svg`, `icons.svg`, `og-image.png`, `sample-sales-data.csv`, and `assets/` (3.1 MB total). No `geo/` directory, no legacy filenames or references.
  - No `.map`, `.env*`, `.md` or `.ts` files in `dist`; no secret-like patterns found (checked service-role/API key patterns; no values printed).
  - All local asset references in `dist/index.html` resolve: `/favicon.svg`, `/og-image.png` (229,460 bytes, 1200×630), `/assets/index-Br2ykP5N.js`, `/assets/index-CLEwP5LM.css`.
  - Lazy chunks present for Dashboard, GeoView, geoWorld/geoLand, xlsx, DuckDB and Pyodide worker; metadata matches current working-tree `index.html`.
  - Still present pending owner decision: unverified `public/favicon.svg` and unused/unverified `public/icons.svg` (licensing item below); `public/sample-sales-data.csv` is still the untouched user-owned original.
- Regression/browser verification after removal: `npm test` (46 files/473 tests), `node eval/chart-browser/run.mjs geo`, all other browser suites above, and production-build synthetic/metadata QA passed with 0 console errors and 0 bad responses.

## 3. Synthetic sample replacements and production metadata QA — PASS (owner approval pending for overwrite)

- `sample-data/synthetic-sales-data.csv` is now a deterministic original synthetic dataset with **1,440 rows** (360 days × 4 regions × 1 product/day), same 6 columns/types and regions (`North`, `South`, `East`, `West`). SHA-256 `1c93056ce31531b05648c2932c2695cc5c50babbcc21f154e3153bf4515428c3`. Origin, formula and mapping are documented in `sample-data/README.md`.
- `synthetic-clean.csv` (8 rows), `synthetic-malformed.csv` (5 rows) and new original `synthetic-not-a-csv.txt` are prepared; hashes and purposes are in `sample-data/README.md`. Originals under `public/` and `sample-data/` were **not** overwritten.
- Production-build real Chrome QA (`tmp/h-synth-meta-results.json`):
  - Synthetic sales upload: `1,440 rows · 6 columns`, 0 warnings, type badges `date/string/string/number/number/boolean`; sample question "total revenue" matched expected sum 2,974,320 with mocked query; "total revenue by region" rendered a bar canvas; pinned card rendered on dashboard (`Total revenue`, ready, no error); 0 console errors.
  - Synthetic clean upload: `8 rows · 6 columns`, 0 warnings.
  - Synthetic malformed upload: `5 rows · 6 columns`, warning `2 row(s) had formatting issues (mismatched field counts) and may be incomplete.`, 5 preview rows still shown.
  - `synthetic-not-a-csv.txt`: rejected with `isn't a supported file type. Please upload a .csv, .xlsx, .xls, .json file.`; no data table rendered.
  - Bundled "sample sales data" button still loads the untouched original (`1,440 rows · 6 columns`).
- Metadata/assets in production build: `/favicon.svg` 200 (`image/svg+xml`), `/og-image.png` 200 (`image/png`, 229,460 bytes, 1200×630), `/sample-sales-data.csv` 200; browser decodes both images (favicon 48×46 rendered as supplied; OG 1200×630); desktop and 390 px landing `scrollWidth` = viewport; 0 console errors.
- Current user `index.html` edit still has relative `og:image` / `twitter:image` (`/og-image.png`), GitHub repo as `og:url`, and no image dimensions/alt. Exact corrected proposal is in `docs/proposed-changes/index-html.proposed` / `index-html-metadata.diff` (absolute production image/url, 1200×630, alt); not applied.

## 4. Clean 30-minute production lifecycle stress test — PASS for tested scope

Command: `LIFECYCLE_MINUTES=30 LIFECYCLE_REPLACE_MINUTES=5 node eval/chart-browser/lifecycle.mjs`

- Harness now defaults to the production `dist/` build served by Vite preview on `127.0.0.1:5201` with HMR disabled (`LIFECYCLE_MODE=dev` is opt-in for debugging) and records commit/working-tree metadata. The production harness smoke run (90 s) passed with 0 operation/console errors.
- Tested commit: **`e171d9af836876165d96218d8933246646728dc2`**; build served from `dist` created after final code edits (same working-tree content as commit A plus the three uncommitted user edits; docs proposals were untracked and not part of the build).
- Source/config edits during run: **none**; no rebuild, no HMR, no unrelated development operations. Start `2026-12-17T04:47:36Z`, end `05:17:42Z`; actual duration **1,800.0 s (30.03 min)**. Evidence: `tmp/h-lifecycle-full-results.json` (copy of `tmp/g-lifecycle-results.json`) and `tmp/h-lifecycle-full.log` (ignored `tmp/`).
- Operations: **1,957 cycles**; 6 uploads; 5 dataset replacements (5-minute interval); 25 asks; 25 pins; 133 filter adds; 266 filter resets; 133 cross-filter clicks / 133 applied; **9,760 chart switches**; 132 geo/table switches; 67 geo rendered events; 194 dashboard duplicates; 194 dashboard deletes; 96 config exports; 47 image exports; 78 theme toggles; 78 language switches; 38 mocked API requests.
- Errors: **0 operation errors**, **0 console/page errors**, error samples `[]`. Only external host `cdn.jsdelivr.net` (mocked `/api/*`).
- JS heap used: first **25.5 MB**, last **35.1 MB**, min 18.5 MB, max 82.4 MB; 5-minute averages after warm-up 29.5–30.6 MB (flat sawtooth, no upward trend). JS heap total first 55.0 MB / last 77.1 MB. CDP JS heap used first 23.4 MB / last 33.5 MB (min 16.8 / max 78.3).
- DOM nodes: first 8,345, last 1,652 (min 1,111, max 14,461).
- Live event listeners (CDP `JSEventListeners`): first 781, last 3,238, min 279, max 4,300; 5-minute averages 1,337 / 1,393 / 1,531 / 1,496 / 1,533 / 1,560 (bounded, varying with active cards/charts). The instrumented raw add-minus-remove counter rose 282 → 9,572; it counts calls on detached nodes too and is not a live-listener measure (GC reclaims detached nodes; heap/nodes do not grow).
- Observers: active 3 first, **2** at end and through most of the run (26,599 observes, 26,597 disconnects).
- Object URLs: **144 created, 144 revoked, 0 active at end** (max active 1 transiently during export).
- Workers: **2 active throughout** (7 created, 5 terminated as dataset replacements cycled); canvases 2–3; cards 4–5.
- Responsiveness: the lifecycle script does not record frame-gap metrics; it sustained 1,957 full operation cycles across the 30 minutes with 0 timeouts/errors and no stalled loop. Separate `final-release.mjs` measured 100k-row export rAF gaps max 132 ms (p95 132 ms).

No resource leak was confirmed in this run, and no source fix was required. This finite observation does **not** prove permanent memory-leak freedom.

## 5. Other final browser QA results — PASS

- `final-dashboard.mjs`: 6 cards; period comparison 600 vs 2,100 → −1,500 / −71.429%; percent comparison 33.3% vs 35.2% → −1.905 pp / −5.405%; target 6,000 → diff −100, 98.333% of target, not met; combined PNG 710,621 bytes 2400×4709 (export 1,229 ms); print PDF 118,855 bytes, summary/filter visible, controls hidden, light chart re-render restored; dataset replacement stale cards flagged and cleared by explicit action; only `cdn.jsdelivr.net` external; no dataset rows in localStorage.
- `final-release.mjs`: dark/light combined PNG 2400×4709 (light 673,641 bytes / 845 ms; dark 716,351 bytes / 496 ms, dark filter summary present); print PDF 123,178 bytes, summary visible, controls hidden; 100k-row synthetic export: 3 cards, KPI 50,946,540 before → 12,698,840 after Electronics filter (recalc 415 ms, reset 368 ms), export 242,823 bytes 2400×2127 in 198 ms, heap 157.7 → 162.2 MB, rAF max gap 132 ms; 12-language mobile checks and axe dashboard checks passed; 0 console errors.
- `a11y-pages.mjs`: axe violations `[]` on landing, analyst page and pin dialog; pin dialog `aria-modal=true`, focus inside (`BUTTON:Cancel`), Escape closes; landing and analyst 390 px `scrollWidth` = 390.
- `benchmark.mjs`: 100k rows/12 cards initial 1,196 ms, filter 417 ms, switch avg 450.6 ms, peak 194.7 MB; 100k rows/4 cards initial 337 ms, filter 90 ms; all configurations no console errors.
- Automation limits: axe/automated checks do not replace screen-reader, physical-device, native-speaker or live-service testing.

## 6. Code review, fixed defects and remaining findings

Full details in `docs/FINAL_CODE_REVIEW.md`. Summary:

- **Fixed:** inverted exclusive-end date filter (`dashboardEngine.ts`); spread-argument RangeError in large min/max aggregation (`dashboardEngine.ts`); SQL row-limit detection/rewriting inside string literals/comments and quoted identifiers (`sqlValidator.ts`); read-only `REPLACE()` function false rejection (`sqlValidator.ts`); stale in-flight answer/cache updates after reset/dataset replacement and cache on response-language change (`useAskQuestion.ts`); insufficient `text-red-600` contrast in three components (changed to `text-red-700`); voice consent dialog now takes initial focus, traps Tab, closes on Escape and restores focus (`VoiceInputButton.tsx`).
- **Not changed (low/medium, documented for follow-up):** unused `computePlanResult` ignores filters (dead code); `DashboardFilterBar` column/measure state can go stale after dataset replacement; `DashboardCardView` result pagination not reset; export status/truncation text hardcoded in English; immediate `revokeObjectURL` in download helpers works in Chrome but could be deferred; provider timeout timer not cleared; inline geo selection callback recreated; raw listener approximation counts detached nodes.
- **Independence preserved:** no Excel Agent or Agensi code/dependencies/references added; existing native CSV, XLS, XLSX and JSON parsing, DuckDB-WASM, Pyodide and data cleaning/normalization/analysis remain; no new dependency added.

## 7. Asset and licensing status — owner decisions BLOCKED

- `docs/proposed-assets/` contains original self-authored geometric SVG replacements: `favicon-original.svg`, `icons-original.svg`, `banner-original.svg`, `og-image.svg`, rendered `og-image.png` (1200×630); existing `public/favicon.svg`, `public/icons.svg`, `docs/banner.svg` were **not overwritten**. Current favicon and unused icons sprite remain unverified third-party-style assets until the owner approves replacement/removal.
- `public/og-image.png` was added as a **new** original project-branded 1200×630 image (rendered from `docs/proposed-assets/og-image.svg`; SHA-256 `65a6ea4be15985d6566b6f64cb1fee4d93f4f885f17de36ab172fb73f5ecacb6`) so the current metadata path resolves in production. Owner may approve, replace or remove it.
- Root `LICENSE` file is still absent while `package.json` declares `"license": "MIT"` and `"private": true`. No license was added. Owner review proposal: `docs/proposed-changes/package-license-proprietary.diff` (`"UNLICENSED"`), with note that `eval/security/static-audit.mjs` currently expects MIT and would need updating if applied; alternative is owner-approved MIT `LICENSE`. All third-party notices (MPL-2.0 pyodide/lightningcss; Apache-2.0 echarts/xlsx/typescript/apache-arrow; xlsx `node_modules/xlsx/LICENSE`; etc.) remain as inventoried in `docs/LICENSING_INVENTORY.md`.
- Legacy geo files were removed (resolved). User-owned sample originals remain in place; prepared replacements require owner approval before overwrite. Licensing inventory updated (`eval/security/license-inventory.mjs` and `docs/LICENSING_INVENTORY.md`).

## 8. User edits — reviewed, preserved, exact proposals prepared

| File | Current edit | Review and proposal |
|---|---|---|
| `.gitignore` | Appends `.vercel` and `.env*` after `!.env.example`; `.env.local.example` is tracked. | Real env files must stay ignored; examples must remain trackable. Current ordering lets `.env*` override `!.env.example`. Exact corrected proposal in `docs/proposed-changes/gitignore.proposed` / `gitignore.diff`: move `.env*` before exceptions and add `!.env.local.example`. Verified in a temp git repo: `.env`, `.env.local`, `.env.production`, `.env.custom` ignored; `.env.example`, `.env.local.example` trackable. |
| `index.html` | `og:url` = GitHub repo; `og:image`/`twitter:image` = relative `/og-image.png`. | Relative social image paths are unreliable for scrapers; `og:url` should be the app URL; add dimensions/alt. Exact proposal in `docs/proposed-changes/index-html.proposed` / `index-html-metadata.diff` using base `https://ai-data-analyst-agent-one.vercel.app` (confirm final domain). Current build works locally because `public/og-image.png` now exists. |
| `src/components/LanguageSelector.tsx` | Removes unused `type LanguageCode` import. | Approve as-is; typecheck/lint pass, no behavior/a11y/mobile/12-language change. No correction proposed. |

These three files remain modified/uncommitted; commit A `e171d9af...` excluded them.

## 9. Genuine remaining blockers and exact user actions before deployment

1. **Owner licensing/asset decisions:** choose root license (approve `"UNLICENSED"` metadata proposal or add MIT `LICENSE`); approve/apply or decline proposed synthetic replacements (`sample-data/` → originals; see `sample-data/README.md`); approve/apply or decline proposed original SVGs and decide whether to remove unused `public/icons.svg`; approve final `og:image.png` and apply/confirm metadata proposal/domain; preserve third-party notices.
2. **Owner review of three edits:** apply the `.gitignore` ordering and metadata proposals (or provide final domain), then commit the user edits intentionally.
3. **External live verification (not run; exact procedures in `docs/EXTERNAL_VERIFICATION_PROCEDURES.md`):**
   - Isolated Supabase project + synthetic users/migration: `RUN_ISOLATED_SUPABASE_TEST=yes node eval/security/supabase-isolation.mjs` and manual UI clear-all/unauthorized checks. Never use production Supabase or real data. Env names: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_TEST_USER_A_EMAIL`, `SUPABASE_TEST_USER_A_PASSWORD`, `SUPABASE_TEST_USER_B_EMAIL`, `SUPABASE_TEST_USER_B_PASSWORD`.
   - Isolated non-production Upstash: shared 20/60 s budget, sequential/concurrent/expiry/outage/proxy checks (no paid resource without approval). Env names: `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`.
   - Live provider smokes: one key at a time, minimum **5 `/api/generate-query` requests** total; synthetic schema `table data(date VARCHAR, region VARCHAR, revenue DOUBLE)` and question `What is total revenue?`; env names `GROQ_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `CEREBRAS_API_KEY`, `COHERE_API_KEY`; never print keys.
4. **Manual verification (all NOT RUN):** the 12 items in `docs/MANUAL_VERIFICATION_CHECKLIST.md` section 2 (real microphone consent/allow/deny, voice recognition English/Hindi/Marathi, cancel, TTS, audio language, browser compatibility, dashboard creation, cross-filtering, PNG light/dark, print/PDF, mobile 390 px, theme) plus real screen reader, physical devices/print review and native-speaker review of all 12 languages.
5. **Release execution:** explicit approval to push `feature/phase-1-multilingual-voice-bi`, merge/PR to `main`, configure Vercel env names (no service-role keys in `VITE_*`), deploy, and run a deployed smoke test with synthetic data. No push/merge/deploy has been done.

## 10. Release procedure and rollback (not executed)

1. Complete owner licensing/asset decisions, apply accepted proposals/user edits, rerun `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, both audits, `static-audit.mjs`, all browser QA suites and the production lifecycle smoke.
2. Complete isolated external tests and manual/native-speaker checklist; record evidence and sign-off; confirm production environment variable names in Vercel without printing values.
3. Review final diff; commit approved user edits; push only with explicit approval; open/merge PR; deploy with Vercel.
4. Deployed smoke with synthetic data (upload, question, dashboard, PNG/print, language/theme) and inspect redacted logs. Do not use live user data.
5. Rollback: promote previous Vercel deployment or revert the approved commit on a branch; rotate credentials if a leak is suspected; remove affected/unlicensed assets and replace only with approved originals/synthetics; delete synthetic external test accounts/rows/resources.

## 11. Requirement status summary

| Requirement / gate | Status | Evidence |
|---|---|---|
| Checkpoint and user edits preserved | PASS | Started at `84348b7...`; 3 user edits still uncommitted; proposals prepared |
| Project independence (no Excel Agent/Agensi) | PASS | No code/deps/integration; native CSV/XLS/XLSX/JSON, DuckDB-WASM, Pyodide preserved |
| Legacy geo removal + build/dist audit | PASS | Files removed in `e171d9af...`; `dist/geo` absent; no legacy refs; 169-feature layer/exclusions unchanged |
| Synthetic replacements prepared and browser-verified | PASS (overwrite pending owner approval) | `sample-data/README.md`, production QA in `tmp/h-synth-meta-results.json`; originals untouched |
| Original asset proposals and OG image | PASS (approval pending) | `docs/proposed-assets/`; `public/og-image.png` new 1200×630; current favicon/icons/banner untouched |
| Root license inconsistency reported/proposal prepared | PASS (owner decision BLOCKED) | `docs/proposed-changes/package-license-proprietary.diff`; no LICENSE added |
| Code review + fixes + regression tests | PASS | `docs/FINAL_CODE_REVIEW.md`; 9 new tests; 473/473 pass |
| Clean 30-min production stress test | PASS for tested scope | 1,800 s, 1,957 cycles, 0 errors, 0 active object URLs, heap/node/worker bounded; not permanent leak proof |
| Regression suites/tests/typecheck/lint/build/audits/static | PASS | Tables above |
| External live verification | BLOCKED | Not run; no production Supabase, no paid Upstash, no live LLM calls |
| Manual/native-speaker/device verification | BLOCKED | Not run; checklist prepared |
| Owner licensing/asset/sample decisions | BLOCKED | Decisions pending |
| Production deployment | BLOCKED | Local commits only; no push/merge/deploy |

**Final recommendation:** keep commit `e171d9af...` (plus this local docs commit) as a **VERIFIED LOCAL RELEASE CANDIDATE — CONDITIONAL PASS**. Do **not** push, merge or deploy until the owner completes the listed licensing/asset, external, manual/native-speaker and release-execution approvals.

## Evidence files (ignored under `tmp/`, not committed)

`tmp/h-final-test.log`, `tmp/h-final-tsc.log`, `tmp/h-final-lint.log`, `tmp/h-final-build.log`, `tmp/h-static-audit.log`, `tmp/h-audit-final.log`, `tmp/h-audit-prod-final.log`, `tmp/h-qa-standard.log`, `tmp/h-qa-geo.log`, `tmp/h-qa-engines.log`, `tmp/h-qa-dashboard.log`, `tmp/h-qa-finaldash.log`, `tmp/h-qa-finalrelease.log`, `tmp/h-qa-a11y.log`, `tmp/h-qa-bench.log`, `tmp/h-synth-meta-qa.log`, `tmp/h-synth-meta-results.json`, `tmp/h-lifecycle-smoke.log`, `tmp/h-lifecycle-smoke-results.json`, `tmp/h-lifecycle-full.log`, `tmp/h-lifecycle-full-results.json`, `tmp/h-tested-commit.txt`, `tmp/h-stress-working-tree.txt`, `tmp/g-final-release-results.json`, `tmp/g-a11y-pages-results.json`, `tmp/g-export-light.png`, `tmp/g-export-dark.png`, `tmp/g-export-100k.png`, `tmp/g-dashboard-print.pdf`.
