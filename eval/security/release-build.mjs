// Check a freshly built, owner-approved synthetic distribution from repository root.
// This checks bytes and paths. It cannot confer rights or authorize publication.
import fs from "node:fs";
import { createHash } from "node:crypto";
import { basename, join } from "node:path";

const origin = new URL(process.argv[2] || "https://unconfirmed.invalid");
const read = (file) => fs.readFileSync(file);
const html = read("dist/index.html").toString();
let failed = false;
function check(condition, label) {
  if (!condition) {
    console.error("BLOCKED", label);
    failed = true;
  }
}
check(origin.protocol === "https:" && process.argv[2] === origin.origin && !origin.hostname.endsWith(".invalid"), "supply confirmed HTTPS origin without trailing slash");
const approved = {
  "sample-sales-data.csv": "sample-data/synthetic-sales-data.csv",
  "og-image.png": "docs/proposed-assets/og-image.png",
  "favicon.svg": "docs/proposed-assets/favicon-original.svg",
};
const files = fs.readdirSync("dist", { recursive: true }).filter(f => fs.statSync(join("dist", f)).isFile());
const chunks = files.filter(f => /^assets[\\/][\w-]+\.(js|css)$/.test(f));
check(files.length === chunks.length + 4 && files.every(f => chunks.includes(f) || Object.hasOwn(approved, f) || f === "index.html"), "unexpected public files (remove unused sprite, fixtures and legacy files)");
for (const [file, source] of Object.entries(approved)) {
  check(files.includes(file) && read("dist/" + file).equals(read(source)), file);
}
const samples = read("sample-data/README.md").toString();
for (const name of ["sales-data.csv", "malformed.csv", "clean.csv", "not-a-csv.txt"]) {
  const data = read("sample-data/synthetic-" + name);
  check(samples.includes(createHash("sha256").update(data.toString().replaceAll("\r\n", "\n")).digest("hex")), name);
  if (name !== "sales-data.csv") {
    check(data.equals(read("sample-data/" + (name.endsWith(".csv") ? "sample-" : "") + name)), "original fixture " + name);
  }
}
const png = read("dist/og-image.png");
check(png.readUInt32BE(16) === 1200 && png.readUInt32BE(20) === 630, "PNG dimensions");
const base = origin.origin + "/";
for (const [key, value] of Object.entries({
  canonical: base, icon: "/favicon.svg", "og:url": base, "og:image": base + "og-image.png",
  "twitter:image": base + "og-image.png", "twitter:card": "summary_large_image",
  "og:image:width": "1200", "og:image:height": "630", "og:image:alt": null, "twitter:image:alt": null,
})) {
  const tags = html.match(/<(?:meta|link)\b[^>]*>/gi).filter(tag => ["name", "property", "rel"].some(attr => tag.includes(attr + '="' + key + '"')));
  const actual = tags[0]?.match(/(?:content|href)="([^"]+)"/)?.[1];
  check(tags.length === 1 && actual?.trim() && (!value || value === actual), key);
}
const bundle = [html, ...chunks.map(f => read(join("dist", f)).toString())].join("\n");
for (const [, ref] of html.matchAll(/(?:href|src)="\/([^"]+)"/g)) check(files.some(f => f.replaceAll("\\", "/") === ref), "HTML asset");
for (const f of chunks) check(bundle.includes(basename(f)), "unreferenced chunk");
for (const part of ["DashboardPage", "geoWorld", "geoLand"]) {
  check(chunks.some(f => basename(f).startsWith(part + "-")) && !html.includes(part + "-"), part);
}
check(!/service_role|sb_secret_|gsk_[a-z0-9]{30}|AIza[\w-]{35}|-----BEGIN .*PRIVATE KEY|excel agent|agensi/i.test(bundle), "review secret patterns or external integrations");
if (failed) process.exitCode = 1;
else console.log("PASS distribution file checks. Confirm owner decisions and external evidence separately.");
