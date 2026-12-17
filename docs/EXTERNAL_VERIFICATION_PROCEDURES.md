# External verification procedures

Status: **NOT RUN during final release verification.** The checks below require user authorization, isolated test resources and/or credentials. No live AI provider request, production Supabase access, Upstash test resource or paid service was created or called during the local verification. Mocked/static test results are not external-service verification.

Safety rules for every section:

- Use only isolated local or dedicated staging resources with synthetic data and synthetic accounts.
- Never point a script at production Supabase, production Upstash, real user history or real datasets.
- Put secrets only in a local ignored `.env.local` or the shell session. Never commit them, print them, paste them in chat, or put server secrets in `VITE_*` variables.
- Do not create paid infrastructure or enable billing without explicit approval.
- Record request counts, timestamps, provider names, costs and pass/fail results. Remove temporary keys and synthetic test data after the run.

## 1. Supabase isolated isolation and history clear-all

Required environment variable names (never values):

| Name | Purpose |
|---|---|
| `SUPABASE_URL` | Isolated local or dedicated staging project URL |
| `SUPABASE_ANON_KEY` | Anon/public key only; never a service-role key |
| `SUPABASE_TEST_USER_A_EMAIL` | Synthetic account A email |
| `SUPABASE_TEST_USER_A_PASSWORD` | Synthetic account A password |
| `SUPABASE_TEST_USER_B_EMAIL` | Synthetic account B email |
| `SUPABASE_TEST_USER_B_PASSWORD` | Synthetic account B password |
| `RUN_ISOLATED_SUPABASE_TEST` | Must be exactly `yes` |

Setup:

1. Use a local Supabase instance or a dedicated non-production staging project with no real user data. Do not use the production project.
2. Apply `supabase/migrations/001_conversation_history.sql` to that isolated project. Confirm row-level security is enabled on `conversation_history`.
3. In Auth, create two synthetic email/password users that are not used anywhere else. Confirm both can sign in.
4. Export the variable names above in the current shell only. Keep `SUPABASE_ANON_KEY` anon/public; the script never needs a service-role key.
5. Optional: for an authorized staging host only, add `--allow-staging`. Without it, the script refuses non-localhost hosts.

Run:

```bash
RUN_ISOLATED_SUPABASE_TEST=yes node eval/security/supabase-isolation.mjs
# Authorized staging host only:
RUN_ISOLATED_SUPABASE_TEST=yes node eval/security/supabase-isolation.mjs --allow-staging
```

The script must print `PASS` for all of these checks and finish with `SUPABASE ISOLATION: PASS`:

1. Two synthetic accounts sign in separately and have different user IDs.
2. An unauthenticated select returns no rows.
3. A client with an invalid bearer token returns no rows/error (no data leak).
4. User A can insert a row owned by A; User B can insert a row owned by B.
5. User A cannot insert a row with User B's `user_id`.
6. User A cannot read B rows; User B cannot read A rows.
7. User A can read A's own row.
8. User A cannot update User B's row.
9. User A cannot delete User B's row; B's row still exists.
10. User A clear-all (`delete where user_id = A.id`) succeeds and leaves A empty.
11. User B's row remains after User A clear-all.
12. After sign-out, the client cannot read rows.
13. The `finally` cleanup removes only rows created by this run for the synthetic accounts.

Manual UI and unauthorized-request checks in the same isolated project:

- Sign in as synthetic A. Ask one harmless synthetic question. Open History and confirm one entry for A. Sign in as synthetic B and confirm A's entry is not visible. Delete one B entry; confirm A's entries remain. Run Clear all as B; confirm A's entries remain and B's clear-all removes only B rows.
- Send a REST select with the anon key and no user JWT to the isolated `/rest/v1/conversation_history?select=id`; confirm zero rows or permission error, not data.
- Send a request with a deliberately invalid bearer token; confirm rejection/empty result and that the token is not logged.
- Sign out or wait for the synthetic session to expire; repeat an insert/select and confirm rejection.
- Record: project is isolated? yes/no; migration version; user IDs (not passwords); each check result; cleanup done.

