import { describe, it, expect, afterAll } from "vitest";
import i18n, { changeUiLanguage } from "./index";
import en from "./locales/en.json";
import hi from "./locales/hi.json";
import mr from "./locales/mr.json";
import gu from "./locales/gu.json";
import ta from "./locales/ta.json";
import te from "./locales/te.json";
import bn from "./locales/bn.json";
import kn from "./locales/kn.json";
import ml from "./locales/ml.json";
import pa from "./locales/pa.json";
import es from "./locales/es.json";
import fr from "./locales/fr.json";

const RESOURCES = { en, hi, mr, gu, ta, te, bn, kn, ml, pa, es, fr };

afterAll(async () => {
  await changeUiLanguage("en");
});

describe("translation resources", () => {
  it("all 12 locales are complete and have no empty values", () => {
    const enKeys = Object.keys(en).sort();
    for (const [, resource] of Object.entries(RESOURCES)) {
      expect(Object.keys(resource).sort()).toEqual(enKeys);
      for (const [key, value] of Object.entries(resource)) {
        expect(value, key).toBeTruthy();
      }
    }
  });

  it("loads a non-English locale and translates core UI strings", async () => {
    await changeUiLanguage("hi");
    expect(i18n.t("nav.features")).toBe("विशेषताएँ");
    expect(i18n.t("tool.ask")).toBe("पूछें");
    expect(i18n.t("tool.rowsCols", { rows: "5", cols: 7 })).toBe("5 पंक्तियाँ · 7 कॉलम");
    await changeUiLanguage("mr");
    expect(i18n.t("tool.ask")).toBe("विचारा");
    await changeUiLanguage("fr");
    expect(i18n.t("tool.ask")).toBe("Demander");
  });

  it("falls back to English when a key is missing from the active locale", async () => {
    i18n.addResourceBundle(
      "en",
      "translation",
      { "test.fallbackOnly": "English fallback" },
      true,
      true
    );
    await changeUiLanguage("es");
    expect(i18n.t("test.fallbackOnly")).toBe("English fallback");
  });
});
