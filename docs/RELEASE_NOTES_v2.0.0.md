# Data Analyst AI Agent v2.0.0

Release date: 19 December 2026

Production deployment: https://data-analyst-ai-agent-nu.vercel.app

## Highlights

Data Analyst AI Agent v2.0 is a production-deployed, local-first analytics workspace that turns CSV, Excel, and JSON datasets into verified SQL/Python results, deterministic local analyses, multilingual answers, interactive dashboards, maps, and exports.

### Deterministic local analytics

- Added a deterministic local planning path for common analytical questions with no provider call and a distinct `LOCAL` badge: raw and normalized distinct values, grouped revenue with case-insensitive geographic normalization, geographic identification and capability checks, city bubble/heatmap planning, state-aggregation fallback explanations, and Python IQR outlier detection.
- Local SQL grouped revenue results with validated additive provenance can be pinned to dashboards and recalculated from source rows under filters and cross-filters instead of becoming snapshots.

### Real-world numeric normalization and profiling

- Added deterministic numeric normalization for currency symbols, encoding artifacts, Indian and international grouping, accounting negatives, percentages, and locale formats.
- Missing, invalid, and ambiguous values remain `NULL` with disclosed counts instead of becoming zero; raw parsed values are preserved.
- Added semantic profiling and normalization provenance used consistently by DuckDB, Pyodide, charts, KPI calculations, and dashboards.

### Offline geographic intelligence

- Added an offline Natural Earth populated-places reference with 1,251 places, aliases, state/country context, and approximate city-center coordinates. No external geocoder is called.
- Added city-name resolution for geographic bubble and heatmap views with explicit matched, unmatched, ambiguous, and invalid coordinate reporting.
- Added choropleth fallback explanation and user GeoJSON workflow for locations outside built-in coverage.

### Multilingual interface and voice controls

- Expanded complete localization to 12 languages: English, Hindi, Marathi, Gujarati, Tamil, Telugu, Bengali, Kannada, Malayalam, Punjabi, Spanish, and French.
- Localized analytical notes, chart labels, and controls while preserving original column names and executable identifiers.
- Added consent-gated speech input and locale-aware playback with explicit unavailable-voice handling, including Marathi when no Marathi voice is installed.

### Interactive dashboards and exports

- Added session dashboards with typed filters, geographic and geographic normalization-aware filtering, chart cross-filtering, KPI comparisons and targets, drill-down controls, and stale-card handling.
- Added combined dashboard PNG, per-card PNG/CSV, dashboard configuration JSON, chart PNG, result CSV, Markdown summary, and browser-native print-to-PDF exports.
- Added natural-language chart adjustments such as changing chart type or sorting.

### Platform, security, and production readiness

- Hardened API routes with shared rate limiting before validation or provider calls, request size limits, schema validation, no CORS, and security headers.
- Added Vitest and browser QA coverage for normalization, local planning, dashboards, exports, language fallback, voice handling, and security behavior.
- Updated project version metadata to `2.0.0` and applied `UNLICENSED` proprietary license metadata with preserved third-party attribution.

## Verified release statistics

- **546 / 546 application tests passing across 58 files**
- **31 / 31 static security checks passing**
- **0 reported npm audit vulnerabilities**
- **0 open Dependabot alerts at release verification** (after default-branch inventory refresh)
- **12 supported languages**
- **32 chart types** (28 canvas chart families + 4 geographic views)
- **Successful production synthetic-data verification** on https://data-analyst-ai-agent-nu.vercel.app using the synthetic 1,977-row sales fixture with 0 API calls and 0 browser errors

## Deployment verification

- CI passed on the release branch and on `main`.
- PR #6 was merged into `main` at commit `a9cbcb90e09af76a3b8d92cac385a4330fbebb78`.
- Vercel production deployment succeeded, and the permanent production domain served the new build.
- Production browser verification covered English local SQL analysis and chart, Marathi localized answer, pinned local SQL dashboard card recalculation, geographic filter and reset, cross-filtering and reset, PNG export, and responsive widths 820 px and 390 px without horizontal overflow.
- Production API checks returned HTTP 405 for invalid GET/OPTIONS requests and HTTP 400 for invalid POST requests without calling a provider.

## Scope and remaining limitations

- **Live provider inference not fully verified:** release verification made 0 live inference calls. Only Groq and Gemini key-authenticated metadata checks were done; Mistral, Cerebras, and Cohere had no local keys. Provider quality and live failover under quotas remain unverified.
- **Supabase and Upstash are optional:** live Supabase cross-user isolation and live Upstash distributed rate limiting were not verified against hosted resources. Without Upstash, production uses a bounded per-instance in-memory limiter.
- **Real voice playback depends on hardware and browser support:** Web Speech APIs and installed voices vary. Mocked tests cover consent, locale matching, and unavailable-voice handling; real microphone/speaker hardware was not verified.
- **India choropleth boundary limitations:** the built-in 169-feature country layer excludes India, Pakistan, China, Nepal, Bhutan, Myanmar, Bangladesh, and Afghanistan. No India state polygons are included; city maps use approximate centers, and India choropleth requests show state aggregation with a boundary explanation and user GeoJSON support.
- **External provider costs and quotas may vary:** provider free tiers, billing requirements, and pricing change. Check provider console limits before sending live requests.
- **Deployed Preview browser checks were not completed** because Preview URLs returned Vercel SSO redirects during release verification; production was verified directly after merge.
- Automated browser checks and production screenshots do not replace native-speaker translation review or real-hardware voice testing.

## Licensing

This repository is proprietary and **UNLICENSED**; it is not open-source software. Third-party dependencies and Natural Earth-derived geographic data remain under their own licenses and notices. See [README](../README.md#licensing-and-third-party-attribution), [Licensing inventory](LICENSING_INVENTORY.md), and [Geographic data sources](GEOGRAPHIC_DATA_SOURCES.md).
