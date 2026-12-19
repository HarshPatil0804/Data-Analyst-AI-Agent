import { describe, it, expect } from "vitest";
import en from "./locales/en.json";

const languages = ["en", "hi", "mr", "gu", "ta", "te", "bn", "kn", "ml", "pa", "es", "fr"];

async function loadLocale(code: string): Promise<Record<string, string>> {
  const module = await import(`./locales/${code}.json`);
  return module.default as Record<string, string>;
}

describe("dashboard localization resources", () => {
  it("includes every English dashboard and navigation key in all 12 locales", async () => {
    const enDict = en as Record<string, string>;
    for (const code of languages) {
      const dict = await loadLocale(code);
      for (const key of Object.keys(enDict)) {
        expect(dict[key], `${code} missing ${key}`).toBeTypeOf("string");
        expect(dict[key].length, `${code} empty ${key}`).toBeGreaterThan(0);
      }
    }
  });

  it("localizes core dashboard controls in every non-English locale", async () => {
    const keys = [
      "nav.dashboard",
      "dashboard.filters",
      "dashboard.addFilter",
      "dashboard.resetFilters",
      "dashboard.save",
      "dashboard.cancel",
      "dashboard.delete",
      "dashboard.fullscreen",
      "dashboard.chartType",
      "dashboard.presentation",
      "dashboard.drillDown",
      "dashboard.drillUp",
      "dashboard.status.ready",
      "dashboard.filterKind.categorical",
      "dashboard.op.sum",
    ];
    for (const code of languages.filter((lang) => lang !== "en")) {
      const dict = await loadLocale(code);
      for (const key of keys) {
        expect(dict[key], `${code} should translate ${key}`).not.toBe(
          (en as Record<string, string>)[key]
        );
      }
    }
  });

  it("keeps dashboard edit operations localizable across all locales", async () => {
    const keys = [
      "dashboard.pinDialogTitle",
      "dashboard.staleWarning",
      "dashboard.snapshotWarning",
      "dashboard.invalidFilter",
      "dashboard.computing",
      "dashboard.noData",
      "dashboard.exportImage",
      "dashboard.compare.title",
      "dashboard.target.title",
      "dashboard.removeStale",
    ];
    for (const code of languages) {
      const dict = await loadLocale(code);
      for (const key of keys) {
        expect(typeof dict[key], `${code} ${key}`).toBe("string");
        expect(dict[key].length).toBeGreaterThan(0);
      }
    }
  });
});
