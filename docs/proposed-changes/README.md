# Proposed user-change review and corrections

Date: 17 December 2026. Branch: `feature/phase-1-multilingual-voice-bi`.

Nothing in this folder has been applied to `.gitignore`, `index.html`, `package.json` or `src/components/LanguageSelector.tsx`. The three existing user edits stay uncommitted and reviewable. Only the new original `public/og-image.png` was added so the current `/og-image.png` reference is not a broken asset.

## 1. `.gitignore` ordering — `gitignore.proposed` / `gitignore.diff`

Current working-tree edit appends `.vercel` and `.env*` after `!.env.example`, and `.env*.local` lines. Findings:

- `.env*` at the end of the file is evaluated after `!.env.example`, so it re-ignores `.env.example` (and also ignores `.env.local.example`). Git still tracks already-tracked files, but the exceptions no longer work for new/untracked files and the rule ordering is contradictory.
- No real environment file contents were read or printed. Real `.env`, `.env.local`, `.env.production` and custom `.env.*` files must stay ignored; example files must stay trackable.

Exact proposed diff (`gitignore.diff`):

```diff
--- a/.gitignore
+++ b/.gitignore
@@ -32,9 +32,11 @@
 .env.development.local
 .env.production.local
 .env.test.local
+.env*
 
-# Allow examples
+# Allow examples (must come after .env*)
 !.env.example
+!.env.local.example
 
 # ==========================
 # Testing
@@ -103,4 +105,3 @@
 *.duckdb
 *.wal
 .vercel
-.env*
```

Verified in an isolated temporary Git repository using `gitignore.proposed`:

- `git check-ignore -v` matches `.env`, `.env.local`, `.env.production` and `.env.custom` to `.gitignore:35:.env*`.
- `.env.example` and `.env.local.example` are negated by lines 38 and 39 and appear as trackable untracked files.

Apply after owner approval: `cp docs/proposed-changes/gitignore.proposed .gitignore` (the proposed file preserves the current file's line endings).

## 2. `index.html` social preview metadata — `index-html.proposed` / `index-html-metadata.diff`

The user edit changed the committed absolute production URLs to relative `/og-image.png` and changed `og:url` to the GitHub repository. Findings:

- Relative `og:image` / `twitter:image` paths are not reliably resolved by social scrapers, which require absolute URLs. They also resolve against the scraper host, not the deployed app.
- `og:url` should identify the deployed application URL, not the source repository.
- `public/og-image.png` was missing in the repository. A new original 1200×630 PNG was added at that path (see `docs/proposed-assets/README.md`); the current relative metadata now resolves in a local production build, but absolute URLs remain required for external sharing.
- Current `index.html` has no `og:image:width`, `og:image:height`, `og:image:alt` or `twitter:image:alt`. The proposal adds them.

Exact proposed diff against the current working tree (`index-html-metadata.diff`):

```diff
--- a/index.html
+++ b/index.html
@@ -18,8 +18,12 @@
       property="og:description"
       content="Upload a CSV, ask questions in plain English, get a real executed-and-verified answer — never a guess."
     />
-    <meta property="og:url" content="https://github.com/HarshPatil0804/Data-Analyst-AI-Agent" />
-    <meta property="og:image" content="/og-image.png" />
+    <link rel="canonical" href="https://ai-data-analyst-agent-one.vercel.app/" />
+    <meta property="og:url" content="https://ai-data-analyst-agent-one.vercel.app/" />
+    <meta property="og:image" content="https://ai-data-analyst-agent-one.vercel.app/og-image.png" />
+    <meta property="og:image:width" content="1200" />
+    <meta property="og:image:height" content="630" />
+    <meta property="og:image:alt" content="AI Data Analyst Agent — Ask your data. Get a verified answer." />
 
     <!-- Twitter card -->
     <meta name="twitter:card" content="summary_large_image" />
@@ -28,7 +32,8 @@
       name="twitter:description"
       content="Upload a CSV, ask questions in plain English, get a real executed-and-verified answer — never a guess."
     />
-    <meta name="twitter:image" content="/og-image.png" />
+    <meta name="twitter:image" content="https://ai-data-analyst-agent-one.vercel.app/og-image.png" />
+    <meta name="twitter:image:alt" content="AI Data Analyst Agent — Ask your data. Get a verified answer." />
   </head>
   <body>
     <div id="root"></div>
```

The base URL `https://ai-data-analyst-agent-one.vercel.app` is an unconfirmed historical origin from the previous `index.html`; the owner must confirm the final deployment domain before applying. If the final domain differs, replace that base in the canonical link, both image URLs and `og:url` (and in `index-html.proposed`). Apply after owner approval: `cp docs/proposed-changes/index-html.proposed index.html`, then rebuild and rerun metadata QA.

## 3. Root license metadata — `package-license-proprietary.diff`

Inconsistency: `package.json` declares `"license": "MIT"` and `"private": true`, but no root `LICENSE` file exists. No root license file was added and no licensing decision was made.

For a proprietary/unlicensed project, the proposed exact diff is:

```diff
--- a/package.json
+++ b/package.json
@@ -16,3 +16,3 @@
   "author": "Harsh Patil",
-  "license": "MIT",
+  "license": "UNLICENSED",
   "repository": {
--- a/package-lock.json
+++ b/package-lock.json
@@ -9,3 +9,3 @@
       "version": "1.0.0",
-      "license": "MIT",
+      "license": "UNLICENSED",
       "dependencies": {
```

Alternative if the owner chooses MIT: keep `"license": "MIT"` and add an owner-approved root `LICENSE` containing the MIT license text. All mandatory third-party license notices (`node_modules/xlsx/LICENSE`, dependency license metadata, `docs/LICENSING_INVENTORY.md`) must be preserved either way. If `UNLICENSED` is applied, update the license check in `eval/security/static-audit.mjs` (it currently expects `pkg.license === "MIT"`) and rerun the audit.

## 4. `src/components/LanguageSelector.tsx` — approve as-is (no correction proposed)

Exact current user diff:

```diff
-import { SUPPORTED_LANGUAGES, isLanguageCode, type LanguageCode } from "../lib/language";
+import { SUPPORTED_LANGUAGES, isLanguageCode } from "../lib/language";
```

The edit removes only an unused type import. `npm run typecheck` (0 errors), `npm run lint` (0 errors, 11 pre-existing warnings) pass; the selector keeps its accessible label, keyboard behavior, mobile layout and all twelve language options (covered by existing tests and browser QA). No change is proposed; owner may commit the edit as-is or leave it uncommitted.
