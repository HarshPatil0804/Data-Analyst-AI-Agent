# Phase 1 release readiness checklist

Status: **Local release candidate — CONDITIONAL PASS. Production release — BLOCKED pending user-controlled external, manual and legal gates.**

Branch: `feature/phase-1-multilingual-voice-bi`. No push/merge/deploy was performed. Preserve `.gitignore`, `index.html`, `src/components/LanguageSelector.tsx` user edits until the user decides to commit or keep them. Detailed final evidence is in `docs/FINAL_RELEASE_APPROVAL.md`.

## 1. Local implementation completeness — PASS

- [x] Combined dashboard PNG export (charts, geo maps, KPIs, comparisons, targets, tables within 20×12 limit, title, active filters, provenance, light/dark theme colours, loading/blank/error guards, Unicode, localized errors).
- [x] Printable A4 landscape dashboard layout + browser print-to-PDF support, print summary, hidden controls, light chart rendering during print, table clipping removed in print.
- [x] Previous-period KPI comparison and optional KPI targets (validation, persistence, memory-only storage, guards).
- [x] Explicit stale-card removal after dataset replacement; stale snapshots never presented as current.
- [x] 12-language resources extended and validated; no new dependency; no geographic assets/drill-down change; 169-feature layer and exclusions preserved.
- [x] Final release fixes: print controls hidden and cards no longer split across pages; confirm and pin dialogs take/trap focus and close with Escape; contrast fixes; keyboard-focusable scrollable table regions; mobile navbar wrapping removes Malayalam overflow; 12-language placeholder audit test added.

## 2. Automated and browser verification — PASS for tested scope

- [x] `npm test`: **464 passed / 44 files** (all 462 previous tests preserved plus 2 new locale placeholder/control audit tests).
- [x] `npm run typecheck`: 0 errors.
- [x] `npm run lint`: 0 errors, 11 existing warnings (no new warnings).
- [x] `npm run build`: passed; entry 497.34 kB / 159.67 kB gzip; dashboard 66.73 kB / 16.97 kB gzip; CSS 30.88 kB / 7.17 kB gzip.
- [x] `npm audit` and `npm audit --omit=dev`: 0 vulnerabilities.
- [x] `node eval/security/static-audit.mjs`: 30/30 static checks.
- [x] `node eval/chart-browser/run.mjs`, `... geo`, `... engines`: pass.
- [x] `node eval/chart-browser/dashboard.mjs`: pass (`DASHBOARD QA PASS`).
- [x] `node eval/chart-browser/final-dashboard.mjs`: pass (`FINAL DASHBOARD QA PASS`).
- [x] `node eval/chart-browser/benchmark.mjs`: pass (1k/10k/100k × 4/8/12 cards; no console errors).
- [x] `node eval/chart-browser/final-release.mjs`: pass with strict assertions: light/dark combined PNG visual review, 5-page PDF print review, 100,000-row synthetic export metrics, axe-core desktop/mobile dashboard checks, confirm dialog focus/Escape, 12-language desktop/mobile checks.
- [x] `node eval/chart-browser/a11y-pages.mjs`: pass: axe-core 0 violations on landing, analyst page, pin dialog; pin dialog focus/Escape; 390 px landing/analyst layouts.
- [x] Extended 30-minute lifecycle/memory stress test: see `docs/FINAL_RELEASE_APPROVAL.md` and `tmp/g-lifecycle-results.json` for actual counts and metrics. Results are a bounded observation, not proof of permanent leak freedom.
- [x] Dedicated PDF viewer page-by-page visual review of all 5 pages: page breaks, readability, Unicode, applied filter and hidden controls confirmed.
- [x] Dark-theme combined PNG visual review completed; no blank chart canvas or clipped content confirmed.
- [x] 100,000-row synthetic dataset combined PNG export measured; raw rows are not rendered into images/PDFs (table cap remains 20 rows × 12 columns).
- [x] Automated accessibility audit (axe-core WCAG 2 A/AA + keyboard/focus checks) and 12-language key/placeholder/UI overflow checks. **Actual screen-reader testing and native-speaker review were not performed.**

## 3. External service verification — BLOCKED

Exact safe reproducible steps are in `docs/EXTERNAL_VERIFICATION_PROCEDURES.md`. Mocked/static results below are not external verification.

