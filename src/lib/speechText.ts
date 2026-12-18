import { stripMarkdownForSpeech } from "./language";

const MARATHI_ONES = [
  "शून्य", "एक", "दोन", "तीन", "चार", "पाच", "सहा", "सात", "आठ", "नऊ",
  "दहा", "अकरा", "बारा", "तेरा", "चौदा", "पंधरा", "सोळा", "सतरा", "अठरा", "एकोणीस",
  "वीस", "एकवीस", "बावीस", "तेवीस", "चोवीस", "पंचवीस", "सव्वीस", "सत्तावीस", "अठ्ठावीस", "एकोणतीस",
  "तीस", "एकतीस", "बत्तीस", "तेहतीस", "चौतीस", "पस्तीस", "छत्तीस", "सदतीस", "अडतीस", "एकोणचाळीस",
  "चाळीस", "एकेचाळीस", "बेचाळीस", "त्रेचाळीस", "चव्वेचाळीस", "पंचेचाळीस", "सेहेचाळीस", "सत्तेचाळीस", "अठ्ठेचाळीस", "एकोणपन्नास",
  "पन्नास", "एक्कावन्न", "बावन्न", "त्रेपन्न", "चौपन्न", "पंचावन्न", "छप्पन्न", "सत्तावन्न", "अठ्ठावन्न", "एकोणसाठ",
  "साठ", "एकसष्ट", "बासष्ट", "त्रेसष्ट", "चौसष्ट", "पंचसष्ट", "सहासष्ट", "सदुसष्ट", "अडुसष्ट", "एकोणसत्तर",
  "सत्तर", "एकाहत्तर", "बाहत्तर", "त्र्याहत्तर", "चौर्‍याहत्तर", "पंच्याहत्तर", "शहात्तर", "सत्याहत्तर", "अठ्ठ्याहत्तर", "एकोणऐंशी",
  "ऐंशी", "एक्याऐंशी", "ब्याऐंशी", "त्र्याऐंशी", "चौऱ्याऐंशी", "पंच्याऐंशी", "शहाऐंशी", "सत्त्याऐंशी", "अठ्ठ्याऐंशी", "एकोणनव्वद",
  "नव्वद", "एक्याण्णव", "ब्याण्णव", "त्र्याण्णव", "चौऱ्याण्णव", "पंच्याण्णव", "शहाण्णव", "सत्त्याण्णव", "अठ्ठ्याण्णव", "नव्व्याण्णव",
];

const MARATHI_HUNDREDS = [
  "", "शंभर", "दोनशे", "तीनशे", "चारशे", "पाचशे", "सहाशे", "सातशे", "आठशे", "नऊशे",
];

const MARATHI_MONTHS = [
  "जानेवारी", "फेब्रुवारी", "मार्च", "एप्रिल", "मे", "जून",
  "जुलै", "ऑगस्ट", "सप्टेंबर", "ऑक्टोबर", "नोव्हेंबर", "डिसेंबर",
];

function twoDigitWords(n: number): string {
  if (n < 100) return MARATHI_ONES[n];
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  return `${MARATHI_HUNDREDS[hundred]}${rest ? " " + MARATHI_ONES[rest] : ""}`;
}

/** Converts a non-negative integer using the Indian lakh/crore system. */
export function marathiIntegerWords(value: number): string {
  if (!Number.isFinite(value) || value < 0) return "";
  const integer = Math.floor(value);
  if (integer === 0) return MARATHI_ONES[0];
  if (integer > 9_999_999_999) return String(integer);
  let rest = integer;
  const parts: string[] = [];
  const crore = Math.floor(rest / 10_000_000);
  rest %= 10_000_000;
  const lakh = Math.floor(rest / 100_000);
  rest %= 100_000;
  const thousand = Math.floor(rest / 1_000);
  rest %= 1_000;
  if (crore) parts.push(`${twoDigitWords(crore)} कोटी`);
  if (lakh) parts.push(`${twoDigitWords(lakh)} लाख`);
  if (thousand) parts.push(`${twoDigitWords(thousand)} हजार`);
  if (rest) parts.push(twoDigitWords(rest));
  return parts.join(" ");
}

function marathiDecimalWords(raw: string): string {
  const [whole, fraction] = raw.split(".");
  const integerWords = marathiIntegerWords(Number(whole));
  if (!fraction) return integerWords;
  const digits = [...fraction].map((digit) => MARATHI_ONES[Number(digit)]).join(" ");
  return `${integerWords} दशांश ${digits}`;
}

function marathiCurrencyWords(raw: string): string {
  const cleaned = raw.replace(/,/g, "");
  const [whole, fraction = ""] = cleaned.split(".");
  const rupees = marathiIntegerWords(Number(whole));
  const paiseNumber = Number((fraction + "00").slice(0, 2));
  if (paiseNumber > 0) {
    return `${rupees} रुपये ${twoDigitWords(paiseNumber)} पैसे`;
  }
  return `${rupees} रुपये`;
}

function parseIsoDate(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return `${marathiIntegerWords(day)} ${MARATHI_MONTHS[month - 1]} ${marathiIntegerWords(year)}`;
}

function prepareMarathiSpeech(text: string): string {
  let out = text;
  // ISO dates first so their numeric pieces are not treated as separate numbers.
  out = out.replace(/\b(\d{4}-\d{2}-\d{2})\b/g, (match) => parseIsoDate(match) ?? match);
  // Currency amounts written with a symbol or prefix.
  out = out.replace(
    /(?:₹|Rs\.?|INR)\s*([0-9][0-9,]*(?:\.[0-9]+)?)/gi,
    (_match, amount: string) => marathiCurrencyWords(amount)
  );
  // A number directly before the Marathi rupee word.
  out = out.replace(
    /([0-9][0-9,]*(?:\.[0-9]+)?)\s*(रुपये|रुपया)/g,
    (_match, amount: string, unit: string) => `${marathiCurrencyWords(amount)}${unit === "रुपया" ? " रुपया" : ""}`
  );
  // Percentages and decimal percentages.
  out = out.replace(
    /([0-9][0-9,]*(?:\.[0-9]+)?)\s*%/g,
    (_match, amount: string) => `${marathiDecimalWords(amount.replace(/,/g, ""))} टक्के`
  );
  // Remaining plain numbers (avoid digits embedded in Latin identifiers such as Q1).
  out = out.replace(
    /(?<![A-Za-z0-9_])([0-9][0-9,]*(?:\.[0-9]+)?)(?![A-Za-z0-9_])/g,
    (match, amount: string) => marathiDecimalWords(amount.replace(/,/g, "")) || match
  );
  return out.replace(/\s+/g, " ").trim();
}

/**
 * Prepares marked-up analytical text for speech. Marathi expands numerals,
 * currency, percentages and ISO dates so they are pronounced in Marathi instead
 * of being skipped or read as English. Other languages are left unchanged.
 */
export function prepareSpeechText(text: string, locale: string): string {
  const stripped = stripMarkdownForSpeech(text);
  const language = (locale || "").toLowerCase().split(/[-_]/)[0];
  return language === "mr" ? prepareMarathiSpeech(stripped) : stripped;
}
