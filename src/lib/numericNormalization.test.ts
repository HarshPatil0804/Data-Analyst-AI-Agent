import { describe, it, expect } from "vitest";
import {
  parseNumericLike,
  profileNumericValues,
  hasLeadingZeroInteger,
} from "./numericNormalization";

describe("parseNumericLike", () => {
  it("parses plain and currency amounts, including the known malformed prefix", () => {
    expect(parseNumericLike("50000")).toMatchObject({ value: 50000, status: "number", kind: "plain" });
    expect(parseNumericLike("₹50,000.50")).toMatchObject({ value: 50000.5, kind: "currency" });
    expect(parseNumericLike("â‚¹50000")).toMatchObject({ value: 50000, kind: "currency" });
    expect(parseNumericLike("‚¹50000")).toMatchObject({
      value: 50000,
      status: "number",
      kind: "currency",
      rule: "malformed_currency_prefix",
    });
    expect(parseNumericLike("Rs. 1,23,456.78")).toMatchObject({ value: 123456.78, kind: "currency" });
    expect(parseNumericLike("US$ 1,234.50")).toMatchObject({ value: 1234.5, kind: "currency" });
  });

  it("validates Indian and international separators instead of stripping blindly", () => {
    expect(parseNumericLike("1,234").value).toBe(1234);
    expect(parseNumericLike("1,234,567.89").value).toBe(1234567.89);
    expect(parseNumericLike("1,23,456").value).toBe(123456);
    expect(parseNumericLike("12,34,567.89").value).toBe(1234567.89);
    expect(parseNumericLike("1 234 567,89")).toMatchObject({ value: 1234567.89, kind: "localized" });
    expect(parseNumericLike("12,50")).toMatchObject({ value: 12.5, kind: "localized" });
    expect(parseNumericLike("1.234.567,89").value).toBe(1234567.89);
  });

  it("handles signs, whitespace, NBSP, decimals and accounting negatives", () => {
    expect(parseNumericLike("  -1,200.50\u00A0")).toMatchObject({ value: -1200.5 });
    expect(parseNumericLike("(1,234.50)")).toMatchObject({ value: -1234.5, kind: "accounting" });
    expect(parseNumericLike("(₹1,234.50)")).toMatchObject({ value: -1234.5 });
    expect(parseNumericLike(".75")).toMatchObject({ value: 0.75 });
    expect(parseNumericLike("+42")).toMatchObject({ value: 42 });
  });

  it("handles percentages as percent points with explicit semantics", () => {
    expect(parseNumericLike("45%")).toMatchObject({ value: 45, kind: "percentage" });
    expect(parseNumericLike("12.5 %")).toMatchObject({ value: 12.5, kind: "percentage" });
    expect(parseNumericLike("₹45%")).toMatchObject({ status: "ambiguous", value: null });
  });

  it("keeps empty, invalid and ambiguous values distinct and never converts them to zero", () => {
    expect(parseNumericLike("")).toMatchObject({ status: "empty", value: null });
    expect(parseNumericLike("TBD")).toMatchObject({ status: "invalid", value: null });
    expect(parseNumericLike("12px")).toMatchObject({ status: "invalid", value: null });
    expect(parseNumericLike("1,23,45")).toMatchObject({ status: "ambiguous", value: null });
    expect(parseNumericLike("1,2345")).toMatchObject({ status: "ambiguous", value: null });
    expect(parseNumericLike("(-5)")).toMatchObject({ status: "ambiguous", value: null });
    expect(parseNumericLike("₹")).toMatchObject({ status: "invalid", value: null });
  });

  it("keeps leading-zero identifiers detectable for semantic profiling", () => {
    expect(hasLeadingZeroInteger("00123")).toBe(true);
    expect(hasLeadingZeroInteger("0")).toBe(false);
    expect(hasLeadingZeroInteger("100")).toBe(false);
  });

  it("profiles counts and coverage explicitly", () => {
    const profile = profileNumericValues(["100", "₹1,200.50", "‚¹500", "", "TBD", "1,23,45"]);
    expect(profile).toMatchObject({
      total: 6,
      empty: 1,
      valid: 3,
      invalid: 1,
      ambiguous: 1,
      currency: 2,
      hasCurrencyEvidence: true,
      hasMalformedCurrencyEvidence: true,
    });
    expect(profile.coverage).toBeCloseTo(0.6);
  });
});
