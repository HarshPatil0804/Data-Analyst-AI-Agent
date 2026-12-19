import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLanguage } from "../contexts/LanguageContext";
import { detectLanguage, getLanguage } from "../lib/language";
import {
  filterVoicesForLocale,
  getSpeechVoices,
  isSpeechSynthesisSupported,
  pauseSpeech,
  pickVoice,
  resumeSpeech,
  speak,
  speechEvents,
  stopSpeech,
  subscribeVoicesChanged,
  TTS_AUTO_PLAY_KEY,
  TTS_RATE_KEY,
  TTS_VOICE_KEY,
  type SpeechErrorCode,
} from "../lib/speech";

interface SpeechPlayerProps {
  text: string;
}

type PlayerStatus = "idle" | "playing" | "paused" | "error" | "unsupported" | "novoice";

function readStoredAutoPlay(): boolean {
  try {
    return window.localStorage.getItem(TTS_AUTO_PLAY_KEY) === "true";
  } catch {
    return false;
  }
}

function readStoredRate(): number {
  try {
    const value = Number(window.localStorage.getItem(TTS_RATE_KEY));
    return Number.isFinite(value) && value >= 0.5 && value <= 2 ? value : 1;
  } catch {
    return 1;
  }
}

function readStoredVoice(): string {
  try {
    return window.localStorage.getItem(TTS_VOICE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function SpeechPlayer({ text }: SpeechPlayerProps) {
  const { t } = useTranslation();
  const { voiceLanguage, responseLanguage } = useLanguage();
  const speechLocale = useMemo(() => {
    if (voiceLanguage !== "auto") return getLanguage(voiceLanguage).speechLocale;
    if (responseLanguage !== "auto") return getLanguage(responseLanguage).speechLocale;
    return getLanguage(detectLanguage(text)).speechLocale;
  }, [voiceLanguage, responseLanguage, text]);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => getSpeechVoices());
  const [selectedVoice, setSelectedVoice] = useState<string>(readStoredVoice);
  const [rate, setRate] = useState<number>(readStoredRate);
  const [autoPlay, setAutoPlay] = useState<boolean>(readStoredAutoPlay);
  const [status, setStatus] = useState<PlayerStatus>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const lastAutoText = useRef<string>("");
  const supported = isSpeechSynthesisSupported();

  const matchingVoices = useMemo(
    () => filterVoicesForLocale(voices, speechLocale),
    [voices, speechLocale]
  );

  const activeVoice = useMemo(() => {
    if (selectedVoice && matchingVoices.some((v) => v.voiceURI === selectedVoice)) {
      return selectedVoice;
    }
    return matchingVoices[0]?.voiceURI ?? "";
  }, [matchingVoices, selectedVoice]);

  const refreshVoices = useCallback(() => {
    setVoices(getSpeechVoices());
  }, []);

  useEffect(() => {
    if (!supported) return;
    refreshVoices();
    const unsubscribe = subscribeVoicesChanged(refreshVoices);
    // Some browsers populate voices only after the first tick even when no
    // voiceschanged event is delivered; one delayed refresh covers that case.
    const timer = window.setTimeout(refreshVoices, 300);
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [supported, refreshVoices]);

  useEffect(() => {
    if (!selectedVoice) return;
    if (matchingVoices.length > 0 && !matchingVoices.some((v) => v.voiceURI === selectedVoice)) {
      setSelectedVoice("");
    }
  }, [matchingVoices, selectedVoice]);

  const stop = useCallback(() => {
    stopSpeech();
    setStatus("idle");
  }, []);

  useEffect(() => {
    function handleExternalStop() {
      stop();
    }
    speechEvents.addEventListener("recording-start", handleExternalStop);
    speechEvents.addEventListener("stop-speech", handleExternalStop);
    return () => {
      speechEvents.removeEventListener("recording-start", handleExternalStop);
      speechEvents.removeEventListener("stop-speech", handleExternalStop);
    };
  }, [stop]);

  useEffect(() => {
    return () => {
      stopSpeech();
    };
  }, []);

  const messageForError = useCallback(
    (code: SpeechErrorCode | "unsupported" | "no-voice" | "speech-error") => {
      if (code === "unsupported") return t("voice.unsupported");
      if (code === "no-voice") return t("voice.noVoice");
      return t("voice.error");
    },
    [t]
  );

  const beginSpeak = useCallback(() => {
    if (!supported) {
      setStatus("unsupported");
      setMessage(t("voice.unsupported"));
      return;
    }
    const voice = pickVoice(speechLocale, activeVoice || undefined, voices);
    if (!voice) {
      setStatus("novoice");
      setMessage(t("voice.noVoice"));
      return;
    }
    stopSpeech();
    speechEvents.dispatchEvent(new Event("speech-start"));
    const started = speak({
      text,
      locale: speechLocale,
      voiceURI: voice.voiceURI,
      rate,
      onStart: () => {
        setStatus("playing");
        setMessage(null);
      },
      onEnd: () => setStatus("idle"),
      onError: (code) => {
        const mapped: SpeechErrorCode | "no-voice" | "speech-error" =
          code === "no-voice" ? "no-voice" : code === "unsupported" ? "unsupported" : "speech-error";
        setStatus(mapped === "no-voice" ? "novoice" : mapped === "unsupported" ? "unsupported" : "error");
        setMessage(messageForError(mapped));
      },
    });
    if (!started) {
      setMessage(t("voice.noVoice"));
    }
  }, [activeVoice, messageForError, rate, supported, t, text, speechLocale, voices]);

  useEffect(() => {
    if (!autoPlay || !text || !supported) return;
    if (lastAutoText.current === text) return;
    // Do not mark the text as attempted until a matching voice exists. Voices
    // often load asynchronously after the answer text is already rendered.
    if (matchingVoices.length === 0) return;
    lastAutoText.current = text;
    beginSpeak();
  }, [autoPlay, beginSpeak, matchingVoices.length, supported, text]);

  function togglePlay() {
    if (status === "playing") {
      pauseSpeech();
      setStatus("paused");
      return;
    }
    if (status === "paused") {
      resumeSpeech();
      setStatus("playing");
      return;
    }
    beginSpeak();
  }

  function handleStop() {
    stop();
    setMessage(null);
  }

  function handleAutoPlay(next: boolean) {
    setAutoPlay(next);
    try {
      window.localStorage.setItem(TTS_AUTO_PLAY_KEY, String(next));
    } catch {
      // ignore
    }
  }

  function handleRate(next: number) {
    setRate(next);
    try {
      window.localStorage.setItem(TTS_RATE_KEY, String(next));
    } catch {
      // ignore
    }
  }

  function handleVoice(next: string) {
    setSelectedVoice(next);
    try {
      window.localStorage.setItem(TTS_VOICE_KEY, next);
    } catch {
      // ignore
    }
  }

  if (!text) return null;

  const isActive = status === "playing" || status === "paused";

  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      <button
        type="button"
        onClick={togglePlay}
        disabled={!supported}
        aria-label={
          status === "playing"
            ? t("voice.pause")
            : status === "paused"
              ? t("voice.resume")
              : t("voice.play")
        }
        title={
          supported
            ? `${t("voice.play")} — ${t("voice.externalNotice")}`
            : t("voice.unsupported")
        }
        className="clay clay-pressable flex items-center justify-center h-8 w-8 text-[var(--color-text-muted)] hover:text-[var(--color-accent)] disabled:opacity-40"
        style={{ borderRadius: 9999 }}
      >
        {status === "playing" ? (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="5" width="4" height="14" rx="1" />
            <rect x="14" y="5" width="4" height="14" rx="1" />
          </svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M7 4.5v15l12-7.5-12-7.5z" />
          </svg>
        )}
      </button>

      {isActive && (
        <button
          type="button"
          onClick={handleStop}
          aria-label={t("voice.stopSpeak")}
          title={t("voice.stopSpeak")}
          className="text-xs text-[var(--color-text-muted)] hover:text-red-500 px-1"
        >
          ■
        </button>
      )}

      <details className="relative">
        <summary
          aria-label={t("voice.settings", { defaultValue: "Voice settings" })}
          title={t("voice.settings", { defaultValue: "Voice settings" })}
          className="list-none cursor-pointer text-xs text-[var(--color-text-muted)] hover:text-[var(--color-accent)] px-1"
        >
          ⚙
        </summary>
        <div className="clay absolute left-0 top-full mt-2 z-30 w-64 p-3 flex flex-col gap-2 text-xs">
          <label className="flex items-center gap-2 text-[var(--color-text)]">
            <input
              type="checkbox"
              checked={autoPlay}
              onChange={(e) => handleAutoPlay(e.target.checked)}
            />
            {t("voice.autoPlay")}
          </label>

          <label className="flex items-center justify-between gap-2 text-[var(--color-text-muted)]">
            <span>{t("voice.speed")}</span>
            <span className="flex items-center gap-2">
              <input
                type="range"
                min={0.5}
                max={2}
                step={0.25}
                value={rate}
                onChange={(e) => handleRate(Number(e.target.value))}
                aria-label={t("voice.speed")}
              />
              <span>{rate.toFixed(2)}×</span>
            </span>
          </label>

          <label className="flex flex-col gap-1 text-[var(--color-text-muted)]">
            <span>{t("voice.voice")}</span>
            <select
              value={activeVoice}
              onChange={(e) => handleVoice(e.target.value)}
              disabled={matchingVoices.length === 0}
              className="clay-inset px-2 py-1 text-xs text-[var(--color-text)] bg-[var(--color-surface)]"
            >
              {matchingVoices.map((voice) => (
                <option key={voice.voiceURI} value={voice.voiceURI}>
                  {voice.name} ({voice.lang})
                </option>
              ))}
            </select>
          </label>

          {matchingVoices.length === 0 && (
            <p className="text-[11px] text-[var(--color-text-muted)]">{t("voice.noVoice")}</p>
          )}
          <p className="text-[11px] text-[var(--color-text-muted)]">{t("voice.externalNotice")}</p>
        </div>
      </details>

      {message && (
        <span className="text-[11px] text-[var(--color-text-muted)] max-w-[16rem]" role="status">
          {message}
        </span>
      )}
    </div>
  );
}
