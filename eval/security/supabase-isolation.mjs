/**
 * Reproducible Supabase cross-user isolation / history clear-all test.
 *
 * This script NEVER touches production by default. It requires:
 *   SUPABASE_URL
 *   SUPABASE_ANON_KEY
 *   SUPABASE_TEST_USER_A_EMAIL / SUPABASE_TEST_USER_A_PASSWORD
 *   SUPABASE_TEST_USER_B_EMAIL / SUPABASE_TEST_USER_B_PASSWORD
 *   RUN_ISOLATED_SUPABASE_TEST=yes
 * and a non-production host (localhost/127.0.0.1) unless --allow-staging is
 * passed explicitly. Both users must be synthetic accounts in an isolated
 * Supabase project with migration 001_conversation_history.sql applied.
 *
 * Usage:
 *   RUN_ISOLATED_SUPABASE_TEST=yes node eval/security/supabase-isolation.mjs
 */
import { createClient } from "@supabase/supabase-js";

import { empty, denied } from "./isolation-results.mjs";

const args = new Set(process.argv.slice(2));
const env = process.env;
const required = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_TEST_USER_A_EMAIL",
  "SUPABASE_TEST_USER_A_PASSWORD",
  "SUPABASE_TEST_USER_B_EMAIL",
  "SUPABASE_TEST_USER_B_PASSWORD",
];
if (env.RUN_ISOLATED_SUPABASE_TEST !== "yes") {
  console.error("Refusing to run: set RUN_ISOLATED_SUPABASE_TEST=yes and use an isolated synthetic project.");
  process.exit(2);
}
const missing = required.filter((k) => !env[k]);
if (missing.length) {
  console.error("Missing required environment variables (names only):", missing.join(", "));
  process.exit(2);
}
if (!URL.canParse(env.SUPABASE_URL)) throw new Error("Invalid isolated origin");
const url = new URL(env.SUPABASE_URL);
if (url.href !== url.origin + "/" || !["http:", "https:"].includes(url.protocol)) throw new Error("Expected a bare origin");
const key = env.SUPABASE_ANON_KEY;
if (!key.startsWith("sb_publishable_")) {
  let role;
  try { role = JSON.parse(Buffer.from(key.split(".")[1], "base64url")).role; } catch {}
  if (role !== "anon") throw new Error("Only an anon or publishable key is permitted");
}
const local = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
if (!local && (!args.has("--allow-staging") || url.protocol !== "https:" || env.ISOLATED_STAGING_ORIGIN !== url.origin)) {
  console.error("Refusing non-local Supabase host. Set matching ISOLATED_STAGING_ORIGIN and pass --allow-staging only for an explicitly authorized staging project.");
  process.exit(2);
}

const anonClient = () => createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const a = anonClient();
const b = anonClient();
const anon = anonClient();
let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
  if (!ok) failures += 1;
}

async function signIn(client, email, password, label) {
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session || !data.user) throw new Error(`${label} sign-in failed`);
  return data.user;
}

const tag = `isolation-${Date.now()}`;
const userA = await signIn(a, env.SUPABASE_TEST_USER_A_EMAIL, env.SUPABASE_TEST_USER_A_PASSWORD, "user A");
const userB = await signIn(b, env.SUPABASE_TEST_USER_B_EMAIL, env.SUPABASE_TEST_USER_B_PASSWORD, "user B");
if (userA.id === userB.id) throw new Error("Refusing identical accounts");
for (const client of [a, b]) {
  const prior = await client.from("conversation_history").select("id").limit(1);
  if (!empty(prior)) throw new Error("Requires two fresh users with empty history");
}
check("Two synthetic accounts signed in separately", userA.id !== userB.id);

