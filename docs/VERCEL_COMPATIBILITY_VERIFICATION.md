# Vercel serverless compatibility verification

Date: 18 December 2026
Branch: `feature/phase-1-multilingual-voice-bi`
Compatibility fix commit: `e999f1bed5aff45ac301b55d09dffc53c91dd304`
Previous verified release commit: `7824e51080eb424efda482ced4a512c3e570a592`

## 1. Root cause of the configuration mismatch

Local `npm run typecheck` uses `tsc -b` with project references. The API project (`tsconfig.api.json`) used `module: esnext`, `moduleResolution: bundler`, `lib: ["ES2023", "DOM"]` and `types: ["node"]`. That made local checks and GitHub CI resolve extensionless relative imports, include modern array library methods, and see Node.js globals.

Vercel does not compile API functions through that project-reference graph. Its serverless function compiler resolves the `api/` entry files and their transitive imports with Node ESM-style (`Node16`/`NodeNext`) module resolution, a library level older than ES2022, and without the project's Node.js ambient types. The same source therefore passed locally and in CI while Vercel reported diagnostics.

`vercel.json` did not configure TypeScript for functions. Vercel also discovers every non-underscore file under `api/` as a route, including `api/generate-query.test.ts` and `api/providers/providers.test.ts`.

## 2. Reported error categories

| Code | Cause | Fix |
|---|---|---|
| TS2834 / TS2835 | Relative imports had no file extension. Node ESM resolution (`Node16`/`NodeNext`) requires explicit extensions. Affected API entries, API helpers, API tests and shared `src/lib` modules reachable from the API. | Added explicit `.js` specifiers to relative imports reachable from `api/` and in the moved API tests. Directory import `./providers` became `./_providers/index.js`. Vite, Vitest, TypeScript `bundler` and `nodenext` all resolve these specifiers to the `.ts` sources. |
| TS2591 (`process`) | Vercel's function compiler did not include Node.js ambient types for `api/_lib/rateLimit.ts` (and would do the same for provider env reads). | Added `/// <reference types="node" />` to `api/_lib/rateLimit.ts` and `api/_providers/index.ts`. This is type-only and erased at build time. `@types/node` was already installed; no runtime dependency or frontend env exposure was added. `tsconfig.api.json` and the new server-side check keep `types: ["node"]`. |
| TS2550 (`findLast`, `at`) | `src/lib/chartStats.ts` used `Array.prototype.findLast` (ES2023) and `Array.prototype.at` (ES2022), which are not in the older library Vercel uses. | Replaced `findLast` with a reverse loop over the same sorted values and `sums.at(-1)` with `sums.length ? sums[sums.length - 1] : undefined`. Statistical logic, ordering, fences and empty-input behavior are unchanged. Added regression assertions for tied box-plot values and empty Pareto input. |
| Vercel test discovery | `api/generate-query.test.ts` is a non-underscore file in `api/`, so Vercel treated it as a serverless route and compiled it. | Moved all API test files to `tests/api/`. Updated Vitest `include` and test imports. No test coverage was removed. |
| Helper exposure | `api/providers/*.ts` did not start with `_`, so Vercel could expose provider helper modules as routes. | Moved `api/providers/` to `api/_providers/` (same `_` convention as `api/_lib/`) and updated imports and the static audit. |

## 3. Modified files

- `api/generate-query.ts`, `api/generate-insights.ts`, `api/generate-answer-summary.ts`
- `api/_lib/rateLimit.ts`, `api/_lib/validation.ts`
- `api/providers/*` renamed to `api/_providers/*` with extension fixes
- `src/lib/language.ts`, `src/lib/chartConfig.ts`, `src/lib/geoFields.ts`, `src/lib/chartStats.ts`, `src/lib/llm.ts`, `src/lib/duckdb.ts`, `src/lib/datasetNormalization.ts`
- `src/lib/chartStats.test.ts`
- `api/generate-query.test.ts`, `api/apiSecurity.test.ts`, `api/_lib/rateLimit.test.ts`, `api/_lib/util.test.ts`, `api/providers/providers.test.ts` moved to `tests/api/`
- `tsconfig.api.json`, new `tsconfig.vercel-api.json`
- `package.json`, `.github/workflows/ci.yml`, `vite.config.ts`
- `eval/security/static-audit.mjs`
- `docs/VERCEL_COMPATIBILITY_VERIFICATION.md`

