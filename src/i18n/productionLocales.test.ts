import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const localeDir = path.join(process.cwd(), "src", "i18n", "locales");
const files = fs.readdirSync(localeDir).filter((f) => f.endsWith(".json"));
const locales = new Map(
  files.map((file) => [file.replace(".json", ""), JSON.parse(fs.readFileSync(path.join(localeDir, file), "utf8"))])
);

describe("production locale completeness", () => {
  it("defines tool.subtitle in every locale", () => {
    expect(locales.size).toBe(12);
    for (const [code, locale] of locales) {
      expect(typeof locale["tool.subtitle"], code).toBe("string");
      expect(locale["tool.subtitle"].trim().length, code).toBeGreaterThan(0);
    }
  });

  it("keeps all locale key sets identical and translated subtitles distinct where expected", () => {
    const englishKeys = Object.keys(locales.get("en")).sort();
    for (const [code, locale] of locales) {
      expect(Object.keys(locale).sort(), code).toEqual(englishKeys);
    }
    for (const [code, locale] of locales) {
      if (code !== "en") {
        expect(locale["tool.subtitle"], code).not.toBe(locales.get("en")["tool.subtitle"]);
      }
    }
  });
});
