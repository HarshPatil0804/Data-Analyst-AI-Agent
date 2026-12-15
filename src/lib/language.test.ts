import { describe, it, expect } from "vitest";
import {
  SUPPORTED_LANGUAGES,
  detectLanguage,
  resolveResponseLanguage,
  formatValueLocalized,
  formatDateLocalized,
  formatPercentLocalized,
  stripMarkdownForSpeech,
} from "./language";

describe("supported languages", () => {
  it("has all 12 required languages with native names", () => {
    expect(SUPPORTED_LANGUAGES.map((l) => l.code).sort()).toEqual(
      ["bn", "en", "es", "fr", "gu", "hi", "kn", "ml", "mr", "pa", "ta", "te"].sort()
    );
    expect(SUPPORTED_LANGUAGES.find((l) => l.code === "hi")?.nativeName).toBe("हिन्दी");
    expect(SUPPORTED_LANGUAGES.find((l) => l.code === "ta")?.nativeName).toBe("தமிழ்");
  });
});

describe("language detection", () => {
  it("detects native scripts", () => {
    expect(detectLanguage("क्षेत्र के अनुसार कुल राजस्व कितना है?")).toBe("hi");
    expect(detectLanguage("प्रदेशानुसार एकूण महसूल किती आहे?")).toBe("mr");
    expect(detectLanguage("પ્રદેશ મુજબ કુલ આવક કેટલી છે?")).toBe("gu");
    expect(detectLanguage("பிரிவு வாரியாக மொத்த வருவாய் எவ்வளவு?")).toBe("ta");
    expect(detectLanguage("ప్రాంతం ప్రకారం మొత్తం ఆదాయం ఎంత?")).toBe("te");
    expect(detectLanguage("অঞ্চল অনুযায়ী মোট রাজস্ব কত?")).toBe("bn");
    expect(detectLanguage("ಪ್ರದೇಶದ ಪ್ರಕಾರ ಒಟ್ಟು ಆದಾಯ ಎಷ್ಟು?")).toBe("kn");
    expect(detectLanguage("പ്രദേശം അനുസരിച്ച് ആകെ വരുമാനം എത്ര?")).toBe("ml");
    expect(detectLanguage("ਖੇਤਰ ਅਨੁਸਾਰ ਕੁੱਲ ਆਮਦਨ ਕਿੰਨੀ ਹੈ?")).toBe("pa");
  });

  it("detects mixed and romanized questions", () => {
    expect(detectLanguage("region ka total revenue kitna hai")).toBe("hi");
    expect(detectLanguage("region madhe total revenue kiti ahe")).toBe("mr");
    expect(detectLanguage("¿Cuál es el total de ventas por región?")).toBe("es");
    expect(detectLanguage("Quel est le total des ventes par région ?")).toBe("fr");
    expect(detectLanguage("total revenue by region")).toBe("en");
  });

  it("uses manual response language over auto-detection", () => {
    expect(resolveResponseLanguage("hi", "total revenue by region")).toBe("hi");
    expect(resolveResponseLanguage("auto", "क्षेत्र के अनुसार कुल राजस्व")).toBe("hi");
  });
});

describe("regional formatting", () => {
  it("formats values with the selected locale and preserves precision", () => {
    expect(formatValueLocalized(1100.5, "en-US")).toBe("1,100.50");
    expect(formatValueLocalized(0.999999756, "en-US")).toBe("1");
    expect(formatValueLocalized(1234.5, "fr-FR")).toContain("234,5");
    expect(formatValueLocalized(1234.5, "en-US")).toBe("1,234.50");
  });

  it("formats dates and percentages with Intl", () => {
    expect(formatDateLocalized("2025-01-05", "en-US")).toContain("2025");
    expect(formatDateLocalized("2025-01-05", "hi-IN")).toContain("2025");
    expect(formatPercentLocalized(0.5, "en-US")).toBe("50%");
    expect(formatPercentLocalized(0.5, "fr-FR")).toContain("50");
  });

  it("converts markdown to speech without reading code fences", () => {
    const spoken = stripMarkdownForSpeech("## Total\n**Revenue** is `1,100.50`.\n```sql\nSELECT * FROM data\n```");
    expect(spoken).not.toContain("SELECT * FROM data");
    expect(spoken).not.toContain("##");
    expect(spoken).toContain("code block omitted");
    expect(spoken).toContain("1,100.50");
  });
});
