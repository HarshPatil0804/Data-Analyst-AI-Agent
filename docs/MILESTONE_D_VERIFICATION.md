# Milestone D verification

15 December 2026 · feature/phase-1-multilingual-voice-bi

**CONDITIONAL PASS** for the tested geographic features. All four map types rendered in Chrome. Built-in country coverage is partial. Indian administrative maps and drill-down remain blocked. **Phase 1 remains incomplete** pending Milestone E and final integration.

Verified starting ancestry of Milestone C implementation `00ade7b8e5b37f17b3db7d9cc69dbf2d58f18ecd` at documentation HEAD `7510bd0`. Implementation, assets, source review and QA are in `23bc186fcf7f05b6ad70ad1c33484688f7165844`. The working tree included the user's existing edits to .gitignore, index.html and src/components/LanguageSelector.tsx during verification. They were excluded from the commits.

## What shipped

| View | Inputs and calculation | Behavior |
|---|---|---|
| Choropleth | Region plus numeric measure. Repeated regions with valid values require explicit sum or arithmetic mean. | Selectable sequential or diverging scale. Missing values stay uncolored. Zero remains a valid measurement. |
| Geographic bubble | Latitude and longitude, with optional nonnegative size and numeric or categorical color. | Equal sizes when unweighted. Area proportional to the selected value. Zero has zero area. The categorical palette repeats after eight colors. |
| Geographic heatmap | Coordinates, optionally weighted by a nonnegative measure. | Repeated observations contribute to visual density. Zero contributes no heat. Adjustable pixel radius. Color shows relative intensity and may saturate. Do not interpret as probability or a population estimate. |
| Geographic flow | Distinct source and destination coordinate pairs. Optional positive weight. | Straight directional connections with square-root-scaled width. No inferred routes, stops, geocoding or animation. |

Choose a map from the chart type menu. Review the field assignments, matching counts and any flagged records. Open the location review control to resolve ambiguous names or associate unknown values with an available feature. Reset restores the viewport and clears selection. CSV exports original result rows behind a selection, or eligible plotted rows when nothing is selected. The existing result table offers the complete returned result. PNG uses the current canvas. The viewer exposes typed map selections with source row indices. No dashboard or cross-chart state was added.

### Coverage and matching

See the [source and license audit](GEOGRAPHIC_DATA_SOURCES.md) for exact URLs, versions, sizes, digests, redistribution rights and exclusions. The local Natural Earth country derivative contains 169 features. India and seven adjoining countries were omitted to avoid publishing unverified shared political boundaries. Small states and islands can also be absent at this resolution. A separate physical coastline layer supports coordinate plots worldwide. No built-in Indian political geometry was rendered or verified.

- Field detection uses explicit aliases, competing-field checks, numeric checks and coordinate bounds. Latitude must be within ±90 and longitude within ±180. Numeric range alone cannot assign a role. Manual selectors allow correction.
- Matching uses Unicode NFKC, case, whitespace and limited punctuation normalization followed by exact indexed lookup. ISO alpha-2 and alpha-3 matching depends on covered features with usable codes. Explicit aliases and available translated names supplement the index. Ambiguities such as Congo and Korea require confirmation. Non-country field names cannot silently become country matches on the world layer.
- Counters describe rows. A matched region can also have an invalid value. Manual overrides use original raw labels and stay local. Repeated-region means are unweighted means of returned values. Users should supply correctly aggregated ratios or weighted measures. No automatic sum of repeated percentages is performed.
- The optional Indian alias setting matches subdivision codes and names against user-imported features only, including selected Hindi and Marathi variants. Tests use synthetic polygons. No district or city centroids, region-based flow centroids or administrative drill-down assets were verified. Coordinate flows therefore require both actual endpoints.
- All twelve interface languages have localized map labels, field controls, summaries, errors and selection text. Automated switching checks cover all four localized names in each language. The local parser distinguishes display-only switches from new questions requesting different metrics or grouping. New analytical requests follow the existing provider pipeline. The shared prompt and runtime allowlist cover all five providers. No live provider calls were made. As with Milestone C, natural language detection is heuristic and translations have not had native-speaker review.

### Import and security

A local GeoJSON upload accepts a FeatureCollection, an individual Feature or an identified Polygon or MultiPolygon. Use two-dimensional longitude/latitude coordinates. Choose a scalar region property present on every feature. Bare geometries need an identifier or properties. Alternate coordinate reference systems, unsupported geometry, nonfinite or out-of-range coordinates, open or zero-area rings, missing identifiers and normalized duplicate identifiers are rejected. If a chosen property has duplicates, choose another unique property.

| Resource | Limit |
|---|---:|
| File | 4 MiB |
| JSON nesting including unused metadata | 12 levels |
| Features | 1,000 |
| Position pairs across file | 100,000 |
| Polygons per MultiPolygon | 500 |
| Rings per polygon | 250 |
| Properties per feature | 100 |
| Selected identifier or key | 160 UTF-16 code units |
| Flow rows | 2,000 |
| Other geographic rows | 10,000 |

Earlier query limits still apply. Excessive inputs are rejected rather than silently sampled. Validation checks structure and bounds, not full GIS topology, legal compliance or geographic accuracy. Only reconstructed geometry and the selected label reach map registration. No external references are fetched. Imports and assignments are scoped to the current map view. Changing chart type or result can discard them.

