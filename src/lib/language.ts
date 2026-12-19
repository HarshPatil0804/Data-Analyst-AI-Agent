import type { LanguageCode } from "./languageTypes.js";

export type { LanguageCode };

export interface LanguageOption {
  code: LanguageCode;
  nativeName: string;
  englishName: string;
  locale: string;
  speechLocale: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: "en", nativeName: "English", englishName: "English", locale: "en-US", speechLocale: "en-US" },
  { code: "hi", nativeName: "हिन्दी", englishName: "Hindi", locale: "hi-IN", speechLocale: "hi-IN" },
  { code: "mr", nativeName: "मराठी", englishName: "Marathi", locale: "mr-IN", speechLocale: "mr-IN" },
  { code: "gu", nativeName: "ગુજરાતી", englishName: "Gujarati", locale: "gu-IN", speechLocale: "gu-IN" },
  { code: "ta", nativeName: "தமிழ்", englishName: "Tamil", locale: "ta-IN", speechLocale: "ta-IN" },
  { code: "te", nativeName: "తెలుగు", englishName: "Telugu", locale: "te-IN", speechLocale: "te-IN" },
  { code: "bn", nativeName: "বাংলা", englishName: "Bengali", locale: "bn-IN", speechLocale: "bn-IN" },
  { code: "kn", nativeName: "ಕನ್ನಡ", englishName: "Kannada", locale: "kn-IN", speechLocale: "kn-IN" },
  { code: "ml", nativeName: "മലയാളം", englishName: "Malayalam", locale: "ml-IN", speechLocale: "ml-IN" },
  { code: "pa", nativeName: "ਪੰਜਾਬੀ", englishName: "Punjabi", locale: "pa-IN", speechLocale: "pa-IN" },
  { code: "es", nativeName: "Español", englishName: "Spanish", locale: "es-ES", speechLocale: "es-ES" },
  { code: "fr", nativeName: "Français", englishName: "French", locale: "fr-FR", speechLocale: "fr-FR" },
];

export const SUPPORTED_LANGUAGE_CODES = SUPPORTED_LANGUAGES.map((l) => l.code);
export type LanguageSetting = LanguageCode | "auto";

export function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === "string" && (SUPPORTED_LANGUAGE_CODES as string[]).includes(value);
}

export function getLanguage(code: LanguageCode): LanguageOption {
  return SUPPORTED_LANGUAGES.find((l) => l.code === code) ?? SUPPORTED_LANGUAGES[0];
}

const DEVANAGARI_MARATHI = [
  "आहे", "किती", "काय", "कुठले", "कुठला", "माझ्या", "तुमच्या", "दाखवा", "सरासरी",
  "एकूण", "सर्व", "सर्वाधिक", "कमी", "जास्त", "प्रदेश", "विक्री", "तारीख", "तक्ता",
  "नकाशा", "कृपया", "हवे", "आहेत", "करा", "बघा",
];
const DEVANAGARI_HINDI = [
  "क्या", "कितना", "कितने", "कुल", "राजस्व", "क्षेत्र", "बताएं", "दिखाएं", "सभी",
  "औसत", "सबसे", "अधिक", "कम", "प्रदेश", "बिक्री", "तारीख", "तालिका", "नक्शा",
  "कृपया", "है", "हैं", "का", "की", "के", "में", "से", "और", "करो", "बनाओ",
];

const HINGLISH_MARKERS = [
  "kitna", "kitne", "kitni", "kya", "kaun", "kaunsi", "batao", "bata", "dikhao",
  "dikha", "sabse", "zyada", "kam", "ka", "ki", "ke", "mein", "hai", "hain", "karo",
  "banao", "total kitna", "revenue kitna", "region ka", "ka total", "ke hisaab",
];
const MARATHI_ENGLISH_MARKERS = [
  "kiti", "kay", "konta", "kuthla", "kuthli", "dakhva", "dakhav", "sarv",
  "sarvat", "jasta", "kam", "madhe", "ahe", "aahe", "ahet", "krupa", "krupaya",
  "mala", "majha", "mazha", "tumcha", "ekun", "sarasari", "kasa", "kase",
  "revenue kiti", "region madhe", "cha", "chi", "che",
];

const SPANISH_MARKERS = [
  "cuál", "cual", "qué", "que", "cuánto", "cuanto", "total", "ventas", "ingresos",
  "por", "región", "region", "promedio", "media", "mayor", "menor", "mostrar",
  "muestra", "gráfico", "grafico", "tabla", "datos", "categoría", "categoria",
];
const FRENCH_MARKERS = [
  "quel", "quelle", "combien", "total", "ventes", "revenus", "par", "région", "region",
  "moyenne", "plus", "moins", "afficher", "montre", "graphique", "tableau", "données",
  "donnees", "catégorie", "categorie", "somme",
];

