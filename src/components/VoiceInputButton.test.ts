import { describe, it, expect, vi, afterEach, beforeAll } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import "../i18n";
import { VoiceInputButton } from "./VoiceInputButton";
import { hasSpeechConsent, SPEECH_CONSENT_STORAGE_KEY } from "../lib/speech";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

class MockRecognition {
  static instance: MockRecognition | null = null;
  lang = "";
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  processLocales?: boolean;
  started = false;
  stopped = false;
  aborted = false;
  onstart: (() => void) | null = null;
  onresult: ((event: { results: Array<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  constructor() {
    MockRecognition.instance = this;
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
  delete (window as unknown as Record<string, unknown>).SpeechRecognition;
  delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  window.localStorage.removeItem(SPEECH_CONSENT_STORAGE_KEY);
  MockRecognition.instance = null;
});

async function renderButton(onChange: (next: string) => void) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      React.createElement(VoiceInputButton, {
        value: "show",
        onChange,
        locale: "en-US",
      })
    );
  });
  return container;
}

function click(el: Element) {
  el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

describe("VoiceInputButton", () => {
  it("explains when speech recognition is unsupported", async () => {
    const onChange = vi.fn();
    const el = await renderButton(onChange);
    const mic = el.querySelector('button[aria-label="Ask by voice"]')!;
    await act(async () => click(mic));
    expect(el.textContent).toContain("Speech recognition is not supported");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("requires explicit consent before starting recognition", async () => {
    Object.defineProperty(window, "SpeechRecognition", { configurable: true, value: MockRecognition });
    const onChange = vi.fn();
    const el = await renderButton(onChange);
    const mic = el.querySelector('button[aria-label="Ask by voice"]')!;
    await act(async () => click(mic));
    expect(el.querySelector('[role="dialog"]')).not.toBeNull();
    expect(MockRecognition.instance).toBeNull();

    const allow = [...el.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Allow voice input")
    )!;
    await act(async () => click(allow));
    expect(hasSpeechConsent()).toBe(true);
    expect(MockRecognition.instance?.started).toBe(true);
    expect(MockRecognition.instance?.lang).toBe("en-US");
  });

  it("focuses the deny action, closes consent with Escape and restores focus", async () => {
    Object.defineProperty(window, "SpeechRecognition", { configurable: true, value: MockRecognition });
    const el = await renderButton(vi.fn());
    const mic = el.querySelector('button[aria-label="Ask by voice"]') as HTMLButtonElement;
    mic.focus();
    await act(async () => click(mic));
    const dialog = el.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    const deny = dialog!.querySelector("button") as HTMLButtonElement;
    expect(document.activeElement).toBe(deny);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(mic);
  });

  it("updates editable transcript with interim and final text", async () => {
    Object.defineProperty(window, "SpeechRecognition", { configurable: true, value: MockRecognition });
    window.localStorage.setItem(SPEECH_CONSENT_STORAGE_KEY, "1");
    const onChange = vi.fn();
    const el = await renderButton(onChange);
    const mic = el.querySelector('button[aria-label="Ask by voice"]')!;
    await act(async () => click(mic));
    const rec = MockRecognition.instance!;

    await act(async () => {
      rec.onresult?.({ results: [{ isFinal: false, 0: { transcript: "revenue" } }] });
    });
    expect(onChange).toHaveBeenLastCalledWith("show revenue");

    await act(async () => {
      rec.onresult?.({ results: [{ isFinal: true, 0: { transcript: "revenue by region" } }] });
    });
    expect(onChange).toHaveBeenLastCalledWith("show revenue by region");
    expect(rec.started).toBe(true);
  });

  it("handles permission denial and supports cancel", async () => {
    Object.defineProperty(window, "SpeechRecognition", { configurable: true, value: MockRecognition });
    window.localStorage.setItem(SPEECH_CONSENT_STORAGE_KEY, "1");
    const onChange = vi.fn();
    const el = await renderButton(onChange);
    const mic = el.querySelector('button[aria-label="Ask by voice"]')!;
    await act(async () => click(mic));
    const rec = MockRecognition.instance!;
    await act(async () => rec.onerror?.({ error: "not-allowed" }));
    expect(el.textContent).toContain("Microphone permission was denied");

    await act(async () => {
      const cancel = el.querySelector('button[aria-label="Cancel recording"]');
      if (cancel) click(cancel);
    });
    expect(rec.aborted).toBe(true);
    expect(onChange).toHaveBeenLastCalledWith("show");
  });
});
