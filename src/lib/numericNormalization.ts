/**
 * Deterministic numeric-string normalization shared by ingestion, SQL
 * profiling, Python payloads and tests.
 *
 * Rules are deliberately conservative:
 * - empty values stay missing (null), never zero;
 * - unknown or ambiguous text is never guessed;
 * - only known currency symbols/words and known mojibake prefixes are removed;
 * - Indian and international grouping are validated before separators are removed.
 */

export type NumericKind = "plain" | "currency" | "percentage" | "accounting" | "localized";
export type NumericStatus = "number" | "empty" | "invalid" | "ambiguous";

export interface NumericParseResult {
  value: number | null;
  status: NumericStatus;
  kind: NumericKind | null;
  rule: string;
}

export interface NumericProfile {
  total: number;
  empty: number;
  valid: number;
  invalid: number;
  ambiguous: number;
  currency: number;
  percentage: number;
  accounting: number;
  localized: number;
  coverage: number;
  hasCurrencyEvidence: boolean;
  hasMalformedCurrencyEvidence: boolean;
}

export const CURRENCY_TOKENS = [
  // Decorated prefixes first so "US$" is not treated as bare "$" with an "US" tail.
  "CN¥", "US$", "A$", "C$", "NZ$", "HK$", "S$", "R$", "₹", "$", "€", "£", "¥", "₩", "₽", "৳", "₨",
  // Known UTF-8-as-cp1252/Latin-1 currency mojibake.
  "â‚¬", "â‚¹", "â€¹", "â‚¬", "Â£", "Â¥", "Â€", "Ã¢â‚¬Â¹", "Ã¢â€šÂ¹", "‚¹", "â€šÂ¹",
  // ISO words / common unambiguous prefixes and suffixes.
  "Rs.", "Rs", "INR", "USD", "EUR", "GBP", "JPY", "AUD", "CAD", "CNY", "CHF", "SGD", "AED", "SAR",
  "ZAR", "NGN", "BRL", "MXN", "KRW", "RUB",
];

const MALFORMED_CURRENCY = new Set([
  "â‚¬", "â‚¹", "â€¹", "â‚¬", "Â£", "Â¥", "Â€", "Ã¢â‚¬Â¹", "Ã¢â€šÂ¹", "‚¹", "â€šÂ¹",
]);

const SPACE_CHARS = /[\s\u00A0\u2007\u202F]/u;

function cleanSpaces(value: string): string {
  return value.replace(SPACE_CHARS, " ").trim();
}

