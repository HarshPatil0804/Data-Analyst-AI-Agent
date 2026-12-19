import type { ParsedCsv, ParsedColumn } from "./csv";
import {
  hasLeadingZeroInteger,
  parseNumericLike,
  profileNumericValues,
  type NumericProfile,
} from "./numericNormalization";

export type SemanticType =
  | "empty"
  | "identifier"
  | "latitude"
  | "longitude"
  | "number"
  | "currency"
  | "percentage"
  | "numeric_string"
  | "date"
  | "timestamp"
  | "boolean"
  | "geographic_candidate"
  | "categorical"
  | "mixed";

export interface ColumnProfile {
  name: string;
  physicalType: ParsedColumn["type"];
  semanticType: SemanticType;
  confidence: number;
  missingCount: number;
  invalidCount: number;
  ambiguousCount: number;
  numeric: NumericProfile;
  notes: string[];
  normalizedNumeric: boolean;
}

export interface DatasetProfile {
  totalRows: number;
  columns: ColumnProfile[];
}

const LAT_RE = /^(lat|latitude|y|ycoord|y_coord|source_lat|source_latitude|destination_lat|destination_latitude|from_lat|to_lat|origin_lat|dest_lat)$/i;
const LON_RE = /^(lon|lng|long|longitude|x|xcoord|x_coord|source_lon|source_lng|source_longitude|destination_lon|destination_lng|destination_longitude|from_lon|to_lon|origin_lon|dest_lon)$/i;
const IDENTIFIER_NAME_RE =
  /(^id$|_id$|^id_|identifier|order|invoice|receipt|sku|postal|zip|pincode|pin_code|phone|mobile|contact|account|card|iban|isbn|barcode|employee|enrol)/i;
const CURRENCY_NAME_RE = /(revenue|sales?|amount|price|profit|cost|expense|salary|income|budget|spend|billing|payment|freight|discount|tax)/i;
const PERCENT_NAME_RE = /(percent|percentage|pct|rate|margin|ratio|share|growth)/i;
const DATE_NAME_RE = /(date|time|day|month|year|created|updated|timestamp|dob)/i;
const GEO_NAME_RE = /^(region|city|state|province|district|country|country_code|location|origin|destination|county|place)$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;
const BOOLEAN_VALUES = new Set(["true", "false", "yes", "no", "y", "n"]);

function normalizeKey(value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[\s.-]+/gu, "_");
}

function allNonEmpty(csv: ParsedCsv, name: string): string[] {
  const values: string[] = [];
  for (const row of csv.rows) {
    const value = row[name];
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      values.push(String(value));
    }
  }
  return values;
}

function looksNumericIdentifier(values: string[]): boolean {
  if (values.length === 0) return false;
  let leadingZero = 0;
  let allDigits = 0;
  for (const v of values) {
    const t = v.trim();
    if (hasLeadingZeroInteger(t)) leadingZero += 1;
    if (/^[+-]?\d+$/.test(t)) allDigits += 1;
  }
  if (leadingZero / values.length >= 0.1) return true;
  // Long all-digit codes are usually identifiers, not measures.
  if (allDigits === values.length) {
    const lengths = values.map((v) => v.trim().replace(/^[+-]/, "").length);
    const avg = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    if (avg >= 8 && new Set(values).size / values.length > 0.8) return true;
  }
  return false;
}