- [ ] Supabase cross-user read/write/update/delete isolation, clear-all scope, unauthorized/invalid-token and signed-out behavior in an isolated project. Static policies and mocked tests pass; live test **not run**. Use `eval/security/supabase-isolation.mjs` only with synthetic accounts, migration applied, `RUN_ISOLATED_SUPABASE_TEST=yes`, and an isolated localhost/dedicated staging host. Never use production data.
- [ ] Distributed Upstash limiting: shared 20/60 s budget, concurrent requests across two instances, window expiry, outage fallback, trusted-proxy identity handling. Static review and mocked/in-memory tests pass; live distributed test **not run**; no paid resources consumed.
- [ ] Live provider smoke tests for Groq, Gemini, Mistral, Cerebras, Cohere: minimum 5 `/api/generate-query` requests (1 per provider, one configured key at a time), synthetic schema/question, check `provider` field and safe executable SQL, check current quota/cost. Mocked response/auth/429/timeout/cancellation/fallback tests pass; **no live calls made**. Env names: `GROQ_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `CEREBRAS_API_KEY`, `COHERE_API_KEY` (never commit values).

## 4. Manual hardware and user verification — BLOCKED

Concise steps with exact expected outcomes and result-recording columns are in `docs/MANUAL_VERIFICATION_CHECKLIST.md` section 2. All are **NOT RUN** until the user performs them on target devices.

- [ ] Real microphone permission, speech recognition in English, Hindi and Marathi, cancellation, unsupported/denied path.
- [ ] Real speaker playback, voice selection/audio language selection, pause/stop/resume.
- [ ] Browser compatibility in Chrome, Edge and one other available browser.
- [ ] Dashboard creation, manual/cross-filtering, PNG export light/dark, browser print-to-PDF, mobile layout (390 px) and theme switching.
- [ ] Screen-reader testing with a real screen reader (NVDA/VoiceOver/TalkBack) and physical-device mobile/tablet review.
- [ ] Physical print / PDF viewer A4 landscape inspection on target printer/viewer (automated PDF render review passed; physical print not done).
- [ ] Native-speaker translation review for all 12 languages; automated checks do not certify translation quality/tone.

## 5. Legal and licensing decisions — BLOCKED

Detailed per-file rights review and synthetic replacements are in `docs/LICENSING_INVENTORY.md`.

- [ ] Decide whether to add root `LICENSE` file. `package.json` declares MIT; root LICENSE is absent; no license file was added by verification.
- [ ] Confirm or replace unverified sample datasets/assets: `public/sample-sales-data.csv`, `sample-data/sample-clean.csv`, `sample-data/sample-malformed.csv`, `sample-data/not-a-csv.txt`, `public/favicon.svg`, `public/icons.svg`, `docs/banner.svg`. Synthetic replacements are prepared at `sample-data/synthetic-sales-data.csv`, `sample-data/synthetic-clean.csv`, `sample-data/synthetic-malformed.csv`; old files were not overwritten.
- [ ] Remove or replace unused legacy `public/geo/world-countries.geojson` and `public/geo/india-states.geojson` before distribution. They are not referenced by app code but are copied from `public/` into builds; the country file matches the full upstream Natural Earth layer (likely includes the eight excluded countries) and the India states layer is unverified for political-boundary compliance. Do not import unverified geometry.
- [ ] Preserve `docs/GEOGRAPHIC_DATA_SOURCES.md` notices/hashes and the 169-feature layer excluding India, Pakistan, China, Nepal, Bhutan, Myanmar, Bangladesh and Afghanistan. Do not add unverified political boundaries or claim legal mandate.
- [ ] Supply `public/og-image.png` or update `index.html` metadata (user edit references `/og-image.png`, but the file is absent). Also review the user `.gitignore` `.env*` pattern because it overrides the earlier `!.env.example` exception.
- [ ] Review dependency obligations in `docs/LICENSING_INVENTORY.md` (MPL-2.0: pyodide/lightningcss; Apache-2.0: echarts/xlsx/TypeScript/apache-arrow; etc.).

## 6. Production deployment readiness — BLOCKED

- [ ] All external verification gates above pass in authorized isolated environments.
- [ ] Legal/licensing decisions recorded; root license decision made; sample/SVG/public geo disposition approved by owner.
- [ ] Real audio/native-speaker/manual checklist signed off by user.
- [ ] Production environment variables configured (names only): provider keys, optional `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`, optional `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`; never place service-role keys in `VITE_*`.
- [ ] Decide and execute push/merge/deploy only with explicit user approval. Current branch is local-only.

## Release gate summary

| Gate | Status |
|---|---|
| 1. Local implementation completeness | PASS |
| 2. Automated and browser verification | PASS (documented limits; not permanent leak proof) |
| 3. External service verification | BLOCKED (not run) |
| 4. Manual hardware/native review | BLOCKED (not run) |
| 5. Legal and licensing decisions | BLOCKED (owner decisions required) |
| 6. Production deployment readiness | BLOCKED (pending gates above) |

**Do not mark production release PASS while live Supabase isolation, distributed rate limiting, live provider smoke tests, legal/licensing decisions and manual hardware/native-speaker gates remain unverified.**