function parseUnsignedBody(body: string): { value: number; localized: boolean } | "ambiguous" | null {
  if (!body) return null;

  // Scientific notation without separators.
  if (/^(?:\d+(?:\.\d+)?|\.\d+)[eE][+-]?\d+$/.test(body)) {
    const n = Number(body);
    return Number.isFinite(n) ? { value: n, localized: false } : null;
  }

  // Plain decimal with dot.
  if (/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(body)) {
    const n = Number(body);
    return Number.isFinite(n) ? { value: n, localized: false } : null;
  }

  // Both separators: the last one is the decimal separator when followed by digits.
  if (body.includes(",") && body.includes(".")) {
    const lastComma = body.lastIndexOf(",");
    const lastDot = body.lastIndexOf(".");
    if (lastDot > lastComma) {
      const intPart = body.slice(0, lastDot);
      const decPart = body.slice(lastDot + 1);
      if (!/^\d+$/.test(decPart)) return "ambiguous";
      const intl = /^\d{1,3}(?:,\d{3})+$/.test(intPart);
      const indian = /^\d{1,3}(?:,\d{2})*,\d{3}$/.test(intPart);
      if (!intl && !indian) return "ambiguous";
      const n = Number(intPart.replace(/,/g, "") + "." + decPart);
      return Number.isFinite(n) ? { value: n, localized: indian } : null;
    }
    // European: 1.234.567,89
    if (!/^\d{1,3}(?:\.\d{3})+,\d+$/.test(body)) return "ambiguous";
    const n = Number(body.replace(/\./g, "").replace(",", "."));
    return Number.isFinite(n) ? { value: n, localized: true } : null;
  }

  // Comma-separated international grouping: 1,234 or 1,234,567 (optionally .decimals).
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(body)) {
    const n = Number(body.replace(/,/g, ""));
    return Number.isFinite(n) ? { value: n, localized: false } : null;
  }

  // Indian grouping: 1,23,456 or 12,34,567.89.
  if (/^\d{1,3}(?:,\d{2})*,\d{3}(?:\.\d+)?$/.test(body)) {
    const n = Number(body.replace(/,/g, ""));
    return Number.isFinite(n) ? { value: n, localized: true } : null;
  }

  // Space thousands grouping: 1 234 567.89 or 1 234 567,89.
  if (/^\d{1,3}(?: \d{3})+(?:[.,]\d+)?$/.test(body)) {
    const commaDecimal = /^\d{1,3}(?: \d{3})+,\d+$/.test(body);
    const normalized = body.replace(/ /g, "").replace(commaDecimal ? "," : ".", ".");
    const n = Number(normalized);
    return Number.isFinite(n) ? { value: n, localized: true } : null;
  }

  // Single comma decimal with 1-2 trailing digits (e.g. 12,50).
  // Comma followed by three digits was handled as international grouping above.
  if (/^\d+,\d{1,2}$/.test(body)) {
    const n = Number(body.replace(",", "."));
    return Number.isFinite(n) ? { value: n, localized: true } : null;
  }

  // Any leftover comma grouping shape is ambiguous, not silently repaired.
  if (body.includes(",")) return "ambiguous";
  return null;
}

export function parseNumericLike(input: unknown): NumericParseResult {
  if (input === null || input === undefined) {
    return { value: null, status: "empty", kind: null, rule: "missing" };
  }
  if (typeof input === "number") {
    return Number.isFinite(input)
      ? { value: input, status: "number", kind: "plain", rule: "numeric_input" }
      : { value: null, status: "invalid", kind: null, rule: "non_finite_number" };
  }
  if (typeof input === "boolean") {
    return { value: null, status: "invalid", kind: null, rule: "boolean_not_numeric" };
  }

  const raw = String(input);
  // Detect malformed currency prefixes before NFKC: NFKC turns superscript ¹
  // into the digit 1, which would destroy the "‚¹" mojibake pattern.
  let rawTrimmed = cleanSpaces(raw);
  let malformedCurrency = false;
  const malformedTokens = [...MALFORMED_CURRENCY].sort((a, b) => b.length - a.length);
  for (const token of malformedTokens) {
    if (rawTrimmed.startsWith(token)) {
      rawTrimmed = rawTrimmed.slice(token.length).trim();
      malformedCurrency = true;
      break;
    }
    if (rawTrimmed.endsWith(token)) {
      rawTrimmed = rawTrimmed.slice(0, -token.length).trim();
      malformedCurrency = true;
      break;
    }
  }
  let text = cleanSpaces(rawTrimmed.normalize("NFKC"));
  if (!text) return { value: null, status: "empty", kind: null, rule: "missing" };

  let kind: NumericKind = "plain";
  let rule = "plain_decimal";
  let percentage = false;
  let negative = false;

  // Accounting negatives: (1,234.50)
  const accounting = /^\((.*)\)$/.exec(text);
  if (accounting) {
    text = accounting[1].trim();
    negative = true;
    kind = "accounting";
    rule = "accounting_parentheses";
  }

  // Percentage suffix only; do not guess standalone "%" text.
  if (/%$/.test(text)) {
    percentage = true;
    text = text.slice(0, -1).trim();
    if (percentage && kind === "plain") {
      kind = "percentage";
      rule = "percent_suffix";
    }
  }

  // Currency tokens before and after the number (one token maximum).
  let currencyToken: string | null = null;
  for (const token of CURRENCY_TOKENS) {
    if (text.startsWith(token)) {
      currencyToken = token;
      text = text.slice(token.length).trim();
      break;
    }
  }
  if (!currencyToken) {
    for (const token of CURRENCY_TOKENS) {
      if (text.endsWith(token)) {
        currencyToken = token;
        text = text.slice(0, -token.length).trim();
        break;
      }
    }
  }
  if (malformedCurrency && !currencyToken) {
    kind = "currency";
    rule = "malformed_currency_prefix";
  }
  if (currencyToken) {
    if (MALFORMED_CURRENCY.has(currencyToken)) malformedCurrency = true;
    if (percentage) {
      return { value: null, status: "ambiguous", kind: null, rule: "currency_and_percent" };
    }
    if (kind === "accounting") {
      // Keep accounting kind but record currency evidence in rule.
    } else {
      kind = "currency";
    }
    rule = malformedCurrency ? "malformed_currency_prefix" : "currency_symbol";
  }

  // A second currency token or any remaining symbol/letter is not guessed.
  for (const token of CURRENCY_TOKENS) {
    if (text.includes(token)) {
      return { value: null, status: "invalid", kind: null, rule: "multiple_or_embedded_currency" };
    }
  }

  let signNegative = false;
  if (/^[+-]/.test(text)) {
    signNegative = text.startsWith("-");
    text = text.slice(1).trim();
  }
  if (negative && signNegative) {
    return { value: null, status: "ambiguous", kind: null, rule: "conflicting_signs" };
  }
  if (signNegative || accounting) negative = true;

  if (!text) return { value: null, status: "invalid", kind: null, rule: "currency_without_number" };

  // Leading-zero digit strings can be identifiers. The parser still reports a
  // numeric value; column profiling decides identifier semantics and keeps
  // the original column as text when appropriate.
  const parsed = parseUnsignedBody(text);
  if (parsed === "ambiguous") {
    return { value: null, status: "ambiguous", kind: null, rule: "ambiguous_grouping" };
  }
  if (!parsed) {
    return { value: null, status: "invalid", kind: null, rule: "unrecognized_numeric_format" };
  }

  const value = negative ? -parsed.value : parsed.value;
  if (!Number.isFinite(value)) {
    return { value: null, status: "invalid", kind: null, rule: "overflow" };
  }
  if (parsed.localized && kind === "plain") kind = "localized";

  return {
    value,
    status: "number",
    kind,
    rule: percentage ? `${rule}+percent_points` : malformedCurrency ? "malformed_currency_prefix" : rule,
  };
}

