# Phase 1 release readiness checklist

## 17 December release gate · BLOCKED

- **PASS** for automated regression, build, audits and browser QA in the tested working tree.
- **CONDITIONAL PASS** for corrected proposals tested in isolation. Keep current dist local.
- **BLOCKED** on [A–M decisions and evidence](CODEX_FINAL_HANDOVER.md), then rerun checks on the approved SHA. Require both the offline verification tests and the distribution check before publication.
- **NOT APPLICABLE** to repeat the previous stress session for documentation and verification scripts alone.

Status: **Local release candidate — CONDITIONAL PASS. Production release — BLOCKED pending owner-controlled external, manual, licensing/asset and deployment gates.**

Branch: `feature/phase-1-multilingual-voice-bi`. Starting HEAD `84348b791d7719b2cb22ba48eddbd4f8ea7fcee3`; final implementation commit **`e171d9af836876165d96218d8933246646728dc2`** (local only). No push/merge/deploy, root `LICENSE` addition, paid resource, production Supabase access, live LLM call or real microphone activation was performed. Detailed results are in `docs/FINAL_RELEASE_APPROVAL.md` and `docs/FINAL_CODE_REVIEW.md`.

## 1. Final cleanup and local verification — PASS

- [x] Starting checkpoint and 3 existing user edits preserved uncommitted (`.gitignore`, `index.html`, `src/components/LanguageSelector.tsx`); exact proposals prepared in `docs/proposed-changes/`.
- [x] Confirmed unused legacy `public/geo/world-countries.geojson` and `public/geo/india-states.geojson` removed in `e171d9af...`; repository-wide reference check; `dist/geo` absent after clean build; 169-feature country layer, land layer, exclusions and all geographic functionality preserved.
- [x] Production build audit: no legacy geo assets, no private datasets, no `.env*`, no source maps/docs/TS, no secret-like values; all local asset references resolve; lazy Dashboard/GeoView/geo/DuckDB/xlsx chunks present.
- [x] Deterministic 1,440-row original synthetic sales replacement plus clean/malformed/non-CSV fixtures prepared under `sample-data/` with origin/hash/use documentation; originals not overwritten; verified by unit test and production browser QA.
- [x] New original `public/og-image.png` (1200×630) added from `docs/proposed-assets/og-image.svg`; asset paths, favicon/OG rendering, desktop/390 px layout verified on production build; original SVG replacements for favicon/icons/banner proposed without overwriting current files.
- [x] Code review fixes with regression tests: exclusive date-filter end; large min/max RangeError; SQL LIMIT literal/identifier handling + cap; read-only `REPLACE()` function; stale in-flight answer/cache invalidation on reset/dataset replacement and language change; contrast fixes; voice consent dialog focus trap/Escape/focus restore.
- [x] Project independence preserved: no Excel Agent/Agensi integration/deps; native CSV/XLS/XLSX/JSON, DuckDB-WASM, Pyodide and data normalization retained; no new dependency added.
- [x] Clean 30-minute production lifecycle stress test on commit `e171d9af...` with HMR disabled: 1,800 s, 1,957 cycles, 0 operation errors, 0 console/page errors, 0 active object URLs (144/144 revoked), 2 active workers, 2 active observers, heap 25.5→35.1 MB used (max 82.4, post-warmup averages flat ~29.5–30.6 MB), no confirmed progressive leak (not permanent leak-freedom proof).

## 2. Automated, build and browser verification — PASS for tested scope

- [x] `npm test`: **473 passed / 46 files** (all 464 existing tests preserved + 9 new regression tests).
- [x] `npm run typecheck`: 0 errors.
- [x] `npm run lint`: 0 errors, 11 existing warnings (no new warnings).
- [x] `npm run build`: passed in 955 ms; entry 498.93 kB / 160.29 kB gzip; Dashboard 66.73 / 16.97 kB gzip; CSS 30.88 / 7.17 kB gzip.
- [x] `npm audit` and `npm audit --omit=dev`: 0 vulnerabilities.
- [x] `node eval/security/static-audit.mjs`: 30/30 static checks (static only).
- [x] `run.mjs`, `run.mjs geo`, `run.mjs engines`, `dashboard.mjs`, `final-dashboard.mjs`, `final-release.mjs`, `a11y-pages.mjs`, `benchmark.mjs`: all pass with 0 console errors.
- [x] Production synthetic/metadata QA: sales/clean/malformed/non-CSV uploads, mocked analytical answer/chart/pin/dashboard, bundled sample button, OG/favicon asset availability and mobile layout; 0 console errors.
- [x] Automated axe a11y (landing, analyst, pin dialog, dashboard desktop/mobile), dialog focus/Escape, 12-language keys/placeholders/overflow, light/dark PNG and print-PDF verification pass. **Screen-reader, physical device/print and native-speaker review were not performed.**

## 3. External service verification — BLOCKED

