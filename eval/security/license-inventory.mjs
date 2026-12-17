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
console.log("| Sample sales dataset | public/sample-sales-data.csv | UNVERIFIED redistribution rights | Synthetic-looking sales rows, but provenance/ownership is not documented in repository; do not distribute as cleared without owner confirmation. Synthetic replacement prepared at sample-data/synthetic-sales-data.csv. |");
console.log("| Sample fixtures | sample-data/sample-clean.csv, sample-data/sample-malformed.csv | INTERNAL TEST FIXTURES | Tiny synthetic test inputs; ownership/provenance should be confirmed before redistribution. Synthetic replacements prepared at sample-data/synthetic-clean.csv and sample-data/synthetic-malformed.csv. |");
console.log("| Built-in country geometry | src/lib/geoWorld.json (169 features) | RESTRICTED/NEEDS NOTICE REVIEW | Derived geographic boundaries; source and required attribution must remain documented in docs/GEOGRAPHIC_DATA_SOURCES.md. Excludes India and seven neighbours; no new geometry added. |");
console.log("| Built-in land geometry | src/lib/geoLand.json | RESTRICTED/NEEDS NOTICE REVIEW | Natural Earth-derived background land layer; see docs/GEOGRAPHIC_DATA_SOURCES.md. |");
console.log("| Legacy public country geometry | public/geo/world-countries.geojson | REVIEW REQUIRED (unused; full upstream layer) | 838,726 bytes matches upstream Natural Earth ne_110m_admin_0_countries.geojson; likely includes the eight excluded countries. Not referenced by app code but copied from public/. Remove before distribution or replace with an approved filtered layer; do not import. |");
console.log("| Legacy public India state geometry | public/geo/india-states.geojson | REVIEW REQUIRED (unused) | Natural Earth-style Admin-1 features for India; no app reference but copied from public/. India political boundary compliance is unverified. Remove before distribution or replace with an authorized layer; do not import. |");
console.log("| Brand/UI SVGs | public/favicon.svg, public/icons.svg, docs/banner.svg | UNVERIFIED | No documented source or license; style assets require owner confirmation or original replacements before external redistribution. |");
console.log("| Fonts | system font stack only (no bundled font files) | NOT APPLICABLE | No font files distributed; uses OS fonts. |");
console.log("| Icons | emoji and inline SVG/text glyphs | NOT APPLICABLE / UNVERIFIED | Emoji rendering comes from OS; inline repository SVG requires owner confirmation. |");
console.log("\n## Notes\n");
console.log("- Audit permission/security separately (`npm audit`, `npm audit --omit=dev`).");
console.log("- `xlsx` is installed from the SheetJS CDN tarball URL, not the npm registry; its own license file is inside node_modules/xlsx/LICENSE and was reviewed separately.");
console.log("- Native-speaker translations and external geodata redistribution rights are not verified by this script.");