/** True when a value has a leading zero in its integer part (e.g. 00123). */
export function hasLeadingZeroInteger(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const text = cleanSpaces(value.normalize("NFKC"));
  const body = text.replace(/^[+-]/, "");
  return /^0\d+([.,]\d+)?$/.test(body);
}

export function profileNumericValues(values: Iterable<unknown>): NumericProfile {
  const profile: NumericProfile = {
    total: 0,
    empty: 0,
    valid: 0,
    invalid: 0,
    ambiguous: 0,
    currency: 0,
    percentage: 0,
    accounting: 0,
    localized: 0,
    coverage: 0,
    hasCurrencyEvidence: false,
    hasMalformedCurrencyEvidence: false,
  };
  for (const value of values) {
    profile.total += 1;
    const result = parseNumericLike(value);
    if (result.status === "empty") profile.empty += 1;
    else if (result.status === "number") {
      profile.valid += 1;
      if (result.kind === "currency") profile.currency += 1;
      if (result.kind === "percentage") profile.percentage += 1;
      if (result.kind === "accounting") profile.accounting += 1;
      if (result.kind === "localized") profile.localized += 1;
      if (result.rule.startsWith("malformed_currency")) profile.hasMalformedCurrencyEvidence = true;
      if (result.kind === "currency" || result.rule.includes("currency")) {
        profile.hasCurrencyEvidence = true;
      }
    } else if (result.status === "ambiguous") profile.ambiguous += 1;
    else profile.invalid += 1;
  }
  const nonEmpty = profile.total - profile.empty;
  profile.coverage = nonEmpty > 0 ? profile.valid / nonEmpty : 0;
  return profile;
}
