import { detectLanguage, type LanguageCode } from "./language";
import i18n, { loadLanguageResources } from "../i18n";
import { ALLOWED_CHART_TYPES } from "./chartConfig";

// Phase 29 — "make that a bar chart" / "sort descending" are pure display
// instructions on an answer that's already been computed. They deliberately
// never touch the LLM, the cache, or the cooldown: there's no new data to
// fetch, just a different way to show data that's already sitting in the
// last turn's result. If a question doesn't parse as a tweak, this returns
// null and the caller falls through to the normal engine pipeline —
// nothing here can accidentally swallow a real question.

export type ChartTypeOverride = Exclude<import("./llm").ChartConfig["type"], "none"> | "table";
export type SortOverride = "asc" | "desc";

export interface ChartTweak {
  chartType?: ChartTypeOverride;
  sort?: SortOverride;
}

const CHART_TYPE_PATTERNS: Array<{ pattern: RegExp; type: ChartTypeOverride }> = [
  { pattern: /\bhorizontal bar\b/, type: "horizontalBar" },
  { pattern: /\bgrouped bar\b/, type: "groupedBar" },
  { pattern: /\bstacked bar\b/, type: "stackedBar" },
  { pattern: /\barea\b/, type: "area" },
  { pattern: /\bdonut\b/, type: "donut" },
  { pattern: /\bcombination\b/, type: "combination" },
  { pattern: /\bbar\s?(chart|graph)?\b|\bhorizontal bar\b/, type: "bar" },
  { pattern: /\bline\s?(chart|graph)?\b|\btrend line\b/, type: "line" },
  { pattern: /\bpie\s?(chart|graph)?\b/, type: "pie" },
  { pattern: /\bscatter\s?(plot|chart)?\b/, type: "scatter" },
  { pattern: /\b(kpi|big number|card)\b/, type: "kpi" },
  // "table" alone is a low-collision word in this context (unlike bar/line/
  // pie, which double as ordinary English/product-name words), so it
  // doesn't need the "as a"/"view" qualifiers the others lean on.
  { pattern: /\btable\b/, type: "table" },
  // Hindi
  { pattern: /बार\s?(चार्ट|ग्राफ)?/, type: "bar" },
  { pattern: /लाइन\s?(चार्ट|ग्राफ)?/, type: "line" },
  { pattern: /पाई\s?(चार्ट|ग्राफ)?/, type: "pie" },
  { pattern: /स्कैटर|बिखराव/, type: "scatter" },
  { pattern: /तालिका|टेबल/, type: "table" },
  { pattern: /केपीआई|KPI/i, type: "kpi" },
  // Marathi
  { pattern: /बार\s?(चार्ट|आलेख)?|स्तंभ/, type: "bar" },
  { pattern: /लाइन\s?(चार्ट|आलेख)?|रेषा/, type: "line" },
  { pattern: /पाई\s?(चार्ट|आलेख)?/, type: "pie" },
  { pattern: /स्कॅटर|विखुरलेला/, type: "scatter" },
  { pattern: /तक्ता|टेबल/, type: "table" },
  { pattern: /केपीआई|KPI/i, type: "kpi" },
  // Gujarati / Tamil / Telugu / Bengali / Kannada / Malayalam / Punjabi
  { pattern: /બાર\s?(ચાર્ટ)?/, type: "bar" },
  { pattern: /લાઇન\s?(ચાર્ટ)?/, type: "line" },
  { pattern: /પાઇ\s?(ચાર્ટ)?/, type: "pie" },
  { pattern: /ટેબલ/, type: "table" },
  { pattern: /பார்\s?(சார்ட்)?|பட்டை/, type: "bar" },
  { pattern: /கோடு\s?(வரைபடம்)?|லைன்/, type: "line" },
  { pattern: /பை\s?(சார்ட்)?|வட்ட/, type: "pie" },
  { pattern: /அட்டவணை|டேபிள்/, type: "table" },
  { pattern: /బార్\s?(చార్ట్)?/, type: "bar" },
  { pattern: /లైన్\s?(చార్ట్)?/, type: "line" },
  { pattern: /పై\s?(చార్ట్)?/, type: "pie" },
  { pattern: /పట్టిక|టేబుల్/, type: "table" },
  { pattern: /বার\s?(চার্ট)?/, type: "bar" },
  { pattern: /লাইন\s?(চার্ট)?/, type: "line" },
  { pattern: /পাই\s?(চার্ট)?/, type: "pie" },
  { pattern: /টেবিল/, type: "table" },
  { pattern: /ಬಾರ್\s?(ಚಾರ್ಟ್)?/, type: "bar" },
  { pattern: /ಲೈನ್\s?(ಚಾರ್ಟ್)?/, type: "line" },
  { pattern: /ಪೈ\s?(ಚಾರ್ಟ್)?/, type: "pie" },
  { pattern: /ಕೋಷ್ಟಕ|ಟೇಬಲ್/, type: "table" },
  { pattern: /ബാർ\s?(ചാർട്ട്)?/, type: "bar" },
  { pattern: /ലൈൻ\s?(ചാർട്ട്)?/, type: "line" },
  { pattern: /പൈ\s?(ചാർട്ട്)?/, type: "pie" },
  { pattern: /പട്ടിക|ടേബിൾ/, type: "table" },
  { pattern: /ਬਾਰ\s?(ਚਾਰਟ)?/, type: "bar" },
  { pattern: /ਲਾਈਨ\s?(ਚਾਰਟ)?/, type: "line" },
  { pattern: /ਪਾਈ\s?(ਚਾਰਟ)?/, type: "pie" },
  { pattern: /ਟੇਬਲ/, type: "table" },
  // Spanish / French
  { pattern: /\b(barras?|columnas?)\b/, type: "bar" },
  { pattern: /\b(línea|linea|lineas|líneas|courbe)\b/, type: "line" },
  { pattern: /\b(circular|pastel|camembert|tarta)\b/, type: "pie" },
  { pattern: /\b(dispersión|dispersion|nuage de points)\b/, type: "scatter" },
  { pattern: /\b(tabla|tableau)\b/, type: "table" },
];