try {
  // Synthetic inserts scoped to each user.
  const rowA = { user_id: userA.id, dataset_name: `${tag}-A`, question: "synthetic A", engine: "sql", code: "SELECT 1", result_summary: "synthetic", answer_summary: null };
  const rowB = { user_id: userB.id, dataset_name: `${tag}-B`, question: "synthetic B", engine: "sql", code: "SELECT 1", result_summary: "synthetic", answer_summary: null };
  const insertA = await a.from("conversation_history").insert(rowA).select("id").single();
  const insertB = await b.from("conversation_history").insert(rowB).select("id").single();
  check("User A can insert own history row", !insertA.error && Boolean(insertA.data?.id));
  check("User B can insert own history row", !insertB.error && Boolean(insertB.data?.id));

  if (!insertA.data?.id || !insertB.data?.id) throw new Error("Missing isolation fixtures");
  // Unauthorized request (no session / invalid token) must read nothing.
  const anonRead = await anon.from("conversation_history").select("id").limit(5);
  check("Unauthenticated select returns no rows", empty(anonRead) || denied(anonRead), anonRead.error?.code ?? `${anonRead.data?.length ?? 0} rows`);
  const badClient = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: { persistSession: false }, global: { headers: { Authorization: "Bearer invalid.synthetic.token" } } });
  const badRead = await badClient.from("conversation_history").select("id").limit(5);
  check("Invalid-token select returns no rows", denied(badRead), badRead.error?.code ?? `${badRead.data?.length ?? 0} rows`);

  // Cross-user write with spoofed user_id must fail.
  const spoof = await a.from("conversation_history").insert({ ...rowB, user_id: userB.id }).select("id").single();
  check("User A cannot insert a row owned by user B", denied(spoof) && spoof.error.code === "42501");

  // Read isolation.
  const readA = await a.from("conversation_history").select("id,user_id,dataset_name").eq("dataset_name", `${tag}-B`);
  check("User A cannot read user B rows", empty(readA), String(readA.data?.length ?? 0));
  const readB = await b.from("conversation_history").select("id,user_id,dataset_name").eq("dataset_name", `${tag}-A`);
  check("User B cannot read user A rows", empty(readB), String(readB.data?.length ?? 0));
  const ownA = await a.from("conversation_history").select("id").eq("id", insertA.data.id);
  check("User A can read own row", ownA.data?.length === 1);

  // Cross-user update (no update policy / RLS) and delete.
  const ownUpdate = await a.from("conversation_history").update({ question: "tampered" }).eq("id", insertA.data.id).select("id");
  check("History is immutable even for owner", empty(ownUpdate) || denied(ownUpdate));
  const crossUpdate = await a.from("conversation_history").update({ question: "tampered" }).eq("id", insertB.data.id).select("id");
  check("User A cannot update user B row", empty(crossUpdate) || denied(crossUpdate));
  const crossDelete = await a.from("conversation_history").delete().eq("id", insertB.data.id).select("id");
  check("User A cannot delete user B row", empty(crossDelete) || denied(crossDelete));
  const stillB = await b.from("conversation_history").select("id,question").eq("id", insertB.data.id);
  check("User B row survives cross-user delete attempt", stillB.data?.length === 1 && stillB.data[0].question === rowB.question);

  // History clear-all scope: user A clears all own rows and must not clear B.
  const clearA = await a.from("conversation_history").delete().eq("user_id", userA.id).select("id");
  check("User A clear-all succeeds for own rows", !clearA.error && clearA.data?.length === 1 && clearA.data[0].id === insertA.data.id, `${clearA.data?.length ?? 0} deleted`);
  const remainingA = await a.from("conversation_history").select("id").eq("user_id", userA.id);
  check("User A history is empty after clear-all", empty(remainingA));
  const remainingB = await b.from("conversation_history").select("id").eq("id", insertB.data.id);
  check("User B history remains after user A clear-all", remainingB.data?.length === 1);

  // Local sign-out is distinct from token expiry. Probe a surviving row.
  check("Sign-out succeeds", !(await a.auth.signOut({ scope: "local" })).error);
  const afterSignOut = await a.from("conversation_history").select("id").eq("id", insertB.data.id);
  check("Signed-out client cannot read rows", empty(afterSignOut) || denied(afterSignOut));
} finally {
  // Clean only synthetic rows created by this run.
  for (const [client, user] of [[b, userB], [a, userA]]) {
    if (client === a && !(await client.auth.getSession()).data.session) continue;
    const cleanup = await client.from("conversation_history").delete().eq("user_id", user.id).in("dataset_name", [tag + "-A", tag + "-B"]);
    const left = await client.from("conversation_history").select("id").eq("user_id", user.id);
    check("Synthetic history removed", !cleanup.error && empty(left));
  }
  await a.auth.signOut().catch(() => {});
  await b.auth.signOut().catch(() => {});
}
console.log(`\nSUPABASE ISOLATION: ${failures === 0 ? "PASS" : "FAIL"}`);
process.exit(failures === 0 ? 0 : 1);
