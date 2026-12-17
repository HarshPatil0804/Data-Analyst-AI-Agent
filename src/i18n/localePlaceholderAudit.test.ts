import { describe, it, expect } from "vitest";
import en from "./locales/en.json";

const languages = ["hi", "mr", "gu", "ta", "te", "bn", "kn", "ml", "pa", "es", "fr"] as const;
const enDict = en as Record<string, string>;

async function loadLocale(code: string): Promise<Record<string, string>> {
  const module = await import(`./locales/${code}.json`);
  return module.default as Record<string, string>;
}

function placeholderNames(value: string): string[] {
  return [...value.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)].map((match) => match[1]).sort();
}

// Words that are legitimately identical to English in the listed locale.
const ALLOWED_SAME_AS_ENGLISH = new Set([
  "dashboard.topN",
  "dashboard.status.error",
  "dashboard.min",
  "dashboard.max",
  "dashboard.direction",
  "dashboard.filterKind.date",
  "dashboard.op.min",
  "dashboard.op.max",
  "dashboard.op.ratio",
  "dashboard.provenance",
]);

describe("localization placeholder and dashboard-control audit", () => {
  it("has exactly the same interpolation placeholders as English in all 12 locales", async () => {
    for (const code of languages) {
      const dict = await loadLocale(code);
      for (const [key, english] of Object.entries(enDict)) {
        const translated = dict[key] ?? "";
        expect(translated.length, `${code} missing ${key}`).toBeGreaterThan(0);
        expect(placeholderNames(translated), `${code} placeholder mismatch for ${key}`).toEqual(
          placeholderNames(english)
        );
        const leftover = translated.replace(/\{\{\s*[^}]+?\s*\}\}/g, "");
        expect(leftover.includes("{{") || leftover.includes("}}"), `${code} malformed placeholder in ${key}`).toBe(
          false
        );
      }
    }
  });

  it("does not leave dashboard controls untranslated", async () => {
    const dashboardKeys = Object.keys(enDict).filter(
      (key) => key.startsWith("dashboard.") && !ALLOWED_SAME_AS_ENGLISH.has(key)
    );
    for (const code of languages) {
      const dict = await loadLocale(code);
      const untranslated = dashboardKeys.filter((key) => dict[key] === enDict[key]);
      expect(untranslated, `${code} untranslated dashboard keys`).toEqual([]);
    }
  });
});
