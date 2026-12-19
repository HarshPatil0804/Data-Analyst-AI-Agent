# Manual verification checklist

## Owner run sheet · 17 December 2026

**BLOCKED** until results are recorded. Use a clean browser profile, HTTPS or localhost, synthetic-clean.csv and a mocked or separately approved API. Never submit extra prompts against the five-call budget. Record tester, date, browser version, device, OS and PASS or BLOCKED with symptoms for each row.

| # | Action | Expected result |
|---|---|---|
|1|Open /app. Start voice, cancel consent, retry and allow, then test denial in a second profile.|No capture before consent. Denial leaves typing available. Stop clears the mic indicator.|
|2|Choose English and say “What is total revenue?”|Editable English transcript matches speech.|
|3|Choose Hindi and say “कुल राजस्व कितना है?”|Correct editable Hindi transcript.|
|4|Choose Marathi and say “एकूण महसूल किती आहे?”|Correct editable Marathi transcript.|
|5|Cancel midway through a new utterance.|Listening stops without submitting.|
|6|Play the total revenue answer, pause or resume where supported, then stop.|Audible matching answer, then silence.|
|7|Switch audio from English to Marathi and replay.|Matching installed voice or clear unavailable state. Numbers stay unchanged.|
|8|Pin total revenue to a new dashboard named बिक्री QA.|Dashboard opens with KPI 6,950.|
|9|Ask for revenue by region as bars, pin to the same dashboard.|Two distinct cards with four regions in the chart.|
|10|Click North then reset.|KPI changes to 2,400 then 6,950.|
|11|Export image and open the PNG.|Title and both cards readable without clipping.|
|12|Print to PDF in A4 landscape with a filter active. Inspect all pages.|Filter shown, light background, each card once, controls hidden.|
|13|At 390 px width repeat navigation and filtering in Tamil.|Usable taps, wrapping labels, no page overflow.|
|14|Switch light/dark, reload, export again.|Theme persists, chart labels and focus remain legible.|
|15|Repeat upload, pin, filter and exports in Chrome, Edge and Firefox or Safari.|Same totals and usable exports. Record unsupported voice capabilities separately.|

Record separate results for NVDA or VoiceOver navigation and dialog announcements, physical phone portrait/landscape, paper print readability if applicable, and native-speaker review for each of the twelve locales below.

Use only with explicit authorization and non-production/synthetic data where indicated. Record tester, date, browser/OS, and pass/fail notes. Do not paste secrets or real user data into issues/logs.

## 1. Local automated/browser reproduction

Prerequisites: Node 18+ (verified with Node 24.21.0), project dependencies installed, Chrome installed (or `CHROME_PATH` set), Playwright installed only in ignored `tmp/c-qa` as documented in README.

```bash
npm test
npm run typecheck
npm run lint
npm run build
npm audit
npm audit --omit=dev
node eval/security/static-audit.mjs
node eval/chart-browser/run.mjs
node eval/chart-browser/run.mjs geo
node eval/chart-browser/run.mjs engines
node eval/chart-browser/dashboard.mjs
node eval/chart-browser/final-dashboard.mjs
node eval/chart-browser/benchmark.mjs
```

Chrome QA uses mocked `/api/*` routes and real DuckDB-WASM/Pyodide CDN assets (`cdn.jsdelivr.net`). No live provider keys are required.

Release verification browser suites added for the final local candidate:

```bash
node eval/chart-browser/final-release.mjs   # dark/light PNG, 100k export, PDF print mode, axe a11y, dialog focus, 12-language mobile checks
node eval/chart-browser/a11y-pages.mjs      # axe a11y on landing, analyst page and pin dialog; dialog focus/Escape; 390px layouts
LIFECYCLE_MINUTES=30 LIFECYCLE_REPLACE_MINUTES=5 node eval/chart-browser/lifecycle.mjs  # clean 30-min production-build stress (run npm run build first)
node eval/chart-browser/lifecycle.mjs --smoke  # ~90 s production-build smoke check
```

`lifecycle.mjs` now defaults to the production `dist/` build served by Vite preview on `127.0.0.1:5201` with HMR disabled; `LIFECYCLE_MODE=dev` opts into the dev server for debugging. Do not edit source/config or rebuild during the stress run. Last local clean run (commit `e171d9af...`): 1,800 s, 1,957 cycles, 0 operation/console/page errors, 0 active object URLs; see `docs/FINAL_CODE_REVIEW.md` for metrics and limits. Production synthetic/metadata QA (`tmp/h-synth-meta-qa.mjs`, local helper) passed with 0 console errors; originals remain untouched until owner approval.

