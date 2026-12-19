import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  createRecognition,
  grantSpeechConsent,
  hasSpeechConsent,
  isSpeechRecognitionSupported,
  notifyRecordingStarted,
  speechEvents,
  stopSpeech,
  type RecognitionController,
  type SpeechErrorCode,
} from "../lib/speech";

interface VoiceInputButtonProps {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  locale: string;
}

function errorKey(code: SpeechErrorCode): string {
  switch (code) {
    case "permission-denied":
      return "voice.permissionDenied";
    case "no-speech":
      return "voice.noSpeech";
    case "language-not-supported":
      return "voice.languageUnsupported";
    case "network":
      return "voice.error";
    default:
      return "voice.error";
  }
}

export function VoiceInputButton({ value, onChange, disabled = false, locale }: VoiceInputButtonProps) {
  const { t } = useTranslation();
  const [listening, setListening] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [showConsent, setShowConsent] = useState(false);
  const recognitionRef = useRef<RecognitionController | null>(null);
  const consentDialogRef = useRef<HTMLDivElement | null>(null);
  const consentDenyRef = useRef<HTMLButtonElement | null>(null);
  const baseValueRef = useRef("");
  const gotResultRef = useRef(false);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    function handleSpeechStart() {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
        setListening(false);
        onChangeRef.current(baseValueRef.current);
      }
    }
    speechEvents.addEventListener("speech-start", handleSpeechStart);
    return () => {
      speechEvents.removeEventListener("speech-start", handleSpeechStart);
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!showConsent) return;
    const previous = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => consentDenyRef.current?.focus(), 0);
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setShowConsent(false);
        return;
      }
      if (event.key !== "Tab") return;
      const root = consentDialogRef.current;
      if (!root) return;
      const items = [...root.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      )].filter((el) => !el.hasAttribute("disabled"));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown);
      previous?.focus?.();
    };
  }, [showConsent]);

  function mergeTranscript(text: string): string {
    const base = baseValueRef.current.trim();
    const next = text.trim();
    if (!base) return next;
    if (!next) return base;
    return `${base} ${next}`;
  }

  function beginRecognition() {
    if (!isSpeechRecognitionSupported()) {
      setStatus(t("voice.unsupported"));
      return;
    }
    if (recognitionRef.current) return;
    stopSpeech();
    notifyRecordingStarted();
    baseValueRef.current = value;
    gotResultRef.current = false;
    setStatus(null);

    const controller = createRecognition(locale, {
      onStart: () => setListening(true),
      onResult: ({ finalText, interimText }) => {
        const text = finalText || interimText;
        if (!text) return;
        gotResultRef.current = true;
        onChangeRef.current(mergeTranscript(text));
      },
      onError: (code) => {
        if (code === "aborted") return;
        setStatus(t(errorKey(code)));
        if (code === "no-speech" && !gotResultRef.current) {
          onChangeRef.current(baseValueRef.current);
        }
      },
      onEnd: () => {
        recognitionRef.current = null;
        setListening(false);
        if (!gotResultRef.current) onChangeRef.current(baseValueRef.current);
      },
    });

    if (!controller) {
      setStatus(t("voice.unsupported"));
      return;
    }
    recognitionRef.current = controller;
    setListening(true);
    try {
      controller.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setStatus(t("voice.error"));
    }
  }

  function handleClick() {
    if (disabled) return;
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    if (!isSpeechRecognitionSupported()) {
      setStatus(t("voice.unsupported"));
      return;
    }
    if (!hasSpeechConsent()) {
      setShowConsent(true);
      return;
    }
    beginRecognition();
  }

  function cancelRecording() {
    try {
      recognitionRef.current?.abort();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setListening(false);
    onChange(baseValueRef.current);
    setStatus(null);
  }

  function allowSpeech() {
    grantSpeechConsent();
    setShowConsent(false);
    beginRecognition();
  }

  const supported = isSpeechRecognitionSupported();

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={handleClick}
        disabled={disabled}
        aria-pressed={listening}
        aria-label={listening ? t("voice.stop") : t("voice.mic")}
        title={
          supported
            ? `${t("voice.mic")} — ${t("voice.externalNotice")}`
            : t("voice.unsupported")
        }
        className={`clay clay-pressable flex items-center justify-center h-10 w-10 shrink-0 disabled:opacity-40 disabled:pointer-events-none ${
          listening
            ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
            : "text-[var(--color-text-muted)] hover:text-[var(--color-accent)]"
        } ${!supported ? "opacity-50" : ""}`}
        style={{ borderRadius: 9999 }}
      >
        {listening ? (
          <span className="h-3 w-3 rounded-full bg-red-500 animate-pulse" aria-hidden="true" />
        ) : (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="9" y="3" width="6" height="11" rx="3" stroke="currentColor" strokeWidth="1.75" />
            <path
              d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21M8.5 21h7"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
            />
          </svg>
        )}
      </button>

      {listening && (
        <>
          <span className="text-[11px] text-red-700 dark:text-red-300 whitespace-nowrap" role="status">
            {t("voice.recording")}
          </span>
          <button
            type="button"
            onClick={cancelRecording}
            aria-label={t("voice.cancel", { defaultValue: "Cancel recording" })}
            title={t("voice.cancel", { defaultValue: "Cancel recording" })}
            className="text-xs text-[var(--color-text-muted)] hover:text-red-500 px-1"
          >
            ×
          </button>
        </>
      )}

      {status && (
        <span className="text-[11px] text-[var(--color-text-muted)] max-w-[12rem]" role="status">
          {status}
        </span>
      )}

      {showConsent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
          role="presentation"
          onClick={() => setShowConsent(false)}
        >
          <div
            ref={consentDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="voice-consent-title"
            className="clay p-6 max-w-md w-full flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <p id="voice-consent-title" className="font-semibold text-[var(--color-text)]">
              {t("voice.consentTitle")}
            </p>
            <p className="text-sm text-[var(--color-text-muted)] leading-relaxed">
              {t("voice.consentBody")}
            </p>
            <div className="flex items-center justify-end gap-2 flex-wrap">
              <button
                ref={consentDenyRef}
                type="button"
                onClick={() => setShowConsent(false)}
                className="clay clay-pressable px-3 py-2 text-xs font-medium text-[var(--color-text)]"
              >
                {t("voice.consentDeny")}
              </button>
              <button
                type="button"
                onClick={allowSpeech}
                className="clay clay-pressable clay-solid-accent text-white px-3 py-2 text-xs font-semibold"
              >
                {t("voice.consentAccept")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
