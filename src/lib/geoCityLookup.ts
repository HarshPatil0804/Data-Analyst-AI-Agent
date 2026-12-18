import type { ParsedCsv } from "./csv";
import { normalizeLocation } from "./geoData";

export interface CityRecord {
  n: string;
  a: string[];
  s: string;
  c: string;
  cc: string;
  lat: number;
  lon: number;
}

export interface CityReference {
  source: string;
  version: string;
  license: string;
  url: string;
  sha256: string;
  cities: CityRecord[];
}

export interface CityIndex {
  reference: CityReference;
  byAlias: Map<string, CityRecord[]>;
}

export interface CityResolution {
  status: "matched" | "ambiguous" | "unmatched" | "missing";
  raw: string;
  match?: CityRecord;
  candidates: CityRecord[];
  normalized: string;
  confidence: number;
}

export interface GeoContext {
  country?: string;
  state?: string;
}

const COUNTRY_ALIASES: Record<string, string> = {
  in: "india",
  ind: "india",
  india: "india",
  bharat: "india",
  us: "united states of america",
  usa: "united states of america",
  "united states": "united states of america",
  uk: "united kingdom",
  gb: "united kingdom",
  gbr: "united kingdom",
  "great britain": "united kingdom",
  uae: "united arab emirates",
};

function asciiFold(value: string): string {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/gu, "");
}

function cityKey(value: string): string {
  return normalizeLocation(asciiFold(value));
}

export function buildCityIndex(reference: CityReference): CityIndex {
  const byAlias = new Map<string, CityRecord[]>();
  const add = (alias: string, record: CityRecord) => {
    const key = cityKey(alias);
    if (!key) return;
    const list = byAlias.get(key) ?? [];
    // Keep distinct cities only (same name/state/country).
    if (!list.some((r) => r.n === record.n && r.s === record.s && r.c === record.c)) {
      list.push(record);
      byAlias.set(key, list);
    }
  };
  for (const city of reference.cities) {
    const aliases = new Set([city.n, ...city.a]);
    if (city.s) aliases.add(`${city.n}, ${city.s}`);
    if (city.c) aliases.add(`${city.n}, ${city.c}`);
    if (city.s && city.c) aliases.add(`${city.n}, ${city.s}, ${city.c}`);
    for (const alias of aliases) add(alias, city);
  }
  return { reference, byAlias };
}

let cachedIndex: Promise<CityIndex> | null = null;

/** Lazily loads the compact Natural Earth city reference chunk. */
export function loadCityIndex(): Promise<CityIndex> {
  if (!cachedIndex) {
    cachedIndex = import("./geoCityData.json")
      .then((mod) => buildCityIndex((mod.default ?? mod) as unknown as CityReference))
      .catch((err) => {
        cachedIndex = null;
        throw err;
      });
  }
  return cachedIndex;
}

function foldedCountry(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const key = normalizeLocation(asciiFold(value));
  return COUNTRY_ALIASES[key] ?? key;
}

function filterByContext(candidates: CityRecord[], context?: GeoContext): CityRecord[] {
  if (!context) return candidates;
  let filtered = candidates;
  const country = foldedCountry(context.country);
  if (country) {
    const byCountry = filtered.filter((c) => {
      const name = normalizeLocation(asciiFold(c.c));
      const cc = c.cc.toLowerCase();
      return name === country || cc === country;
    });
    if (byCountry.length > 0) filtered = byCountry;
    else if (filtered.length > 0) return [];
  }
  const state = context.state ? normalizeLocation(asciiFold(context.state)) : undefined;
  if (state) {
    const byState = filtered.filter((c) => normalizeLocation(asciiFold(c.s)) === state);
    if (byState.length > 0) filtered = byState;
    else if (filtered.length > 0) return [];
  }
  return filtered;
}

export function resolveCityName(
  index: CityIndex,
  rawInput: unknown,
  context?: GeoContext
): CityResolution {
  const raw = rawInput === null || rawInput === undefined ? "" : String(rawInput).trim();
  if (!raw) {
    return { status: "missing", raw, candidates: [], normalized: "", confidence: 0 };
  }
  const key = cityKey(raw);
  const all = index.byAlias.get(key) ?? [];
  if (all.length === 0) {
    return { status: "unmatched", raw, candidates: [], normalized: key, confidence: 0 };
  }
  const contextual = filterByContext(all, context);
  if (contextual.length === 0) {
    return { status: "unmatched", raw, candidates: all, normalized: key, confidence: 0 };
  }
  if (contextual.length === 1) {
    const usedContext = Boolean(context?.country || context?.state) && contextual.length < all.length;
    return {
      status: "matched",
      raw,
      match: contextual[0],
      candidates: contextual,
      normalized: key,
      confidence: usedContext || all.length === 1 ? (all.length === 1 ? 0.95 : 0.9) : 0.85,
    };
  }
  return {
    status: "ambiguous",
    raw,
    candidates: contextual,
    normalized: key,
    confidence: 0,
  };
}

