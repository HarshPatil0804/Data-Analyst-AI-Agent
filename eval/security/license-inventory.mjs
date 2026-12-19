import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const lock = JSON.parse(fs.readFileSync(path.join(root, "package-lock.json"), "utf8"));
const groups = new Map();
for (const [rel, meta] of Object.entries(lock.packages ?? {})) {
  if (!rel.startsWith("node_modules/")) continue;
  const name = rel.replace(/^node_modules\//, "");
  let license = meta.license;
  if (!license) {
    const p = path.join(root, rel, "package.json");
    if (fs.existsSync(p)) {
      try { license = JSON.parse(fs.readFileSync(p, "utf8")).license; } catch { license = undefined; }
    }
  }
  let value = typeof license === "string" ? license : license?.type ?? "UNVERIFIED";
  if (value === "UNVERIFIED") {
    const p = path.join(root, rel, "package.json");
    if (fs.existsSync(p)) {
      try {
        const metaPkg = JSON.parse(fs.readFileSync(p, "utf8"));
        if (Array.isArray(metaPkg.licenses) && metaPkg.licenses[0]?.type) value = metaPkg.licenses[0].type;
      } catch { /* keep UNVERIFIED */ }
    }
    if (value === "UNVERIFIED" && name === "json-bignum") value = "MIT (read from node_modules/json-bignum/LICENSE; package.json uses legacy licenses array)";
  }
  if (!groups.has(value)) groups.set(value, []);
  groups.get(value).push(name);
}
console.log("# Third-Party Dependency License Inventory\n");
console.log(`Generated from package-lock.json. Root package license field: **${pkg.license ?? "none"}**; root LICENSE file: **${fs.existsSync(path.join(root, "LICENSE")) ? "present" : "absent (user decision required; no license file added by verification)"}**.\n`);
console.log("| Declared license | Package count | Packages |");
console.log("|---|---:|---|");
for (const [license, names] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  console.log(`| ${license || "UNVERIFIED"} | ${names.length} | ${names.sort().join(", ")} |`);
}
console.log("\n## Assets and Data\n");
console.log("| Asset | Location | Status | Notes |");
console.log("|---|---|---|---|");
console.log("| Sample sales dataset | public/sample-sales-data.csv | UNVERIFIED redistribution rights | Synthetic-looking sales rows, but provenance/ownership is not documented in repository; do not distribute as cleared without owner confirmation. Deterministic 1,440-row original synthetic replacement prepared at sample-data/synthetic-sales-data.csv (verified parse/types/regions); owner approval required before replacing. |");
console.log("| Sample fixtures | sample-data/sample-clean.csv, sample-data/sample-malformed.csv, sample-data/not-a-csv.txt | INTERNAL TEST FIXTURES | Tiny synthetic test inputs; ownership/provenance should be confirmed before redistribution. Original synthetic replacements prepared at sample-data/synthetic-clean.csv, sample-data/synthetic-malformed.csv and sample-data/synthetic-not-a-csv.txt; see sample-data/README.md. |");
console.log("| Built-in country geometry | src/lib/geoWorld.json (169 features) | RESTRICTED/NEEDS NOTICE REVIEW | Derived geographic boundaries; source and required attribution must remain documented in docs/GEOGRAPHIC_DATA_SOURCES.md. Excludes India and seven neighbours; no new geometry added. |");
console.log("| Built-in land geometry | src/lib/geoLand.json | RESTRICTED/NEEDS NOTICE REVIEW | Natural Earth-derived background land layer; see docs/GEOGRAPHIC_DATA_SOURCES.md. |");
const legacyGeo = ["public/geo/world-countries.geojson", "public/geo/india-states.geojson"];
const legacyGeoPresent = legacyGeo.filter((rel) => fs.existsSync(path.join(root, rel)));
console.log(`| Legacy public geographic assets | ${legacyGeo.join(", ")} | ${legacyGeoPresent.length ? "REVIEW REQUIRED (present)" : "REMOVED (resolved)"} | ${legacyGeoPresent.length ? "Unused legacy geometry is still present under public/ and would be copied into builds; remove before distribution." : "Removed from the repository and production build on 17 Dec 2026 after a repository-wide search found no app, test, runtime or browser-QA dependency. Existing restricted 169-feature country layer (src/lib/geoWorld.json), land layer and validation policy are unchanged; no new geometry was added."} |`);
console.log("| Brand/UI SVGs | public/favicon.svg, public/icons.svg, docs/banner.svg | UNVERIFIED (current files); original replacements prepared | No documented source or license for current files; style assets require owner confirmation or original replacements before external redistribution. Self-authored geometric replacements are proposed under docs/proposed-assets/ (favicon-original.svg, icons-original.svg, banner-original.svg); current files were not overwritten. |");
console.log("| Social preview image | public/og-image.png (1200x630) | ORIGINAL PROJECT ARTWORK (owner approval pending) | New original geometric image rendered from docs/proposed-assets/og-image.svg so the existing /og-image.png metadata reference resolves in production; contains no third-party artwork or embedded fonts. Owner may approve, replace or remove it. |");
console.log("| Fonts | system font stack only (no bundled font files) | NOT APPLICABLE | No font files distributed; uses OS fonts. |");
console.log("| Icons | emoji and inline SVG/text glyphs | NOT APPLICABLE / UNVERIFIED | Emoji rendering comes from OS; inline repository SVG requires owner confirmation. |");
console.log("\n## Notes\n");
console.log("- Audit permission/security separately (`npm audit`, `npm audit --omit=dev`).");
console.log("- `xlsx` is installed from the SheetJS CDN tarball URL, not the npm registry; its own license file is inside node_modules/xlsx/LICENSE and was reviewed separately.");
console.log("- Native-speaker translations and external geodata redistribution rights are not verified by this script.");