function profileColumn(csv: ParsedCsv, column: ParsedColumn): ColumnProfile {
  const values = allNonEmpty(csv, column.name);
  const nonEmptyCount = values.length;
  const missingCount = csv.totalRows - nonEmptyCount;
  const numeric = profileNumericValues(values);
  const key = normalizeKey(column.name);
  const leadingZeros = values.filter((v) => hasLeadingZeroInteger(v)).length;
  const notes: string[] = [];

  if (nonEmptyCount === 0) {
    return {
      name: column.name,
      physicalType: column.type,
      semanticType: "empty",
      confidence: 1,
      missingCount,
      invalidCount: 0,
      ambiguousCount: 0,
      numeric,
      notes: ["Column has no non-empty values."],
      normalizedNumeric: false,
    };
  }

  if (column.type === "boolean" || values.every((v) => BOOLEAN_VALUES.has(v.trim().toLowerCase()))) {
    return {
      name: column.name,
      physicalType: column.type,
      semanticType: "boolean",
      confidence: 1,
      missingCount,
      invalidCount: 0,
      ambiguousCount: 0,
      numeric,
      notes,
      normalizedNumeric: false,
    };
  }

  const nameIsLat = LAT_RE.test(key);
  const nameIsLon = LON_RE.test(key);
  const coordinateCheck = nameIsLat || nameIsLon ? values.map((v) => parseNumericLike(v)) : [];
  const finite = coordinateCheck.filter((p) => p.status === "number").map((p) => p.value as number);
  if (nameIsLat && finite.length / nonEmptyCount >= 0.9 && finite.every((n) => n >= -90 && n <= 90)) {
    return {
      name: column.name,
      physicalType: column.type,
      semanticType: "latitude",
      confidence: finite.length / nonEmptyCount,
      missingCount,
      invalidCount: numeric.invalid,
      ambiguousCount: numeric.ambiguous,
      numeric,
      notes,
      normalizedNumeric: true,
    };
  }
  if (nameIsLon && finite.length / nonEmptyCount >= 0.9 && finite.every((n) => n >= -180 && n <= 180)) {
    return {
      name: column.name,
      physicalType: column.type,
      semanticType: "longitude",
      confidence: finite.length / nonEmptyCount,
      missingCount,
      invalidCount: numeric.invalid,
      ambiguousCount: numeric.ambiguous,
      numeric,
      notes,
      normalizedNumeric: true,
    };
  }

  const identifierByName = IDENTIFIER_NAME_RE.test(key);
  const identifierEvidence = looksNumericIdentifier(values);
  if (identifierByName && (numeric.coverage >= 0.5 || identifierEvidence || column.type === "string")) {
    if (identifierEvidence || leadingZeros > 0) {
      notes.push("Leading zeros or long digit codes detected; preserved as text.");
    }
    return {
      name: column.name,
      physicalType: column.type,
      semanticType: "identifier",
      confidence: identifierEvidence ? 0.95 : 0.8,
      missingCount,
      invalidCount: 0,
      ambiguousCount: 0,
      numeric,
      notes,
      normalizedNumeric: false,
    };
  }
  if (identifierEvidence && numeric.coverage >= 0.5) {
    notes.push("Values look like numeric identifiers; not treated as a quantitative measure.");
    return {
      name: column.name,
      physicalType: column.type,
      semanticType: "identifier",
      confidence: 0.85,
      missingCount,
      invalidCount: 0,
      ambiguousCount: 0,
      numeric,
      notes,
      normalizedNumeric: false,
    };
  }

  const timestampCount = values.filter((v) => ISO_TIMESTAMP_RE.test(v.trim())).length;
  if (timestampCount / nonEmptyCount >= 0.9) {
    return {
      name: column.name,
      physicalType: column.type,
      semanticType: "timestamp",
      confidence: timestampCount / nonEmptyCount,
      missingCount,
      invalidCount: 0,
      ambiguousCount: 0,
      numeric,
      notes,
      normalizedNumeric: false,
    };
  }
  const dateCount = values.filter((v) => ISO_DATE_RE.test(v.trim())).length;
  if (column.type === "date" || (DATE_NAME_RE.test(key) && dateCount / nonEmptyCount >= 0.9)) {
    return {
      name: column.name,
      physicalType: column.type,
      semanticType: "date",
      confidence: dateCount ? dateCount / nonEmptyCount : 0.8,
      missingCount,
      invalidCount: 0,
      ambiguousCount: 0,
      numeric,
      notes,
      normalizedNumeric: false,
    };
  }

  const currencyEvidence = CURRENCY_NAME_RE.test(key) || numeric.hasCurrencyEvidence;
  const percentEvidence = PERCENT_NAME_RE.test(key) || numeric.percentage / Math.max(1, numeric.valid) > 0.5;
  const strongSemanticEvidence = currencyEvidence || percentEvidence;
  const numericThreshold = strongSemanticEvidence ? 0.6 : 0.85;
  if (numeric.coverage >= numericThreshold && numeric.valid > 0) {
    let semanticType: SemanticType = "number";
    let confidence = numeric.coverage;
    if (percentEvidence) {
      semanticType = "percentage";
      notes.push("Percent values are stored as percent points (45% -> 45), not fractions.");
    } else if (currencyEvidence || numeric.hasMalformedCurrencyEvidence) {
      semanticType = "currency";
      if (numeric.hasMalformedCurrencyEvidence) {
        notes.push("Known malformed currency prefixes were normalized deterministically.");
      }
    }
    if (numeric.invalid > 0 || numeric.ambiguous > 0) {
      notes.push(
        `${numeric.invalid} invalid and ${numeric.ambiguous} ambiguous value(s) will stay null with warnings.`
      );
      confidence = Math.min(confidence, 0.9);
    }
    const shouldNormalize = column.type === "number" || numeric.coverage >= 0.85 || strongSemanticEvidence;
    return {
      name: column.name,
      physicalType: column.type,
      semanticType,
      confidence,
      missingCount,
      invalidCount: numeric.invalid,
      ambiguousCount: numeric.ambiguous,
      numeric,
      notes,
      normalizedNumeric: shouldNormalize,
    };
  }

  if (numeric.valid > 0 && (numeric.invalid > 0 || numeric.ambiguous > 0)) {
    // Mixed columns with substantial non-numeric content remain text in the
    // physical table; values are reported as mixed rather than coerced.
    if (numeric.coverage >= 0.5) {
      return {
        name: column.name,
        physicalType: column.type,
        semanticType: "mixed",
        confidence: numeric.coverage,
        missingCount,
        invalidCount: numeric.invalid,
        ambiguousCount: numeric.ambiguous,
        numeric,
        notes: [
          `${Math.round(numeric.coverage * 100)}% of non-empty values look numeric; mixed column kept as text.`,
        ],
        normalizedNumeric: false,
      };
    }
    return {
      name: column.name,
      physicalType: column.type,
      semanticType: "numeric_string",
      confidence: numeric.coverage,
      missingCount,
      invalidCount: numeric.invalid,
      ambiguousCount: numeric.ambiguous,
      numeric,
      notes: [
        `${numeric.valid} numeric-looking value(s) found with ${numeric.invalid + numeric.ambiguous} invalid/ambiguous value(s).`,
      ],
      normalizedNumeric: false,
    };
  }

  if (GEO_NAME_RE.test(key)) {
    return {
      name: column.name,
      physicalType: column.type,
      semanticType: "geographic_candidate",
      confidence: 0.7,
      missingCount,
      invalidCount: 0,
      ambiguousCount: 0,
      numeric,
      notes: ["Geographic field name detected; values need lookup to confirm locations."],
      normalizedNumeric: false,
    };
  }

  const leadingZeroNote = leadingZeros > 0 ? "Leading-zero text detected." : null;
  if (leadingZeroNote) notes.push(leadingZeroNote);

  return {
    name: column.name,
    physicalType: column.type,
    semanticType: "categorical",
    confidence: 0.8,
    missingCount,
    invalidCount: 0,
    ambiguousCount: 0,
    numeric,
    notes,
    normalizedNumeric: false,
  };
}

