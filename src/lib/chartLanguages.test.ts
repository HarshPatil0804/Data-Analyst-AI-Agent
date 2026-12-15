import { expect, it, afterAll } from "vitest";
import i18n, { changeUiLanguage } from "../i18n";
import { localizedTweak, parseChartTweak } from "./chartTweaks";
import { allCharts } from "./chartRegistry";
import { arrowDecimal } from "./duckdb";

afterAll(() => changeUiLanguage("en"));
const commands = {
  en: "Show this as a",
  hi: "दिखाओ",
  mr: "दाखवा",
  gu: "બતાવો",
  ta: "காட்டு",
  te: "చూపు",
  bn: "দেখাও",
  kn: "ತೋರಿಸು",
  ml: "കാണിക്കുക",
  pa: "ਦਿਖਾਓ",
  es: "muestra como",
  fr: "Affichez ces données sous forme de",
};
for (const language of Object.keys(commands) as (keyof typeof commands)[]) {
  it("resolves all localized selectors and technical terms in " + language, async () => {
    await changeUiLanguage(language);
    for (const id of Object.keys(allCharts)) {
      const label = i18n.getResource(language, "translation", "chart." + id);
      expect(label).toBeTruthy();
      expect(parseChartTweak(commands[language] + " " + label), label).toEqual({ chartType: id });
    }
    expect(parseChartTweak(commands[language] + " histogram")).toEqual({ chartType: "histogram" });
  });
}
it("recognizes explicit instructions but leaves analytical questions alone", () => {
  expect(parseChartTweak("इसे हीटमैप में दिखाओ।")).toEqual({ chartType: "heatmap" });
  expect(parseChartTweak("हा डेटा बार चार्टमध्ये दाखवा.")).toEqual({ chartType: "bar" });
  expect(parseChartTweak("Convert this to a waterfall chart.")).toEqual({ chartType: "waterfall" });
  expect(parseChartTweak("Affichez ces données sous forme de graphique.")).toEqual({ chartType: "bar" });
  expect(parseChartTweak("show me sales by area")).toBeNull();
  expect(parseChartTweak("show me a histogram of revenue")).toBeNull();
});
it("preserves Arrow signs, scales and large integers", () => {
  expect(arrowDecimal(Uint32Array.of(12, 0, 0, 0), 0)).toBe(12);
  expect(arrowDecimal(Uint32Array.of(0xffffffff, 0xffffffff, 0xffffffff, 0xffffffff), 2)).toBe("-0.01");
  expect(arrowDecimal(Uint32Array.of(1, 0, 1, 0), 0)).toBe("18446744073709551617");
});
it("understands native chart names without changing the English UI", async () => {
  await changeUiLanguage("en");
  expect(await localizedTweak("સમાંતર નિર્દેશાંક બતાવો")).toEqual({ chartType: "parallel" });
  expect(await localizedTweak("muestra barras apiladas")).toEqual({ chartType: "stackedBar" });
  expect(await localizedTweak("Affichez les chandeliers")).toEqual({ chartType: "candlestick" });
  expect(i18n.language).toBe("en");
  expect(parseChartTweak("show me the area of Paris")).toBeNull();
});
