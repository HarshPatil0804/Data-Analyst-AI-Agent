import { prepareSpeechText } from "./speechText";

export const SPEECH_CONSENT_STORAGE_KEY = "ai-data-analyst:speech-consent";
export const TTS_AUTO_PLAY_KEY = "ai-data-analyst:tts-autoplay";
export const TTS_RATE_KEY = "ai-data-analyst:tts-rate";
export const TTS_VOICE_KEY = "ai-data-analyst:tts-voice";

export type SpeechErrorCode =
  | "unsupported"
  | "permission-denied"
  | "no-speech"
  | "language-not-supported"
  | "network"
  | "aborted"
  | "unknown";

export interface RecognitionHandlers {
  onStart?: () => void;
  onResult?: (result: { finalText: string; interimText: string }) => void;
  onError?: (code: SpeechErrorCode) => void;
  onEnd?: () => void;
}

export interface RecognitionController {
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocales?: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onresult: ((event: RecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

interface RecognitionEventLike {
  resultIndex?: number;
  results: ArrayLike<{
    isFinal?: boolean;
    0?: { transcript?: string };
  }>;
}

type RecognitionConstructor = new () => RecognitionLike;

export function getSpeechRecognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === "function" ? (ctor as RecognitionConstructor) : null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

export function mapSpeechError(code: string | undefined): SpeechErrorCode {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "permission-denied";
    case "no-speech":
      return "no-speech";
    case "language-not-supported":
      return "language-not-supported";
    case "network":
      return "network";
    case "aborted":
      return "aborted";
    default:
      return "unknown";
  }
}

/**
 * Wraps one browser speech-recognition session. It does not submit anything;
 * callers only receive transcript text so the user can edit it first.
 */
export function createRecognition(
  locale: string,
  handlers: RecognitionHandlers
): RecognitionController | null {
  const Ctor = getSpeechRecognitionConstructor();
  if (!Ctor) return null;
  const recognition = new Ctor();
  recognition.lang = locale;
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  // Prefer on-device recognition where a browser exposes this hint.
  try {
    if ("processLocales" in recognition) recognition.processLocales = true;
  } catch {
    // Optional experimental hint only.
  }

  recognition.onstart = () => handlers.onStart?.();
  recognition.onresult = (event) => {
    let finalText = "";
    let interimText = "";
    const results = event.results ?? [];
    for (let i = 0; i < results.length; i += 1) {
      const result = results[i];
      const transcript = result?.[0]?.transcript ?? "";
      if (result?.isFinal) finalText += transcript;
      else interimText += transcript;
    }
    handlers.onResult?.({
      finalText: finalText.trim(),
      interimText: interimText.trim(),
    });
  };
  recognition.onerror = (event) => {
    handlers.onError?.(mapSpeechError(event?.error));
  };
  recognition.onend = () => handlers.onEnd?.();

  return {
    start: () => recognition.start(),
    stop: () => recognition.stop(),
    abort: () => recognition.abort(),
  };
}

export function hasSpeechConsent(): boolean {
  try {
    return window.localStorage.getItem(SPEECH_CONSENT_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function grantSpeechConsent(): void {
  try {
    window.localStorage.setItem(SPEECH_CONSENT_STORAGE_KEY, "1");
  } catch {
    // Best-effort persistence.
  }
}

function speechSynth(): SpeechSynthesis | null {
  if (typeof window === "undefined") return null;
  if (typeof window.speechSynthesis === "undefined") return null;
  if (typeof window.SpeechSynthesisUtterance === "undefined") return null;
  return window.speechSynthesis;
}

export function isSpeechSynthesisSupported(): boolean {
  return speechSynth() !== null;
}

export function getSpeechVoices(): SpeechSynthesisVoice[] {
  const synth = speechSynth();
  if (!synth) return [];
  try {
    return synth.getVoices() ?? [];
  } catch {
    return [];
  }
}

function normalizeLang(lang: string): string {
  return (lang || "").toLowerCase().replace(/_/g, "-");
}

function voiceMatchRank(voiceLang: string, target: string, primary: string): number {
  if (voiceLang === target) return 0;
  if (voiceLang === primary) return 1;
  if (voiceLang.startsWith(`${primary}-`)) return 2;
  return -1;
}

/** Returns voices whose language matches the locale, preferring the exact region. */
export function filterVoicesForLocale(
  voices: SpeechSynthesisVoice[],
  locale: string
): SpeechSynthesisVoice[] {
  const target = normalizeLang(locale);
  if (!target) return [];
  const primary = target.split("-")[0];
  return voices
    .map((voice, index) => ({
      voice,
      index,
      rank: voiceMatchRank(normalizeLang(voice.lang), target, primary),
    }))
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank || Number(b.voice.localService) - Number(a.voice.localService) || a.index - b.index)
    .map((entry) => entry.voice);
}

export function voicesForLocale(locale: string): SpeechSynthesisVoice[] {
  return filterVoicesForLocale(getSpeechVoices(), locale);
}

export function pickVoice(
  locale: string,
  voiceURI?: string,
  voices: SpeechSynthesisVoice[] = getSpeechVoices()
): SpeechSynthesisVoice | null {
  const matching = filterVoicesForLocale(voices, locale);
  if (matching.length === 0) return null;
  if (voiceURI) {
    const exact = matching.find((v) => v.voiceURI === voiceURI || v.name === voiceURI);
    if (exact) return exact;
  }
  const local = matching.find((v) => v.localService);
  return local ?? matching[0];
}

export function subscribeVoicesChanged(onChange: () => void): () => void {
  const synth = speechSynth();
  if (!synth || typeof synth.addEventListener !== "function") return () => {};
  synth.addEventListener("voiceschanged", onChange);
  return () => synth.removeEventListener("voiceschanged", onChange);
}

export interface SpeakOptions {
  text: string;
  locale: string;
  voiceURI?: string;
  rate?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (code: "unsupported" | "no-voice" | "speech-error") => void;
}

let activeSpeechText = "";

/**
 * Speaks text only when a voice matching the requested language is available.
 * It never silently substitutes a voice from another language.
 */
export function speak(options: SpeakOptions): boolean {
  const synth = speechSynth();
  if (!synth) {
    options.onError?.("unsupported");
    return false;
  }
  const voice = pickVoice(options.locale, options.voiceURI);
  if (!voice) {
    options.onError?.("no-voice");
    return false;
  }
  const text = prepareSpeechText(options.text, options.locale);
  if (!text) {
    options.onError?.("speech-error");
    return false;
  }

  synth.cancel();
  activeSpeechText = text;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = voice.lang || options.locale;
  utterance.voice = voice;
  utterance.rate = Math.min(2, Math.max(0.5, options.rate ?? 1));
  utterance.onstart = () => options.onStart?.();
  utterance.onend = () => {
    if (activeSpeechText === text) activeSpeechText = "";
    options.onEnd?.();
  };
  utterance.onerror = () => {
    if (activeSpeechText === text) activeSpeechText = "";
    options.onError?.("speech-error");
  };
  synth.speak(utterance);
  return true;
}

export function pauseSpeech(): void {
  try {
    speechSynth()?.pause();
  } catch {
    // ignore
  }
}

export function resumeSpeech(): void {
  try {
    speechSynth()?.resume();
  } catch {
    // ignore
  }
}

export function stopSpeech(): void {
  activeSpeechText = "";
  try {
    speechSynth()?.cancel();
  } catch {
    // ignore
  }
}

export function isSpeechPlaying(): boolean {
  const synth = speechSynth();
  return Boolean(synth && (synth.speaking || synth.pending));
}

export function isSpeechPaused(): boolean {
  return Boolean(speechSynth()?.paused);
}

export const speechEvents = new EventTarget();

export function notifySpeechStarted(): void {
  speechEvents.dispatchEvent(new Event("speech-start"));
}

export function notifyRecordingStarted(): void {
  stopSpeech();
  speechEvents.dispatchEvent(new Event("recording-start"));
}
