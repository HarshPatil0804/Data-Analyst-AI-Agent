import { describe, expect, it } from "vitest";
import { prepareSpeechText, marathiIntegerWords } from "./speechText";

describe("Marathi speech text preparation", () => {
  it("preserves the five required Marathi analytical sentences", () => {
    const sentences = [
      "एकूण महसूल पंचवीस लाख रुपये आहे.",
      "पुणे शहराचा महसूल सर्वाधिक आहे.",
      "या डेटासेटमध्ये एक हजार नऊशे सत्याहत्तर नोंदी आहेत.",
      "महसुलामध्ये बारा असामान्य मूल्ये आढळली आहेत.",
      "विभागानुसार कर्मचाऱ्यांचे विश्लेषण करा.",
    ];
    for (const sentence of sentences) {
      expect(prepareSpeechText(sentence, "mr-IN")).toBe(sentence);
    }
  });

  it("expands Indian currency, numbers, percentages, decimals and dates in Marathi", () => {
    expect(marathiIntegerWords(1977)).toBe("एक हजार नऊशे सत्याहत्तर");
    expect(marathiIntegerWords(2500000)).toBe("पंचवीस लाख");
    expect(prepareSpeechText("एकूण महसूल 25,00,000 रुपये आहे.", "mr-IN")).toBe(
      "एकूण महसूल पंचवीस लाख रुपये आहे."
    );
    expect(prepareSpeechText("₹1,23,456.50 महसूल", "mr-IN")).toBe(
      "एक लाख तेवीस हजार चारशे छप्पन्न रुपये पन्नास पैसे महसूल"
    );
    expect(prepareSpeechText("वाढ 12.5% आहे.", "mr-IN")).toBe(
      "वाढ बारा दशांश पाच टक्के आहे."
    );
    expect(prepareSpeechText("अहवाल 2025-01-15 रोजी", "mr-IN")).toBe(
      "अहवाल पंधरा जानेवारी दोन हजार पंचवीस रोजी"
    );
    expect(prepareSpeechText("या डेटासेटमध्ये 1,977 नोंदी आहेत.", "mr-IN")).toBe(
      "या डेटासेटमध्ये एक हजार नऊशे सत्याहत्तर नोंदी आहेत."
    );
  });

  it("handles mixed Marathi-English analytical text without dropping terms", () => {
    const speech = prepareSpeechText("Revenue 12.5% आणि 1,977 rows, median IQR.", "mr-IN");
    expect(speech).toContain("Revenue");
    expect(speech).toContain("बारा दशांश पाच टक्के");
    expect(speech).toContain("एक हजार नऊशे सत्याहत्तर");
    expect(speech).toContain("rows");
    expect(speech).toContain("median IQR");
  });

  it("leaves other languages and markdown stripping unchanged", () => {
    expect(prepareSpeechText("Revenue is **₹25,00,000**", "en-US")).toBe(
      "Revenue is ₹25,00,000"
    );
    expect(prepareSpeechText("Total is 45%", "hi-IN")).toBe("Total is 45%");
  });
});