/**
 * Infers a dataset-level country hint only when multiple unambiguous city
 * names agree on one country and no other country has meaningful support.
 * Ambiguous names alone never establish a country.
 */
export function inferCountryContext(index: CityIndex, rawValues: unknown[]): string | undefined {
  const counts = new Map<string, number>();
  const seen = new Set<string>();
  for (const raw of rawValues) {
    const resolution = resolveCityName(index, raw);
    if (resolution.status !== "matched" || !resolution.match) continue;
    const key = resolution.normalized;
    if (seen.has(key)) continue;
    seen.add(key);
    counts.set(resolution.match.c, (counts.get(resolution.match.c) ?? 0) + 1);
  }
  if (counts.size === 0) return undefined;
  const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (sorted.length === 1 || sorted[0][1] >= sorted[1][1] * 2) {
    if (sorted[0][1] >= 2) return sorted[0][0];
  }
  return undefined;
}

export interface ResolvedLocationSummary {
  matched: CityRecord[];
  unmatched: string[];
  ambiguous: { value: string; candidates: CityRecord[] }[];
  missingCount: number;
  /** Number of input rows that resolved to a verified location. */
  matchedCount: number;
  countryContext?: string;
  reference: { source: string; version: string; license: string; sha256: string };
}

export function resolveLocationValues(
  index: CityIndex,
  values: unknown[],
  options: { country?: string; state?: string; inferCountry?: boolean } = {}
): ResolvedLocationSummary {
  const country =
    options.country ??
    (options.inferCountry === false ? undefined : inferCountryContext(index, values));
  const context: GeoContext = { country, state: options.state };
  const matched = new Map<string, CityRecord>();
  const unmatched = new Set<string>();
  const ambiguous = new Map<string, { value: string; candidates: CityRecord[] }>();
  let missingCount = 0;
  let matchedCount = 0;
  for (const value of values) {
    const res = resolveCityName(index, value, context);
    if (res.status === "missing") missingCount += 1;
    else if (res.status === "matched" && res.match) {
      matchedCount += 1;
      matched.set(`${res.match.n}|${res.match.s}|${res.match.c}`, res.match);
    } else if (res.status === "ambiguous") {
      const raw = res.raw.toLowerCase();
      if (!ambiguous.has(raw)) ambiguous.set(raw, { value: res.raw, candidates: res.candidates });
    } else unmatched.add(res.raw);
  }
  return {
    matched: [...matched.values()],
    unmatched: [...unmatched].sort(),
    ambiguous: [...ambiguous.values()],
    missingCount,
    matchedCount,
    countryContext: country,
    reference: {
      source: index.reference.source,
      version: index.reference.version,
      license: index.reference.license,
      sha256: index.reference.sha256,
    },
  };
}

export interface GeographyColumnAssessment {
  name: string;
  role: "city" | "state" | "country" | "latitude" | "longitude" | "origin" | "destination" | "region";
  /** Distinct raw non-empty strings before normalization. */
  distinctValues: number;
  missing: number;
  /** Distinct normalized locations with a verified match. */
  matchedLocations: number;
  /** Rows whose value resolved to a verified location. */
  matchedRows: number;
  /** Share of all dataset rows with a verified location match (0-1). */
  coverage: number;
  unmatchedValues: string[];
  ambiguousValues: { value: string; candidates: { name: string; state: string; country: string }[] }[];
  confidence: number;
}

export interface GeographyAssessment {
  hasLatitude: boolean;
  hasLongitude: boolean;
  latitudeColumn?: string;
  longitudeColumn?: string;
  hasOriginDestination: boolean;
  cityColumns: GeographyColumnAssessment[];
  stateColumns: GeographyColumnAssessment[];
  countryColumns: GeographyColumnAssessment[];
  countryContext?: string;
  summary: string;
  supportedMaps: {
    geoBubble: { supported: boolean; reason: string };
    geoHeatmap: { supported: boolean; reason: string };
    choropleth: { supported: boolean; reason: string };
    geoFlow: { supported: boolean; reason: string };
  };
  reference: { source: string; version: string; license: string; sha256: string };
}

function parseCoordinateNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function nameKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s.-]+/g, "_");
}

