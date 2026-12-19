// Deterministic synthetic regression fixture. No real customer data.
// Reproduces: 1,977 rows, 9 columns, inconsistent city casing (7 cities x 3
// spellings + missing = 22 raw values), currency strings including the known
// malformed prefix "‚¹", missing values, invalid values and ambiguous grouping.
import fs from "node:fs";
import path from "node:path";

const cityVariants = {
  Delhi: ["Delhi", "delhi", "DELHI"],
  Mumbai: ["Mumbai", "mumbai", "MUMBAI"],
  Bangalore: ["Bangalore", "bangalore", "BANGALORE"],
  Chennai: ["Chennai", "chennai", "CHENNAI"],
  Kolkata: ["Kolkata", "kolkata", "KOLKATA"],
  Hyderabad: ["Hyderabad", "hyderabad", "HYDERABAD"],
  Pune: ["Pune", "pune", "PUNE"],
};
const cities = Object.keys(cityVariants);
const cityState = {
  Delhi: "Delhi",
  Mumbai: "Maharashtra",
  Bangalore: "Karnataka",
  Chennai: "Tamil Nadu",
  Kolkata: "West Bengal",
  Hyderabad: "Telangana",
  Pune: "Maharashtra",
};
const products = [
  ["Starter Kit", "Software"],
  ["Pro Plan", "Software"],
  ["Analytics Add-on", "Add-on"],
  ["Support Plan", "Services"],
  ["Team License", "Software"],
];
const productByVariant = [
  ["Starter Kit", "Software"],
  ["Pro Plan", "Software"],
  ["Enterprise License", "Software"],
  ["Analytics Add-on", "Add-on"],
  ["Support Plan", "Services"],
];

function lcg(seed) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function indianGroup(n) {
  const sign = n < 0 ? "-" : "";
  const [whole, frac] = Math.abs(round2(n)).toFixed(2).split(".");
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  return sign + (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," : "") + last3 + "." + frac;
}
function intlGroup(n) {
  return round2(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function formatRevenue(value, index, isMalformed) {
  const mode = index % 6;
  if (isMalformed) return "‚¹" + Math.round(value);
  if (mode === 0) return "₹" + intlGroup(value);
  if (mode === 1) return "₹" + indianGroup(value);
  if (mode === 2) return "Rs. " + intlGroup(value);
  if (mode === 3) return String(round2(value));
  if (mode === 4) return "$" + intlGroup(value);
  if (index % 41 === 0 && value > 0) return "(₹" + intlGroup(value) + ")";
  return "₹" + intlGroup(value);
}

const rand = lcg(20261218);
const rows = [];
const expectedRegionTotals = {};
const expectedStateTotals = {};
let expectedTotalRevenue = 0;
let expectedMissingRevenue = 0;
let expectedInvalidRevenue = 0;
let expectedAmbiguousRevenue = 0;

const TOTAL = 1977;
for (let i = 0; i < TOTAL; i++) {
  const city = cities[i % cities.length];
  const variant = cityVariants[city][Math.floor(i / cities.length) % 3];
  const region = i % 47 === 0 ? "" : variant;
  const [product, category] = productByVariant[Math.floor(rand() * productByVariant.length)];
  const productName = products.find((p) => p[0] === product)?.[0] ?? product;
  const quantity = 1 + Math.floor(rand() * 20);
  const unitPrice = 250 + Math.floor(rand() * 4000) / 2;
  let revenue = round2(quantity * unitPrice);
  if (i % 53 === 0) revenue = -round2(revenue * 0.1); // refund / accounting negative
  const profitPool = [0.08, 0.12, 0.18, 0.22, 0.3];
  const margin = profitPool[Math.floor(rand() * profitPool.length)];
  let profit = round2(revenue * margin);
  if (i % 89 === 0) profit = round2(-profit * 0.25);

  let revenueRaw;
  let revenueStatus = "valid";
  if (i < 40) {
    revenueRaw = "";
    revenueStatus = "missing";
    expectedMissingRevenue += 1;
  } else if (i < 47) {
    revenueRaw = "TBD";
    revenueStatus = "invalid";
    expectedInvalidRevenue += 1;
  } else if (i < 50) {
    revenueRaw = "1,23,45";
    revenueStatus = "ambiguous";
    expectedAmbiguousRevenue += 1;
  } else {
    revenueRaw = formatRevenue(revenue, i, i % 29 === 0);
  }
  const date = new Date(Date.UTC(2025, 0, 1 + (i % 365))).toISOString().slice(0, 10);
  rows.push({
    order_id: `ORD-${String(i + 1).padStart(6, "0")}`,
    order_date: date,
    customer_id: `CUST-${String(1000 + (i % 420)).padStart(4, "0")}`,
    product: productName,
    category,
    region,
    quantity: String(quantity),
    revenue: revenueRaw,
    profit: String(profit),
  });
  if (revenueStatus === "valid") {
    // Accounting parentheses represent a negative amount; malformed-prefix
    // rows use a rounded positive value without the parentheses wrapper.
    const effectiveRevenue = i % 6 === 5 && i % 41 === 0 && i % 29 !== 0 && revenue > 0 ? -revenue : revenue;
    const parsedRevenue = i % 29 === 0 ? Math.round(effectiveRevenue) : effectiveRevenue;
    expectedTotalRevenue = round2(expectedTotalRevenue + parsedRevenue);
    if (region) {
      const canonical = cities.find((c) => cityVariants[c].includes(region));
      expectedRegionTotals[canonical] = round2((expectedRegionTotals[canonical] ?? 0) + parsedRevenue);
      expectedStateTotals[cityState[canonical]] = round2(
        (expectedStateTotals[cityState[canonical]] ?? 0) + parsedRevenue
      );
    }
  }
}

const header = [
  "order_id",
  "order_date",
  "customer_id",
  "product",
  "category",
  "region",
  "quantity",
  "revenue",
  "profit",
];
const escapeCsv = (value) => (/[",\n]/.test(value) ? `"${String(value).replace(/"/g, '""')}"` : value);
const csv = [header.join(","), ...rows.map((r) => header.map((h) => escapeCsv(r[h])).join(","))].join("\n");
const root = process.cwd();
const outFiles = [
  path.join(root, "sample-data", "synthetic-real-world-sales.csv"),
  path.join(root, "tests", "fixtures", "real-world-sales.csv"),
];
for (const file of outFiles) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, csv);
}
const rawDistinct = new Set(rows.map((r) => (r.region === "" ? null : r.region)));
const expected = {
  fixture: "Deterministic synthetic data generated by eval/fixtures/generate-real-world-sales.mjs",
  totalRows: TOTAL,
  rawRegionDistinctCount: rawDistinct.size,
  rawRegionDistinct: [...rawDistinct].map((v) => (v === null ? null : v)),
  normalizedCities: cities.slice().sort(),
  normalizedCityCount: cities.length,
  regionTotals: Object.fromEntries(Object.entries(expectedRegionTotals).sort()),
  stateTotals: Object.fromEntries(Object.entries(expectedStateTotals).sort()),
  totalValidRevenue: expectedTotalRevenue,
  missingRevenueCount: expectedMissingRevenue,
  invalidRevenueCount: expectedInvalidRevenue,
  ambiguousRevenueCount: expectedAmbiguousRevenue,
};
fs.writeFileSync(
  path.join(root, "tests", "fixtures", "real-world-sales.expected.json"),
  JSON.stringify(expected, null, 2) + "\n"
);
console.log("wrote", outFiles.join(", "), "rows", rows.length, "expected revenue", expectedTotalRevenue);
