import { numberOf } from "./chartStats.js";
import type { QueryResult } from "./duckdb.js";

export const geoTypes = ["choropleth", "geoBubble", "geoHeatmap", "geoFlow"] as const;
export type GeoType = (typeof geoTypes)[number];
export function isGeo(id: string): id is GeoType {
  return geoTypes.some((k) => k === id);
}
export type GeoRole =
  "region" | "lat" | "lon" | "fromLat" | "fromLon" | "toLat" | "toLon" | "measure" | "color";
export type GeoFields = Partial<Record<GeoRole, string>>;

const key = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_.-]/gu, "");
export function regionLevel(s: string) {
  const k = key(s);
  if (/^(country(name|code|iso[23]?)?|iso(alpha)?[23]?|iso31661(alpha)?[23]?|nation|देश|pays|país)$/.test(k))
    return "country";
  if (/^(state|province|subdivision|statecode|subdivisioncode|iso31662|राज्य|estado|état)$/.test(k))
    return "state";
  if (/^(region|city|town|place|district|location|county|origin|destination|origin_city|destination_city|source_city|dest_city|from_city|to_city|शहर|जिला|जिल्हा|ciudad|ville)$/.test(k)) return "local";
  return undefined;
}
export function coordinate(lon: unknown, lat: unknown): [number, number] | null {
  const x = numberOf(lon),
    y = numberOf(lat);
  return Math.abs(x) <= 180 && Math.abs(y) <= 90 ? [x, y] : null;
}
export function detectGeo({ columns, rows }: QueryResult): GeoFields {
  const candidates = new Map<GeoRole, string[]>();
  for (const c of columns) {
    const m = key(c)
      .replace(/^(lat|lon|longitude|latitude|lng)(source|destination|from|to)$/, "$2$1")
      .match(
        /^(source|origin|from|src|destination|dest|target|to|end)?(lat|latitude|lon|lng|long|longitude)$/
      );
    let role: GeoRole | undefined;
    if (m) {
      const axis = m[2].startsWith("lat") ? "Lat" : "Lon";
      const direction = !m[1] ? "" : /^(source|origin|from|src)$/.test(m[1]) ? "from" : "to";
      role = (direction ? direction + axis : axis.toLowerCase()) as GeoRole;
    } else if (regionLevel(c)) role = "region";
    if (role) candidates.set(role, [...(candidates.get(role) ?? []), c]);
  }
  const fields: GeoFields = {};
  for (const [role, keys] of candidates) if (keys.length === 1) fields[role] = keys[0];
  const used = new Set([...candidates.values()].flat());
  const measures = columns.filter((c) => !used.has(c) && rows.some((r) => Number.isFinite(numberOf(r[c]))));
  if (measures.length === 1) fields.measure = measures[0];
  return fields;
}
export function recommendGeo(result: QueryResult): GeoType | undefined {
  const f = detectGeo(result);
  if (
    f.fromLon &&
    f.fromLat &&
    f.toLon &&
    f.toLat &&
    result.rows.some((r) => {
      const a = coordinate(r[f.fromLon!], r[f.fromLat!]),
        b = coordinate(r[f.toLon!], r[f.toLat!]);
      return a && b && String(a) !== String(b);
    })
  )
    return "geoFlow";
  if (f.lon && f.lat && result.rows.some((r) => coordinate(r[f.lon!], r[f.lat!]))) return "geoBubble";
  if (
    f.region &&
    regionLevel(f.region) === "country" &&
    f.measure &&
    result.rows.some(
      (r) =>
        typeof r[f.region!] === "string" &&
        String(r[f.region!]).trim() &&
        Number.isFinite(numberOf(r[f.measure!]))
    )
  )
    return "choropleth";
}
