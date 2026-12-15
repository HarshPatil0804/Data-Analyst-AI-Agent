import { useTranslation } from "react-i18next";
import { SUPPORTED_LANGUAGES, isLanguageCode, type LanguageCode } from "../lib/language";
import { useLanguage } from "../contexts/LanguageContext";

interface LanguageSelectorProps {
  kind: "ui" | "response" | "voice";
  className?: string;
  compact?: boolean;
}

export function LanguageSelector({ kind, className = "", compact = false }: LanguageSelectorProps) {
  const { t } = useTranslation();
  const {
    uiLanguage,
    responseLanguage,
    voiceLanguage,
    setUiLanguage,
    setResponseLanguage,
    setVoiceLanguage,
  } = useLanguage();

  const value =
    kind === "ui" ? uiLanguage : kind === "response" ? responseLanguage : voiceLanguage;

  const labelKey =
    kind === "ui" ? "lang.ui" : kind === "response" ? "lang.response" : "lang.voice";

  function handleChange(next: string) {
    if (kind === "ui") {
      if (isLanguageCode(next)) void setUiLanguage(next);
      return;
    }
    if (next === "auto") {
      if (kind === "response") setResponseLanguage("auto");
      else setVoiceLanguage("auto");
      return;
    }
    if (isLanguageCode(next)) {
      if (kind === "response") setResponseLanguage(next);
      else setVoiceLanguage(next);
    }
  }

  return (
    <label
      className={`flex items-center gap-1.5 text-xs text-[var(--color-text-muted)] ${className}`}
      title={t(labelKey)}
    >
      {!compact && <span className="whitespace-nowrap">{t(labelKey)}</span>}
      <select
        aria-label={t(labelKey)}
        value={value}
        onChange={(e) => handleChange(e.target.value)}
        className="clay-inset px-2 py-1.5 text-xs text-[var(--color-text)] bg-[var(--color-surface)] max-w-[8.5rem]"
      >
        {kind !== "ui" && <option value="auto">{t("lang.auto")}</option>}
        {SUPPORTED_LANGUAGES.map((language) => (
          <option key={language.code} value={language.code}>
            {language.nativeName}
          </option>
        ))}
      </select>
    </label>
  );
}
