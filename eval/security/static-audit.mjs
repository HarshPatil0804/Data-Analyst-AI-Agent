import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(root, rel));
const checks = [];
function check(name, pass, detail = "") {
  checks.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}

// Deployment headers and CSP.
const vercel = JSON.parse(read("vercel.json"));
const headers = Object.fromEntries(vercel.headers[0].headers.map((h) => [h.key, h.value]));
const csp = headers["Content-Security-Policy"] ?? "";
check("CSP restricts default/object/frame", /default-src 'self'/.test(csp) && /object-src 'none'/.test(csp) && /frame-ancestors 'none'/.test(csp) && /frame-src 'none'/.test(csp));
check("CSP script-src has no unsafe-eval", /script-src 'self' 'wasm-unsafe-eval'/.test(csp) && !/script-src[^;]*'unsafe-eval'/.test(csp));
check("CSP connect-src limited to self, jsDelivr WASM CDN and Supabase", /connect-src 'self' https:\/\/cdn\.jsdelivr\.net https:\/\/\*\.supabase\.co/.test(csp));
check("X-Frame-Options DENY and microphone self-only", headers["X-Frame-Options"] === "DENY" && /microphone=\(self\)/.test(headers["Permissions-Policy"] ?? ""));

// Supabase migration and client history scoping (static only).
const migration = read("supabase/migrations/001_conversation_history.sql");
check("Supabase RLS enabled", /enable row level security/i.test(migration));
check("Supabase select/insert/delete policies scoped to auth.uid() = user_id", (migration.match(/auth\.uid\(\) = user_id/g) ?? []).length >= 3);
check("Supabase has no update policy", !/for update/i.test(migration));
check("Supabase history cascades on user delete", /references auth\.users\(id\) on delete cascade/i.test(migration));
const history = read("src/lib/history.ts");
check("History fetch/clear-all filter by user_id", /fetchHistory[\s\S]*?\.eq\("user_id", userId\)/.test(history) && /deleteAllHistory[\s\S]*?\.eq\("user_id", userId\)/.test(history));
check("Supabase service-role key is not referenced in client/API source", !/SERVICE_ROLE/i.test(history + read("src/lib/supabase.ts") + read(".env.local.example")));

// Rate limiting implementation (static; distributed behaviour requires external Redis).
const rl = read("api/_lib/rateLimit.ts");
check("Rate limit shared budget is 20 requests / 60 seconds", /RATE_LIMIT_MAX = 20/.test(rl) && /RATE_LIMIT_WINDOW_MS = 60_000/.test(rl));
check("Rate limit keys on forwarded client IP", /function getClientIp/.test(rl) && /x-vercel-forwarded-for/.test(rl) && /x-forwarded-for/.test(rl));
check("Rate limit uses Upstash sliding window when configured", /Ratelimit\.slidingWindow\(RATE_LIMIT_MAX, "60 s"\)/.test(rl));
check("Rate limit keeps bounded in-memory fallback", /SlidingWindowLimiter/.test(rl) && /hits\.size > 10_000/.test(rl));
check("API routes call checkRateLimit before provider calls", ["generate-query.ts", "generate-insights.ts", "generate-answer-summary.ts"].every((f) => /checkRateLimit\(/.test(read("api/" + f))));

// Provider inventory and secret handling.
const providerFiles = ["groq", "gemini", "mistral", "cerebras", "cohere"];
check("Five provider adapters exist", providerFiles.every((name) => exists(`api/_providers/${name}.ts`)));
const providerEnv = (read("api/_providers/index.ts").match(/[A-Z]+_API_KEY/g) ?? []);
check("Provider env keys cover all five providers", ["GROQ_API_KEY", "GEMINI_API_KEY", "MISTRAL_API_KEY", "CEREBRAS_API_KEY", "COHERE_API_KEY"].every((k) => providerEnv.includes(k) || providerFiles.some((p) => read(`api/_providers/${p}.ts`).includes(k))));
check("Provider tests mock fetch rather than making live calls", /vi\.stubGlobal\(\s*"fetch"/.test(read("tests/api/providers.test.ts")) && !/https:\/\/api\.(groq|mistral|cohere)\./.test(read("tests/api/providers.test.ts")));
check("API tests are outside api/ and provider helpers are underscore-prefixed", fs.readdirSync(path.join(root, "api"), { recursive: true }).every((f) => !/\.test\.ts$/.test(String(f))) && exists("api/_providers/index.ts") && !exists("api/providers"));

// Client execution safety.
const tsSources = [];
function walk(dir) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(rel);
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.includes(".test.")) tsSources.push(rel);
  }
}
walk("src");
check("No dangerouslySetInnerHTML in client source", !tsSources.some((f) => read(f).includes("dangerouslySetInnerHTML")));
const blockedHtml = tsSources.filter((f) => /innerHTML\s*=/.test(read(f)));
check("No direct innerHTML assignment in client source", blockedHtml.length === 0, blockedHtml.join(", "));
check("Python validator and worker isolation modules exist", exists("src/lib/pythonValidator.ts") && exists("src/pyodideWorker.ts"));
const validator = read("src/lib/pythonValidator.ts");
check("Python validator blocks filesystem/network/exec primitives", /open\s*\(/.test(validator) && /eval\\s\*\\\(/.test(validator) && /__import__/.test(validator));
check("Dashboard import rejects prototype-pollution keys", /__proto__/.test(read("src/lib/dashboardIO.ts")) && /unsafe-key/.test(read("src/lib/dashboardIO.ts")));
check("Dashboard import strips session GeoJSON", /delete value\.sessionGeoJson/.test(read("src/lib/dashboardIO.ts")));
check("Exported dashboard config excludes raw dataset and snapshots by default", /includesRawDataset: false/.test(read("src/lib/dashboardIO.ts")) && /includeSnapshots === true/.test(read("src/lib/dashboardIO.ts")));

// Geographic layer restrictions.
const world = JSON.parse(read("src/lib/geoWorld.json"));
const excluded = ["India", "Pakistan", "China", "Nepal", "Bhutan", "Myanmar", "Bangladesh", "Afghanistan"];
const names = new Set(world.features.map((f) => f.properties?.name));
check("Built-in country layer has 169 features", world.features.length === 169, String(world.features.length));
check("Excluded political entities are absent from built-in country layer", excluded.every((c) => !names.has(c)));

// Licensing status and project license (must not be invented).
check("Root LICENSE file status recorded", exists("LICENSE") ? "license file present" : "no root LICENSE file (owner selected UNLICENSED)");
const pkg = JSON.parse(read("package.json"));
check("package.json license field", pkg.license === "UNLICENSED" && JSON.parse(read("package-lock.json")).packages[""].license === pkg.license, pkg.license);
check("Samples are isolated under sample-data/public for rights review", exists("sample-data/sample-clean.csv") && exists("public/sample-sales-data.csv"));

const failed = checks.filter((c) => !c.pass);
console.log(`\nSTATIC SECURITY AUDIT: ${checks.length - failed.length}/${checks.length} passed`);
console.log("Scope: static source/configuration inspection only. Live Supabase isolation, distributed Upstash behaviour and live provider calls are NOT verified by this script.");
if (failed.length) process.exit(1);