The geographic loader ignores stale module completions. Map instances remove click handlers, disconnect resize observers and dispose on cleanup. Built-in registrations are cached. Private registration slots are cleared and recycled. The renderer uses canvas and rich-text tooltips. The model cannot provide JavaScript, arbitrary chart options or remote asset URLs. No new data service, telemetry, geocoder, tile SDK or paid feature was introduced. Added runtime requests are same-origin code and data chunks. No CSP, consent, preview-sharing, history, rate-limiting or execution restrictions changed.

## Checks

| Command | Baseline | Final |
|---|---|---|
| npm test | 388 passing in 37 files | **417 passing in 38 files** |
| npm run typecheck | Passed | Passed, frontend and API included |
| npm run lint | 0 errors, 11 warnings | 0 errors, same 11 pre-existing warnings |
| npm run build | Passed | Passed |
| npm audit | 0 vulnerabilities | 0 vulnerabilities |
| npm audit --omit=dev | 0 vulnerabilities | 0 vulnerabilities |

Both audits used the Node system certificate store with TLS verification. No project dependency manifest or lockfile changes. **Additional mandatory operating cost is zero.**

The 29 added tests cover geographic field resolution, valid and invalid coordinates, ambiguity, manual correction, repeated-region sums and means, zero versus missing values, India aliases, malformed and oversized files, option construction, flow direction, resource limits, cache isolation, runtime sanitization, lazy loading and multilingual switches. Existing analytical, language, speech and privacy tests passed. This milestone did not repeat the full Phase 0 SQL/Python or upload matrix.

### Browser verification

Ran `node eval/chart-browser/run.mjs geo` and `node eval/chart-browser/run.mjs` with the existing Playwright 1.66.0 and local headless Chrome 159.0.8154.59. The [Phase 1 report](PHASE_1_IMPLEMENTATION_REPORT.md) contains the isolated Playwright installation instructions. Set MAP_SCREENSHOTS=1 to save three synthetic fixture screenshots under tmp. Tests use local Vite, mock API routes and real ECharts canvases on Windows x64 with an AMD Ryzen 5 5600H.

- All four geographic canvases produced nonblank pixels on 1280×800 light desktop, 768×850 dark tablet and 390×850 dark mobile layouts. Hindi summaries and viewport width were checked. Screenshots of the world, density and mobile flow views were visually inspected. An initial stretching issue was corrected by preserving map proportions.
- Chrome selected Brazil, checked PNG bytes and verified that the selection CSV included BR and excluded USA. It tested duplicate-region aggregation, manual Congo disambiguation, point and flow selection, numeric size and color, wheel zoom, drag pan, reset, selection clearing and rapid return to the table. A synthetic polygon was imported, matched through another property and followed by an invalid import and out-of-range point fallback.
- The non-geographic harness reran the 28 canvas types, KPI and table transitions, downloads, Hindi switch and voice consent dialog. Both runs reported zero page or console errors and zero external requests. No microphone, real speech playback, live provider, production Supabase or deployment testing took place. This is component-level integration coverage, not a certification of every device, language or export combination.

### Production bundle and performance

Production JS chunk measurements use decimal kB. Vite changed how it shared renderer code. Compare the two common canvas pieces together with the previous single chunk.

| Chunk | Before kB (gzip) | After kB (gzip) |
|---|---:|---:|
| Initial JS | 454.99 (146.45) | 459.91 (148.41) |
| Common canvas plus ordinary chart entry | 567.25 (192.15) | 492.74 (166.69) + 76.47 (27.15) |
| Lazy GeoView including geographic renderer | — | 73.97 (26.19) |
| Lazy country geometry | — | 257.95 (98.65) |
| Lazy physical land | — | 126.32 (49.82) |

Initial gzip increased 1.96 kB. Geographic entry size excludes the shared canvas, drawing, roaming, visual map and other shared modules. Geometry loads on demand. The application does not fetch source files from the upstream data providers.

| Chrome measurement | Final run |
|---|---:|
| First country render, 3 rows | 665 ms |
| Cached country render | 60 ms |
| First bubble / heat / flow renders, 2 / 2 / 1 rows | 67 / 58 / 42 ms |
| 5,000 rows matched and aggregated with a prepared index, median of 21 runs | 2.4 ms |
| Median across 20 repeated map switches at mobile width | 29 ms |
| JS heap after forced collection before / after those switches | 14,979,244 / 15,287,768 bytes |

The matching fixture used five repeating labels, including 1,000 ambiguous rows. Render timing includes React and animation-frame scheduling through the first nonblank canvas on a development server. These small render samples are not production latency targets. The measured heap increase of 308,524 bytes does not establish long-term memory behavior.

## Remaining conditions

For built-in India coverage, obtain the exact Survey of India source with documented commercial redistribution and derivative rights, validate its boundaries and rerun region and drill-down QA. Milestone E is untouched. Phase 1 release still requires dashboard work, final integration and the existing conditions for Supabase cross-user isolation and history clear-all, approved live-provider smoke tests, distributed Upstash rate limiting, project licensing and sample redistribution rights.
