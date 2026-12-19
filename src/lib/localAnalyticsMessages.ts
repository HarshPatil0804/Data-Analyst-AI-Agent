import type { LanguageCode } from "./language";

export type LocalAnalyticsNote =
  | "invalidExcluded"
  | "missingExcluded"
  | "iqrExplanation"
  | "choroplethUnavailableExplanation"
  | "choroplethUnavailableNarrative"
  | "choroplethStateExplanation"
  | "choroplethStateNarrative";

const NOTES: Record<LanguageCode, Record<LocalAnalyticsNote, string>> = {
  en: {
    invalidExcluded:
      " {invalid} invalid and {ambiguous} ambiguous {metric} value(s) were excluded as NULL and disclosed in data quality metadata.",
    missingExcluded: " Missing values were excluded, not converted to zero.",
    iqrExplanation:
      "Tukey IQR outlier detection (k = 1.5) runs on the same normalized DataFrame used by SQL; invalid and ambiguous values are already missing and are not imputed.",
    choroplethUnavailableExplanation:
      "Choropleth boundary/state requirements are not satisfied.",
    choroplethUnavailableNarrative:
      "A choropleth map cannot be drawn for this dataset. State aggregation requires a state column or a city column whose values resolve to states, plus a numeric measure and matching verified boundary geometry. Built-in India state boundary geometry is not available; import verified GeoJSON boundaries in the map panel or use a bar chart of state totals.",
    choroplethStateExplanation:
      "State totals were aggregated from city names using the offline city reference. Built-in India state boundary geometry is not available, so a bar chart of state totals is shown instead of a choropleth.",
    choroplethStateNarrative:
      "Choropleth map unavailable: {reason} The table shows state-level aggregation from the available city values. To draw a choropleth, import verified state boundary GeoJSON in the map panel with a matching state-name property; otherwise use the bar chart or add a boundary file.",
  },
  hi: {
    invalidExcluded:
      " {invalid} अमान्य और {ambiguous} अस्पष्ट {metric} मान NULL के रूप में हटाए गए और डेटा गुणवत्ता मेटाडेटा में दर्ज किए गए।",
    missingExcluded: " अनुपस्थित मान हटाए गए, शून्य में नहीं बदले गए।",
    iqrExplanation:
      "ट्यूकी IQR आउटलायर पहचान (k = 1.5) उसी सामान्यीकृत DataFrame पर चलती है जिसका उपयोग SQL करता है; अमान्य और अस्पष्ट मान पहले से अनुपस्थित हैं और उनकी पूर्ति नहीं की जाती।",
    choroplethUnavailableExplanation:
      "कोरोप्लेथ सीमा/राज्य आवश्यकताएँ पूरी नहीं होती हैं।",
    choroplethUnavailableNarrative:
      "इस डेटासेट के लिए कोरोप्लेथ नक्शा नहीं बनाया जा सकता। राज्य-वार योग के लिए राज्य स्तंभ या ऐसा शहर स्तंभ चाहिए जिसके मान राज्यों में बदलते हों, साथ में संख्यात्मक माप और जुड़ी हुई सत्यापित सीमा भूमिती चाहिए। अंगभूत भारत राज्य सीमा भूमिती उपलब्ध नहीं है; नक्शा पैनल में सत्यापित GeoJSON सीमाएँ आयात करें या राज्य कुलों का बार चार्ट उपयोग करें।",
    choroplethStateExplanation:
      "राज्य कुल शहर नामों से ऑफ़लाइन शहर संदर्भ का उपयोग करके एकत्र किए गए। अंगभूत भारत राज्य सीमा भूमिती उपलब्ध नहीं है, इसलिए कोरोप्लेथ के बजाय राज्य कुलों का बार चार्ट दिखाया गया है।",
    choroplethStateNarrative:
      "कोरोप्लेथ नक्शा उपलब्ध नहीं है: अंगभूत भारत राज्य सीमा भूमिती उपलब्ध नहीं है। तालिका उपलब्ध शहर मानों से राज्य-स्तर का योग दिखाती है। कोरोप्लेथ बनाने के लिए नक्शा पैनल में राज्य-नाम गुणधर्म वाली सत्यापित राज्य सीमा GeoJSON आयात करें; अन्यथा बार चार्ट उपयोग करें या सीमा फ़ाइल जोड़ें।",
  },
  mr: {
    invalidExcluded:
      " {invalid} अवैध आणि {ambiguous} अस्पष्ट {metric} मूल्ये NULL म्हणून वगळली आणि डेटा गुणवत्ता मेटाडेटामध्ये नोंदवली.",
    missingExcluded: " गहाळ मूल्ये वगळली, शून्यात बदलली नाहीत.",
    iqrExplanation:
      "ट्यूकी IQR बाह्यमूल्य शोध (k = 1.5) SQL वापरत असलेल्या त्याच सामान्यीकृत DataFrame वर चालतो; अवैध आणि अस्पष्ट मूल्ये आधीच गहाळ आहेत आणि त्यांची भर घातली जात नाही.",
    choroplethUnavailableExplanation:
      "प्रदेश रंग नकाशाच्या सीमा/राज्य आवश्यकता पूर्ण होत नाहीत.",
    choroplethUnavailableNarrative:
      "या डेटासेटसाठी प्रदेश रंग नकाशा तयार करता येत नाही. राज्यनिहाय बेरजेसाठी राज्य स्तंभ किंवा राज्यांमध्ये रूपांतरित होणारी शहर मूल्ये असलेला स्तंभ, त्यासोबत संख्यात्मक माप आणि जुळणारी सत्यापित सीमा भूमिती लागते. अंगभूत भारत राज्य सीमा भूमिती उपलब्ध नाही; नकाशा पॅनेलमध्ये सत्यापित GeoJSON सीमा आयात करा किंवा राज्य एकूणांचा बार आलेख वापरा.",
    choroplethStateExplanation:
      "राज्य एकूण शहरांच्या नावांवरून ऑफलाइन शहर संदर्भाचा वापर करून एकत्र केले. अंगभूत भारत राज्य सीमा भूमिती उपलब्ध नाही, म्हणून प्रदेश रंग नकाशाऐवजी राज्य एकूणांचा बार आलेख दाखवला आहे.",
    choroplethStateNarrative:
      "प्रदेश रंग नकाशा उपलब्ध नाही: अंगभूत भारत राज्य सीमा भूमिती उपलब्ध नाही. तक्ता उपलब्ध शहर मूल्यांवरून राज्यनिहाय बेरीज दाखवतो. प्रदेश रंग नकाशा काढण्यासाठी नकाशा पॅनेलमध्ये राज्य-नाव गुणधर्म असलेली सत्यापित राज्य सीमा GeoJSON आयात करा; अन्यथा बार आलेख वापरा किंवा सीमा फाइल जोडा.",
  },
  gu: {
    invalidExcluded:
      " {invalid} અમાન્ય અને {ambiguous} અસ્પષ્ટ {metric} મૂલ્યો NULL તરીકે બાકાત કરવામાં આવ્યા અને ડેટા ગુણવત્તા મેટાડેટામાં નોંધાયા.",
    missingExcluded: " ગુમ મૂલ્યો બાકાત કરવામાં આવ્યા, શૂન્યમાં બદલ્યા નહીં.",
    iqrExplanation:
      "ટ્યુકી IQR આઉટલાયર શોધ (k = 1.5) SQL વાપરે છે તે જ સામાન્ય કરેલા DataFrame પર ચાલે છે; અમાન્ય અને અસ્પષ્ટ મૂલ્યો પહેલેથી ગુમ છે અને તેમની ભરપાઈ કરવામાં આવતી નથી.",
    choroplethUnavailableExplanation:
      "કોરોપ્લેથ સીમા/રાજ્યની આવશ્યકતાઓ પૂરી થતી નથી.",
    choroplethUnavailableNarrative:
      "આ ડેટાસેટ માટે કોરોપ્લેથ નકશો દોરી શકાતો નથી. રાજ્ય પ્રમાણે સરવાળા માટે રાજ્ય સ્તંભ અથવા રાજ્યોમાં ફેરવાતાં શહેર મૂલ્યોવાળો સ્તંભ, સાથે સંખ્યાત્મક માપ અને જોડાયેલી સત્યાપિત સીમા ભૂમિતિ જરૂરી છે. અંગભૂત ભારત રાજ્ય સીમા ભૂમિતિ ઉપલબ્ધ નથી; નકશા પેનલમાં સત્યાપિત GeoJSON સીમાઓ આયાત કરો અથવા રાજ્ય કુલોનો બાર ચાર્ટ વાપરો.",
    choroplethStateExplanation:
      "રાજ્ય કુલો શહેરોના નામોમાંથી ઑફલાઇન શહેર સંદર્ભ વાપરીને એકત્ર કરવામાં આવ્યા. અંગભૂત ભારત રાજ્ય સીમા ભૂમિતિ ઉપલબ્ધ નથી, તેથી કોરોપ્લેથને બદલે રાજ્ય કુલોનો બાર ચાર્ટ દેખાડ્યો છે.",
    choroplethStateNarrative:
      "કોરોપ્લેથ નકશો ઉપલબ્ધ નથી: અંગભૂત ભારત રાજ્ય સીમા ભૂમિતિ ઉપલબ્ધ નથી. કોષ્ટક ઉપલબ્ધ શહેર મૂલ્યોમાંથી રાજ્ય-સ્તરીય સરવાળો દેખાડે છે. કોરોપ્લેથ દોરવા માટે નકશા પેનલમાં રાજ્ય-નામ ગુણધર્મવાળી સત્યાપિત રાજ્ય સીમા GeoJSON આયાત કરો; અન્યથા બાર ચાર્ટ વાપરો અથવા સીમા ફાઇલ ઉમેરો.",
  },
  ta: {
    invalidExcluded:
      " {invalid} செல்லாத மற்றும் {ambiguous} தெளிவற்ற {metric} மதிப்புகள் NULL ஆக விலக்கப்பட்டு தரவு தர மெட்டாடேட்டாவில் பதிவு செய்யப்பட்டன.",
    missingExcluded: " காணாமல் போன மதிப்புகள் விலக்கப்பட்டன, பூஜ்ஜியமாக மாற்றப்படவில்லை.",
    iqrExplanation:
      "டுக்கி IQR வெளிநிலை கண்டறிதல் (k = 1.5) SQL பயன்படுத்தும் அதே இயல்பாக்கப்பட்ட DataFrame இல் இயங்குகிறது; செல்லாத மற்றும் தெளிவற்ற மதிப்புகள் ஏற்கனவே காணாமல் உள்ளன, அவை நிரப்பப்படுவதில்லை.",
    choroplethUnavailableExplanation:
      "கோரோப்ளெத் எல்லை/மாநிலத் தேவைகள் பூர்த்தி செய்யப்படவில்லை.",
    choroplethUnavailableNarrative:
      "இந்த தரவுத்தொகுப்புக்கு கோரோப்ளெத் வரைபடத்தை வரைய முடியாது. மாநில வாரியான கூட்டுத்தொகைக்கு மாநில நெடுவரிசை அல்லது மாநிலங்களாக மாறும் நகர மதிப்புகள் கொண்ட நெடுவரிசை, சேர்ந்து எண் அளவீடு மற்றும் பொருந்தும் சரிபார்க்கப்பட்ட எல்லை வடிவியல் தேவை. உள்ளமைந்த இந்திய மாநில எல்லை வடிவியல் கிடைக்கவில்லை; வரைபட பேனலில் சரிபார்க்கப்பட்ட GeoJSON எல்லைகளை இறக்குமதி செய்யுங்கள் அல்லது மாநில மொத்தங்களின் பார் வரைபடத்தைப் பயன்படுத்துங்கள்.",
    choroplethStateExplanation:
      "மாநில மொத்தங்கள் நகரப் பெயர்களிலிருந்து ஆஃப்லைன் நகர குறிப்பைப் பயன்படுத்தி தொகுக்கப்பட்டன. உள்ளமைந்த இந்திய மாநில எல்லை வடிவியல் கிடைக்கவில்லை, எனவே கோரோப்ளெத்துக்குப் பதிலாக மாநில மொத்தங்களின் பார் வரைபடம் காட்டப்படுகிறது.",
    choroplethStateNarrative:
      "கோரோப்ளெத் வரைபடம் கிடைக்கவில்லை: உள்ளமைந்த இந்திய மாநில எல்லை வடிவியல் கிடைக்கவில்லை. அட்டவணை கிடைக்கும் நகர மதிப்புகளிலிருந்து மாநில-அளவு கூட்டுத்தொகையைக் காட்டுகிறது. கோரோப்ளெத் வரைய வரைபட பேனலில் மாநில-பெயர் பண்புள்ள சரிபார்க்கப்பட்ட மாநில எல்லை GeoJSON ஐ இறக்குமதி செய்யுங்கள்; இல்லையேல் பார் வரைபடத்தைப் பயன்படுத்துங்கள் அல்லது எல்லை கோப்பைச் சேர்க்கவும்.",
  },
  te: {
    invalidExcluded:
      " {invalid} చెల్లని మరియు {ambiguous} అస్పష్టమైన {metric} విలువలు NULLగా మినహాయించబడి డేటా నాణ్యత మెటాడేటాలో నమోదు చేయబడ్డాయి.",
    missingExcluded: " తప్పిపోయిన విలువలు మినహాయించబడ్డాయి, సున్నాగా మార్చబడలేదు.",
    iqrExplanation:
      "టుకీ IQR అవుట్‌లైయర్ గుర్తింపు (k = 1.5) SQL ఉపయోగించే అదే సాధారణీకరించిన DataFrame పై నడుస్తుంది; చెల్లని మరియు అస్పష్టమైన విలువలు ఇప్పటికే తప్పిపోయాయి మరియు వాటిని నింపరు.",
    choroplethUnavailableExplanation:
      "కోరోప్లెత్ సరిహద్దు/రాష్ట్ర అవసరాలు నెరవేరలేదు.",
    choroplethUnavailableNarrative:
      "ఈ డేటాసెట్ కోసం కోరోప్లెత్ మ్యాప్ గీయలేము. రాష్ట్రాల వారీగా మొత్తాలకు రాష్ట్ర నిలువు వరుస లేదా రాష్ట్రాలుగా మారే నగర విలువలు ఉన్న నిలువు వరుస, దానితో సంఖ్యా కొలత మరియు సరిపోయే ధృవీకరించిన సరిహద్దు జ్యామితి అవసరం. అంతర్నిర్మిత భారత రాష్ట్ర సరిహద్దు జ్యామితి అందుబాటులో లేదు; మ్యాప్ ప్యానెల్‌లో ధృవీకరించిన GeoJSON సరిహద్దులను దిగుమతి చేయండి లేదా రాష్ట్ర మొత్తాల బార్ చార్ట్‌ను ఉపయోగించండి.",
    choroplethStateExplanation:
      "రాష్ట్ర మొత్తాలు నగర పేర్ల నుండి ఆఫ్‌లైన్ నగర సూచనను ఉపయోగించి సమూహపరచబడ్డాయి. అంతర్నిర్మిత భారత రాష్ట్ర సరిహద్దు జ్యామితి అందుబాటులో లేదు, కాబట్టి కోరోప్లెత్‌కు బదులుగా రాష్ట్ర మొత్తాల బార్ చార్ట్ చూపబడింది.",
    choroplethStateNarrative:
      "కోరోప్లెత్ మ్యాప్ అందుబాటులో లేదు: అంతర్నిర్మిత భారత రాష్ట్ర సరిహద్దు జ్యామితి అందుబాటులో లేదు. పట్టిక అందుబాటులో ఉన్న నగర విలువల నుండి రాష్ట్ర-స్థాయి సమూహాన్ని చూపుతుంది. కోరోప్లెత్ గీయడానికి మ్యాప్ ప్యానెల్‌లో రాష్ట్ర-పేరు లక్షణం ఉన్న ధృవీకరించిన రాష్ట్ర సరిహద్దు GeoJSON ను దిగుమతి చేయండి; లేకపోతే బార్ చార్ట్‌ను ఉపయోగించండి లేదా సరిహద్దు ఫైల్‌ను జోడించండి.",
  },
  bn: {
    invalidExcluded:
      " {invalid} অবৈধ এবং {ambiguous} অস্পষ্ট {metric} মান NULL হিসেবে বাদ দেওয়া হয়েছে এবং ডেটা গুণমান মেটাডেটায় নথিভুক্ত করা হয়েছে।",
    missingExcluded: " অনুপস্থিত মান বাদ দেওয়া হয়েছে, শূন্যে রূপান্তর করা হয়নি।",
    iqrExplanation:
      "টুকি IQR আউটলায়ার শনাক্তকরণ (k = 1.5) SQL যে একই স্বাভাবিককৃত DataFrame ব্যবহার করে তার উপর চলে; অবৈধ ও অস্পষ্ট মান ইতিমধ্যে অনুপস্থিত এবং সেগুলি পূরণ করা হয় না।",
    choroplethUnavailableExplanation:
      "কোরোপ্লেথ সীমানা/রাজ্য প্রয়োজনীয়তা পূরণ হয় না।",
    choroplethUnavailableNarrative:
      "এই ডেটাসেটের জন্য কোরোপ্লেথ মানচিত্র আঁকা যায় না। রাজ্য অনুযায়ী যোগের জন্য রাজ্য কলাম বা রাজ্যে রূপান্তরিত শহর মানের কলাম, সঙ্গে সংখ্যাসূচক মাপ এবং মিলযুক্ত যাচাইকৃত সীমানা জ্যামিতি দরকার। অন্তর্নির্মিত ভারত রাজ্য সীমানা জ্যামিতি নেই; মানচিত্র প্যানেলে যাচাইকৃত GeoJSON সীমানা আমদানি করুন অথবা রাজ্য মোটের বার চার্ট ব্যবহার করুন।",
    choroplethStateExplanation:
      "রাজ্য মোট শহরের নাম থেকে অফলাইন শহর রেফারেন্স ব্যবহার করে একত্র করা হয়েছে। অন্তর্নির্মিত ভারত রাজ্য সীমানা জ্যামিতি নেই, তাই কোরোপ্লেথের বদলে রাজ্য মোটের বার চার্ট দেখানো হয়েছে।",
    choroplethStateNarrative:
      "কোরোপ্লেথ মানচিত্র উপলব্ধ নয়: অন্তর্নির্মিত ভারত রাজ্য সীমানা জ্যামিতি নেই। টেবিল উপলব্ধ শহর মান থেকে রাজ্য-স্তরের যোগ দেখায়। কোরোপ্লেথ আঁকতে মানচিত্র প্যানেলে রাজ্য-নাম বৈশিষ্ট্যসহ যাচাইকৃত রাজ্য সীমানা GeoJSON আমদানি করুন; অন্যথায় বার চার্ট ব্যবহার করুন বা সীমানা ফাইল যোগ করুন।",
  },
  kn: {
    invalidExcluded:
      " {invalid} ಅಮಾನ್ಯ ಮತ್ತು {ambiguous} ಅಸ್ಪಷ್ಟ {metric} ಮೌಲ್ಯಗಳನ್ನು NULL ಆಗಿ ಹೊರಗಿಡಲಾಗಿದೆ ಮತ್ತು ಡೇಟಾ ಗುಣಮಟ್ಟ ಮೆಟಾಡೇಟಾದಲ್ಲಿ ದಾಖಲಿಸಲಾಗಿದೆ.",
    missingExcluded: " ಕಾಣೆಯಾದ ಮೌಲ್ಯಗಳನ್ನು ಹೊರಗಿಡಲಾಗಿದೆ, ಶೂನ್ಯಕ್ಕೆ ಬದಲಾಯಿಸಿಲ್ಲ.",
    iqrExplanation:
      "ಟುಕಿ IQR ಔಟ್‌ಲೈಯರ್ ಪತ್ತೆ (k = 1.5) SQL ಬಳಸುವ ಅದೇ ಸಾಮಾನ್ಯೀಕೃತ DataFrame ನಲ್ಲಿ ಚಲಿಸುತ್ತದೆ; ಅಮಾನ್ಯ ಮತ್ತು ಅಸ್ಪಷ್ಟ ಮೌಲ್ಯಗಳು ಈಗಾಗಲೇ ಕಾಣೆಯಾಗಿವೆ ಮತ್ತು ಅವುಗಳನ್ನು ತುಂಬಿಸಲಾಗುವುದಿಲ್ಲ.",
    choroplethUnavailableExplanation:
      "ಕೊರೊಪ್ಲೆತ್ ಗಡಿ/ರಾಜ್ಯ ಅವಶ್ಯಕತೆಗಳು ಪೂರೈಸಿಲ್ಲ.",
    choroplethUnavailableNarrative:
      "ಈ ಡೇಟಾಸೆಟ್‌ಗೆ ಕೊರೊಪ್ಲೆತ್ ನಕ್ಷೆ ರಚಿಸಲಾಗುವುದಿಲ್ಲ. ರಾಜ್ಯವಾರು ಮೊತ್ತಕ್ಕೆ ರಾಜ್ಯ ಕಾಲಮ್ ಅಥವಾ ರಾಜ್ಯಗಳಾಗಿ ಬದಲಾಗುವ ನಗರ ಮೌಲ್ಯಗಳ ಕಾಲಮ್, ಜೊತೆಗೆ ಸಂಖ್ಯಾ ಅಳತೆ ಮತ್ತು ಹೊಂದುವ ಪರಿಶೀಲಿತ ಗಡಿ ಜ್ಯಾಮಿತಿ ಬೇಕು. ಅಂತರ್ನಿರ್ಮಿತ ಭಾರತ ರಾಜ್ಯ ಗಡಿ ಜ್ಯಾಮಿತಿ ಲಭ್ಯವಿಲ್ಲ; ನಕ್ಷೆ ಪ್ಯಾನೆಲ್‌ನಲ್ಲಿ ಪರಿಶೀಲಿತ GeoJSON ಗಡಿಗಳನ್ನು ಆಮದು ಮಾಡಿ ಅಥವಾ ರಾಜ್ಯ ಮೊತ್ತಗಳ ಬಾರ್ ಚಾರ್ಟ್ ಬಳಸಿ.",
    choroplethStateExplanation:
      "ರಾಜ್ಯ ಮೊತ್ತಗಳನ್ನು ನಗರ ಹೆಸರುಗಳಿಂದ ಆಫ್‌ಲೈನ್ ನಗರ ಉಲ್ಲೇಖ ಬಳಸಿ ಒಟ್ಟುಗೂಡಿಸಲಾಗಿದೆ. ಅಂತರ್ನಿರ್ಮಿತ ಭಾರತ ರಾಜ್ಯ ಗಡಿ ಜ್ಯಾಮಿತಿ ಲಭ್ಯವಿಲ್ಲ, ಆದ್ದರಿಂದ ಕೊರೊಪ್ಲೆತ್ ಬದಲಿಗೆ ರಾಜ್ಯ ಮೊತ್ತಗಳ ಬಾರ್ ಚಾರ್ಟ್ ತೋರಿಸಲಾಗಿದೆ.",
    choroplethStateNarrative:
      "ಕೊರೊಪ್ಲೆತ್ ನಕ್ಷೆ ಲಭ್ಯವಿಲ್ಲ: ಅಂತರ್ನಿರ್ಮಿತ ಭಾರತ ರಾಜ್ಯ ಗಡಿ ಜ್ಯಾಮಿತಿ ಲಭ್ಯವಿಲ್ಲ. ಕೋಷ್ಟಕ ಲಭ್ಯವಿರುವ ನಗರ ಮೌಲ್ಯಗಳಿಂದ ರಾಜ್ಯ-ಮಟ್ಟದ ಮೊತ್ತ ತೋರಿಸುತ್ತದೆ. ಕೊರೊಪ್ಲೆತ್ ರಚಿಸಲು ನಕ್ಷೆ ಪ್ಯಾನೆಲ್‌ನಲ್ಲಿ ರಾಜ್ಯ-ಹೆಸರು ಗುಣಲಕ್ಷಣವಿರುವ ಪರಿಶೀಲಿತ ರಾಜ್ಯ ಗಡಿ GeoJSON ಆಮದು ಮಾಡಿ; ಇಲ್ಲದಿದ್ದರೆ ಬಾರ್ ಚಾರ್ಟ್ ಬಳಸಿ ಅಥವಾ ಗಡಿ ಫೈಲ್ ಸೇರಿಸಿ.",
  },
  ml: {
    invalidExcluded:
      " {invalid} അസാധുവായതും {ambiguous} അവ്യക്തവുമായ {metric} മൂല്യങ്ങൾ NULL ആയി ഒഴിവാക്കി ഡാറ്റാ ഗുണനിലവാര മെറ്റാഡാറ്റയിൽ രേഖപ്പെടുത്തി.",
    missingExcluded: " കാണാത്ത മൂല്യങ്ങൾ ഒഴിവാക്കി, പൂജ്യമാക്കി മാറ്റിയിട്ടില്ല.",
    iqrExplanation:
      "ടുക്കി IQR ഔട്ട്‌ലയർ കണ്ടെത്തൽ (k = 1.5) SQL ഉപയോഗിക്കുന്ന അതേ സാധാരണീകരിച്ച DataFrame-ൽ പ്രവർത്തിക്കുന്നു; അസാധുവും അവ്യക്തവുമായ മൂല്യങ്ങൾ ഇതിനകം കാണാതായവയാണ്, അവ പൂരിപ്പിക്കുന്നില്ല.",
    choroplethUnavailableExplanation:
      "കോറോപ്ലെത്ത് അതിർത്തി/സംസ്ഥാന ആവശ്യകതകൾ പാലിക്കുന്നില്ല.",
    choroplethUnavailableNarrative:
      "ഈ ഡാറ്റാസെറ്റിനായി കോറോപ്ലെത്ത് മാപ്പ് വരയ്ക്കാനാകില്ല. സംസ്ഥാന അനുസരിച്ചുള്ള ആകെത്തുകയ്ക്ക് സംസ്ഥാന നിര അല്ലെങ്കിൽ സംസ്ഥാനങ്ങളായി മാറുന്ന നഗര മൂല്യങ്ങളുള്ള നിര, അതിനൊപ്പം സംഖ്യാ അളവും പൊരുത്തപ്പെടുന്ന പരിശോധിച്ച അതിർത്തി ജ്യാമിതിയും വേണം. ബിൽറ്റ്-ഇൻ ഇന്ത്യ സംസ്ഥാന അതിർത്തി ജ്യാമിതി ലഭ്യമല്ല; മാപ്പ് പാനലിൽ പരിശോധിച്ച GeoJSON അതിർത്തികൾ ഇറക്കുമതി ചെയ്യുക അല്ലെങ്കിൽ സംസ്ഥാന ആകെത്തുകയുടെ ബാർ ചാർട്ട് ഉപയോഗിക്കുക.",
    choroplethStateExplanation:
      "സംസ്ഥാന ആകെത്തുക നഗര നാമങ്ങളിൽ നിന്ന് ഓഫ്‌ലൈൻ നഗര റഫറൻസ് ഉപയോഗിച്ച് സമാഹരിച്ചു. ബിൽറ്റ്-ഇൻ ഇന്ത്യ സംസ്ഥാന അതിർത്തി ജ്യാമിതി ലഭ്യമല്ല, അതിനാൽ കോറോപ്ലെത്തിന് പകരം സംസ്ഥാന ആകെത്തുകയുടെ ബാർ ചാർട്ട് കാണിച്ചു.",
    choroplethStateNarrative:
      "കോറോപ്ലെത്ത് മാപ്പ് ലഭ്യമല്ല: ബിൽറ്റ്-ഇൻ ഇന്ത്യ സംസ്ഥാന അതിർത്തി ജ്യാമിതി ലഭ്യമല്ല. പട്ടിക ലഭ്യമായ നഗര മൂല്യങ്ങളിൽ നിന്ന് സംസ്ഥാനതല ആകെത്തുക കാണിക്കുന്നു. കോറോപ്ലെത്ത് വരയ്ക്കാൻ മാപ്പ് പാനലിൽ സംസ്ഥാന-നാമ ഗുണമുള്ള പരിശോധിച്ച സംസ്ഥാന അതിർത്തി GeoJSON ഇറക്കുമതി ചെയ്യുക; അല്ലെങ്കിൽ ബാർ ചാർട്ട് ഉപയോഗിക്കുക അല്ലെങ്കിൽ അതിർത്തി ഫയൽ ചേർക്കുക.",
  },
  pa: {
    invalidExcluded:
      " {invalid} ਅਵੈਧ ਅਤੇ {ambiguous} ਅਸਪਸ਼ਟ {metric} ਮੁੱਲ NULL ਵਜੋਂ ਬਾਹਰ ਰੱਖੇ ਗਏ ਅਤੇ ਡੇਟਾ ਗੁਣਵੱਤਾ ਮੈਟਾਡੇਟਾ ਵਿੱਚ ਦਰਜ ਕੀਤੇ ਗਏ।",
    missingExcluded: " ਗੁੰਮ ਮੁੱਲ ਬਾਹਰ ਰੱਖੇ ਗਏ, ਜ਼ੀਰੋ ਵਿੱਚ ਨਹੀਂ ਬਦਲੇ।",
    iqrExplanation:
      "ਟੂਕੀ IQR ਆਊਟਲਾਇਰ ਖੋਜ (k = 1.5) SQL ਵਰਤਦੇ ਉਸੇ ਸਾਮਾਨਿਕ DataFrame ਉੱਤੇ ਚੱਲਦੀ ਹੈ; ਅਵੈਧ ਅਤੇ ਅਸਪਸ਼ਟ ਮੁੱਲ ਪਹਿਲਾਂ ਹੀ ਗੁੰਮ ਹਨ ਅਤੇ ਉਹਨਾਂ ਦੀ ਭਰਤੀ ਨਹੀਂ ਕੀਤੀ ਜਾਂਦੀ।",
    choroplethUnavailableExplanation:
      "ਕੋਰੋਪਲੈਥ ਸੀਮਾ/ਰਾਜ ਲੋੜਾਂ ਪੂਰੀਆਂ ਨਹੀਂ ਹੁੰਦੀਆਂ।",
    choroplethUnavailableNarrative:
      "ਇਸ ਡੇਟਾਸੈਟ ਲਈ ਕੋਰੋਪਲੈਥ ਨਕਸ਼ਾ ਨਹੀਂ ਬਣਾਇਆ ਜਾ ਸਕਦਾ। ਰਾਜ ਅਨੁਸਾਰ ਜੋੜ ਲਈ ਰਾਜ ਕਾਲਮ ਜਾਂ ਰਾਜਾਂ ਵਿੱਚ ਬਦਲਣ ਵਾਲੇ ਸ਼ਹਿਰ ਮੁੱਲਾਂ ਵਾਲਾ ਕਾਲਮ, ਨਾਲ ਸੰਖਿਆਤਮਕ ਮਾਪ ਅਤੇ ਮੇਲ ਖਾਂਦੀ ਪ੍ਰਮਾਣਿਤ ਸੀਮਾ ਜਿਓਮੈਟਰੀ ਲੋੜੀਂਦੀ ਹੈ। ਅੰਦਰੂਨੀ ਭਾਰਤ ਰਾਜ ਸੀਮਾ ਜਿਓਮੈਟਰੀ ਉਪਲਬਧ ਨਹੀਂ; ਨਕਸ਼ਾ ਪੈਨਲ ਵਿੱਚ ਪ੍ਰਮਾਣਿਤ GeoJSON ਸੀਮਾਵਾਂ ਆਯਾਤ ਕਰੋ ਜਾਂ ਰਾਜ ਕੁੱਲਾਂ ਦਾ ਬਾਰ ਚਾਰਟ ਵਰਤੋ।",
    choroplethStateExplanation:
      "ਰਾਜ ਕੁੱਲ ਸ਼ਹਿਰਾਂ ਦੇ ਨਾਮਾਂ ਤੋਂ ਆਫ਼ਲਾਈਨ ਸ਼ਹਿਰ ਹਵਾਲੇ ਦੀ ਵਰਤੋਂ ਕਰਕੇ ਇਕੱਠੇ ਕੀਤੇ ਗਏ। ਅੰਦਰੂਨੀ ਭਾਰਤ ਰਾਜ ਸੀਮਾ ਜਿਓਮੈਟਰੀ ਉਪਲਬਧ ਨਹੀਂ, ਇਸ ਲਈ ਕੋਰੋਪਲੈਥ ਦੀ ਥਾਂ ਰਾਜ ਕੁੱਲਾਂ ਦਾ ਬਾਰ ਚਾਰਟ ਦਿਖਾਇਆ ਗਿਆ।",
    choroplethStateNarrative:
      "ਕੋਰੋਪਲੈਥ ਨਕਸ਼ਾ ਉਪਲਬਧ ਨਹੀਂ: ਅੰਦਰੂਨੀ ਭਾਰਤ ਰਾਜ ਸੀਮਾ ਜਿਓਮੈਟਰੀ ਉਪਲਬਧ ਨਹੀਂ। ਟੇਬਲ ਉਪਲਬਧ ਸ਼ਹਿਰ ਮੁੱਲਾਂ ਤੋਂ ਰਾਜ-ਪੱਧਰੀ ਜੋੜ ਦਿਖਾਉਂਦੀ ਹੈ। ਕੋਰੋਪਲੈਥ ਬਣਾਉਣ ਲਈ ਨਕਸ਼ਾ ਪੈਨਲ ਵਿੱਚ ਰਾਜ-ਨਾਮ ਵਿਸ਼ੇਸ਼ਤਾ ਵਾਲੀ ਪ੍ਰਮਾਣਿਤ ਰਾਜ ਸੀਮਾ GeoJSON ਆਯਾਤ ਕਰੋ; ਨਹੀਂ ਤਾਂ ਬਾਰ ਚਾਰਟ ਵਰਤੋ ਜਾਂ ਸੀਮਾ ਫਾਈਲ ਜੋੜੋ।",
  },
  es: {
    invalidExcluded:
      " {invalid} valor(es) no válido(s) y {ambiguous} ambiguo(s) de {metric} se excluyeron como NULL y se documentaron en los metadatos de calidad de datos.",
    missingExcluded: " Los valores faltantes se excluyeron; no se convirtieron en cero.",
    iqrExplanation:
      "La detección de valores atípicos IQR de Tukey (k = 1.5) se ejecuta en el mismo DataFrame normalizado que usa SQL; los valores inválidos y ambiguos ya están ausentes y no se imputan.",
    choroplethUnavailableExplanation:
      "No se cumplen los requisitos de límites/estados para el mapa de coropletas.",
    choroplethUnavailableNarrative:
      "No se puede dibujar un mapa de coropletas para este conjunto de datos. La agregación por estado requiere una columna de estado o una columna de ciudad cuyos valores se resuelvan a estados, además de una medida numérica y geometría de límites verificada coincidente. La geometría integrada de límites estatales de India no está disponible; importa límites GeoJSON verificados en el panel del mapa o usa un gráfico de barras de totales por estado.",
    choroplethStateExplanation:
      "Los totales por estado se agregaron a partir de nombres de ciudades usando la referencia fuera de línea de ciudades. La geometría integrada de límites estatales de India no está disponible, por lo que se muestra un gráfico de barras de totales por estado en lugar de un mapa de coropletas.",
    choroplethStateNarrative:
      "Mapa de coropletas no disponible: la geometría integrada de límites estatales de India no está disponible. La tabla muestra la agregación por estado a partir de los valores de ciudad disponibles. Para dibujar un mapa de coropletas, importa GeoJSON verificado de límites estatales en el panel del mapa con una propiedad de nombre de estado coincidente; de lo contrario, usa el gráfico de barras o añade un archivo de límites.",
  },
  fr: {
    invalidExcluded:
      " {invalid} valeur(s) invalide(s) et {ambiguous} ambiguë(s) pour {metric} ont été exclues comme NULL et consignées dans les métadonnées de qualité des données.",
    missingExcluded: " Les valeurs manquantes ont été exclues, sans être remplacées par zéro.",
    iqrExplanation:
      "La détection des valeurs aberrantes IQR de Tukey (k = 1.5) s'exécute sur le même DataFrame normalisé que la requête SQL ; les valeurs invalides et ambiguës sont déjà manquantes et ne sont pas imputées.",
    choroplethUnavailableExplanation:
      "Les exigences de limites/états pour la carte choroplèthe ne sont pas satisfaites.",
    choroplethUnavailableNarrative:
      "Une carte choroplèthe ne peut pas être dessinée pour ce jeu de données. L'agrégation par état nécessite une colonne d'état ou une colonne de ville dont les valeurs se résolvent en états, ainsi qu'une mesure numérique et une géométrie de limites vérifiée correspondante. La géométrie intégrée des limites des États de l'Inde n'est pas disponible ; importez des limites GeoJSON vérifiées dans le panneau de la carte ou utilisez un graphique à barres des totaux par état.",
    choroplethStateExplanation:
      "Les totaux par état ont été agrégés à partir des noms de ville à l'aide de la référence hors ligne des villes. La géométrie intégrée des limites des États de l'Inde n'est pas disponible ; un graphique à barres des totaux par état est donc affiché à la place d'une carte choroplèthe.",
    choroplethStateNarrative:
      "Carte choroplèthe indisponible : la géométrie intégrée des limites des États de l'Inde n'est pas disponible. Le tableau montre l'agrégation par état à partir des valeurs de ville disponibles. Pour dessiner une carte choroplèthe, importez un GeoJSON vérifié des limites d'état dans le panneau de la carte avec une propriété de nom d'état correspondante ; sinon, utilisez le graphique à barres ou ajoutez un fichier de limites.",
  },
};

export function localAnalyticsNote(
  language: LanguageCode,
  key: LocalAnalyticsNote,
  values: Record<string, string> = {}
): string {
  const template = NOTES[language]?.[key] || NOTES.en[key];
  return template.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}