function isLatName(key: string): boolean {
  return /^(lat|latitude|source_lat|source_latitude|destination_lat|destination_latitude|from_lat|to_lat|origin_lat|dest_lat)$/.test(key);
}
function isLonName(key: string): boolean {
  return /^(lon|lng|long|longitude|source_lon|source_lng|source_longitude|destination_lon|destination_lng|destination_longitude|from_lon|to_lon|origin_lon|dest_lon)$/.test(key);
}
function isCityName(key: string): boolean {
  return /^(city|town|location|place|region|district)$/.test(key);
}
function isStateName(key: string): boolean {
  return /^(state|province|subdivision|state_code|subdivision_code)$/.test(key);
}
function isCountryName(key: string): boolean {
  return /^(country|country_name|country_code|nation|iso_country)$/.test(key);
}
function isOriginName(key: string): boolean {
  return /^(origin|source|from|source_city|origin_city|from_city)$/.test(key);
}
function isDestinationName(key: string): boolean {
  return /^(destination|dest|target|to|destination_city|dest_city|to_city)$/.test(key);
}

export async function assessGeography(csv: ParsedCsv): Promise<GeographyAssessment> {
  const index = await loadCityIndex();
  const columns = csv.columns.filter((c) => c.type !== "empty");
  const cityColumns: GeographyColumnAssessment[] = [];
  const stateColumns: GeographyColumnAssessment[] = [];
  const countryColumns: GeographyColumnAssessment[] = [];
  let latitudeColumn: string | undefined;
  let longitudeColumn: string | undefined;
  let hasOrigin = false;
  let hasDestination = false;
  let countryContext: string | undefined;

  for (const col of columns) {
    const key = nameKey(col.name);
    const values = csv.rows.map((r) => r[col.name]);
    const nonEmpty = values.filter((v) => v !== undefined && v !== null && String(v).trim() !== "");
    if (isLatName(key) && !latitudeColumn) {
      const valid = nonEmpty.filter((v) => {
        const p = parseCoordinateNumber(v);
        return p !== null && p >= -90 && p <= 90;
      }).length;
      if (nonEmpty.length > 0 && valid / nonEmpty.length >= 0.9) latitudeColumn = col.name;
    }
    if (isLonName(key) && !longitudeColumn) {
      const valid = nonEmpty.filter((v) => {
        const p = parseCoordinateNumber(v);
        return p !== null && p >= -180 && p <= 180;
      }).length;
      if (nonEmpty.length > 0 && valid / nonEmpty.length >= 0.9) longitudeColumn = col.name;
    }
    if (isOriginName(key)) hasOrigin = true;
    if (isDestinationName(key)) hasDestination = true;

    const distinct = new Set(nonEmpty.map((v) => String(v).trim())).size;
    const missing = values.length - nonEmpty.length;
    const res = resolveLocationValues(index, values, { inferCountry: true });
    if (res.countryContext && res.matched.length >= 2) {
      if (!countryContext) countryContext = res.countryContext;
    }
    const matchedLocations = res.matched.length;
    const looksGeographicName = isCityName(key) || isStateName(key) || isCountryName(key);
    if (!looksGeographicName && matchedLocations < 2) continue;

    const ambiguousValues = res.ambiguous.map((a) => ({
      value: a.value,
      candidates: a.candidates.map((c) => ({ name: c.n, state: c.s, country: c.c })),
    }));
    const assessment: GeographyColumnAssessment = {
      name: col.name,
      role: isStateName(key) ? "state" : isCountryName(key) ? "country" : isOriginName(key) ? "origin" : isDestinationName(key) ? "destination" : isCityName(key) ? "city" : "region",
      distinctValues: distinct,
      missing,
      matchedLocations,
      matchedRows: res.matchedCount,
      coverage: csv.totalRows > 0 ? res.matchedCount / csv.totalRows : 0,
      unmatchedValues: res.unmatched,
      ambiguousValues,
      confidence:
        nonEmpty.length > 0
          ? Math.min(1, matchedLocations / Math.max(1, distinct))
          : 0,
    };
    if (isStateName(key)) stateColumns.push(assessment);
    else if (isCountryName(key)) countryColumns.push(assessment);
    else if (isCityName(key) || matchedLocations > 0) cityColumns.push(assessment);
  }

  // Re-resolve city columns with the inferred country context.
  if (countryContext) {
    for (const assessment of cityColumns) {
      const col = csv.columns.find((c) => c.name === assessment.name);
      if (!col) continue;
      const values = csv.rows.map((r) => r[col.name]);
      const res = resolveLocationValues(index, values, { country: countryContext, inferCountry: false });
      assessment.matchedLocations = res.matched.length;
      assessment.matchedRows = res.matchedCount;
      assessment.coverage = csv.totalRows > 0 ? res.matchedCount / csv.totalRows : 0;
      assessment.unmatchedValues = res.unmatched;
      assessment.ambiguousValues = res.ambiguous.map((a) => ({
        value: a.value,
        candidates: a.candidates.map((c) => ({ name: c.n, state: c.s, country: c.c })),
      }));
      assessment.confidence =
        assessment.distinctValues > 0
          ? Math.min(1, assessment.matchedLocations / assessment.distinctValues)
          : 0;
    }
  }

  const hasLatitude = Boolean(latitudeColumn);
  const hasLongitude = Boolean(longitudeColumn);
  const bestCity = cityColumns.slice().sort((a, b) => b.matchedLocations - a.matchedLocations)[0];
  const resolvedCityCount = bestCity?.matchedLocations ?? 0;
  const hasResolvedCities = resolvedCityCount > 0;
  const bubbleSupported = (hasLatitude && hasLongitude) || hasResolvedCities;
  const bubbleReason =
    hasLatitude && hasLongitude
      ? `Uses explicit coordinate columns "${latitudeColumn}" and "${longitudeColumn}".`
      : hasResolvedCities
        ? `Resolves ${resolvedCityCount} matched location(s) from "${bestCity!.name}" to approximate city-center coordinates using the bundled Natural Earth reference.`
        : "Needs latitude and longitude columns, or a city/location column whose values match the offline reference.";

  const heatSupported = bubbleSupported;
  const heatReason = bubbleSupported
    ? `${bubbleReason} Aggregated city values are shown at city centers; this is not transaction-level geographic density.`
    : bubbleReason;

  const choroplethSupported = countryColumns.length > 0 && stateColumns.length > 0;
  const choroplethReason =
    countryColumns.length > 0
      ? stateColumns.length > 0
        ? "Country and state columns are present; state-level geometry still needs a user-supplied GeoJSON because built-in political boundaries exclude India."
        : "Country values can use the built-in Natural Earth layer, but built-in coverage excludes India and nearby countries. Import matching GeoJSON boundaries for other regions."
      : stateColumns.length > 0
        ? "State information is present, but built-in state boundary geometry is not available (India political boundaries are intentionally excluded). Import verified GeoJSON boundaries to draw a choropleth; otherwise use a bar chart of state totals."
        : hasResolvedCities
          ? "City values can be aggregated to states using the offline city reference, but no built-in India state boundary geometry is available (India political boundaries are intentionally excluded). Import verified GeoJSON boundaries for a choropleth; otherwise use a bar chart of state totals."
          : "Needs country or state values with matching boundary geometry. Built-in coverage excludes India; import verified GeoJSON boundaries or use a non-geographic bar chart.";

  const flowSupported = (hasLatitude && hasLongitude && hasOrigin && hasDestination) || false;
  const flowReason =
    hasOrigin && hasDestination
      ? hasLatitude && hasLongitude
        ? "Origin/destination fields and coordinates are available."
        : "Origin and destination names are present, but coordinate resolution for flow endpoints is limited to matched cities; verify unmatched endpoints before mapping."
      : "Needs genuine origin and destination fields (for example origin/destination names or source/destination latitude and longitude). This dataset does not contain them, so no routes can be drawn.";

  const citySummary = bestCity
    ? `Column "${bestCity.name}": ${bestCity.distinctValues} distinct raw non-empty value(s); ` +
      `${bestCity.matchedLocations} normalized unique location(s) matched; ` +
      `matched coverage ${bestCity.matchedRows} of ${csv.totalRows} row(s) (${(bestCity.coverage * 100).toFixed(1)}%); ` +
      `${bestCity.missing} missing location row(s); ` +
      `${bestCity.unmatchedValues.length} unmatched value(s); ` +
      `${bestCity.ambiguousValues.length} ambiguous value(s).`
    : "No column has verified geographic city values.";

  const summary = [
    citySummary,
    countryContext ? `Inferred country context: ${countryContext}.` : "",
    `Reference: ${index.reference.source} ${index.reference.version} (${index.reference.license}; approximate city centers).`,
  ]
    .filter(Boolean)
    .join(" ");

  return {
    hasLatitude,
    hasLongitude,
    latitudeColumn,
    longitudeColumn,
    hasOriginDestination: hasOrigin && hasDestination,
    cityColumns,
    stateColumns,
    countryColumns,
    countryContext,
    summary,
    supportedMaps: {
      geoBubble: { supported: bubbleSupported, reason: bubbleReason },
      geoHeatmap: { supported: heatSupported, reason: heatReason },
      choropleth: { supported: choroplethSupported, reason: choroplethReason },
      geoFlow: { supported: flowSupported, reason: flowReason },
    },
    reference: {
      source: index.reference.source,
      version: index.reference.version,
      license: index.reference.license,
      sha256: index.reference.sha256,
    },
  };
}