`final-release.mjs` requires Playwright and `axe-core` only in ignored `tmp/c-qa`; it writes evidence to ignored `tmp/` and is not a substitute for live external-service or screen-reader testing.

## 2. Concise release manual user verification (complete after local QA)

Status: **NOT RUN — the user must complete these checks on the target device/browser.** Record tester initials, date, browser/OS/device, result and notes. Do not mark passed from mocked automation.

| # | Check | Exact steps | Expected outcome | Result / tester / date / notes |
|---|---|---|---|---|
| 1 | Microphone permission | Open `/app` in Chrome/Edge. Before consent, confirm the browser microphone indicator is off. Start voice input; choose Allow when the browser asks. Deny permission once in a separate profile/session, then retry. | No capture before consent. Allow shows a live indicator and starts recognition after consent. Deny shows a clear localized message and manual typing still works. Indicator turns off after stop/close. | ☐ Pass ☐ Fail — |
| 2 | Voice recognition: English | Select UI/voice language English, grant consent, say "What is total revenue?" clearly, wait for transcript, submit or edit. Repeat for Hindi (हिन्दी) and Marathi (मराठी) using the language selector. | Transcript appears in the chosen language/script and can be edited or submitted; the answer matches the typed question. Recognition quality may vary with accent/network; record exact behavior. | ☐ Pass ☐ Fail — |
| 3 | Voice cancellation | Start recognition, speak part of a question, then press Cancel/Stop before it finishes. | Recognition stops immediately; no transcript is submitted; no answer is generated; mic indicator turns off. | ☐ Pass ☐ Fail — |
| 4 | Text-to-speech playback | Ask a simple question, click Play/Listen on the answer, test Pause/Stop/Resume if shown; change voice language/voice where available; repeat in English and Hindi. | Audio starts from the answer text, controls work, Stop silences playback, selected language/voice is used when installed; changing answer language does not change the answer numbers/data. | ☐ Pass ☐ Fail — |
| 5 | Audio language selection | Use the voice/audio language selector to switch between at least two languages (for example English and Marathi) and play the same answer. | Selected audio language is announced/displayed and playback uses a matching installed voice when available; an unavailable voice produces a clear fallback/error, not silence without explanation. | ☐ Pass ☐ Fail — |
| 6 | Browser compatibility | Run one happy-path flow in Chrome, Edge, and one other available browser (for example Firefox or Safari on macOS/iOS): upload small synthetic CSV, ask question, open Dashboard, export PNG, open print dialog. | Core upload/query/dashboard/export works or the browser shows a clear unsupported-feature message (for example voice recognition unsupported); no crash or blank screen; local data stays in the tab. | ☐ Pass ☐ Fail — |
| 7 | Dashboard creation | In `/app` ask "total revenue" and "revenue by category"; use Pin to Dashboard, create a new dashboard named with a Unicode title (for example `बिक्री QA – ₹`). Add a second card, reorder/resize if desired, open `/dashboard`. | Dashboard is created with both cards; title renders correctly; cards show the correct values/charts and status/ready metadata; no console errors. | ☐ Pass ☐ Fail — |
| 8 | Cross-filtering | On the dashboard click a bar in a category chart; confirm the filter notice and filtered KPI/other cards; click Reset filters. Then add a manual categorical filter and verify cards update. | Cross-filter applies one filter for the clicked value, notice appears, recalculation finishes, Reset restores original values; manual filter add/reset works and is summarized in exports. | ☐ Pass ☐ Fail — |
| 9 | PNG export (light and dark) | With KPI (comparison and target), bar, line, map and table cards, click Export image in light theme, then switch to dark theme and export again. Open both PNGs in an image viewer. | Both PNGs download, contain title, active filter summary, readable KPIs/comparison/target, charts, map and table within limits; Unicode text is not garbled; no chart canvas is blank or clipped; dark colours stay readable. | ☐ Pass ☐ Fail — |
| 10 | PDF export | Keep a filter active and dark theme optional. Use browser Print (not a direct PDF download), choose A4 landscape, save as PDF. Open the PDF and inspect every page. | Print summary includes title/date/dataset/filter/provenance; all cards appear once with no split cards or clipped sections; charts/map/tables/KPIs readable in light palette; editable controls/buttons are absent; Unicode renders. | ☐ Pass ☐ Fail — |
| 11 | Mobile layout | Open `/` and `/dashboard` at 390 px width (or a phone) in at least English and Malayalam/Tamil. Check navigation, dashboard controls, filters, cards, table scrolling, export/print controls. | No horizontal page overflow; controls remain tappable; labels wrap without clipping; table/chart cards scroll or fit; theme toggle and language selector reachable. | ☐ Pass ☐ Fail — |
| 12 | Theme switching | Toggle light/dark on `/app` and `/dashboard`; reload/switch language; export PNG and print preview. | Theme changes legibly across controls, cards, charts and dialogs; no unreadable text or missing focus indicators; printer/PDF output stays light and readable; preference behaves consistently. | ☐ Pass ☐ Fail — |

