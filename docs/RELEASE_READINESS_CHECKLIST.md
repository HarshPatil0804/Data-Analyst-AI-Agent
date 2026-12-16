# Phase 1 release readiness checklist

Status: **Local release candidate — CONDITIONAL PASS. Production release — BLOCKED pending user-controlled external, manual and legal gates.**

Branch: `feature/phase-1-multilingual-voice-bi`. No push/merge/deploy was performed. Preserve `.gitignore`, `index.html`, `src/components/LanguageSelector.tsx` user edits until the user decides to commit or keep them.

## 1. Local implementation completeness — PASS

- [x] Combined dashboard PNG export (charts, geo maps, KPIs, comparisons, targets, tables within 20×12 limit, title, active filters, provenance, light/dark theme colours, loading/blank/error guards, Unicode, localized errors).
- [x] Printable A4 landscape dashboard layout + browser print-to-PDF support, print summary, hidden controls, light chart rendering during print, table clipping removed in print.
- [x] Previous-period KPI comparison (UTC date-only field, current/previous ranges, previous month/quarter/year, equivalent preceding, custom, absolute/percent/percentage-point changes, original-row recomputation, non-date filters preserved, missing/empty/zero/negative/truncated guards).
- [x] Optional KPI targets (numeric target, explicit higher/lower-better direction, difference, percent-of-target where meaningful, zero/negative/missing handling, validation, import/export persistence, memory-only storage).
- [x] Explicit stale-card removal after dataset replacement; stale snapshots never recomputed or presented as current.
- [x] 12-language resources extended and validated; no new dependency; no geographic assets/drill-down change; 169-feature layer and exclusions preserved.
- [x] Audit scripts and licensing inventory added.

## 2. Automated and browser verification — PASS for tested scope

- [x] `npm test`: 462 passed / 43 files (baseline 452/42 preserved).
- [x] `npm run typecheck`: 0 errors.
- [x] `npm run lint`: 0 errors, 11 existing warnings.
- [x] `npm run build`: passed; entry 497.01 kB / 159.59 kB gzip; dashboard 65.89 kB / 16.71 kB gzip.
- [x] `npm audit` and `npm audit --omit=dev`: 0 vulnerabilities.
- [x] `node eval/security/static-audit.mjs`: 30/30 static checks.
- [x] `node eval/chart-browser/run.mjs`, `... geo`, `... engines`: pass.
- [x] `node eval/chart-browser/dashboard.mjs`: pass.
- [x] `node eval/chart-browser/final-dashboard.mjs`: pass (real combined PNG 710,311 bytes 2400×4709 in 644 ms, visual review; print PDF 222,592 bytes; comparison/target/percent checks; stale clearing; privacy).
- [x] `node eval/chart-browser/benchmark.mjs`: pass (1k/10k/100k × 4/8/12 cards).
- [ ] Dedicated PDF viewer page-by-page visual review (bytes + print-media DOM verified only).
- [ ] Long-duration soak/memory leak test beyond finite benchmark/QA sessions.
- [ ] 100k-row combined image export benchmark.

## 3. External service verification — BLOCKED

- [ ] Supabase cross-user read/write/update/delete isolation, clear-all scope, unauthorized/invalid token and session expiry in an isolated project. Static policies pass; live test **not run**. Run `eval/security/supabase-isolation.mjs` only with synthetic accounts, migration applied, `RUN_ISOLATED_SUPABASE_TEST=yes`, and isolated localhost/staging host.
- [ ] Distributed Upstash limiting: concurrent distributed instances, window expiry, outage fallback, identity spoofing behind trusted proxy. Static review + mocked/in-memory tests pass; live distributed test **not run** and no paid resources consumed.
- [ ] Live provider smoke tests for Groq, Gemini, Mistral, Cerebras, Cohere. Mocked response/auth/429/timeout/cancellation/fallback tests pass; **no live calls made**. Follow `docs/MANUAL_VERIFICATION_CHECKLIST.md` only after authorization. Env names: `GROQ_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `CEREBRAS_API_KEY`, `COHERE_API_KEY` (never commit values). One direct request per configured provider minimum (5 total); check current provider pricing/free tiers for cost.

## 4. Manual hardware verification — BLOCKED

- [ ] Real microphone speech recognition with explicit consent (Hindi and English at minimum), cancellation, unsupported-browser path and error recovery.
- [ ] Real speaker playback, voice selection per language, pause/stop/resume.
- [ ] Native-speaker translation review for all 12 languages (controls, errors, comparisons, targets, print/export labels, number/currency/date formatting and mobile overflow).
- [ ] Screen-reader/contrast audit and mobile/tablet physical device review.
- [ ] Physical print / PDF viewer A4 landscape inspection (labels, page breaks, Unicode).

## 5. Legal and licensing decisions — BLOCKED

- [ ] Decide whether to add root `LICENSE` file. `package.json` currently declares MIT but root LICENSE is absent; no license file was added by verification.
- [ ] Confirm ownership and redistribution rights for `public/sample-sales-data.csv`, `sample-data/*`, `public/favicon.svg`, `public/icons.svg`, `docs/banner.svg`.
- [ ] Confirm geographic data notices/attribution in `docs/GEOGRAPHIC_DATA_SOURCES.md` and compliance for the 169-feature layer excluding India + 7 neighbours. Do not add unverified geometry or claim legal mandate.
- [ ] Review dependency licenses in `docs/LICENSING_INVENTORY.md` (MPL-2.0: pyodide/lightningcss; Apache-2.0: echarts/xlsx/TypeScript/apache-arrow; etc.).

## 6. Production deployment readiness — BLOCKED

- [ ] All external verification gates above pass in authorized environments.
- [ ] Legal/licensing decisions recorded.
- [ ] Real audio/native review/manual checklist signed off.
- [ ] Production environment variables configured (names only): provider keys, optional `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`, optional `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`; never place service-role keys in `VITE_*`.
- [ ] Decide and execute push/merge/deploy only with explicit user approval. Current branch is local-only.

## Release gate summary

| Gate | Status |
|---|---|
| 1. Local implementation completeness | PASS |
| 2. Automated and browser verification | PASS (documented gaps above) |
| 3. External service verification | BLOCKED |
| 4. Manual hardware verification | BLOCKED |
| 5. Legal and licensing decisions | BLOCKED |
| 6. Production deployment readiness | BLOCKED |

**Do not mark production release PASS while live Supabase isolation, distributed rate limiting, legal/licensing and manual hardware gates remain unverified.**
