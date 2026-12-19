# Release handover · 17 December 2026

## Owner update · 17 December 2026

A–I approved and applied. The existing repository homepage is https://data-analyst-ai-agent-nu.vercel.app and GitHub links production main e604045 to data-analyst9/data-analyst-ai-agent deployment 39QaiSGhXr6aB23xAmxcGhg972Qh. Retain that deployment for rollback. Verify Vercel environment separation before push. J–L authorized only on isolated, verified free resources with a maximum of 131 limiter requests and one generation per provider. M remains pending. No merge authorization.

## Historical preparation checkpoint

**BLOCKED for distribution.** No owner decisions are recorded. The next action is one A–M response below. No remote write, remote service verification, microphone use, license change or replacement of originals occurred.

Started at `e5911d5f049df5f64082aed73ca0a5a7dfb7e46a` on `feature/phase-1-multilingual-voice-bi`. Verified ancestry of `84348b7` and `e171d9a`. Verified preparation commit **ccc99c352f22fb1695fa02ef28b52a9ab6ccf554**. The subsequent documentation-only commit is identified by `git log -1 --format=%H -- docs/CODEX_FINAL_HANDOVER.md`. No final approved application SHA yet. Tests include the existing three unstaged edits. Repeat against the exact approved commit before release.

## Evidence and scope

| Requirement | Result | Evidence |
|---|---|---|
| Repository, independence and regression | PASS | 473/473 tests across 46 files, typecheck clean, lint 0 errors and 11 existing warnings, production build succeeded, both npm audits 0 vulnerabilities, static audit 30/30. Native CSV/XLS/XLSX/JSON, DuckDB and Pyodide unchanged. No external agent integration or new dependencies. |
| Browser QA | PASS | All eight commands in the [manual checklist](MANUAL_VERIFICATION_CHECKLIST.md) passed in Chrome 159. First engines run lost its execution context and the initial final-release run recorded three fetch errors during workspace changes. Both passed on stable rerun with zero errors. Dashboard mocks received no raw rows and no dataset rows appeared in local storage. 100k rows, 12 cards rendered initially in 903 ms in the benchmark. |
| Extended stress repeat | NOT APPLICABLE | Runtime unchanged. Retain the 1,800-second result on e171d9a within its original scope only. |
| Environment and metadata | CONDITIONAL PASS | All three proposed patches applied in an isolated copy. Proposed ignore rules protect .env, .env.local, .env.production, .env.custom, staging and nested secrets, allowing both example names. Only .env.local.example tracked, nine placeholder values. Git patterns cannot enforce safe contents. Recheck before staging. Current trailing .env* still masks examples. |
| Samples | CONDITIONAL PASS | All four normalized hashes match the [sample mapping](../sample-data/README.md). Recomputed each of 1,440 rows from the documented formula, six columns, dates, regions/products, numeric units/revenue, yes/no stock. Integer-cent sum 2,974,320. Production Chrome upload with mocked generation and local computation confirmed total, region chart and dashboard, eight clean rows, five malformed rows with warnings and rejection of TXT. No console or asset errors. |
| Assets and geography | CONDITIONAL PASS | Current and proposed SVGs decoded and painted in offline Chrome, including sprite symbols. Public, proposed and built social PNG identical, 1200 × 630. No runtime sprite references found. Original unverified artwork remains. No legacy GeoJSON. 169 countries, existing eight exclusions, separate geoWorld, geoLand and DashboardPage chunks. Geo QA passed within [documented coverage](GEOGRAPHIC_DATA_SOURCES.md). |
| Distribution | BLOCKED | Fresh dist contained 36 referenced JS/CSS files plus index, favicon, icons, PNG and sales CSV. No separate private data, environment files, dev fixtures, stale chunks, service-role markers or obvious key patterns found by inventory and pattern checks. Original CSV provenance remains unverified. Current GitHub og:url, relative images and missing canonical, dimensions and alt tags fail the gate. |
| External verification | BLOCKED | Three offline regression tests passed with refusal, failure and substitution controls. No live evidence. [Isolated procedures](EXTERNAL_VERIFICATION_PROCEDURES.md) include models, commands, costs to check and cleanup. |
| Manual and release authorization | BLOCKED | [Owner run sheet](MANUAL_VERIFICATION_CHECKLIST.md) awaits results. No push, merge or deployment authorized. |