Pass criteria: every script check and manual isolation check must pass, no cross-user read/write/update/delete occurs, clear-all affects only the caller, and no synthetic row remains after cleanup. Any cross-user access is a release blocker.

## 2. Upstash distributed rate limiting

Required environment variable names (never values):

| Name | Purpose |
|---|---|
| `UPSTASH_REDIS_REST_URL` | Dedicated isolated test database REST URL |
| `UPSTASH_REDIS_REST_TOKEN` | Isolated test database token |

Use only an existing isolated free/test Upstash database with explicit approval, or an approved non-production test resource. Do not create paid resources or use production credentials. The limiter is shared by `/api/generate-query`, `/api/generate-answer-summary` and `/api/generate-insights`: **20 requests per 60 seconds per client IP**. Upstash is authoritative when configured; if it errors, production uses the per-instance in-memory fallback.

Test steps (each request can send `{}` as the body: rate limiting runs before validation, so the smoke does not invoke an AI provider):

1. Configure the isolated Upstash variables on a local/staging runtime with two server instances (or two regional deployments after explicit approval). Keep all AI provider keys unset or invalid so no live model call occurs.
2. Use a dedicated test IP and the platform-trusted forwarded header (for example, on Vercel the platform sets `x-vercel-forwarded-for`; do not rely on client-spoofable headers in a custom self-hosted setup without a trusted proxy that overwrites them). Example unique test IP: `203.0.113.10`.
3. Sequential limit: send 20 `POST /api/generate-query` requests with that trusted IP within 60 seconds, expecting non-429 responses (for example 400 validation responses). Request 21 must return HTTP 429 with `{"error":"Too many requests. Please wait a moment and try again."}`. Total: 21 requests.
4. Concurrency consistency: wait at least 61 seconds (or use a fresh test IP), then send 25 requests in parallel across both instances for the same IP. Expect at most 20 non-429 responses and at least 5 HTTP 429 responses shared across instances. Total: 25 requests.
5. Expiration: use a fresh test IP, send 20 requests to consume the window, confirm request 21 is 429, wait 61–65 seconds, then send one request and confirm it is not 429. Total: 22 requests.
6. Failure handling: use a fresh test IP and temporarily point `UPSTASH_REDIS_REST_URL` at an unreachable local test endpoint (or an invalid isolated test token) in a non-production instance. Send 21 requests from one IP. Confirm requests are limited by the per-instance in-memory fallback (20 allowed, 21st 429), logs contain `rate_limit_check_failed` with `fallback: memory`, and neither the URL token nor the token value appears in logs or responses. Restore valid env afterward. Total: 21 requests.
7. Identity handling behind trusted proxy: send requests with two different platform-trusted test IP headers and confirm each has its own 20/60 s budget; confirm direct client-supplied forwarding headers cannot override the Vercel-set header in the deployed configuration. Do not test header spoofing on production.
8. Clean up only the isolated test keys/window entries if needed; do not flush a shared database without approval.

Pass criteria: sequential limit and 21st-request 429 pass; concurrent shared limit does not exceed 20 across instances; capacity returns after window expiry; outage falls back to in-memory limiting without leaking credentials; distinct trusted IPs have independent budgets. Record request counts, timestamps, statuses and instance IDs. If any live Upstash call is not authorized, leave this gate **BLOCKED** and keep the mocked/static evidence separate.

## 3. Live AI provider smoke tests

Status: **NOT RUN. No live requests were made.** Requires explicit authorization and an approved local/staging runtime for `/api/generate-query` (for example an authorized `vercel dev` session or approved staging preview). Do not deploy to production to run this.

Required environment variable names (never values; configure one provider at a time so fallback cannot hide a failure):