Exact procedures: `docs/EXTERNAL_VERIFICATION_PROCEDURES.md`. Mocked/static evidence is not live verification.

- [ ] Supabase cross-user isolation, clear-all scope, unauthorized/invalid-token and signed-out behavior in an **isolated** project with synthetic users only (`RUN_ISOLATED_SUPABASE_TEST=yes node eval/security/supabase-isolation.mjs`); never production Supabase/real data.
- [ ] Distributed Upstash limiting: shared 20/60 s budget, concurrent requests across two instances, expiry, outage fallback, trusted-proxy identity; isolated non-production resources only, no paid resource without approval.
- [ ] Live provider smokes for Groq, Gemini, Mistral, Cerebras, Cohere: minimum 5 `/api/generate-query` requests (1 per provider, one key at a time, synthetic schema/question, check `provider` and safe SQL, check quota/cost); no live calls made. Env names only: `GROQ_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `CEREBRAS_API_KEY`, `COHERE_API_KEY`.

## 4. Manual hardware and user verification — BLOCKED (NOT RUN)

Steps/outcomes are in `docs/MANUAL_VERIFICATION_CHECKLIST.md` section 2.

- [ ] Real microphone permission/allow/deny paths, speech recognition (English/Hindi/Marathi), cancellation, unsupported/denied handling.
- [ ] Real speaker playback, voice/audio language selection, pause/stop/resume.
- [ ] Browser compatibility (Chrome, Edge, one other available browser).
- [ ] Dashboard creation (Unicode title), manual/cross-filtering, PNG light/dark, browser print-to-PDF, 390 px mobile layout, theme switching.
- [ ] Screen-reader testing (NVDA/VoiceOver/TalkBack) and physical device review.
- [ ] Physical print / PDF viewer A4 landscape inspection on target printer/viewer.
- [ ] Native-speaker review for all 12 languages.

## 5. Legal, licensing and asset decisions — BLOCKED (owner decision)

Per-file inventory: `docs/LICENSING_INVENTORY.md`; asset proposals: `docs/proposed-assets/README.md`; change proposals: `docs/proposed-changes/README.md`.

- [ ] Decide root `LICENSE`: `package.json` declares MIT (`private: true`) but no root `LICENSE`. Proposed proprietary metadata diff (`"UNLICENSED"`, `docs/proposed-changes/package-license-proprietary.diff`) or owner-approved MIT `LICENSE`; if `UNLICENSED` is applied, update the static-audit MIT check. No license file added.
- [ ] Approve/apply or decline synthetic replacements (`sample-data/synthetic-sales-data.csv` 1,440 rows, `synthetic-clean.csv`, `synthetic-malformed.csv`, `synthetic-not-a-csv.txt`); current user-owned originals remain untouched.
- [x] Legacy `public/geo/` files removed (resolved). Preserve `docs/GEOGRAPHIC_DATA_SOURCES.md` notices/hashes, 169-feature layer and eight-country exclusion; no unverified boundaries added.
- [ ] Confirm/replace current unverified `public/favicon.svg`, unused `public/icons.svg`, `docs/banner.svg` using prepared originals under `docs/proposed-assets/` (or remove unused icons sprite); approve/keep/replace new original `public/og-image.png`.
- [ ] Review/apply `index.html` metadata proposal (absolute production `og:image`/`twitter:image`/`og:url`, 1200×630, alt; confirm final domain) and `.gitignore` ordering proposal (`.env*` before exceptions, add `!.env.local.example`); no secret values exposed.
- [ ] Preserve dependency obligations (MPL-2.0 pyodide/lightningcss; Apache-2.0 echarts/xlsx/typescript/apache-arrow; xlsx `node_modules/xlsx/LICENSE`; etc.).

## 6. Production deployment readiness — BLOCKED

- [ ] Owner decisions above recorded; accepted proposals and three user edits reviewed and committed intentionally.
- [ ] Isolated external verification gates pass; manual/native-speaker checklist signed off.
- [ ] Production env names configured in Vercel (provider keys; optional `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN`; optional `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`); never place service-role keys in `VITE_*`.
- [ ] Explicit approval to push `feature/phase-1-multilingual-voice-bi`, open/merge PR into `main`, deploy with Vercel, and run deployed synthetic-data smoke test. Current work is local-only.

## Release gate summary

| Gate | Status |
|---|---|
| 1. Final cleanup and local verification | PASS |
| 2. Automated and browser verification | PASS (documented limits; not permanent leak proof) |
| 3. External service verification | BLOCKED (not run) |
| 4. Manual/native/device verification | BLOCKED (not run) |
| 5. Legal/licensing/asset decisions | BLOCKED (owner decisions) |
| 6. Production deployment | BLOCKED (pending gates above) |

**Do not mark production release PASS while live external verification, owner licensing/asset decisions, manual/native-speaker gates and deployment approval remain open.**