No frontend component, voice, localization, dashboard, chart type, AI provider, DuckDB/Pyodide, security or privacy behavior was changed. `vercel.json` was not changed.

## 4. Dependency and configuration changes

- Dependencies: none added, removed or upgraded. `@types/node` was already present. TypeScript remains `6.0.3`.
- `tsconfig.vercel-api.json`: server-side compatibility check with `module: nodenext`, `moduleResolution: nodenext`, `lib: ["ES2021", "DOM"]`, `types: ["node"]`, covering `api/`.
- `package.json`: added `typecheck:vercel` script.
- `.github/workflows/ci.yml`: added a `TypeScript (Vercel serverless compatibility)` step running `npm run typecheck:vercel`.
- `tsconfig.api.json`: includes `tests` after moving API tests.
- `vite.config.ts`: Vitest includes `tests/**/*.test.ts`.
- `eval/security/static-audit.mjs`: updated provider paths and added a check that no `.test.ts` file remains under `api/` and provider helpers are underscore-prefixed.

## 5. Local and Vercel-compatible verification results

| Check | Result |
|---|---|
| `npm ci` | Passed |
| `npm test` | 473 passed / 473 |
| `npm run typecheck` | Passed, 0 errors |
| `npm run typecheck:vercel` | Passed, 0 errors (NodeNext resolution, ES2021 lib, Node types) |
| `npm run lint` | 0 errors, 11 existing warnings |
| `npm run build` | Passed |
| `npm audit` | 0 vulnerabilities |
| `npm audit --omit=dev` | 0 vulnerabilities |
| `node --test eval/security/verification.test.mjs` | 3 passed |
| `node eval/security/static-audit.mjs` | 31/31 passed |
| `node eval/security/release-build.mjs https://data-analyst-ai-agent-nu.vercel.app` | Passed |
| `node eval/chart-browser/run.mjs` | Passed |
| `node eval/chart-browser/dashboard.mjs` | Passed (DASHBOARD QA PASS) |

## 6. Test counts before and after

- Application tests: 473 passed before, 473 passed after.
- Security verification tests: 3 passed before, 3 passed after.
- Static security audit checks: 30/30 before, 31/31 after (one new path/exposure guard).
- Browser chart suite and dashboard suite passed after the change. The longer manual and live-service checks remain out of scope.

## 7. Security audit results

- Static security audit: 31/31 passed.
- Distribution gate: passed with the confirmed production origin.
- Both npm audits: 0 vulnerabilities.
- No secrets, provider keys, production Supabase/Upstash access or paid requests were used.
- Security controls, CSP/headers, validation, rate limiting and prompt handling were not weakened.

## 8. Build-size comparison

- Before (existing `dist/`): 3,094,402 bytes, 36 hashed JS/CSS assets.
- After rebuild: 3,094,472 bytes, 36 hashed JS/CSS assets.
- Difference: +70 bytes total. No new asset files and no dependency growth.

## 9. New commit SHA

`e999f1bed5aff45ac301b55d09dffc53c91dd304` — `fix: resolve Vercel serverless TypeScript compatibility`

This document is recorded in a separate docs commit on the same local branch.

## 10. Remaining deployment verification requirements

- Push is not done. The branch and this commit have not been pushed.
- Pull request #6 (Draft) has not been updated.
- A new Vercel preview deployment must be built and inspected to confirm the TypeScript diagnostics are gone. No new preview was deployed from this local work, so Vercel deployment verification is not yet confirmed.
- Live Groq/provider smoke checks, isolated Supabase/Upstash checks and manual/device/accessibility/native-speaker checks remain as listed in the existing release checklists.
- No merge into `main`, no production domain change and no production deployment was performed. These require explicit owner approval after preview inspection.
