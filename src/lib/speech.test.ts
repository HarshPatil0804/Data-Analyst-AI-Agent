import { describe, it, expect, vi, afterEach } from "vitest";
import {
  createRecognition,
  filterVoicesForLocale,
  grantSpeechConsent,
  hasSpeechConsent,
  isSpeechRecognitionSupported,
  mapSpeechError,
  notifyRecordingStarted,
  pauseSpeech,
  pickVoice,
  resumeSpeech,
  speak,
  stopSpeech,
  subscribeVoicesChanged,
  voicesForLocale,
  SPEECH_CONSENT_STORAGE_KEY,
} from "./speech";

type RecognitionInstance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocales?: boolean;
  started: boolean;
  stopped: boolean;
  aborted: boolean;
  onstart: (() => void) | null;
  onresult: ((event: { results: Array<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

let lastRecognition: RecognitionInstance | null = null;

class MockSpeechRecognition implements RecognitionInstance {
  lang = "";
  continuous = false;
  interimResults = false;
  maxAlternatives = 30;
  processLocales?: boolean;
  started = false;
  stopped = false;
  aborted = false;
  onstart: (() => void) | null = null;
  onresult: RecognitionInstance["onresult"] = null;
  onerror: RecognitionInstance["onerror"] = null;
  onend: (() => void) | null = null;
  constructor() {
    lastRecognition = this;
  }
  start() {
    this.started = true;
    this.onstart?.();
  }
  stop() {
    this.stopped = true;
    this.onend?.();
  }
  abort() {
    this.aborted = true;
    this.onend?.();
  }
}

class MockUtterance {
  text: string;
  lang = "";
  voice: SpeechSynthesisVoice | null = null;
  rate = 1;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

function voice(name: string, lang: string, localService = false): SpeechSynthesisVoice {
  return {
    name,
    lang,
    voiceURI: name,
    localService,
    default: false,
  } as SpeechSynthesisVoice;
}

const VOICES = [
  voice("English US", "en-US", true),
  voice("English UK", "en-GB", false),
  voice("Hindi", "hi-IN", true),
];

const MARATHI_VOICES = [
  voice("Marathi Generic", "mr", false),
  voice("Marathi India", "mr-IN", true),
  voice("Hindi", "hi-IN", true),
  voice("English India", "en-IN", true),
];

function installSpeechSynthesisMock() {
  const synth = {
    speaking: false,
    pending: false,
    paused: false,
    spoken: [] as MockUtterance[],
    pausedCalls: 0,
    resumedCalls: 0,
    cancelCalls: 0,
    voices: VOICES,
    listeners: new Set<() => void>(),
    getVoices: () => synth.voices,
    speak: (u: MockUtterance) => {
      synth.spoken.push(u);
      synth.speaking = true;
    },
    pause: () => {
      synth.paused = true;
      synth.pausedCalls += 1;
    },
    resume: () => {
      synth.paused = false;
      synth.resumedCalls += 1;
    },
    cancel: () => {
      synth.cancelCalls += 1;
      synth.speaking = false;
      synth.pending = false;
      synth.paused = false;
    },
    addEventListener: (event: string, cb: () => void) => {
      if (event === "voiceschanged") synth.listeners.add(cb);
    },
    removeEventListener: (event: string, cb: () => void) => {
      if (event === "voiceschanged") synth.listeners.delete(cb);
    },
  };
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: synth });
  Object.defineProperty(window, "SpeechSynthesisUtterance", {
    configurable: true,
    value: MockUtterance,
  });
  return synth;
}

afterEach(() => {
  vi.restoreAllMocks();
  delete (window as unknown as Record<string, unknown>).SpeechRecognition;
  delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  try {
    window.localStorage.removeItem(SPEECH_CONSENT_STORAGE_KEY);
  } catch {
    // ignore
  }
});

describe("speech recognition wrapper", () => {
  it("reports unsupported when no constructor exists", () => {
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    expect(isSpeechRecognitionSupported()).toBe(false);
    expect(createRecognition("en-US", {})).toBeNull();
  });

  it("configures locale, interim results and on-device hint", () => {
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: MockSpeechRecognition,
    });
    expect(isSpeechRecognitionSupported()).toBe(true);
    const ctrl = createRecognition("hi-IN", {});
    expect(ctrl).not.toBeNull();
    expect(lastRecognition?.lang).toBe("hi-IN");
    expect(lastRecognition?.continuous).toBe(false);
    expect(lastRecognition?.interimResults).toBe(true);
    expect(lastRecognition?.processLocales).toBe(true);
    ctrl!.start();
    expect(lastRecognition?.started).toBe(true);
    ctrl!.stop();
    expect(lastRecognition?.stopped).toBe(true);
    ctrl!.abort();
    expect(lastRecognition?.aborted).toBe(true);
  });

  it("configures Marathi locale mr-IN and preserves Devanagari and mixed transcripts", () => {
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: MockSpeechRecognition,
    });
    const onResult = vi.fn();
    createRecognition("mr-IN", { onResult });
    expect(lastRecognition?.lang).toBe("mr-IN");
    lastRecognition!.onresult?.({
      results: [
        {
          isFinal: true,
          0: { transcript: "एकूण महसूल revenue kiti आहे?" },
        },
      ],
    });
    expect(onResult).toHaveBeenCalledWith({
      finalText: "एकूण महसूल revenue kiti आहे?",
      interimText: "",
    });
  });

  it("passes interim and final transcript text without submitting", () => {
    Object.defineProperty(window, "SpeechRecognition", {
      configurable: true,
      value: MockSpeechRecognition,
    });
    const onResult = vi.fn();
    const onError = vi.fn();
    const onEnd = vi.fn();
    createRecognition("en-US", { onResult, onError, onEnd });
    lastRecognition!.onstart?.();
    lastRecognition!.onresult?.({
      results: [{ isFinal: false, 0: { transcript: "total reven" } }],
    });
    expect(onResult).toHaveBeenLastCalledWith({ finalText: "", interimText: "total reven" });

    lastRecognition!.onresult?.({
      results: [
        { isFinal: false, 0: { transcript: "ignored" } },
        { isFinal: true, 0: { transcript: "total revenue by region" } },
      ],
    });
    expect(onResult).toHaveBeenLastCalledWith({
      finalText: "total revenue by region",
      interimText: "ignored",
    });
    lastRecognition!.onerror?.({ error: "not-allowed" });
    expect(onError).toHaveBeenCalledWith("permission-denied");
    lastRecognition!.onend?.();
    expect(onEnd).toHaveBeenCalled();
  });

  it("maps all common speech errors", () => {
    expect(mapSpeechError("not-allowed")).toBe("permission-denied");
    expect(mapSpeechError("service-not-allowed")).toBe("permission-denied");
    expect(mapSpeechError("no-speech")).toBe("no-speech");
    expect(mapSpeechError("language-not-supported")).toBe("language-not-supported");
    expect(mapSpeechError("network")).toBe("network");
    expect(mapSpeechError("aborted")).toBe("aborted");
    expect(mapSpeechError("something-else")).toBe("unknown");
  });

  it("stores explicit speech consent", () => {
    expect(hasSpeechConsent()).toBe(false);
    grantSpeechConsent();
    expect(hasSpeechConsent()).toBe(true);
  });
});