## 2b. Native-speaker review (manual, not automated)

Have a fluent speaker of each of the 12 UI languages check the concise flow above (navigation, filters, KPI comparison/target labels, export/print labels, dialogs, errors, plural/placeholder output, number/date/currency formatting, mobile truncation). Record language, reviewer, date, issues and pass/fail. Automated checks confirm only key/placeholder presence, non-empty strings, no raw keys and no 390 px overflow; they do not certify translation quality or tone.

## 2. Dashboard export visual review

- [ ] Open a dashboard containing KPI cards (with comparison and target), bar/line charts, a geographic map and a table.
- [ ] Export image; open the downloaded PNG in an image viewer. Confirm title, card titles, KPIs, comparison/target text, active filter summary, maps/charts (no blank canvases/clipped labels), and table rows within the 20-row/12-column limit are readable, including Unicode values.
- [ ] Repeat in dark theme and confirm colours remain readable.
- [ ] Confirm very large/error/loading dashboards show localized error messages rather than blank files.
- [ ] Print / PDF button: in browser print dialog choose A4 landscape; save via browser print-to-PDF. Confirm title, summary, provenance, active filters, card titles, charts/map/KPI/table content, light palette, page breaks and no clipped tables/controls.
- [ ] Note: there is no direct automatic PDF file download in the app; this is browser-native print-to-PDF.

## 3. Real microphone and speaker

Do not activate microphone capture without explicit user consent. Use the app's own consent control; test in Chrome/Edge and one unsupported or restricted browser if available.

- [ ] Before consent: confirm microphone is not activated and the consent notice explains the browser/network speech service.
- [ ] Grant consent, select Hindi (and English), start recognition, speak a clear dataset question. Confirm transcript appears and can be edited/submitted or cancelled.
- [ ] Cancel/stop mid-speech: confirm recognition stops and no result is submitted.
- [ ] Deny permission or simulate unsupported browser: confirm clear, localized message and manual typing remains usable.
- [ ] Play an answer aloud; test play/pause/stop, voice selection and voice language override. Confirm switching response language selects a matching installed voice when available.
- [ ] Refresh/close tab: confirm no microphone stream remains active (browser indicator turns off).

## 4. Live LLM provider smoke tests (require explicit authorization)

