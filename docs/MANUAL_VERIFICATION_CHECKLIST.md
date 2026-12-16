# Manual verification checklist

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

Environment variable names only: `GROQ_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `CEREBRAS_API_KEY`, `COHERE_API_KEY`. Never commit `.env.local`, print key values or paste keys in chat. Optional distributed rate limit vars: `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`. Optional history: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (anon key only; never service-role in `VITE_*`).

Procedure:
1. Configure one provider key at a time in a local/staging environment (or use provider preference if available) and start `vercel dev` / equivalent local API runtime.
2. Upload a small synthetic CSV in the UI.
3. Ask one simple computable question (e.g., "total revenue") to trigger `/api/generate-query`; confirm parsed code, local execution and result.
4. Confirm provider label in the answer; test an invalid key configuration returns a redacted friendly error without logging the key.
5. Repeat for each provider. Expected minimum: **5 `/api/generate-query` requests** (plus one optional answer-summary request per answer if enabled). Check each provider's current quota/cost before running; free tiers may apply billing/rate limits. No live calls were made during this verification.
6. Remove temporary keys/environment values afterwards.

## 5. Supabase isolation and history clear-all (isolated environment only)

Required environment/names: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_TEST_USER_A_EMAIL`, `SUPABASE_TEST_USER_A_PASSWORD`, `SUPABASE_TEST_USER_B_EMAIL`, `SUPABASE_TEST_USER_B_PASSWORD`, plus `RUN_ISOLATED_SUPABASE_TEST=yes`. Use a local/isolated staging project, apply `supabase/migrations/001_conversation_history.sql`, and create two synthetic accounts. Never use production Supabase or real user data.

```bash
RUN_ISOLATED_SUPABASE_TEST=yes node eval/security/supabase-isolation.mjs
# For an explicitly authorized staging project only:
RUN_ISOLATED_SUPABASE_TEST=yes node eval/security/supabase-isolation.mjs --allow-staging
```

- [ ] Script passes all checks: own insert/read, cross-user read/write/update/delete denial, clear-all only own rows, signed-out/invalid-token no rows.
- [ ] UI: sign in as synthetic user, ask one question, open History, delete one entry, then clear all; confirm other synthetic user's history remains.
- [ ] Let session expire/sign out and confirm unauthorized requests are rejected.

## 6. Distributed Upstash rate limiting (isolated resources only)

- [ ] In a staging environment with dedicated non-production Upstash credentials, send 20 authenticated/valid `/api/generate-query` requests within 60 s from one IP; request 21 must receive the rate-limit response.
- [ ] Send concurrently (e.g., 10 parallel requests) and confirm the shared limit is not exceeded across two server instances/regions.
- [ ] Wait for window expiry and confirm capacity returns.
- [ ] Simulate Upstash outage/unreachable endpoint; confirm in-memory per-instance fallback still limits and logs failure without leaking credentials.
- [ ] Confirm client-supplied forwarding headers cannot spoof identity when deployed behind Vercel/trusted proxy. Do not consume paid resources without approval; no live Upstash test was run in verification.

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

- [ ] Decide root project license (`LICENSE` file) — package.json currently declares MIT, file absent.
- [ ] Confirm sample dataset/fixture ownership and redistribution rights; replace with clearly synthetic approved data if needed.
- [ ] Confirm geographic asset notices/compliance and brand SVG ownership. See `docs/LICENSING_INVENTORY.md` and `docs/GEOGRAPHIC_DATA_SOURCES.md`.
- [ ] Legal/licensing approval recorded before production deployment or public redistribution.