describe("speech synthesis wrapper", () => {
  it("detects Marathi voices by mr-IN and mr and never substitutes Hindi or English", () => {
    expect(filterVoicesForLocale(MARATHI_VOICES, "mr-IN").map((v) => v.name)).toEqual([
      "Marathi India",
      "Marathi Generic",
    ]);
    expect(filterVoicesForLocale(MARATHI_VOICES, "mr").map((v) => v.name)).toEqual([
      "Marathi Generic",
      "Marathi India",
    ]);
    expect(pickVoice("mr-IN", undefined, MARATHI_VOICES)?.name).toBe("Marathi India");
    expect(filterVoicesForLocale(VOICES, "mr-IN")).toEqual([]);
    expect(pickVoice("mr-IN", undefined, VOICES)).toBeNull();
  });

  it("speaks Marathi with a Marathi voice and expands numeric text", () => {
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: undefined });
    const synth = installSpeechSynthesisMock();
    synth.voices = MARATHI_VOICES;
    const started = speak({
      text: "एकूण महसूल 25,00,000 रुपये आहे.",
      locale: "mr-IN",
    });
    expect(started).toBe(true);
    expect(synth.spoken).toHaveLength(1);
    expect(synth.spoken[0].lang).toBe("mr-IN");
    expect(synth.spoken[0].voice?.name).toBe("Marathi India");
    expect(synth.spoken[0].text).toContain("पंचवीस लाख रुपये");
  });

  it("filters voices by primary language and prefers exact region and local voices", () => {
    expect(filterVoicesForLocale(VOICES, "en-US").map((v) => v.name)).toEqual([
      "English US",
      "English UK",
    ]);
    expect(filterVoicesForLocale(VOICES, "hi-IN").map((v) => v.name)).toEqual(["Hindi"]);
    expect(filterVoicesForLocale(VOICES, "ta-IN")).toEqual([]);
    expect(pickVoice("en-US", undefined, VOICES)?.name).toBe("English US");
    expect(pickVoice("en-US", "English UK", VOICES)?.name).toBe("English UK");
    expect(pickVoice("ta-IN", undefined, VOICES)).toBeNull();
  });

  it("speaks with a matching voice and applies rate", () => {
    const synth = installSpeechSynthesisMock();
    const onStart = vi.fn();
    const onEnd = vi.fn();
    const started = speak({
      text: "## Total\nRevenue is **1,100.50**",
      locale: "en-US",
      rate: 1.5,
      onStart,
      onEnd,
    });
    expect(started).toBe(true);
    expect(synth.spoken).toHaveLength(1);
    const utterance = synth.spoken[0];
    expect(utterance.lang).toBe("en-US");
    expect(utterance.voice?.name).toBe("English US");
    expect(utterance.rate).toBe(1.5);
    expect(utterance.text).not.toContain("##");
    expect(utterance.text).toContain("1,100.50");
    utterance.onstart?.();
    utterance.onend?.();
    expect(onStart).toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalled();
  });

  it("does not substitute an incorrect language voice", () => {
    const synth = installSpeechSynthesisMock();
    const onError = vi.fn();
    const started = speak({ text: "Hola", locale: "ta-IN", onError });
    expect(started).toBe(false);
    expect(onError).toHaveBeenCalledWith("no-voice");
    expect(synth.spoken).toHaveLength(0);
  });

  it("supports pause, resume, stop and voiceschanged listeners", () => {
    const synth = installSpeechSynthesisMock();
    speak({ text: "Hello", locale: "en-US" });
    pauseSpeech();
    expect(synth.pausedCalls).toBe(1);
    resumeSpeech();
    expect(synth.resumedCalls).toBe(1);
    stopSpeech();
    expect(synth.cancelCalls).toBeGreaterThanOrEqual(1);
    expect(voicesForLocale("hi-IN").map((v) => v.name)).toEqual(["Hindi"]);

    const listener = vi.fn();
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: synth });
    const unsubscribe = subscribeVoicesChanged(listener);
    for (const cb of synth.listeners) cb();
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(synth.listeners.size).toBe(0);
  });

  it("stops playback when recording starts", () => {
    const synth = installSpeechSynthesisMock();
    speak({ text: "Hello", locale: "en-US" });
    notifyRecordingStarted();
    expect(synth.cancelCalls).toBeGreaterThanOrEqual(1);
  });
});