/** Deterministic semantic profile of every column. Never returns or transmits raw rows.
 * `maxRows` enables deterministic evenly-spaced sampling for prompt metadata on
 * large datasets; sampled profiles disclose the sample size in column notes.
 * `columns` limits profiling to named columns (for example, one revenue column). */
export function profileDataset(
  csv: ParsedCsv,
  options: { maxRows?: number; columns?: string[] } = {}
): DatasetProfile {
  const selectedColumns = options.columns
    ? csv.columns.filter((c) => options.columns!.includes(c.name))
    : csv.columns;
  let source = csv;
  let sampledNote: string | null = null;
  if (options.maxRows && csv.rows.length > options.maxRows && options.maxRows > 0) {
    const stride = csv.rows.length / options.maxRows;
    const rows: Record<string, string>[] = [];
    for (let i = 0; i < options.maxRows; i++) {
      rows.push(csv.rows[Math.min(csv.rows.length - 1, Math.floor(i * stride))]);
    }
    source = { ...csv, rows, totalRows: rows.length };
    sampledNote = `Sampled ${rows.length} of ${csv.totalRows} rows for metadata profiling.`;
  }
  return {
    totalRows: csv.totalRows,
    columns: selectedColumns.map((column) => {
      const profile = profileColumn(source, column);
      return sampledNote ? { ...profile, notes: [...profile.notes, sampledNote] } : profile;
    }),
  };
}

export function describeColumnProfile(profile: ColumnProfile): string {
  const parts = [`semantic=${profile.semanticType}`, `confidence=${profile.confidence.toFixed(2)}`];
  if (profile.missingCount > 0) parts.push(`missing=${profile.missingCount}`);
  if (profile.invalidCount > 0) parts.push(`invalid=${profile.invalidCount}`);
  if (profile.ambiguousCount > 0) parts.push(`ambiguous=${profile.ambiguousCount}`);
  if (profile.normalizedNumeric) parts.push("normalized_numeric=true");
  if (profile.notes.length > 0) parts.push(`notes=${profile.notes.join(" ")}`);
  return parts.join("; ");
}