const SORT_DESC_RE =
  /\b(descending|desc|highest to lowest|biggest first|largest first|high to low)\b|अवरोही|घटते|उतरत्या|ઉતરતા|இறங்கு|అవరోహణ|ঊর্ধ্ব|ಅವರೋಹ|അവരോഹ|ਘਟਦੇ|descendente|décroissant/;
const SORT_ASC_RE =
  /\b(ascending|asc|lowest to highest|smallest first|low to high)\b|आरोही|बढ़ते|चढत्या|ચઢતા|ஏறு|ఆరోహణ|নিম্ন|ಆರೋಹ|ആരോഹ|ਵਧਦੇ|ascendente|croissant/;

/**
 * Requires an explicit "make it/show it/as a ___" framing for chart-type
 * words specifically, so a genuine data question that happens to contain
 * "bar" (a product name, say) doesn't get misread as a display tweak.
 */
const CHART_TWEAK_FRAMING_RE =
  /\b(make (it|that|this)|show (it|that|this|me)|display (it|that|this)|put (it|that|this)|turn (it|that|this)|as a|switch to|change to|view as)\b|बनाओ|दिखाओ|करो|करा|दाखवा|बनवा|બનાવો|બતાવો|செய்|காட்டு|చేయి|చూపు|করো|দেখাও|ಮಾಡು|ತೋರಿಸು|ചെയ്യുക|കാണിക്കുക|ਕਰੋ|ਦਿਖਾਓ|mostrar|muestra|affiche[rz]?|montre|convertir|convert (this|that|it)|muestrame|muéstrame|cambia|transforme/;

