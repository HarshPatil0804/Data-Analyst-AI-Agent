# Data Analyst AI Agent v2.0

[![CI](https://github.com/HarshPatil0804/Data-Analyst-AI-Agent/actions/workflows/ci.yml/badge.svg)](https://github.com/HarshPatil0804/Data-Analyst-AI-Agent/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live%20Demo-Production%20on%20Vercel-blue?style=flat&logo=vercel&logoColor=white)](https://data-analyst-ai-agent-nu.vercel.app)
[![Version](https://img.shields.io/badge/version-2.0.0-blue.svg)](https://github.com/HarshPatil0804/Data-Analyst-AI-Agent/releases/tag/v2.0.0)
[![License: UNLICENSED](https://img.shields.io/badge/license-UNLICENSED-lightgrey.svg)](#licensing-and-third-party-attribution)
[![Node.js 24](https://img.shields.io/badge/Node.js-24-339933?style=flat&logo=node.js&logoColor=white)](https://nodejs.org/)

**Production deployment:** [https://data-analyst-ai-agent-nu.vercel.app](https://data-analyst-ai-agent-nu.vercel.app)

Data Analyst AI Agent is a production-deployed, local-first AI analytics workspace. Upload a CSV, Excel (`.xlsx`/`.xls`), or JSON dataset, ask a question in one of 12 languages, and get a verified result from executed SQL or Python, a deterministic local analysis, or a narrative grounded in real computed figures. Then turn the answer into an interactive dashboard, map, or export.

The product is designed for analysts and business users who need speed and privacy without giving up verification. Parsing, numeric normalization, profiling, SQL/Python execution, charts, and dashboard calculations run in the browser. An optional provider cascade is used only when a question needs model-generated code or narrative.

---

## At a Glance

| Item | Verified status |
|---|---|
| Production deployment | Live at https://data-analyst-ai-agent-nu.vercel.app |
| Release version | **2.0.0** |
| Application tests | **546 / 546 passing across 58 files** |
| Static security checks | **31 / 31 passing** |
| npm audit | **0 reported vulnerabilities** (`npm audit` and `npm audit --omit=dev`) |
| Dependabot alerts | **0 open alerts at release verification** (19 December 2026) |
| Supported languages | **12** |
| Chart types | **32** total: 28 canvas chart families + 4 geographic views |
| Production verification | **Successful synthetic-data verification** on the permanent production domain |
| Recommended runtime | **Node.js 24** (matches GitHub CI) |
| License metadata | **UNLICENSED** — proprietary project, not open-source software |

See [Release notes v2.0.0](docs/RELEASE_NOTES_v2.0.0.md) and [Final production verification](docs/FINAL_PRODUCTION_VERIFICATION.md) for scope and evidence.

---

## Screenshots

All screenshots below were captured from the production application at https://data-analyst-ai-agent-nu.vercel.app on 19 December 2026. They use only the synthetic 1,977-row `real-world-sales.csv` fixture. Provider API routes were blocked during capture, so every displayed result came from the deterministic local path. No screenshot is fabricated or mocked. Capture details are in [docs/screenshots/README.md](docs/screenshots/README.md).

### Analytics workspace

![Analytics workspace showing a local SQL revenue-by-region bar chart and result table from synthetic data](docs/screenshots/analytics-workspace.png)

*English analytics workspace: a local SQL answer groups synthetic revenue by city, displays a bar chart and result table, and shows the `LOCAL` engine badge plus the data-quality note for excluded invalid and ambiguous values.*

### Interactive dashboard

![Interactive dashboard with revenue-by-region bar chart and city bubble map cards built from synthetic data](docs/screenshots/interactive-dashboard.png)

*Session dashboard built by pinning a deterministic local SQL bar chart, a geographic bubble map, and a table card. Filters are typed, compatible cards recalculate from source rows, and charts support cross-filtering and export.*

### Geographic visualization

![Geographic bubble map of synthetic Indian city revenue using offline Natural Earth coordinates](docs/screenshots/geographic-visualization.png)

*Geographic bubble map resolved offline from city names using the bundled Natural Earth populated-places reference. The view reports matched, unmatched, ambiguous, and invalid coordinates instead of guessing.*

### Marathi analysis

![Marathi analytics workspace showing a localized revenue-by-region answer, chart, and synthetic result table](docs/screenshots/marathi-analysis.png)

*Marathi interface and analytical response for the same synthetic revenue question. Descriptions, chart labels, controls, and numerals are localized while original dataset column names remain unchanged.*

---

## Product Highlights

- **Verified answers, not chat guesses.** Computable questions run through DuckDB-WASM SQL or Pyodide/pandas Python. Results are displayed from execution, not invented by the model. Invalid code is rejected by a schema-aware safety layer and retried with error context up to three times.
- **Deterministic local analytics path.** Common analytical questions are planned and computed entirely in the browser with no provider call: raw and normalized distinct values, grouped revenue by normalized geographic values, geographic identification and capability checks, city bubble and heatmap plans, state-aggregation fallback explanations, and Python IQR outlier detection. Local answers carry a `LOCAL` badge and distinct provenance.
- **Real-world numeric normalization.** Currency symbols and known encoding artifacts, Indian and international digit grouping, accounting parentheses, percentages, decimals, and localized numeric formats are parsed deterministically. Missing, invalid, and ambiguous values stay excluded as `NULL`, never converted to zero, and are disclosed in data-quality metadata. Raw parsed values remain intact.
- **Offline geographic intelligence.** A bundled Natural Earth reference resolves 1,251 populated places, aliases, state/country context, and approximate city-center coordinates without external geocoding. Unresolved or ambiguous place names are reported. Four geographic views are available: choropleth, bubble, heatmap, and flow, plus user-supplied GeoJSON import.
- **Interactive dashboards and cross-filtering.** Pin charts, maps, KPI cards, and tables into session dashboards. Apply categorical, numeric, date, geographic, missing-value, and Top-N filters. Click chart marks to cross-filter compatible cards. Compatible deterministic local SQL grouped results recalculate from source rows instead of becoming snapshots; incompatible results stay explicit snapshots. KPI cards support period comparisons and user-entered targets.
- **SQL and Python execution.** DuckDB-WASM runs read-only analytical SQL in the browser. Pyodide with pandas runs statistical Python in a dedicated Web Worker, including IQR outlier analysis and grouped computations. Dev Mode reveals the exact generated SQL or Python and supports copy.
- **Multilingual interface and voice controls.** Twelve languages are supported with localized controls, chart labels, analytical notes, and responses. Consent-gated speech input and locale-aware playback use browser Web Speech APIs where available; unavailable voices are reported without substituting the wrong language.
- **Export capabilities.** Export per-card PNG or CSV, a combined dashboard PNG (charts, maps, KPI panels, tables capped at 20 rows × 12 columns, active filters, and provenance), dashboard configuration JSON without raw rows or snapshots by default, chart PNG, result CSV, and Markdown conversation summaries. Print / PDF uses browser-native print-to-PDF with an A4 landscape layout.
- **Privacy by architecture.** Files are parsed and computed in browser memory. When a provider-backed answer is needed, the question, schema metadata, and a compact preview of computed result rows are sent to the configured external provider. A consent notice appears before the first question, and users can disable sending computed result previews. Optional conversation history requires sign-in with Supabase and can be deleted.
- **Production API protections.** API routes enforce a shared 20 requests / 60 seconds rate limit before validation or provider calls, using Upstash Redis when configured or a bounded in-memory fallback in production. Requests are size-limited and schema-validated; no CORS; CSP, `X-Frame-Options: DENY`, and `Permissions-Policy` headers are set.

---

## Supported Languages

English, Hindi (हिन्दी), Marathi (मराठी), Gujarati (ગુજરાતી), Tamil (தமிழ்), Telugu (తెలుగు), Bengali (বাংলা), Kannada (ಕನ್ನಡ), Malayalam (മലയാളം), Punjabi (ਪੰਜਾਬੀ), Spanish (Español), and French (Français).

All 12 locales share the same complete localization key set and local analytical message catalog. Original column names, dataset values, executable code, and identifiers are never translated.

---

## Visualization Coverage

**32 chart types** are supported through Apache ECharts 6.1.0:

- **28 canvas chart families:** bar, horizontal bar, grouped bar, stacked bar, line, area, pie, donut, combination, scatter, bubble, histogram, box plot, heatmap, radar, gauge, funnel, waterfall, Pareto, treemap, sunburst, tree, Sankey, network, parallel coordinates, calendar, candlestick, and theme river.
- **4 geographic views:** choropleth, geographic bubble, geographic heatmap, and geographic flow.
- **Additional presentation:** KPI cards, KPI comparisons and targets, and full result tables.

Charts support natural-language adjustments such as “change to bar chart” or “sort descending” and validate generated chart configuration against result columns before rendering.

---

## Architecture

```mermaid
flowchart TD
    U["Upload<br/>CSV / XLSX / JSON"] --> PARSE["Client Parse & Type Inference<br/>PapaParse / SheetJS"]
    PARSE --> NORM["Numeric & Semantic Normalization<br/>currency, grouped numbers, percentages, dates, coordinates"]
    NORM --> STORE["Normalized Analytical Dataset<br/>raw values retained; provenance counts recorded"]
    STORE --> DUCK["DuckDB-WASM<br/>In-Browser SQL Engine"]
    STORE --> PY["Pyodide + pandas<br/>Dedicated Web Worker"]

    Q["Question or Voice Input<br/>12 languages"] --> ROUTE{"Deterministic Local Router"}
    ROUTE -- "Local plan available" --> LOCAL["Deterministic Local Analytics<br/>local SQL, normalized distinct, IQR, geographic capability"]
    ROUTE -- "Needs provider-generated plan or narrative" --> EDGE["Edge API Validation & Rate Limit<br/>/api/generate-query"]
    LOCAL --> DUCK
    LOCAL --> PY
    LOCAL --> GEO["Offline Geographic Intelligence<br/>Natural Earth populated places<br/>approximate city centers; ambiguity reported"]
    GEO --> DUCK

    EDGE --> CASCADE["Provider Cascade<br/>Groq, Gemini, Mistral, Cerebras, Cohere"]
    CASCADE --> SAFETY{"Safety Validator<br/>schema and SQL/Python policy"}
    SAFETY -- "SQL" --> DUCK
    SAFETY -- "Python" --> PY
    SAFETY -- "insights" --> STATS["Batched DuckDB Statistics<br/>min, max, average, stddev, correlations"]
    SAFETY -- "meta" --> META["Schema-Based Local Response<br/>no provider cost"]
    SAFETY -- "retryable error" --> RETRY["Self-Correction Loop<br/>maximum 3 attempts"]
    RETRY --> CASCADE
    STATS --> NARR["Edge Function /api/generate-insights<br/>strictly narrates computed figures"]
    NARR --> CASCADE

    DUCK --> RESULT["Verified Results<br/>tables, metrics, charts, maps"]
    PY --> RESULT
    GEO --> RESULT
    META --> RESULT
    RESULT --> VIZ["Interactive Visualization & Dashboard<br/>32 chart/map types, cross-filtering, SQL/Python inspection"]
    VIZ --> EXPORT["Exports<br/>PNG, CSV, dashboard config, Markdown, print-to-PDF"]

    subgraph EXT["Optional External Services"]
        UPSTASH["Upstash Redis<br/>distributed rate limiting"]
        SUPA["Supabase<br/>optional auth and conversation history with RLS"]
        LLM["External LLM Providers<br/>API keys required; costs and quotas vary"]
        CDN["jsDelivr CDN<br/>Pyodide/WASM runtime assets"]
    end

    EDGE -. "if configured" .-> UPSTASH
    CASCADE -. "HTTPS with configured keys" .-> LLM
    VIZ -. "only when user signs in" .-> SUPA
    PY -. "runtime asset fetch" .-> CDN
```

Everything except provider-backed model calls and optional external services runs in the browser. Local deterministic answers and local meta responses do not call an LLM provider. The Pyodide runtime and some WebAssembly assets may load from `cdn.jsdelivr.net` when needed.

---

## Verified Release Statistics and Production Verification

Verified on 19 December 2026 against `main` and the permanent production domain:

| Check | Actual observed result |
|---|---|
| Application test suite | **546 / 546 tests passed across 58 files** |
| TypeScript checks | `npm run typecheck` and `npm run typecheck:vercel` passed with 0 errors |
| Lint | 0 errors (11 pre-existing warnings) |
| Production build | Passed |
| Static security audit | **31 / 31 checks passed** |
| npm audit | **0 vulnerabilities** for full and production-only dependency audits |
| Dependabot | **0 open alerts** after the default-branch inventory refreshed |
| Production deployment | Vercel production deployment succeeded; production domain served the new build |
| Production synthetic-data verification | **Passed** on https://data-analyst-ai-agent-nu.vercel.app |

### What the production synthetic-data verification covered

The production browser run used the synthetic 1,977-row `tests/fixtures/real-world-sales.csv` fixture with no live provider inference:

- Uploaded the fixture and loaded the local analytics workspace.
- Ran an English deterministic local SQL revenue-by-city analysis and bar chart (7 normalized city rows, expected totals, disclosed excluded values).
- Ran the same question in Marathi and confirmed a localized response with the same 7 rows and totals.
- Pinned the local SQL result to a dashboard and confirmed the card stayed `Ready` with 7 rows rather than becoming a snapshot.
- Applied a geographic `Delhi` filter and confirmed the card recalculated to 1 row with total `3,629,174.8`; reset restored 7 rows.
- Clicked a bar to cross-filter the card to 1 row; clearing restored 7 rows.
- Exported a valid PNG of the card.
- Checked responsive layouts at 820 px and 390 px with no horizontal overflow.
- Observed **0 API calls**, **0 external hosts** in that production run, and **0 console or page errors**.

Production API checks returned HTTP 405 for invalid GET/OPTIONS requests and HTTP 400 for invalid POST requests without calling a provider. The production response includes CSP, `X-Frame-Options: DENY`, and `Permissions-Policy: camera=(), microphone=(self), geolocation=(), payment=()`.

The four screenshots in this README were captured separately from production on the same synthetic fixture with provider API routes blocked; that capture observed 0 API calls, 0 page errors, and only `cdn.jsdelivr.net` as an external runtime asset host.

---

## Production Verification Scope and Remaining Limitations

**Verified:** production deployment success, permanent production domain serving the v2.0 build, deterministic local analytics and dashboard behavior with synthetic data, Marathi localization, export behavior, responsive widths in the automated browser run, API validation/rate-limit wiring, CI, tests, static security checks, dependency audits, and zero open Dependabot alerts at release verification.

**Not fully verified or intentionally limited:**

- **Live provider inference not fully verified.** Release verification made 0 live inference calls. Only key-authenticated metadata checks were done for Groq and Gemini; Mistral, Cerebras, and Cohere had no local keys. Provider quality, free-tier availability, and failover behavior under real quotas remain unverified. No paid API calls or new paid services were introduced.
- **Supabase and Upstash are optional.** The app runs without them. Live Supabase cross-user isolation and live Upstash distributed rate-limiting behavior were not verified against hosted resources; coverage is static policy inspection, mocks, and in-memory fallback tests. Without Upstash, production uses a per-instance in-memory limiter.
- **Real voice playback depends on hardware and browser support.** Speech input and playback use browser Web Speech APIs and installed voices. Mocked tests cover consent, locale matching, and unavailable-voice handling (including Marathi without a Marathi voice), but audible microphone and speaker quality on real hardware was not verified.
- **India choropleth boundary limitations.** The built-in country layer has 169 Natural Earth features and excludes India, Pakistan, China, Nepal, Bhutan, Myanmar, Bangladesh, and Afghanistan to avoid shipping unverified Indian political boundaries. No India state, district, or city polygons are included. City bubble and heatmap views work with approximate offline city centers; for India choropleth requests, the product shows state aggregation with a boundary explanation and supports user-supplied GeoJSON. See [docs/GEOGRAPHIC_DATA_SOURCES.md](docs/GEOGRAPHIC_DATA_SOURCES.md).
- **External provider costs and quotas may vary.** Provider availability, free-tier limits, billing requirements, and pricing can change by provider and account. Configure only the provider keys you intend to use and check the provider console before sending live requests.
- **Deployed Preview browser checks were not completed.** Preview URLs returned Vercel SSO redirects during release verification. Production was verified directly after merge.
- **Manual checks still advisable.** Automated headless browser checks and production screenshots do not replace native-speaker review of all translations, real microphone/speaker testing, or visual review on every browser and device.
- **Some exports have fixed limits.** Combined dashboard PNG supports active layouts up to 16,000 px canvas dimensions and caps tables at 20 rows × 12 columns. Print / PDF is browser print-to-PDF, not a generated PDF download.

See [docs/FINAL_PRODUCTION_VERIFICATION.md](docs/FINAL_PRODUCTION_VERIFICATION.md), [docs/REAL_WORLD_DATA_AND_GEO_VERIFICATION.md](docs/REAL_WORLD_DATA_AND_GEO_VERIFICATION.md), and [docs/MANUAL_VERIFICATION_CHECKLIST.md](docs/MANUAL_VERIFICATION_CHECKLIST.md) for full evidence and procedures.

---

## Getting Started

### Prerequisites

- **Node.js 24** (recommended and used by GitHub CI; verified locally on Node 24.21.0)
- npm (uses `package-lock.json`)
- [Vercel CLI](https://vercel.com/docs/cli) for local API routes, if you want to test provider-backed paths locally
- At least one provider API key for provider-backed questions (Groq, Google Gemini, Mistral, Cerebras, or Cohere). Deterministic local analytics work without a provider call.

### Install and run locally

```bash
git clone https://github.com/HarshPatil0804/Data-Analyst-AI-Agent.git
cd Data-Analyst-AI-Agent
npm ci
cp .env.local.example .env.local
```

Add provider keys to `.env.local` only if you need provider-backed questions. Then start the app:

```bash
vercel dev      # Frontend plus serverless API routes
# or
npm run dev     # Frontend development server
```

Open the local URL shown in the terminal and upload a CSV, Excel, JSON file, or the synthetic demo dataset.

### Environment variable names

- **Provider keys (optional for local deterministic flows):** `GROQ_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `CEREBRAS_API_KEY`, `COHERE_API_KEY`. The cascade uses available keys in order.
- **Optional distributed rate limiting:** `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`. Without them, production uses the in-memory fallback.
- **Optional authentication and history:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (anonymous key only; never place a service-role key in a `VITE_*` variable).

Never commit real credentials or `.env.local`.

### Checks and commands

GitHub CI runs on Node.js 24 with `npm ci`, then runs tests, both TypeScript checks, lint, production build, and production dependency audit without real provider keys.

```bash
npm ci
npm test                     # Vitest regression suite (546 tests / 58 files)
npm run typecheck            # TypeScript check for frontend and API sources
npm run typecheck:vercel      # Vercel serverless compatibility TypeScript check
npm run lint                 # oxlint
npm run build                # Production Vite build
npm audit --omit=dev         # Production dependency audit
```

### Static audit and browser QA helpers

```bash
node --test eval/security/verification.test.mjs   # security verification tests
node eval/security/static-audit.mjs               # 31 static security checks
```

Browser QA scripts live in `eval/chart-browser/` and use Chrome plus Playwright installed in the ignored `tmp/c-qa` folder. They mock all LLM API routes and make no live provider calls:

```bash
node eval/chart-browser/run.mjs
node eval/chart-browser/geo.mjs
node eval/chart-browser/dashboard.mjs
node eval/chart-browser/final-dashboard.mjs
node eval/chart-browser/final-production.mjs
node eval/chart-browser/real-world.mjs
node eval/chart-browser/benchmark.mjs
```

---

## Deployment

The production application is deployed on Vercel at:

**https://data-analyst-ai-agent-nu.vercel.app**

The deployment is owned and maintained by the project owner. Configure environment variable names listed above in Vercel Project Settings. The repository is proprietary and UNLICENSED; do not deploy, redistribute, or reuse it without owner authorization.

---

## Licensing and Third-Party Attribution

**This repository is proprietary and UNLICENSED. It is not open-source software.** `package.json` is marked `"private": true`, and both `package.json` and `package-lock.json` carry `"license": "UNLICENSED"`. No open-source license is granted. No permission is granted to copy, redistribute, sublicense, or use the project except as authorized by the owner. All rights reserved by the owner.

Third-party dependencies, data, and assets remain subject to their own licenses and notices, which are preserved and must not be removed:

- **Apache ECharts** — Apache-2.0. Charting and visualization runtime.
- **DuckDB-WASM** — MIT. In-browser SQL engine.
- **Pyodide** — MPL-2.0. Python runtime in a dedicated Web Worker.
- **SheetJS Community Edition (`xlsx`)** — Apache-2.0; installed from the SheetJS CDN tarball. Excel parsing.
- **PapaParse** — MIT. CSV parsing.
- **React and React DOM** — MIT. User interface runtime.
- **Natural Earth v5.1.2 derivatives** — public domain; credited voluntarily in the map UI. Includes the restricted 169-feature Admin-0 country layer, physical land layer, and compacted 1,251-place populated-places reference. Exact upstream URLs, hashes, and boundary policy are in [docs/GEOGRAPHIC_DATA_SOURCES.md](docs/GEOGRAPHIC_DATA_SOURCES.md).
- **Other dependencies** — including Vite, Vitest, TypeScript, Tailwind CSS, Supabase JS, Upstash Redis/Ratelimit, i18next, and React Router retain their respective licenses (MIT, Apache-2.0, BSD, MPL-2.0, and others as listed in the inventory).

The full dependency license inventory, asset provenance, synthetic sample approvals, and notice obligations are in [docs/LICENSING_INVENTORY.md](docs/LICENSING_INVENTORY.md). Synthetic sample data provenance is documented in [sample-data/README.md](sample-data/README.md). Preserve all upstream license and notice files when using dependencies.