function countMatches(q: string, words: string[]): number {
  let count = 0;
  for (const w of words) {
    if (q.includes(w)) count += 1;
  }
  return count;
}

function escapeMarker(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Whole-token matching for Latin-script markers ("unique" must not match "que"). */
function countWordMatches(q: string, words: string[]): number {
  let count = 0;
  for (const w of words) {
    const pattern = new RegExp(`(^|[^a-zà-ÿ])${escapeMarker(w)}(?=$|[^a-zà-ÿ])`);
    if (pattern.test(q)) count += 1;
  }
  return count;
}

/**
 * Lightweight deterministic language detection for the question text.
 * It handles native scripts and common romanized Hinglish/Marathi-English,
 * plus Spanish/French word markers. It is not a full language classifier.
 */
export function detectLanguage(text: string): LanguageCode {
  const raw = (text || "").trim();
  if (!raw) return "en";

  if (/[\u0900-\u097F]/.test(raw)) {
    return countMatches(raw, DEVANAGARI_MARATHI) > countMatches(raw, DEVANAGARI_HINDI)
      ? "mr"
      : "hi";
  }
  if (/[\u0A80-\u0AFF]/.test(raw)) return "gu";
  if (/[\u0B80-\u0BFF]/.test(raw)) return "ta";
  if (/[\u0C00-\u0C7F]/.test(raw)) return "te";
  if (/[\u0980-\u09FF]/.test(raw)) return "bn";
  if (/[\u0C80-\u0CFF]/.test(raw)) return "kn";
  if (/[\u0D00-\u0D7F]/.test(raw)) return "ml";
  if (/[\u0A00-\u0A7F]/.test(raw)) return "pa";

  const q = raw.toLowerCase();
  const latin = q.replace(/[^a-zà-ÿ\s]/g, " " ).replace(/\s+/g, " ");
  const marathiEnglish = countWordMatches(latin, MARATHI_ENGLISH_MARKERS);
  const hinglish = countWordMatches(latin, HINGLISH_MARKERS);
  if (marathiEnglish >= 2 && marathiEnglish >= hinglish) return "mr";
  if (hinglish >= 2) return "hi";

  // Accented characters strongly indicate Spanish/French.
  if (/[ñ¿¡]/.test(q)) return "es";
  if (/[œçèêëîïôùûüÿ]/.test(q)) return "fr";
  if (/[áíóú]/.test(q)) return "es";

  const spanish = countWordMatches(latin, SPANISH_MARKERS);
  const french = countWordMatches(latin, FRENCH_MARKERS);
  if (spanish >= 2 && spanish > french) return "es";
  if (french >= 2 && french > spanish) return "fr";

  return "en";
}

export function resolveResponseLanguage(
  setting: LanguageSetting,
  question: string
): LanguageCode {
  if (setting !== "auto") return setting;
  return detectLanguage(question);
}

export function formatNumberLocalized(
  value: number,
  locale: string,
  options?: Intl.NumberFormatOptions
): string {
  if (!Number.isFinite(value)) return String(value);
  return new Intl.NumberFormat(locale, options).format(value);
}

/**
 * Localized display formatting with the same precision heuristic as
 * formatDisplayValue: >= 1 gets 2 decimals, < 1 gets up to 4 decimals.
 * Underlying numeric precision in data and charts is never changed.
 */
export function formatValueLocalized(value: unknown, locale: string): string {
  if (value === null || value === undefined) return "—";
  if (typeof value !== "number" || !Number.isFinite(value)) return String(value);
  if (Number.isInteger(value)) {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
  }
  const isLarge = Math.abs(value) >= 1;
  const decimals = isLarge ? 2 : 4;
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: isLarge ? 2 : 0,
    maximumFractionDigits: decimals,
  }).format(rounded);
}

export function formatDateLocalized(value: unknown, locale: string): string {
  if (value === null || value === undefined) return "—";
  const text = String(value);
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const date = dateOnly
    ? new Date(Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])))
    : new Date(text);
  if (Number.isNaN(date.getTime())) return text;
  try {
    return new Intl.DateTimeFormat(locale, {
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone: dateOnly ? "UTC" : undefined,
    }).format(date);
  } catch {
    return text;
  }
}

export function formatPercentLocalized(fraction: number, locale: string): string {
  if (!Number.isFinite(fraction)) return "—";
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(
    fraction
  );
}

/** Currency formatting only when a currency is explicitly provided by the data/user. */
export function formatCurrencyLocalized(
  value: number,
  currency: string,
  locale: string
): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(value);
}

/** Converts markdown/analytical text into plain readable speech. */
export function stripMarkdownForSpeech(text: string): string {
  return (text || "")
    .replace(/```[\s\S]*?```/g, " code block omitted. ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_~>#|]/g, " ")
    .replace(/^\s*[-+]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}
