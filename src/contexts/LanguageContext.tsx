import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import i18n, {
  changeUiLanguage,
  loadLanguageResources,
  UI_LANGUAGE_STORAGE_KEY,
} from "../i18n";
import {
  detectLanguage,
  formatDateLocalized,
  formatNumberLocalized,
  formatPercentLocalized,
  formatValueLocalized,
  getLanguage,
  isLanguageCode,
  resolveResponseLanguage,
  type LanguageCode,
  type LanguageSetting,
} from "../lib/language";

const RESPONSE_LANGUAGE_KEY = "ai-data-analyst:response-language";
const VOICE_LANGUAGE_KEY = "ai-data-analyst:voice-language";

function readUiLanguage(): LanguageCode {
  try {
    const saved = window.localStorage.getItem(UI_LANGUAGE_STORAGE_KEY);
    return isLanguageCode(saved) ? saved : "en";
  } catch {
    return "en";
  }
}

function readSetting(key: string): LanguageSetting {
  try {
    const saved = window.localStorage.getItem(key);
    if (saved === "auto") return "auto";
    return isLanguageCode(saved) ? saved : "auto";
  } catch {
    return "auto";
  }
}

interface LanguageContextValue {
  uiLanguage: LanguageCode;
  responseLanguage: LanguageSetting;
  voiceLanguage: LanguageSetting;
  locale: string;
  /** Locale used for spoken output: manual voice language, else resolved response language. */
  voiceLocale: string;
  voiceLanguageCode: LanguageCode;
  setUiLanguage: (language: LanguageCode) => Promise<void>;
  setResponseLanguage: (language: LanguageSetting) => void;
  setVoiceLanguage: (language: LanguageSetting) => void;
  resolveResponseForQuestion: (question: string) => LanguageCode;
  detectQuestionLanguage: (question: string) => LanguageCode;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatValue: (value: unknown) => string;
  formatDate: (value: unknown) => string;
  formatPercent: (fraction: number) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [uiLanguage, setUiLanguageState] = useState<LanguageCode>(readUiLanguage);
  const [responseLanguage, setResponseLanguageState] = useState<LanguageSetting>(() =>
    readSetting(RESPONSE_LANGUAGE_KEY)
  );
  const [voiceLanguage, setVoiceLanguageState] = useState<LanguageSetting>(() =>
    readSetting(VOICE_LANGUAGE_KEY)
  );

  useEffect(() => {
    let active = true;
    if (uiLanguage === "en") {
      void i18n.changeLanguage("en");
    } else {
      loadLanguageResources(uiLanguage).then(() => {
        if (active) void i18n.changeLanguage(uiLanguage);
      });
    }
    document.documentElement.lang = uiLanguage;
    return () => {
      active = false;
    };
  }, [uiLanguage]);

  const setUiLanguage = useCallback(async (language: LanguageCode) => {
    setUiLanguageState(language);
    try {
      window.localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, language);
    } catch {
      // Best-effort persistence.
    }
    await changeUiLanguage(language);
  }, []);

  const setResponseLanguage = useCallback((language: LanguageSetting) => {
    setResponseLanguageState(language);
    try {
      window.localStorage.setItem(RESPONSE_LANGUAGE_KEY, language);
    } catch {
      // Best-effort persistence.
    }
  }, []);

  const setVoiceLanguage = useCallback((language: LanguageSetting) => {
    setVoiceLanguageState(language);
    try {
      window.localStorage.setItem(VOICE_LANGUAGE_KEY, language);
    } catch {
      // Best-effort persistence.
    }
  }, []);

  const locale = getLanguage(uiLanguage).locale;
  const voiceLanguageCode: LanguageCode =
    voiceLanguage !== "auto"
      ? voiceLanguage
      : responseLanguage !== "auto"
        ? responseLanguage
        : uiLanguage;
  const voiceLocale = getLanguage(voiceLanguageCode).speechLocale;

  const value = useMemo<LanguageContextValue>(
    () => ({
      uiLanguage,
      responseLanguage,
      voiceLanguage,
      locale,
      voiceLocale,
      voiceLanguageCode,
      setUiLanguage,
      setResponseLanguage,
      setVoiceLanguage,
      resolveResponseForQuestion: (question: string) =>
        resolveResponseLanguage(responseLanguage, question),
      detectQuestionLanguage: detectLanguage,
      formatNumber: (n, options) => formatNumberLocalized(n, locale, options),
      formatValue: (v) => formatValueLocalized(v, locale),
      formatDate: (v) => formatDateLocalized(v, locale),
      formatPercent: (fraction) => formatPercentLocalized(fraction, locale),
    }),
    [
      uiLanguage,
      responseLanguage,
      voiceLanguage,
      locale,
      voiceLocale,
      voiceLanguageCode,
      setUiLanguage,
      setResponseLanguage,
      setVoiceLanguage,
    ]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error("useLanguage must be used inside LanguageProvider");
  return ctx;
}
