import type { ParsedCsv } from "./csv";
import type { ChartConfig } from "./llm";
import type { LanguageCode } from "./language";
import {
  assessGeography,
  inferCountryContext,
  loadCityIndex,
  resolveCityName,
  resolveLocationValues,
} from "./geoCityLookup";
import { profileDataset } from "./semanticProfiling";
import { normalizedSqlColumn } from "./analyticalNormalization";
import type { SafeAggregateProvenance } from "./dashboardTypes";
import { localAnalyticsNote } from "./localAnalyticsMessages";

export type LocalPlan =
  | { engine: "meta"; narrative: string; explanation?: string }
  | {
      engine: "sql";
      code: string;
      explanation: string;
      narrative?: string;
      chart?: ChartConfig | null;
      aggregate?: SafeAggregateProvenance;
    }
  | { engine: "python"; code: string; explanation: string; narrative?: string; chart?: ChartConfig | null };

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function findColumn(csv: ParsedCsv, patterns: RegExp[], exclude?: Set<string>): string | undefined {
  for (const pattern of patterns) {
    const match = csv.columns.find((c) => c.type !== "empty" && pattern.test(c.name) && !exclude?.has(c.name));
    if (match) return match.name;
  }
  return undefined;
}

function findMetricColumn(csv: ParsedCsv, question: string): string | undefined {
  const q = question.toLowerCase();
  const mentioned = csv.columns.find(
    (c) => c.type !== "empty" && new RegExp(`\\b${c.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(question)
  );
  if (mentioned && /revenue|sales|profit|amount|price|cost|income|quantity|qty|units/i.test(mentioned.name)) {
    return mentioned.name;
  }
  if (/profit/.test(q)) return findColumn(csv, [/profit/i]);
  if (/revenue|sales|income|amount|turnover/.test(q)) return findColumn(csv, [/revenue/i, /sales/i, /amount/i, /income/i]);
  if (/cost|expense/.test(q)) return findColumn(csv, [/cost/i, /expense/i]);
  if (/quantity|units|orders? count/.test(q)) return findColumn(csv, [/quantity/i, /units/i, /qty/i]);
  return findColumn(csv, [/revenue/i, /sales/i, /profit/i, /amount/i, /value/i]);
}

function findRegionColumn(csv: ParsedCsv, question?: string): string | undefined {
  const geoName = /(^region$|city|location|state|province|district|country|place)/i;
  if (question) {
    const mentioned = csv.columns.find(
      (c) =>
        geoName.test(c.name) &&
        new RegExp(`\\b${c.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(question)
    );
    if (mentioned) return mentioned.name;
  }
  return findColumn(csv, [/^region$/i, /city/i, /location/i, /region/i, /state/i]);
}

function numericExpression(csv: ParsedCsv, column: string): string {
  return csv.columns.find((c) => c.name === column)?.type === "number"
    ? quoteIdent(column)
    : `TRY_CAST(${quoteIdent(column)} AS DOUBLE)`;
}

function normalizeSqlColumn(column: string): string {
  return normalizedSqlColumn(column);
}

type LocalizedCopyKey = "rawDistinct" | "normalizedDistinct" | "revenueByRegion" | "cityMap" | "heatmap";

function localizedCopy(
  language: LanguageCode,
  key: LocalizedCopyKey,
  subject: string,
  metric: string
): { title: string; explanation: string } {
  const templates: Record<LanguageCode, Record<LocalizedCopyKey, [string, string]>> = {
    en: {
      rawDistinct: ["Unique values in {col}", "Raw distinct values of {col}, including the missing category when present."],
      normalizedDistinct: ["Unique normalized values in {col}", "Distinct values after trimming whitespace and normalizing capitalization; null and empty values are excluded."],
      revenueByRegion: ["{metric} by {col}", "Grouped totals use normalized numeric values and case-insensitive grouping."],
      cityMap: ["{metric} by city", "City names were normalized and aggregated; map points use approximate city-center coordinates from the offline reference."],
      heatmap: ["{metric} by city (weighted heatmap)", "Aggregated city values are weighted by {metric}; this shows city-level concentration, not transaction-level density."],
    },
    hi: {
      rawDistinct: ["{col} के अद्वितीय मूल मान", "{col} के सभी मूल अद्वितीय मान, जिनमें रिक्त मान श्रेणी भी शामिल है।"],
      normalizedDistinct: ["{col} के सामान्यीकृत अद्वितीय मान", "रिक्त स्थान और अक्षर बड़े/छोटे होने को सामान्य करने के बाद अद्वितीय मान; खाली मान हटाए गए हैं।"],
      revenueByRegion: ["{col} के अनुसार {metric}", "समूहित योग सामान्यीकृत संख्यात्मक मानों और केस-असंवेदनशील समूहीकरण का उपयोग करते हैं।"],
      cityMap: ["शहर के अनुसार {metric}", "शहरों के नाम सामान्यीकृत और एकत्रित किए गए; नक्शे के बिंदु ऑफ़लाइन संदर्भ के अनुमानित शहर-केंद्र निर्देशांक हैं।"],
      heatmap: ["शहर के अनुसार {metric} (भारित हीटमैप)", "एकत्रित शहर मान {metric} से भारित हैं; यह शहर-स्तरीय सांद्रता दिखाता है, लेन-देन स्तर का घनत्व नहीं।"],
    },
    mr: {
      rawDistinct: ["{col} मधील अद्वितीय मूळ मूल्ये", "{col} मधील सर्व मूळ अद्वितीय मूल्ये, रिक्त मूल्य श्रेणीसह."],
      normalizedDistinct: ["{col} मधील सामान्यीकृत अद्वितीय मूल्ये", "रिक्त जागा आणि अक्षरांचे आकार सामान्य केल्यानंतर अद्वितीय मूल्ये; रिक्त मूल्ये वगळली आहेत."],
      revenueByRegion: ["{col} नुसार {metric}", "समूहबद्ध बेरीज सामान्यीकृत संख्यात्मक मूल्ये आणि केस-असंवेदनशील गटबाजी वापरतात."],
      cityMap: ["शहरानुसार {metric}", "शहरांची नावे सामान्यीकृत आणि एकत्रित केली; नकाशावरील बिंदू ऑफलाइन संदर्भातील अंदाजे शहर-केंद्र निर्देशांक आहेत."],
      heatmap: ["शहरानुसार {metric} (भारित हीटमॅप)", "एकत्रित शहर मूल्ये {metric} ने भारित आहेत; हे शहर-स्तरीय एकाग्रता दाखवते, व्यवहार-स्तरीय घनता नाही."],
    },
    gu: {
      rawDistinct: ["{col} માં અદ્વિતીય મૂળ મૂલ્યો", "{col} ના બધા મૂળ અદ્વિતીય મૂલ્યો, ખાલી મૂલ્ય શ્રેણી સહિત."],
      normalizedDistinct: ["{col} માં સામાન્ય કરેલા અદ્વિતીય મૂલ્યો", "ખાલી જગ્યા અને અક્ષરના કેસ સામાન્ય કર્યા પછીના અદ્વિતીય મૂલ્યો; ખાલી મૂલ્યો બાકાત છે."],
      revenueByRegion: ["{col} પ્રમાણે {metric}", "જૂથ કુલો સામાન્ય સંખ્યાત્મક મૂલ્યો અને કેસ-અસંવેદનશીલ જૂથીકરણ વાપરે છે."],
      cityMap: ["શહેર પ્રમાણે {metric}", "શહેરોના નામ સામાન્ય કરીને એકત્ર કર્યા છે; નકશાના બિંદુઓ ઑફલાઇન સંદર્ભના અંદાજિત શહેર-કેન્દ્ર કોઓર્ડિનેટ્સ છે."],
      heatmap: ["શહેર પ્રમાણે {metric} (ભારિત હીટમેપ)", "એકત્રિત શહેર મૂલ્યો {metric} થી ભારિત છે; આ શહેર-સ્તરીય સાંદ્રતા બતાવે છે, વ્યવહાર-સ્તરીય ઘનતા નહીં."],
    },
    ta: {
      rawDistinct: ["{col} இன் தனித்துவ மூல மதிப்புகள்", "{col} இன் அனைத்து மூல தனித்துவ மதிப்புகள், காணாமல் போன மதிப்பு வகையுடன்."],
      normalizedDistinct: ["{col} இன் இயல்பாக்கப்பட்ட தனித்துவ மதிப்புகள்", "இடைவெளி மற்றும் எழுத்து வகை இயல்பாக்கப்பட்ட பின் தனித்துவ மதிப்புகள்; காலி மதிப்புகள் விலக்கப்பட்டுள்ளன."],
      revenueByRegion: ["{col} அடிப்படையில் {metric}", "குழு மொத்தங்கள் இயல்பாக்கப்பட்ட எண் மதிப்புகள் மற்றும் வழக்கு உணர்வற்ற குழுவாக்கத்தைப் பயன்படுத்துகின்றன."],
      cityMap: ["நகரம் அடிப்படையில் {metric}", "நகரப் பெயர்கள் இயல்பாக்கப்பட்டு தொகுக்கப்பட்டன; வரைபடப் புள்ளிகள் ஆஃப்லைன் குறிப்பின் தோராய நகர மைய ஆயத்தொலைவுகள்."],
      heatmap: ["நகரம் அடிப்படையில் {metric} (எடையுள்ள வெப்ப வரைபடம்)", "தொகுக்கப்பட்ட நகர மதிப்புகள் {metric} ஆல் எடையிடப்படுகின்றன; இது நகர அளவிலான செறிவைக் காட்டுகிறது, பரிவர்த்தனை அடர்த்தியை அல்ல."],
    },
    te: {
      rawDistinct: ["{col} లో ప్రత్యేక అసలు విలువలు", "{col} యొక్క అసలు ప్రత్యేక విలువలు, తప్పిపోయిన విలువ వర్గంతో సహా."],
      normalizedDistinct: ["{col} లో సాధారణీకరించిన ప్రత్యేక విలువలు", "ఖాళీలు మరియు అక్షర కేస్ సాధారణీకరించిన తర్వాత ప్రత్యేక విలువలు; ఖాళీ విలువలు మినహాయించబడ్డాయి."],
      revenueByRegion: ["{col} ప్రకారం {metric}", "సమూహ మొత్తాలు సాధారణీకరించిన సంఖ్యా విలువలు మరియు కేస్-సున్నితం కాని సమూహీకరణను ఉపయోగిస్తాయి."],
      cityMap: ["నగరం ప్రకారం {metric}", "నగర పేర్లు సాధారణీకరించి సమూహపరచబడ్డాయి; మ్యాప్ పాయింట్లు ఆఫ్‌లైన్ సూచన నుండి సుమారు నగర-కేంద్ర కోఆర్డినేట్లు."],
      heatmap: ["నగరం ప్రకారం {metric} (భారిత హీట్‌మ్యాప్)", "సమూహపరచిన నగర విలువలు {metric} తో భారితమవుతాయి; ఇది నగర-స్థాయి సాంద్రతను చూపుతుంది, లావాదేవీ-స్థాయి సాంద్రతను కాదు."],
    },
    bn: {
      rawDistinct: ["{col} এর অনন্য মূল মান", "{col} এর সমস্ত মূল অনন্য মান, অনুপস্থিত মান শ্রেণিসহ।"],
      normalizedDistinct: ["{col} এর স্বাভাবিককৃত অনন্য মান", "ফাঁকা স্থান ও অক্ষরের ক্ষেত্র স্বাভাবিক করার পর অনন্য মান; খালি মান বাদ দেওয়া হয়েছে।"],
      revenueByRegion: ["{col} অনুযায়ী {metric}", "গোষ্ঠীভুক্ত মোট স্বাভাবিককৃত সংখ্যাসূচক মান এবং ক্ষেত্র-সংবেদনশীল নয় এমন গোষ্ঠীকরণ ব্যবহার করে।"],
      cityMap: ["শহর অনুযায়ী {metric}", "শহরের নাম স্বাভাবিক ও একত্র করা হয়েছে; মানচিত্রের বিন্দু অফলাইন রেফারেন্সের আনুমানিক শহর-কেন্দ্র স্থানাঙ্ক।"],
      heatmap: ["শহর অনুযায়ী {metric} (ভারিত হিটম্যাপ)", "একত্রিত শহর মান {metric} দ্বারা ভারিত; এটি শহর-স্তরের ঘনত্ব দেখায়, লেনদেন-স্তরের ঘনত্ব নয়।"],
    },
    kn: {
      rawDistinct: ["{col} ನ ಅನನ್ಯ ಮೂಲ ಮೌಲ್ಯಗಳು", "{col} ನ ಎಲ್ಲಾ ಮೂಲ ಅನನ್ಯ ಮೌಲ್ಯಗಳು, ಕಾಣೆಯಾದ ಮೌಲ್ಯ ವರ್ಗ ಸೇರಿದಂತೆ."],
      normalizedDistinct: ["{col} ನ ಸಾಮಾನ್ಯೀಕರಿಸಿದ ಅನನ್ಯ ಮೌಲ್ಯಗಳು", "ಜಾಗ ಮತ್ತು ಅಕ್ಷರ ದೊಡ್ಡ/ಚಿಕ್ಕ ಸಾಮಾನ್ಯೀಕರಿಸಿದ ನಂತರ ಅನನ್ಯ ಮೌಲ್ಯಗಳು; ಖಾಲಿ ಮೌಲ್ಯಗಳನ್ನು ಹೊರಗಿಡಲಾಗಿದೆ."],
      revenueByRegion: ["{col} ಪ್ರಕಾರ {metric}", "ಗುಂಪು ಮೊತ್ತಗಳು ಸಾಮಾನ್ಯೀಕರಿಸಿದ ಸಂಖ್ಯಾ ಮೌಲ್ಯಗಳು ಮತ್ತು ಪ್ರಕರಣ-ಸೂಕ್ಷ್ಮವಲ್ಲದ ಗುಂಪೀಕರಣವನ್ನು ಬಳಸುತ್ತವೆ."],
      cityMap: ["ನಗರದ ಪ್ರಕಾರ {metric}", "ನಗರ ಹೆಸರುಗಳನ್ನು ಸಾಮಾನ್ಯೀಕರಿಸಿ ಒಟ್ಟುಗೂಡಿಸಲಾಗಿದೆ; ನಕ್ಷೆಯ ಬಿಂದುಗಳು ಆಫ್‌ಲೈನ್ ಉಲ್ಲೇಖದ ಅಂದಾಜು ನಗರ-ಕೇಂದ್ರ ನಿರ್ದೇಶಾಂಕಗಳು."],
      heatmap: ["ನಗರದ ಪ್ರಕಾರ {metric} (ತೂಕದ ಹೀಟ್‌ಮ್ಯಾಪ್)", "ಒಟ್ಟುಗೂಡಿಸಿದ ನಗರ ಮೌಲ್ಯಗಳು {metric} ನಿಂದ ತೂಕಿತವಾಗಿವೆ; ಇದು ನಗರ-ಮಟ್ಟದ ಸಾಂದ್ರತೆಯನ್ನು ತೋರಿಸುತ್ತದೆ, ವಹಿವಾಟು-ಮಟ್ಟದ ಸಾಂದ್ರತೆಯನ್ನಲ್ಲ."],
    },
    ml: {
      rawDistinct: ["{col} ലെ അദ്വിതീയ അസൽ മൂല്യങ്ങൾ", "{col} ലെ എല്ലാ അസൽ അദ്വിതീയ മൂല്യങ്ങളും, കാണാത്ത മൂല്യ വിഭാഗം ഉൾപ്പെടെ."],
      normalizedDistinct: ["{col} ലെ സാധാരണീകരിച്ച അദ്വിതീയ മൂല്യങ്ങൾ", "ഇടവേളകളും അക്ഷര കേസും സാധാരണീകരിച്ച ശേഷം അദ്വിതീയ മൂല്യങ്ങൾ; ശൂന്യ മൂല്യങ്ങൾ ഒഴിവാക്കി."],
      revenueByRegion: ["{col} അനുസരിച്ച് {metric}", "ഗ്രൂപ്പ് ആകെത്തുക സാധാരണീകരിച്ച സംഖ്യാ മൂല്യങ്ങളും കേസ്-സെൻസിറ്റീവ് അല്ലാത്ത ഗ്രൂപ്പിംഗും ഉപയോഗിക്കുന്നു."],
      cityMap: ["നഗരം അനുസരിച്ച് {metric}", "നഗര നാമങ്ങൾ സാധാരണീകരിച്ച് സമാഹരിച്ചു; മാപ്പ് പോയിന്റുകൾ ഓഫ്‌ലൈൻ റഫറൻസിൽ നിന്നുള്ള ഏകദേശ നഗര-കേന്ദ്ര കോർഡിനേറ്റുകളാണ്."],
      heatmap: ["നഗരം അനുസരിച്ച് {metric} (ഭാരിത ഹീറ്റ്‌മാപ്പ്)", "സമാഹരിച്ച നഗര മൂല്യങ്ങൾ {metric} കൊണ്ട് ഭാരിതമാണ്; ഇത് നഗര-തല സാന്ദ്രത കാണിക്കുന്നു, ഇടപാട്-തല സാന്ദ്രതയല്ല."],
    },
    pa: {
      rawDistinct: ["{col} ਵਿੱਚ ਵਿਲੱਖਣ ਮੂਲ ਮੁੱਲ", "{col} ਦੇ ਸਾਰੇ ਮੂਲ ਵਿਲੱਖਣ ਮੁੱਲ, ਗੁੰਮ ਮੁੱਲ ਸ਼੍ਰੇਣੀ ਸਮੇਤ।"],
      normalizedDistinct: ["{col} ਵਿੱਚ ਸਾਮਾਨਿਕ ਵਿਲੱਖਣ ਮੁੱਲ", "ਖਾਲੀ ਥਾਂ ਅਤੇ ਅੱਖਰ ਕੇਸ ਸਾਮਾਨਿਕ ਕਰਨ ਤੋਂ ਬਾਅਦ ਵਿਲੱਖਣ ਮੁੱਲ; ਖਾਲੀ ਮੁੱਲ ਸ਼ਾਮਲ ਨਹੀਂ।"],
      revenueByRegion: ["{col} ਅਨੁਸਾਰ {metric}", "ਸਮੂਹ ਕੁੱਲ ਸਾਮਾਨਿਕ ਸੰਖਿਆਤਮਕ ਮੁੱਲ ਅਤੇ ਕੇਸ-ਸੰਵੇਦਨਸ਼ੀਲ ਨਾ ਹੋਣ ਵਾਲੀ ਸਮੂਹਕਰਨ ਵਰਤਦੇ ਹਨ।"],
      cityMap: ["ਸ਼ਹਿਰ ਅਨੁਸਾਰ {metric}", "ਸ਼ਹਿਰਾਂ ਦੇ ਨਾਮ ਸਾਮਾਨਿਕ ਕਰਕੇ ਇਕੱਠੇ ਕੀਤੇ ਗਏ; ਨਕਸ਼ੇ ਦੇ ਬਿੰਦੂ ਆਫ਼ਲਾਈਨ ਹਵਾਲੇ ਦੇ ਅਨੁਮਾਨਿਤ ਸ਼ਹਿਰ-ਕੇਂਦਰ ਕੋਆਰਡੀਨੇਟ ਹਨ।"],
      heatmap: ["ਸ਼ਹਿਰ ਅਨੁਸਾਰ {metric} (ਭਾਰਿਤ ਹੀਟਮੈਪ)", "ਇਕੱਠੇ ਕੀਤੇ ਸ਼ਹਿਰ ਮੁੱਲ {metric} ਨਾਲ ਭਾਰਿਤ ਹਨ; ਇਹ ਸ਼ਹਿਰ-ਪੱਧਰੀ ਤੀਬਰਤਾ ਦਿਖਾਉਂਦਾ ਹੈ, ਲੈਣ-ਦੇਣ-ਪੱਧਰੀ ਘਣਤਾ ਨਹੀਂ।"],
    },
    es: {
      rawDistinct: ["Valores únicos de {col}", "Valores distintos originales de {col}, incluida la categoría de valores faltantes cuando existe."],
      normalizedDistinct: ["Valores únicos normalizados de {col}", "Valores distintos tras recortar espacios y normalizar mayúsculas; los valores nulos y vacíos se excluyen."],
      revenueByRegion: ["{metric} por {col}", "Los totales agrupados usan valores numéricos normalizados y agrupación sin distinguir mayúsculas."],
      cityMap: ["{metric} por ciudad", "Los nombres de ciudad se normalizaron y agregaron; los puntos usan coordenadas aproximadas del centro de la ciudad de la referencia sin conexión."],
      heatmap: ["{metric} por ciudad (mapa de calor ponderado)", "Los valores agregados por ciudad se ponderan por {metric}; muestra concentración a nivel de ciudad, no densidad de transacciones."],
    },
    fr: {
      rawDistinct: ["Valeurs uniques de {col}", "Valeurs distinctes brutes de {col}, y compris la catégorie des valeurs manquantes."],
      normalizedDistinct: ["Valeurs uniques normalisées de {col}", "Valeurs distinctes après suppression des espaces et normalisation de la casse ; les valeurs nulles et vides sont exclues."],
      revenueByRegion: ["{metric} par {col}", "Les totaux groupés utilisent des valeurs numériques normalisées et un regroupement insensible à la casse."],
      cityMap: ["{metric} par ville", "Les noms de ville ont été normalisés et agrégés ; les points utilisent des coordonnées approximatives du centre-ville issues de la référence hors ligne."],
      heatmap: ["{metric} par ville (carte de chaleur pondérée)", "Les valeurs agrégées par ville sont pondérées par {metric} ; cela montre une concentration au niveau de la ville, pas une densité transactionnelle."],
    },
  };
  const [title, explanation] = templates[language]?.[key] ?? templates.en[key];
  const fill = (s: string) => s.replace(/\{col\}/g, subject).replace(/\{metric\}/g, metric);
  return { title: fill(title), explanation: fill(explanation) };
}

function isGeographicIdentification(question: string): boolean {
  return /\b(identify|determine|check|detect|find out|is|are|whether|does)\b/i.test(question) &&
    /\b(region|city|location|column|field)\b/i.test(question) &&
    /\b(geographic|geographical|city names?|cities|cities names?|location names?|lat|longitude|coordinate)\b/i.test(question);
}

function isGeographicCapability(question: string): boolean {
  return /\b(which|what|explain|list)\b/i.test(question) &&
    /\b(geographic|geographical|map|maps)\b/i.test(question) &&
    /\b(supported|support|capabil|require|required|additional|columns?|fields?|available)\b/i.test(question);
}

function isFlowMapRequest(question: string): boolean {
  return /\b(flow map|geographic flow|flow chart map|movement map|routes? map)\b/i.test(question) ||
    /\b(create|make|show|draw|display|build)\b.*\b(geo\s*flow|flow\s*map)\b/i.test(question);
}

function isChoroplethRequest(question: string): boolean {
  return /\b(choropleth|india map|state map)\b/i.test(question) || /\b(map)\b.*\b(state|country)\b/i.test(question);
}

function isHeatmapRequest(question: string): boolean {
  return /\b(geographic heatmap|geo\s*heatmap|density map|heat map of (sales|revenue))\b/i.test(question) ||
    (/\b(heatmap|heat map)\b/i.test(question) && /\b(geographic|city|cities|region|map)\b/i.test(question));
}

function isBubbleMapRequest(question: string): boolean {
  return /\b(geographic bubble|geo\s*bubble|bubble map)\b/i.test(question) ||
    (/\b(map)\b/i.test(question) && /\b(bubble|bubble size)\b/i.test(question));
}

function isGenericGeographicMapRequest(question: string): boolean {
  return /\bmap\b/i.test(question) &&
    /\b(geographic|geographical|geo|city|cities|region|state|country|location|world|india|latitude|longitude|coordinates?)\b/i.test(question);
}

function mentionedColumns(csv: ParsedCsv, question: string): string[] {
  return csv.columns
    .filter((c) => c.type !== "empty")
    .filter((c) => {
      const escaped = c.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}(?=$|[^\\p{L}\\p{N}_])`, "iu").test(question);
    })
    .map((c) => c.name);
}

function isSimpleRevenueByRegionRequest(csv: ParsedCsv, question: string): boolean {
  if (!/\b(total|sum|calculate|show|display|group(?:ed)? by|by region)\b/i.test(question)) return false;
  if (!/\brevenue\b/i.test(question) || !/\bregion\b/i.test(question)) return false;
  // Do not intercept compound or multi-metric questions that need the full planner/provider.
  if (/\b(profit|margin|quantity|cost|discount|average|avg|median|count|trend|monthly|weekly|daily|yearly|over time|time series|forecast|predict|correlat\w*|compare|comparison|growth|percent\w*|rate|ratio|per product|by product|by category|by customer|top\s+\d+|bottom\s+\d+)\b/i.test(question)) return false;
  const mentioned = mentionedColumns(csv, question);
  const allowed = new Set(["region", "revenue"]);
  return mentioned.every((name) => allowed.has(name.toLowerCase()));
}

function isIqrOutlierRequest(question: string): boolean {
  return /\b(iqr|interquartile|tukey)\b/i.test(question) &&
    /\b(outlier|outliers|detect|find|identify|flag|calculate|compute)\b/i.test(question);
}

export async function buildLocalPlan(
  csv: ParsedCsv,
  question: string,
  language: LanguageCode = "en"
): Promise<LocalPlan | null> {
  const q = question.trim();
  if (!q) return null;

  // 1. Geographic capability / identification questions answered from actual schema and values.
  if (isGeographicIdentification(q) || isGeographicCapability(q)) {
    const geography = await assessGeography(csv);
    if (isGeographicIdentification(q)) {
      const cityCol = geography.cityColumns
        .slice()
        .sort((a, b) => b.matchedLocations - a.matchedLocations)[0];
      if (!cityCol || cityCol.matchedLocations === 0) {
        return {
          engine: "meta",
          explanation: "Geographic identification based on name and value checks.",
          narrative: cityCol
            ? `Column "${cityCol.name}" has ${cityCol.distinctValues} distinct raw non-empty value(s), but 0 normalized unique locations matched verified geographic city names in the bundled Natural Earth reference. Missing location rows: ${cityCol.missing}. Unmatched values: ${cityCol.unmatchedValues.length}. Ambiguous values: ${cityCol.ambiguousValues.length}. These values may be business regions, territories or other categories, not confirmed city names. No values were sent to an external geocoder.`
            : "No column in this dataset has a geographic field name or verified geographic city values. Values were checked against the bundled Natural Earth populated-places reference; no values are sent to an external geocoder.",
        };
      }
      const rawDistinct = new Set(
        csv.rows
          .map((r) => String(r[cityCol.name] ?? "").trim())
          .filter((v) => v !== "")
      ).size;
      const cityIndex = await loadCityIndex();
      const values = csv.rows.map((r) => r[cityCol.name]);
      const country = geography.countryContext ?? inferCountryContext(cityIndex, values);
      const resolved = resolveLocationValues(cityIndex, values, { country, inferCountry: false });
      const names = resolved.matched.map((c) => c.n).sort();
      const missing = resolved.missingCount;
      const ambiguous = cityCol.ambiguousValues.map((a) => a.value);
      const unmatched = cityCol.unmatchedValues;
      const coverage = csv.totalRows > 0 ? (resolved.matchedCount / csv.totalRows) * 100 : 0;
      return {
        engine: "meta",
        explanation: `Geographic identification for "${cityCol.name}".`,
        narrative:
          `Yes. Column "${cityCol.name}" contains geographic city names. ` +
          `Raw distinct non-empty values: ${rawDistinct}. ` +
          `Normalized unique locations: ${names.length} identifiable city name(s)` +
          (names.length > 0 ? ` — ${names.join(", ")}` : "") +
          `. Matched coverage: ${resolved.matchedCount} of ${csv.totalRows} row(s) (${coverage.toFixed(1)}%). ` +
          `Missing location rows: ${missing}. ` +
          (ambiguous.length > 0 ? `Ambiguous values (${ambiguous.length}): ${ambiguous.join(", ")}. ` : "Ambiguous values: 0. ") +
          (unmatched.length > 0 ? `Unmatched values (${unmatched.length}): ${unmatched.join(", ")}. ` : "Unmatched values: 0. ") +
          (country ? `Inferred country context: ${country}. ` : "") +
          "Matching is deterministic and offline; no coordinates are invented and no external geocoder is called.",
      };
    }
    const m = geography.supportedMaps;
    const city = geography.cityColumns[0];
    const extraColumns = [
      "Bubble map/heatmap: latitude and longitude columns, or a city/location column with verified names.",
      "Choropleth: matching verified boundary GeoJSON for states; built-in coverage excludes India.",
      "Flow map: genuine origin and destination columns; routes are never fabricated.",
    ];
    return {
      engine: "meta",
      explanation: "Geographic capability assessment based on the actual schema and offline location matching.",
      narrative:
        (city
          ? `Geographic assessment: ${geography.summary} `
          : `Geographic assessment: no verified city column was found. ${geography.summary} `) +
        `Map support: bubble map = ${m.geoBubble.supported ? "yes" : "no"} (${m.geoBubble.reason}); ` +
        `heatmap = ${m.geoHeatmap.supported ? "yes" : "no"} (${m.geoHeatmap.reason}); ` +
        `choropleth = ${m.choropleth.supported ? "yes" : "conditional"} (${m.choropleth.reason}); ` +
        `flow map = ${m.geoFlow.supported ? "yes" : "no"} (${m.geoFlow.reason}). ` +
        `Required additions: ${extraColumns.join(" ")}`,
    };
  }

  // 2. Raw and normalized distinct-value queries.
  const distinctMatch = /\b(list|show|display|get|give|what are|find)\b/i.test(q) &&
    /\b(unique|distinct)\b/i.test(q) &&
    !/\b(total|sum|average|avg|count|group(?:ed)? by|join|correlat\w*|compare|trend|monthly|yearly|over time)\b/i.test(q);
  if (distinctMatch) {
    const mentioned = mentionedColumns(csv, q);
    // Multiple named columns imply a more complex request; let the general planner handle it.
    if (mentioned.length > 1) return null;
    const mentionedGeo = mentioned.find((name) => /(^region$|city|location|state|province|district|country|place)/i.test(name));
    const col = mentionedGeo ?? mentioned[0] ?? findRegionColumn(csv, q) ?? findColumn(csv, [/.*/]);
    if (col) {
      const normalized =
        /\b(normaliz\w*|normalis\w*|capitaliz\w*|capitalis\w*|lowercase|lower-case|case[- ]insensitive|excluding null|exclude null|without null|non[- ]null|unique cities)\b/i.test(
          q
        );
      const copy = localizedCopy(language, normalized ? "normalizedDistinct" : "rawDistinct", col, col);
      const sql = normalized
        ? `SELECT DISTINCT ${normalizeSqlColumn(col)} AS ${quoteIdent(col)} FROM data WHERE ${quoteIdent(col)} IS NOT NULL AND TRIM(${quoteIdent(col)}) <> '' ORDER BY ${quoteIdent(col)}`
        : `SELECT DISTINCT ${quoteIdent(col)} AS ${quoteIdent(col)} FROM data ORDER BY ${quoteIdent(col)} NULLS FIRST`;
      return {
        engine: "sql",
        code: sql,
        explanation: copy.explanation,
        chart: { type: "none", title: copy.title },
      };
    }
  }

  // 3. Geographic map requests with resolvable city values.
  const wantsMap =
    isFlowMapRequest(q) || isChoroplethRequest(q) || isHeatmapRequest(q) || isBubbleMapRequest(q) || isGenericGeographicMapRequest(q);
  if (wantsMap) {
    const geography = await assessGeography(csv);
    if (isFlowMapRequest(q)) {
      const extra = geography.hasOriginDestination
        ? "Origin and destination fields exist, but verify that endpoints resolve before drawing routes."
        : "This dataset has no origin or destination fields. A flow map needs genuine source/destination names or source/destination latitude and longitude columns; no routes, journeys or transactions are fabricated. Available geographic fields: " +
          [...geography.cityColumns, ...geography.stateColumns, ...geography.countryColumns]
            .map((c) => c.name)
            .join(", ") +
          ". Add origin and destination columns, or use a bubble map or bar chart of existing locations.";
      return {
        engine: "meta",
        explanation: "Flow map requirements are not satisfied.",
        narrative: `Geographic flow map unavailable. ${extra}`,
      };
    }

    const regionCol = findRegionColumn(csv, q) ?? geography.cityColumns[0]?.name;
    const metricCol = findMetricColumn(csv, q);
    const isChoropleth = isChoroplethRequest(q);
    const isHeat = isHeatmapRequest(q);

    if (isChoropleth) {
      const cityIndex = await loadCityIndex();
      const values = regionCol ? csv.rows.map((r) => r[regionCol]) : [];
      const country = geography.countryContext;
      const resolved = regionCol
        ? resolveLocationValues(cityIndex, values, { country, inferCountry: true })
        : { matched: [], unmatched: [], ambiguous: [], missingCount: 0, matchedCount: 0, countryContext: country };
      const stateMap = new Map<string, string>();
      if (resolved.matched.length > 0) {
        const context = { country: resolved.countryContext };
        for (const raw of new Set(values.map((v) => String(v ?? "").trim()).filter(Boolean))) {
          const r = resolveCityName(cityIndex, raw, context);
          if (r.status === "matched" && r.match && r.match.s) stateMap.set(r.match.n, r.match.s);
        }
      }
      const metric = metricCol ?? findMetricColumn(csv, q);
      if (!regionCol || !metric || stateMap.size === 0) {
        return {
          engine: "meta",
          explanation: localAnalyticsNote(language, "choroplethUnavailableExplanation"),
          narrative: localAnalyticsNote(language, "choroplethUnavailableNarrative"),
        };
      }
      const whens = [...stateMap.entries()]
        .map(([city, state]) => `WHEN '${city.replace(/'/g, "''")}' THEN '${state.replace(/'/g, "''")}'`)
        .join(" ");
      const sql =
        `SELECT CASE ${normalizeSqlColumn(regionCol)} ${whens} ELSE NULL END AS "State", ` +
        `SUM(${numericExpression(csv, metric)}) AS ${quoteIdent(`Total ${metric}`)} ` +
        `FROM data WHERE ${quoteIdent(regionCol)} IS NOT NULL AND TRIM(${quoteIdent(regionCol)}) <> '' ` +
        `GROUP BY 1 ORDER BY 2 DESC`;
      const boundaryReason = geography.supportedMaps.choropleth.reason;
      return {
        engine: "sql",
        code: sql,
        explanation: localAnalyticsNote(language, "choroplethStateExplanation"),
        narrative: localAnalyticsNote(language, "choroplethStateNarrative", { reason: boundaryReason }),
        chart: { type: "bar", title: `Total ${metric} by State`, xAxis: "State", yAxis: `Total ${metric}` },
      };
    }

    if (regionCol && metricCol && (isBubbleMapRequest(q) || isHeat || /\bmap\b/i.test(q))) {
      const contextCity = geography.cityColumns.find((c) => c.name === regionCol);
      const cityUsable = Boolean(contextCity && contextCity.matchedLocations > 0) || geography.cityColumns.length > 0;
      if (cityUsable) {
        const copy = localizedCopy(language, isHeat ? "heatmap" : "cityMap", regionCol, metricCol);
        const sql =
          `SELECT ${normalizeSqlColumn(regionCol)} AS "City", SUM(${numericExpression(csv, metricCol)}) AS ${quoteIdent(`Total ${metricCol}`)} ` +
          `FROM data WHERE ${quoteIdent(regionCol)} IS NOT NULL AND TRIM(${quoteIdent(regionCol)}) <> '' ` +
          `GROUP BY 1 ORDER BY 2 DESC`;
        const metricIsNumeric = csv.columns.find((c) => c.name === metricCol)?.type === "number";
        return {
          engine: "sql",
          code: sql,
          explanation: copy.explanation,
          chart: {
            type: isHeat ? "geoHeatmap" : "geoBubble",
            title: copy.title,
            xAxis: "City",
            yAxis: `Total ${metricCol}`,
          },
          ...(metricIsNumeric
            ? {
                aggregate: {
                  category: regionCol,
                  categoryAlias: "City",
                  aggregation: "sum" as const,
                  measures: [{ column: metricCol, alias: `Total ${metricCol}` }],
                },
              }
            : {}),
        };
      }
      const geographyReason = isHeat
        ? geography.supportedMaps.geoHeatmap.reason
        : geography.supportedMaps.geoBubble.reason;
      return {
        engine: "meta",
        explanation: "Geographic map requirements are not satisfied.",
        narrative:
          `Geographic ${isHeat ? "heatmap" : "bubble map"} unavailable: ${geographyReason} ` +
          `Available fields: ${csv.columns.map((c) => c.name).join(", ")}. ` +
          "Add latitude and longitude columns or a city/location column with recognizable names, or use a bar chart of grouped totals.",
      };
    }
  }

  // 3b. Deterministic IQR outlier detection in Python using the same normalized DataFrame.
  if (isIqrOutlierRequest(q)) {
    const numericColumns = csv.columns
      .filter((c) => c.type === "number" && /(revenue|profit|sales|amount|price|cost|quantity|units)/i.test(c.name))
      .map((c) => c.name);
    const mentioned = csv.columns
      .filter((c) => c.type === "number" && new RegExp(`\\b${c.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(q))
      .map((c) => c.name);
    const targets = mentioned.length > 0 ? mentioned : numericColumns;
    if (targets.length > 0) {
      const columnsLiteral = JSON.stringify(targets).replace(/'/g, "\\'");
      const code = [
        "import pandas as pd",
        `_columns = ${columnsLiteral}`,
        "_rows = []",
        "for _col in _columns:",
        "    _s = pd.to_numeric(df[_col], errors='coerce').dropna()",
        "    _q1 = _s.quantile(0.25)",
        "    _q3 = _s.quantile(0.75)",
        "    _iqr = _q3 - _q1",
        "    _lower = _q1 - 1.5 * _iqr",
        "    _upper = _q3 + 1.5 * _iqr",
        "    _out = _s[(_s < _lower) | (_s > _upper)]",
        "    _rows.append({'column': _col, 'valid_count': int(_s.count()), 'q1': float(_q1), 'q3': float(_q3), 'iqr': float(_iqr), 'lower_fence': float(_lower), 'upper_fence': float(_upper), 'outlier_count': int(_out.count()), 'min_outlier': float(_out.min()) if _out.count() else None, 'max_outlier': float(_out.max()) if _out.count() else None})",
        "result = pd.DataFrame(_rows)",
      ].join("\n");
      return {
        engine: "python",
        code,
        explanation: localAnalyticsNote(language, "iqrExplanation"),
        chart: { type: "none", title: `IQR outliers for ${targets.join(", ")}` },
      };
    }
  }

  // 4. Deterministic revenue grouped by region bar chart when the normalized numeric column exists.
  if (isSimpleRevenueByRegionRequest(csv, q)) {
    const region = findRegionColumn(csv, "region");
    const revenue = findColumn(csv, [/^revenue$/i, /revenue/i]);
    if (region && revenue && csv.columns.find((c) => c.name === revenue)?.type === "number") {
      const copy = localizedCopy(language, "revenueByRegion", region, revenue);
      const sql =
        `SELECT ${normalizeSqlColumn(region)} AS ${quoteIdent(region)}, SUM(${quoteIdent(revenue)}) AS ${quoteIdent(`Total ${revenue}`)} ` +
        `FROM data WHERE ${quoteIdent(region)} IS NOT NULL AND TRIM(${quoteIdent(region)}) <> '' ` +
        `GROUP BY 1 ORDER BY 2 DESC`;
      const profile = profileDataset(csv, { columns: [revenue] }).columns[0];
      const disclosure =
        profile && (profile.invalidCount > 0 || profile.ambiguousCount > 0)
          ? localAnalyticsNote(language, "invalidExcluded", {
              invalid: String(profile.invalidCount),
              ambiguous: String(profile.ambiguousCount),
              metric: revenue,
            })
          : localAnalyticsNote(language, "missingExcluded");
      return {
        engine: "sql",
        code: sql,
        explanation: copy.explanation + disclosure,
        chart: { type: "bar", title: copy.title, xAxis: region, yAxis: `Total ${revenue}` },
        aggregate: {
          category: region,
          aggregation: "sum",
          measures: [{ column: revenue, alias: `Total ${revenue}` }],
        },
      };
    }
  }

  return null;
}