| Provider | Env variable | Model in code | API endpoint in code |
|---|---|---|---|
| Groq | `GROQ_API_KEY` | `openai/gpt-oss-120b` | `https://api.groq.com/openai/v1/chat/completions` |
| Gemini | `GEMINI_API_KEY` | `gemini-2.5-flash` | `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent` |
| Mistral | `MISTRAL_API_KEY` | `mistral-small-latest` | `https://api.mistral.ai/v1/chat/completions` |
| Cerebras | `CEREBRAS_API_KEY` | `gpt-oss-120b` | `https://api.cerebras.ai/v1/chat/completions` |
| Cohere | `COHERE_API_KEY` | `command-a-03-2025` | `https://api.cohere.com/v2/chat` |

Synthetic input shared by all five smoke tests (no real dataset):

```text
schemaDescription: "table data(date VARCHAR, region VARCHAR, revenue DOUBLE)\nRows: 3 synthetic rows"
question: "What is total revenue?"
provider: "<provider id>"
```

Direct local/staging API request example (one request per provider; substitute `<BASE_URL>` with the authorized local/staging URL and never put a key in the command):

```bash
curl -sS -X POST "<BASE_URL>/api/generate-query" \
  -H "Content-Type: application/json" \
  --data '{"question":"What is total revenue?","schemaDescription":"table data(date VARCHAR, region VARCHAR, revenue DOUBLE)","provider":"groq"}'
```

Alternatively upload the synthetic CSV `sample-data/synthetic-clean.csv` in the UI, select the provider in the provider selector, ask `What is total revenue?`, and confirm the answer. The UI flow makes one `/api/generate-query` request; optional answer-summary/insights features may make up to two additional requests, so use the direct API request above when you need the minimum count.

Request count and expected results:

| Provider | Required `/api/generate-query` requests | Expected successful response | Potential cost |
|---|---:|---|---|
| Groq | 1 | HTTP 200 JSON; `engine` `"sql"` (or a valid executable engine), `code` selects `SUM("Revenue")` from `data`, `chart` valid or null, `provider` `"groq"`, non-secret explanation. | Free tier may be available; check current Groq pricing/quota before running. One request is near-zero cost; paid billing could incur a small charge. |
| Gemini | 1 | Same shape, `provider` `"gemini"`. | Free tier may be available; check current Google AI Studio pricing/quota. Small potential charge only if billing is enabled. |
| Mistral | 1 | Same shape, `provider` `"mistral"`. | Code notes free Experiment tier; check current Mistral pricing/quota. Small potential charge if paid tier. |
| Cerebras | 1 | Same shape, `provider` `"cerebras"`. | Code notes free tier; check current Cerebras pricing/quota. Small potential charge if paid tier. |
| Cohere | 1 | Same shape, `provider` `"cohere"`. | Trial key is capped (~1,000 calls/month per code note); check current Cohere pricing. Paid usage could incur charges. |

**Minimum total: 5 `/api/generate-query` requests** (one per provider). Check current provider pricing and quota before any request. Do not run answer-summary or insights calls during the minimum smoke test; if you test the UI flow and it requests them, count them separately and stop if quota/cost is a concern. For each provider, configure only that provider's key; keep all other provider keys and Upstash live credentials unset so fallback cannot silently route to another provider.

Pass/fail criteria per provider:

- PASS: HTTP 200 with parseable JSON; `provider` equals the tested provider; `engine` is `sql` or `python` with non-empty safe `code` (for this question, SQL using only table `data` and given columns is expected); response contains no API key or authorization header; the local app can execute the returned code on the synthetic rows and shows a result. No other provider was used.
- FAIL: non-200 response, timeout, invalid/empty JSON, `provider` differs from the tested provider (fallback occurred), unsupported engine, code references unapproved tables/columns or unsafe statements, key appears in response/logs, or app cannot execute the query. Record provider, timestamp, HTTP status, sanitized error message, request count and provider error code. Do not paste secrets.
- Optional denied-credential check: with only an invalid key configured for one provider, send one request and confirm the API returns a generic redacted error (no key echo) and logs contain no key value. This adds one request per provider if performed; record it separately.

After all providers: remove temporary keys from the shell/environment, revoke temporary tokens if created, and record a table with provider, request count, HTTP status, provider label, pass/fail, quota/cost notes and tester/date. If live calls are not authorized, mark all five as **BLOCKED** and do not substitute mocked results as live verification.
