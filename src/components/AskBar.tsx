import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { VoiceInputButton } from "./VoiceInputButton";
import { useLanguage } from "../contexts/LanguageContext";

interface AskBarProps {
  onAsk: (question: string) => void;
  isBusy: boolean;
  cooldownUntil?: number;
}

export function AskBar({ onAsk, isBusy, cooldownUntil = 0 }: AskBarProps) {
  const { t } = useTranslation();
  const { voiceLocale } = useLanguage();
  const [value, setValue] = useState("");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [cooldownUntil]);

  const cooling = cooldownUntil > now;
  const secondsLeft = cooling ? Math.max(1, Math.ceil((cooldownUntil - now) / 1000)) : 0;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!value.trim() || isBusy || cooling) return;
    onAsk(value.trim());
  }

  return (
    <form onSubmit={handleSubmit} className="clay p-4 w-full flex flex-col sm:flex-row gap-3">
      <div className="flex-1 min-w-0 flex items-center gap-2">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={t("tool.askPlaceholder")}
          disabled={isBusy || cooling}
          className="clay-inset flex-1 min-w-0 px-4 py-3 text-sm text-[var(--color-text)] disabled:opacity-50"
        />
        <VoiceInputButton
          value={value}
          onChange={setValue}
          disabled={isBusy || cooling}
          locale={voiceLocale}
        />
      </div>
      <button
        type="submit"
        disabled={isBusy || cooling || !value.trim()}
        className="clay clay-pressable clay-solid-accent text-white text-sm font-medium px-5 py-3 whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none"
      >
        {isBusy
          ? t("tool.thinking")
          : cooling
            ? t("tool.wait", { seconds: secondsLeft })
            : t("tool.ask")}
      </button>
    </form>
  );
}