See `docs/EXTERNAL_VERIFICATION_PROCEDURES.md` section 3 for exact safe steps, models, endpoints, synthetic input, request counts, expected responses, cost notes and pass/fail criteria. Summary: use `GROQ_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `CEREBRAS_API_KEY`, `COHERE_API_KEY` one at a time in a local/staging runtime; minimum **5 `/api/generate-query` requests** total (1 per provider); synthetic schema `table data(date VARCHAR, region VARCHAR, revenue DOUBLE)` and question `What is total revenue?`; never print keys or paste them in chat. No live calls were made during verification.

## 5. Supabase isolation and history clear-all (isolated environment only)

See `docs/EXTERNAL_VERIFICATION_PROCEDURES.md` section 1 for exact setup, required variable names, checks and cleanup. Use `SUPABASE_URL`, `SUPABASE_ANON_KEY` (anon key only), `SUPABASE_TEST_USER_A_EMAIL`, `SUPABASE_TEST_USER_A_PASSWORD`, `SUPABASE_TEST_USER_B_EMAIL`, `SUPABASE_TEST_USER_B_PASSWORD`, and `RUN_ISOLATED_SUPABASE_TEST=yes`. Never use production Supabase or real user data.

```bash
RUN_ISOLATED_SUPABASE_TEST=yes node eval/security/supabase-isolation.mjs
# For an explicitly authorized staging project only:
RUN_ISOLATED_SUPABASE_TEST=yes node eval/security/supabase-isolation.mjs --allow-staging
```

- [ ] Script passes all checks: own insert/read, cross-user read/write/update/delete denial, clear-all only own rows, signed-out/invalid-token no rows.
- [ ] UI: sign in as synthetic user, ask one question, open History, delete one entry, then clear all; confirm other synthetic user's history remains.
- [ ] Let session expire/sign out and confirm unauthorized requests are rejected.

## 6. Distributed Upstash rate limiting (isolated resources only)

See `docs/EXTERNAL_VERIFICATION_PROCEDURES.md` section 2 for exact safe steps and request counts. Required names only: `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` on a dedicated isolated non-production database; no paid resources without approval.

- [ ] Sequential: 20 requests/60 s per IP allowed; request 21 returns HTTP 429.
- [ ] Concurrent: 25 parallel requests across two instances share the 20-request budget; no more than 20 non-429 responses.
- [ ] Expiry: after 61–65 s capacity returns for the test IP.
- [ ] Outage: unreachable/invalid isolated Upstash credentials fall back to per-instance memory limit and logs `rate_limit_check_failed` without leaking secrets.
- [ ] Identity: trusted proxy/Vercel forwarded header behavior verified; two test IPs have independent budgets; no production or paid resource used. No live Upstash test was run during verification.

## 7. Multilingual checklist (12 languages)

Languages: English, Hindi, Marathi, Gujarati, Tamil, Telugu, Bengali, Kannada, Malayalam, Punjabi, Spanish, French.

- [ ] For each language: switch UI language; check navigation, dashboard/filter controls, KPI comparison/target labels, export/print labels and error messages.
- [ ] Check number/percent/date formatting uses the selected locale; original dataset names, column names and category values are not translated.
- [ ] Check long labels on mobile (390 px) and tablet (820 px) do not overflow controls/cards.
- [ ] Native speaker reviews translation tone, placeholders and truncations (not performed automatically; report untranslated/awkward strings).

## 8. Accessibility and responsive review

- [ ] Keyboard-only: reach toolbar, cards, filter controls, comparison/target inputs, export/print buttons, dialogs; visible focus ring; Escape closes fullscreen.
- [ ] Dialog focus/labels: confirm role=dialog, aria-modal, labelled titles and buttons; confirm destructive actions require confirmation.
- [ ] Screen reader: headings, card titles, status/alerts, KPI values and chart fallbacks announced sensibly.
- [ ] Contrast in light/dark; loading/error/empty/stale states clear; disabled buttons explained by titles/labels.
- [ ] Desktop, tablet and mobile layouts for dashboard, filters, charts, maps, table scrolling and print preview.

## 9. Licensing sign-off

- [ ] Decide root project license (`LICENSE` file) — package.json currently declares MIT while no root `LICENSE` exists. Proposal for owner review: `docs/proposed-changes/package-license-proprietary.diff` (`"UNLICENSED"`); no license file was added. Alternative: owner-approved MIT `LICENSE`.
- [ ] Confirm sample dataset/fixture ownership and redistribution rights. Prepared original synthetic replacements: `sample-data/synthetic-sales-data.csv` (1,440 deterministic rows), `synthetic-clean.csv`, `synthetic-malformed.csv`, `synthetic-not-a-csv.txt`; originals were not overwritten. See `sample-data/README.md`.
- [x] Legacy unused `public/geo/world-countries.geojson` and `public/geo/india-states.geojson` removed (resolved); `dist/geo` absent. Preserve the 169-feature layer/exclusions and notices in `docs/GEOGRAPHIC_DATA_SOURCES.md`.
- [ ] Confirm/replace current unverified `public/favicon.svg`, unused `public/icons.svg` and `docs/banner.svg`, or approve prepared original geometric alternatives in `docs/proposed-assets/`. Review new original `public/og-image.png` (1200×630) and apply/confirm the `index.html` metadata proposal (`docs/proposed-changes/index-html.proposed`) with the final production domain; review `.gitignore` ordering proposal (`gitignore.proposed`).
- [ ] Review dependency obligations in `docs/LICENSING_INVENTORY.md` (MPL-2.0 pyodide/lightningcss; Apache-2.0 echarts/xlsx/typescript/apache-arrow; xlsx `node_modules/xlsx/LICENSE`; etc.).
- [ ] Legal/licensing approval recorded before production deployment or public redistribution.
