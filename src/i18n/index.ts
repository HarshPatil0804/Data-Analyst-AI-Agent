import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import { isLanguageCode, type LanguageCode } from "../lib/language";

export const UI_LANGUAGE_STORAGE_KEY = "ai-data-analyst:ui-language";

const loaders: Record<Exclude<LanguageCode, "en">, () => Promise<{ default: Record<string, string> }>> = {
  hi: () => import("./locales/hi.json"),
  mr: () => import("./locales/mr.json"),
  gu: () => import("./locales/gu.json"),
  ta: () => import("./locales/ta.json"),
  te: () => import("./locales/te.json"),
  bn: () => import("./locales/bn.json"),
  kn: () => import("./locales/kn.json"),
  ml: () => import("./locales/ml.json"),
  pa: () => import("./locales/pa.json"),
  es: () => import("./locales/es.json"),
  fr: () => import("./locales/fr.json"),
};

function storedLanguage(): LanguageCode {
  if (typeof window === "undefined") return "en";
  try {
    const value = window.localStorage.getItem(UI_LANGUAGE_STORAGE_KEY);
    return isLanguageCode(value) ? value : "en";
  } catch {
    return "en";
  }
}

const initial = storedLanguage();

if (!i18n.isInitialized) {
  i18n.use(initReactI18next).init({
    resources: { en: { translation: en } },
    lng: initial,
    fallbackLng: "en",
    supportedLngs: ["en", "hi", "mr", "gu", "ta", "te", "bn", "kn", "ml", "pa", "es", "fr"],
    keySeparator: false,
    interpolation: { escapeValue: false },
    returnNull: false,
    react: { useSuspense: false },
  });
}

export async function loadLanguageResources(language: LanguageCode): Promise<void> {
  if (language === "en") return;
  if (!i18n.hasResourceBundle(language, "translation")) {
    const mod = await loaders[language]();
    i18n.addResourceBundle(language, "translation", mod.default ?? mod, true, true);
  }
}

export async function changeUiLanguage(language: LanguageCode): Promise<void> {
  await loadLanguageResources(language);
  await i18n.changeLanguage(language);
}

export default i18n;
