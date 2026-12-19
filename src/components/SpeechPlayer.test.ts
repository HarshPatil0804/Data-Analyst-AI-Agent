import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import "../i18n";
import { LanguageProvider } from "../contexts/LanguageContext";
import { SpeechPlayer } from "./SpeechPlayer";
import {
  SPEECH_CONSENT_STORAGE_KEY,
  TTS_AUTO_PLAY_KEY,
  TTS_RATE_KEY,
  TTS_VOICE_KEY,
} from "../lib/speech";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

function makeVoice(name: string, lang: string, localService = true): SpeechSynthesisVoice {
  return { name, lang, voiceURI: name, localService, default: false } as SpeechSynthesisVoice;
}

interface SynthMock {
  voices: SpeechSynthesisVoice[];
  spoken: MockUtterance[];
  paused: boolean;
  pausedCalls: number;
  resumedCalls: number;
  cancelCalls: number;
  listeners: Set<() => void>;
  getVoices: () => SpeechSynthesisVoice[];
  speak: (utterance: MockUtterance) => void;
  pause: () => void;
  resume: () => void;
  cancel: () => void;
  addEventListener: (event: string, callback: () => void) => void;
  removeEventListener: (event: string, callback: () => void) => void;
}

function installSynth(initialVoices: SpeechSynthesisVoice[]): SynthMock {
  const synth: SynthMock = {
    voices: initialVoices,
    spoken: [],
    paused: false,
    pausedCalls: 0,
    resumedCalls: 0,
    cancelCalls: 0,
    listeners: new Set<() => void>(),
    getVoices: () => synth.voices,
    speak: (utterance: MockUtterance) => {
      synth.spoken.push(utterance);
      utterance.onstart?.();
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
      synth.paused = false;
    },
    addEventListener: (event: string, callback: () => void) => {
      if (event === "voiceschanged") synth.listeners.add(callback);
    },
    removeEventListener: (event: string, callback: () => void) => {
      if (event === "voiceschanged") synth.listeners.delete(callback);
    },
  };
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: synth });
  Object.defineProperty(window, "SpeechSynthesisUtterance", {
    configurable: true,
    value: MockUtterance,
  });
  return synth;
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
  });
});

afterEach(async () => {
  if (root) {
    await act(async () => root!.unmount());
    root = null;
  }
  container?.remove();
  container = null;
  for (const key of [
    SPEECH_CONSENT_STORAGE_KEY,
    TTS_AUTO_PLAY_KEY,
    TTS_RATE_KEY,
    TTS_VOICE_KEY,
    "ai-data-analyst:response-language",
    "ai-data-analyst:voice-language",
    "ai-data-analyst:ui-language",
  ]) {
    window.localStorage.removeItem(key);
  }
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function renderPlayer(text: string) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(SpeechPlayer, { text })
      )
    );
  });
  return container;
}

function click(element: Element) {
  element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

describe("SpeechPlayer Marathi voice handling", () => {
  it("discovers Marathi voices asynchronously and autoplays with mr-IN, never Hindi/English", async () => {
    window.localStorage.setItem(TTS_AUTO_PLAY_KEY, "true");
    const synth = installSynth([
      makeVoice("English US", "en-US", true),
      makeVoice("Hindi", "hi-IN", true),
    ]);
    const el = await renderPlayer("पुणे शहराचा महसूल सर्वाधिक आहे.");
    expect(synth.spoken).toHaveLength(0);

    await act(async () => {
      synth.voices = [
        ...synth.voices,
        makeVoice("Marathi Generic", "mr", false),
        makeVoice("Marathi India", "mr-IN", true),
      ];
      for (const listener of synth.listeners) listener();
    });

    expect(synth.spoken).toHaveLength(1);
    expect(synth.spoken[0].lang).toBe("mr-IN");
    expect(synth.spoken[0].voice?.name).toBe("Marathi India");
    expect(synth.spoken[0].text).toContain("पुणे शहराचा महसूल सर्वाधिक आहे.");
    const select = el.querySelector("select") as HTMLSelectElement;
    expect(select.value).toBe("Marathi India");
    expect([...select.options].map((o) => o.textContent).join("|")).toContain("Marathi");
  });

  it("shows an unavailable-voice message instead of substituting Hindi or English", async () => {
    window.localStorage.setItem("ai-data-analyst:response-language", "mr");
    const synth = installSynth([
      makeVoice("English US", "en-US", true),
      makeVoice("Hindi", "hi-IN", true),
    ]);
    const el = await renderPlayer("पुणे शहराचा महसूल सर्वाधिक आहे.");
    const play = el.querySelector('button[aria-label="Play answer"]')!;
    await act(async () => click(play));
    expect(synth.spoken).toHaveLength(0);
    expect(el.textContent).toContain("No voice is available for this language");
  });

  it("auto-detects Marathi response text when response language is automatic", async () => {
    const synth = installSynth([makeVoice("Marathi India", "mr-IN", true)]);
    const el = await renderPlayer("पुणे शहराचा महसूल सर्वाधिक आहे.");
    const play = el.querySelector('button[aria-label="Play answer"]')!;
    await act(async () => click(play));
    expect(synth.spoken).toHaveLength(1);
    expect(synth.spoken[0].lang).toBe("mr-IN");
    expect(synth.spoken[0].voice?.name).toBe("Marathi India");
  });

  it("preserves play, pause, resume, stop, replay and speed controls", async () => {
    window.localStorage.setItem("ai-data-analyst:response-language", "en");
    window.localStorage.setItem(TTS_RATE_KEY, "1.5");
    const synth = installSynth([makeVoice("English US", "en-US", true)]);
    const el = await renderPlayer("Total revenue is 1200.");
    const play = el.querySelector('button[aria-label="Play answer"]')!;
    await act(async () => click(play));
    expect(synth.spoken).toHaveLength(1);
    expect(synth.spoken[0].rate).toBe(1.5);

    const pause = el.querySelector('button[aria-label="Pause"]')!;
    await act(async () => click(pause));
    expect(synth.pausedCalls).toBe(1);
    const resume = el.querySelector('button[aria-label="Resume"]')!;
    await act(async () => click(resume));
    expect(synth.resumedCalls).toBe(1);

    const stop = el.querySelector('button[aria-label="Stop"]')!;
    await act(async () => click(stop));
    expect(synth.cancelCalls).toBeGreaterThanOrEqual(1);
    expect(el.querySelector('button[aria-label="Play answer"]')).not.toBeNull();

    const replay = el.querySelector('button[aria-label="Play answer"]')!;
    await act(async () => click(replay));
    expect(synth.spoken).toHaveLength(2);
  });
});
