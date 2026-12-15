import { coordinate } from "./geoFields";

export type Geometry =
  { type: "Polygon"; coordinates: number[][][] } | { type: "MultiPolygon"; coordinates: number[][][][] };
export type Region = { name: string; iso2?: string; iso3?: string; aliases?: string[] };
export type Boundaries = {
  type: "FeatureCollection";
  features: { type: "Feature"; properties: Region; geometry: Geometry }[];
};
export const maxBytes = 4 * 1024 * 1024;
export function normalizeLocation(s: string) {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[.'’]/gu, "")
    .replace(/[\s,_‐‑–-]+/gu, " ")
    .trim();
}
function check(v: unknown): asserts v {
  if (!v) throw Error("GeoJSON");
}
function object(v: unknown): asserts v is Record<string, unknown> {
  check(v && typeof v === "object" && !Array.isArray(v));
}
function safe(s: string) {
  return (
    s.length <= 160 && normalizeLocation(s) && !Object.hasOwn(Object.prototype, s) && !/[{}\p{Cc}]/u.test(s)
  );
}
export function parseBoundaries(raw: string) {
  check(new TextEncoder().encode(raw).length <= maxBytes);
  // Bound nesting even in unused metadata before JSON.parse allocates the tree.
  let depth = 0,
    quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (quoted && c === "\\") {
      i++;
      continue;
    }
    if (c === '"') {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (c === "[" || c === "{") check(++depth <= 12);
    else if (c === "]" || c === "}") depth--;
  }
  const root: unknown = JSON.parse(raw);
  object(root);
  const input =
    root.type === "FeatureCollection"
      ? root.features
      : root.type === "Feature"
        ? [root]
        : [{ type: "Feature", geometry: root, properties: root.properties ?? { id: root.id } }];
  check(Array.isArray(input) && input.length > 0 && input.length <= 1000);
  let points = 0;
  function polygon(p: unknown): number[][][] {
    check(Array.isArray(p) && p.length && p.length <= 250);
    return p.map((r) => {
      check(Array.isArray(r) && r.length >= 4 && (points += r.length) <= 100000);
      const ring = r.map((v) => {
        check(
          Array.isArray(v) &&
            v.length === 2 &&
            v.every((x) => typeof x === "number") &&
            coordinate(v[0], v[1])
        );
        return [v[0], v[1]];
      });
      check(ring[0][0] === ring.at(-1)![0] && ring[0][1] === ring.at(-1)![1]);
      let area = 0;
      for (let i = 1; i < ring.length; i++) area += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
      check(area !== 0);
      return ring;
    });
  }
  const data = input.map((item: unknown) => {
    object(item);
    check(item.type === "Feature" && !Object.hasOwn(item, "crs"));
    const g = item.geometry;
    object(g);
    check(!Object.hasOwn(g, "crs") && !Object.hasOwn(root, "crs"));
    let geometry: Geometry;
    if (g.type === "Polygon") geometry = { type: g.type, coordinates: polygon(g.coordinates) };
    else {
      check(
        g.type === "MultiPolygon" &&
          Array.isArray(g.coordinates) &&
          g.coordinates.length &&
          g.coordinates.length <= 500
      );
      geometry = { type: g.type, coordinates: g.coordinates.map(polygon) };
    }
    const props = item.properties;
    object(props);
    const labels = new Map<string, string>();
    check(Object.keys(props).length <= 100);
    for (const [k, v] of Object.entries(props)) {
      if (
        safe(k) &&
        (typeof v === "string" || (typeof v === "number" && Number.isFinite(v))) &&
        safe(String(v))
      )
        labels.set(k, String(v));
    }
    return { labels, geometry };
  });
  const keys = [...data[0].labels.keys()].filter((k) => data.every((d) => d.labels.has(k)));
  check(keys.length);
  function select(property: string): Boundaries {
    check(keys.includes(property));
    const seen = new Set<string>();
    return {
      type: "FeatureCollection",
      features: data.map(({ geometry, labels }) => {
        const name = labels.get(property)!,
          key = normalizeLocation(name);
        check(!seen.has(key));
        seen.add(key);
        return { type: "Feature", properties: { name }, geometry };
      }),
    };
  }
  return { keys, select };
}

const aliases: Record<string, string[]> = {
  US: ["USA", "U.S.", "United States"],
  GB: ["UK", "Britain", "Great Britain"],
  CD: ["Congo", "DR Congo", "DRC"],
  CG: ["Congo"],
  KP: ["Korea"],
  KR: ["Korea"],
  CI: ["Cote d'Ivoire"],
  CZ: ["Czechia"],
  TR: ["Türkiye"],
  AE: ["UAE"],
  RU: ["Russia"],
};
// Lookup aliases only. No boundary data is inferred.
const stateAliases = [
  ["IN-AN", "Andaman and Nicobar Islands", "Andaman & Nicobar Islands"],
  ["IN-AP", "Andhra Pradesh", "आंध्र प्रदेश"],
  ["IN-AR", "Arunachal Pradesh", "अरुणाचल प्रदेश"],
  ["IN-AS", "Assam", "असम", "आसाम"],
  ["IN-BR", "Bihar", "बिहार"],
  ["IN-CH", "Chandigarh", "चंडीगढ़", "चंदीगड"],
  ["IN-CG", "Chhattisgarh", "IN-CT", "छत्तीसगढ़", "छत्तीसगड"],
  ["IN-DH", "Dadra and Nagar Haveli and Daman and Diu", "Dadra & Nagar Haveli and Daman & Diu"],
  ["IN-GA", "Goa", "गोवा"],
  ["IN-HR", "Haryana", "हरियाणा"],
  ["IN-HP", "Himachal Pradesh", "हिमाचल प्रदेश"],
  ["IN-JK", "Jammu and Kashmir", "Jammu & Kashmir", "जम्मू और कश्मीर", "जम्मू आणि काश्मीर"],
  ["IN-JH", "Jharkhand", "झारखंड"],
  ["IN-KL", "Kerala", "केरल", "केरळ"],
  ["IN-LA", "Ladakh", "लद्दाख", "लडाख"],
  ["IN-LD", "Lakshadweep", "लक्षद्वीप"],
  ["IN-MP", "Madhya Pradesh", "मध्य प्रदेश"],
  ["IN-MN", "Manipur", "मणिपुर", "मणिपूर"],
  ["IN-ML", "Meghalaya", "मेघालय"],
  ["IN-MZ", "Mizoram", "मिजोरम", "मिझोराम"],
  ["IN-NL", "Nagaland", "नागालैंड", "नागालँड"],
  ["IN-PY", "Puducherry", "Pondicherry", "पुदुच्चेरी"],
  ["IN-PB", "Punjab", "पंजाब"],
  ["IN-RJ", "Rajasthan", "राजस्थान"],
  ["IN-SK", "Sikkim", "सिक्किम"],
  ["IN-TS", "Telangana", "IN-TG", "तेलंगाना", "तेलंगणा"],
  ["IN-TR", "Tripura", "त्रिपुरा"],
  ["IN-UP", "Uttar Pradesh", "उत्तर प्रदेश"],
  ["IN-UK", "Uttarakhand", "IN-UT", "Uttaranchal", "उत्तराखंड"],
  ["IN-MH", "Maharashtra", "महाराष्ट्र"],
  ["IN-KA", "Karnataka", "कर्नाटक"],
  ["IN-GJ", "Gujarat", "गुजरात"],
  ["IN-TN", "Tamil Nadu", "तमिलनाडु", "तामिळनाडू"],
  ["IN-DL", "Delhi", "दिल्ली"],
  ["IN-OD", "IN-OR", "Odisha", "Orissa", "ओडिशा"],
  ["IN-WB", "West Bengal", "पश्चिम बंगाल"],
];
export function locationIndex(map: Boundaries, mode: "world" | "custom" | "india") {
  const index = new Map<string, Set<string>>();
  for (const {
    properties: { name, iso2, iso3, aliases: names = [] },
  } of map.features) {
    const keys = [name];
    if (mode === "world") {
      if (iso2 && /^[A-Z]{2}$/.test(iso2) && iso2 !== "XK") keys.push(iso2, ...(aliases[iso2] ?? []));
      if (iso3 && /^[A-Z]{3}$/.test(iso3)) keys.push(iso3);
      keys.push(...names.filter((s) => normalizeLocation(s).length > 2));
    }
    if (mode === "india")
      keys.push(
        ...(stateAliases.find((group) =>
          group.some((s) => normalizeLocation(s) === normalizeLocation(name))
        ) ?? [])
      );
    for (const s of keys) {
      const k = normalizeLocation(s);
      if (!index.has(k)) index.set(k, new Set());
      index.get(k)!.add(name);
    }
  }
  return index;
}