## Single owner decision record

Each row remains **BLOCKED** until the owner responds. Approvals A–I permit only the selected local edits and their commits.

| ID | Decision |
|---|---|
| A | Proprietary UNLICENSED metadata in both package files and corresponding static audit, or name an explicit open-source license. No root license added. |
| B | Approve all four synthetic replacements per the mapping above. |
| C | Approve the original geometric favicon and banner in [proposed assets](proposed-assets/README.md). |
| D | Remove unused public/icons.svg (recommended) or approve the original generic replacement. |
| E | Retain and approve the existing original social PNG. |
| F | Confirm exact HTTPS origin and Vercel team/project. README says data-analyst-ai-agent-nu.vercel.app, historical HTML says ai-data-analyst-agent-one.vercel.app. Neither is verified. |
| G | Approve corrected ignore order including the existing .vercel edit. |
| H | Approve canonical, social URLs, dimensions and descriptions using F. Keep SVG favicon link and synchronize README. |
| I | Commit only the unused LanguageCode type import removal. No emitted logic, layout, localization, state or accessibility change. |
| J | Authorize isolated Supabase with two disposable users and identify the isolated target. |
| K | Authorize isolated Upstash test with 131 local API requests and confirm test quota. |
| L | Authorize one query each for Groq, Gemini, Mistral, Cerebras and Cohere subject to verified quota and spend ceiling. |
| M | Record manual results and limitations, including assistive technology, real devices, print if applicable and native review. |

## Promotion and rollback

1. After approval review [patches](proposed-changes/README.md) against the current edits. Apply only approved changes, verify third-party notices, stage explicit paths and inspect the staged diff. Run the full baseline and eight browser commands, synthetic upload and `node --test eval/security/verification.test.mjs`. Recheck on a clean candidate and record the SHA from `git rev-parse HEAD`.
2. Run `node eval/security/release-build.mjs https://CONFIRMED_HOST` with the confirmed origin and no trailing slash. The default gate requires synthetic files, original replacement favicon, no sprite and the proposed PNG. An alternative approved asset set requires corresponding reviewed checks. Current build exited 1 as expected. An isolated preview with these substitutions and a test-only origin passed. This opt-in check is separate from CI. Never publish the preview or current dist.
3. Verify origin still points to HarshPatil0804/Data-Analyst-AI-Agent, check Vercel Git integration and automatic preview/production triggers before any push. With separate authorization use `git push -u origin feature/phase-1-multilingual-voice-bi`. Open a draft PR to main with SHA, evidence and decisions. Require CI / verify on Node 24 (npm ci, tests, typecheck, lint, build and production audit), full audit and remaining gates. Review preview using synthetic data. Obtain merge and deployment authorization before merging through GitHub. Verify the resulting main SHA and CI.
4. Verify Vercel team, project, domain, main branch, root directory, Vite build via npm run build, dist output, API routes, SPA reloads, CSP and self-only microphone policy. Server-only variables are GROQ_API_KEY, GEMINI_API_KEY, MISTRAL_API_KEY, CEREBRAS_API_KEY, COHERE_API_KEY, UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN as configured. Only VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY for browser auth. Never expose privileged credentials. Keep preview and production scopes separate. Save previous known-good deployment ID and configuration reference before promotion.
5. After authorized promotion check HTTPS, redirects, metadata and asset MIME types, reload /app and /dashboard. Upload synthetic-clean.csv, confirm eight rows, switch theme and language. Only with separate API budget verify 6,950, North 2,400, reset, PNG and print. Check network and logs for errors or unexpected disclosures. No production isolation probes.
6. On regressions halt rollout, obtain rollback authority, restore the known-good deployment and configuration, repeat synthetic checks and record incident and SHAs. If needed revert through a reviewed PR. Never rewrite branch history.