// Match whole terms, longest first so a calendar heatmap is never a
// correlation heatmap. Reuse the loaded UI dictionary and English labels.
function chartName(q: string, language?: LanguageCode): ChartTypeOverride | undefined {
  const names: [string, ChartTypeOverride][] = [
    ["heatmap", "heatmap"],
    ["heat map", "heatmap"],
    ["हीटमैप", "heatmap"],
    ["हीटमॅप", "heatmap"],
    ["boxplot", "boxplot"],
    ["doughnut", "donut"],
    ["combo", "combination"],
    ["themeriver", "themeRiver"],
    ["network graph", "network"],
    ["histograma", "histogram"],
    ["histogramme", "histogram"],
    ["cascade", "waterfall"],
    ["cascada", "waterfall"],
    ["हिस्टोग्राम", "histogram"],
    ["वॉटरफॉल", "waterfall"],
  ];
  for (const id of ALLOWED_CHART_TYPES) {
    const type = id === "none" ? "table" : id;
    for (const lang of new Set([language ?? i18n.language, i18n.language, "en"])) {
      const name = i18n.getResource(lang, "translation", "chart." + type);
      if (typeof name === "string") names.push([name.normalize().toLowerCase(), type]);
    }
  }
  for (const [name, type] of names.sort((a, b) => b[0].length - a[0].length)) {
    const i = q.indexOf(name);
    if (i < 0) continue;
    const word = /[\p{L}\p{M}\p{N}_]/u;
    if (!word.test(q[i - 1] ?? "") && !word.test(q[i + name.length] ?? "")) return type;
  }
  if (/^affichez ces données sous forme de graphique[.!]?$/.test(q)) return "bar";
}

// Load only a local translation chunk when the command language differs
// from the interface. The question never leaves the browser for this step.
export async function localizedTweak(question: string) {
  const q = question.normalize().toLowerCase().trim();
  if (!CHART_TWEAK_FRAMING_RE.test(q)) return parseChartTweak(q);
  const language = /affiche|montre|transforme/.test(q)
    ? "fr"
    : /muestra|mostrar|cambia|convertir/.test(q)
      ? "es"
      : detectLanguage(q);
  if (language !== "en" && language !== i18n.language) {
    try {
      await loadLanguageResources(language);
    } catch {
      return parseChartTweak(q);
    }
  }
  return parseChartTweak(q, language);
}

export function parseChartTweak(question: string, language?: LanguageCode): ChartTweak | null {
  const q = question.normalize().toLowerCase().trim();
  if (
    /\b(?:sum|average|count|sales|revenue|price|profits?|orders?|units|where|group by|top \d+|by (?!ascending|descending)\w+|chart of|table of|for (?!this|that|me)\w+)\b|बिक्री|कुल|विक्री|राजस्व|महसूल|एकूण|ventas|ventes/u.test(
      q
    )
  )
    return null;
  if (
    /^show me\b/.test(q) &&
    !/^show me (?:this |that |it )?(?:as )?(?:a |an |the )?(?:[\w-]+ ){0,2}(?:chart|graph|plot|histogram|table|heatmap|kpi|diagram|map)[.!?]?$/.test(
      q
    )
  )
    return null;
  const tweak: ChartTweak = {};

  if (/^(?:show|display|convert|switch|make)\b/.test(q)) {
    if (/\b(bubble map|geographic bubbles?)\b/.test(q)) return { chartType: "geoBubble" };
    if (/\b(geographic density|geographic heatmap|density map)\b/.test(q)) return { chartType: "geoHeatmap" };
    if (/\b(flow map|movement between locations)\b/.test(q)) return { chartType: "geoFlow" };
    if (/\b(world map|choropleth|country map)\b/.test(q)) return { chartType: "choropleth" };
  }
  if (/नक्शे पर दिखाओ|नकाशावर दाखवा/.test(q)) return { chartType: "choropleth" };
  if (CHART_TWEAK_FRAMING_RE.test(q)) {
    const name = chartName(q, language);
    if (name) tweak.chartType = name;
    else
      for (const { pattern, type } of CHART_TYPE_PATTERNS) {
        if (pattern.test(q)) {
          tweak.chartType = type;
          break;
        }
      }
  }

  if (SORT_DESC_RE.test(q)) tweak.sort = "desc";
  else if (SORT_ASC_RE.test(q)) tweak.sort = "asc";

  if (!tweak.chartType && !tweak.sort) return null;
  return tweak;
}
