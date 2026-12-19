import { coordinate, regionLevel, type GeoFields, type GeoType } from "./geoFields";
import { normalizeLocation } from "./geoData";
import { resolveCityName, type CityIndex, type GeoContext } from "./geoCityLookup";
import { numberOf } from "./chartStats";
import type { QueryResult } from "./duckdb";

export interface GeoConfig {
  type: GeoType;
  fields: GeoFields;
  aggregation: "unique" | "sum" | "mean";
  palette: "auto" | "blue" | "diverging";
  intensity: number;
}
export type GeoSelection = { type: GeoType; name: string; rowIndices: number[] };
export type Mark = {
  name: string;
  rows: number[];
  value: number;
  point?: number[];
  target?: number[];
  color?: string;
};
export function analyzeGeo(
  { rows }: QueryResult,
  { type, fields: f, aggregation }: GeoConfig,
  index: Map<string, Set<string>>,
  manual: Map<string, string>,
  world: boolean,
  city?: { index: CityIndex; context?: GeoContext }
) {
  const marks: Mark[] = [],
    groups = new Map<string, Mark>();
  const issues = new Map<string, string[]>(),
    countries = new Set([...index.values()].flatMap((v) => [...v]));
  let unmatched = 0,
    ambiguous = 0,
    invalid = 0,
    badValue = 0,
    matched = 0,
    duplicate = false;
  const flow = type === "geoFlow",
    regions = type === "choropleth";
  const nameBasedPoints = !regions && !flow && !(f.lon && f.lat) && Boolean(f.region && city);
  const required = regions
    ? [f.region, f.measure]
    : flow
      ? [f.fromLon, f.fromLat, f.toLon, f.toLat]
      : [f.lon, f.lat];
  const missing = nameBasedPoints
    ? false
    : required.some((k) => !k) || new Set(required).size !== required.length;
  const excessive = rows.length > (flow ? 2000 : 10000);
  if (!missing && !excessive)
    rows.forEach((r, i) => {
      const raw = f.region ? String(r[f.region] ?? "") : "";
      const value = f.measure ? numberOf(r[f.measure]) : 1;
      const good = Number.isFinite(value) && (regions || value >= 0);
      if (regions) {
        const candidates = [...(index.get(normalizeLocation(raw)) ?? [])];
        const forced = manual.get(raw);
        const allowed = !world || regionLevel(f.region!) === "country";
        const name =
          forced && countries.has(forced)
            ? forced
            : allowed && candidates.length === 1
              ? candidates[0]
              : undefined;
        if (!name) {
          issues.set(raw, candidates);
          if (candidates.length > 0) ambiguous++;
          else unmatched++;
          return;
        }
        matched++;
        if (!good) {
          badValue++;
          return;
        }
        const prior = groups.get(name);
        if (prior) {
          if (aggregation === "unique") duplicate = true;
          prior.value += value;
          prior.rows.push(i);
        } else groups.set(name, { name, value, rows: [i] });
        return;
      }
      let point = flow ? coordinate(r[f.fromLon!], r[f.fromLat!]) : coordinate(r[f.lon!], r[f.lat!]);
      const target = flow ? coordinate(r[f.toLon!], r[f.toLat!]) : undefined;
      let name = raw;
      if (nameBasedPoints && city) {
        const resolved = resolveCityName(city.index, raw, city.context);
        if (resolved.status === "matched" && resolved.match) {
          point = coordinate(resolved.match.lon, resolved.match.lat);
          name = resolved.match.n;
        } else if (resolved.status === "ambiguous") {
          ambiguous++;
          issues.set(raw, resolved.candidates.map((c) => `${c.n}, ${c.s}, ${c.c}`));
          return;
        } else if (resolved.status === "missing") {
          invalid++;
          return;
        } else {
          unmatched++;
          issues.set(raw, []);
          return;
        }
      }
      if (!point || (flow && (!target || String(point) === String(target)))) {
        invalid++;
        return;
      }
      if (!good || (flow && value === 0)) {
        badValue++;
        return;
      }
      matched++;
      if (!name) name = point.join(", ") + (target ? " → " + target.join(", ") : "");
      marks.push({
        name,
        point,
        target: target ?? undefined,
        rows: [i],
        value,
        color: f.color && r[f.color] != null ? String(r[f.color]) : undefined,
      });
    });
  if (!duplicate)
    for (const mark of groups.values()) {
      if (aggregation === "mean") mark.value /= mark.rows.length;
      if (Number.isFinite(mark.value)) marks.push(mark);
      else badValue += mark.rows.length;
    }
  return { marks, issues, matched, unmatched, ambiguous, invalid, badValue, missing, duplicate, excessive };
}
