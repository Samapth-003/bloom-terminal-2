// How Bloom reads words: English, Hindi and common romanised Hindi.
const list = (text) => text.trim().split(/\s+/);

const STOP = new Set(
  list(`a an and are as at be been but by can did do does for from had has have how i in into is it its
  me my of on or please show tell that the their them there these they this to us was we were what when where
  which who why will with would about any give find know much many company companies
  का की के को में से पर है हैं था थी थे हुआ हुई हुए और या क्या कब कहाँ कैसे कौन कितना कितनी कितने ने यह वह इस उस एक बताओ बताइए बारे कंपनी
  ka ki ke ko mein se hai hain tha thi kya kab kahan kaise kaun kitna kitni kitne aur batao bataiye`),
);
const LATEST = new Set(list("latest recent recently newest current ताज़ा ताजा नया नई नवीनतम हालिया taza"));

// Words that mean the same thing in market news. A synonym counts a little less than the word itself.
const GROUPS = [
  "profit profits earning pat munafa munafe मुनाफा मुनाफ़ा मुनाफे लाभ",
  "loss losses ghata घाटा नुकसान",
  "revenue sale turnover topline bikri बिक्री राजस्व आमदनी",
  "debt borrowing loan karz karza कर्ज कर्ज़ ऋण उधार",
  "dividend labhansh लाभांश",
  "result nateeje natije नतीजे नतीजा परिणाम",
  "order contract theka ठेका ऑर्डर अनुबंध",
  "plant factory karkhana कारखाना संयंत्र फैक्ट्री",
  "share stock शेयर",
  "merger acquisition amalgamation takeover विलय अधिग्रहण",
  "expansion expand expands expanding capacity vistar विस्तार क्षमता",
  "meeting baithak बैठक",
  "promoter प्रवर्तक प्रमोटर",
  "rate दर",
  "inflation cpi mahangai महंगाई मुद्रास्फीति",
  "bank बैंक",
  "solar सौर",
  "energy power bijli ऊर्जा बिजली",
  "battery बैटरी",
  "bonus बोनस",
  "buyback पुनर्खरीद बायबैक",
  "price bhav कीमत भाव दाम",
  "government sarkar सरकार",
  "tax कर टैक्स",
  "export exports निर्यात",
  "import imports आयात",
].map(list);

/** A light English stem: plurals only, so that "results" finds "result" and nothing is mangled. */
function stem(w) {
  if (!/^[a-z]+$/.test(w) || w.length < 4) return w;
  if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + "y";
  if (/(ss|us|is)$/.test(w)) return w;
  if (/(ches|shes|xes|sses)$/.test(w)) return w.slice(0, -2);
  return w.endsWith("s") ? w.slice(0, -1) : w;
}
const SAME = new Map();
for (const group of GROUPS) {
  const words = [...new Set(group.map((w) => stem(w.normalize("NFKC"))))];
  for (const w of words) SAME.set(w, words.filter((x) => x !== w));
}
export const synonyms = (word) => SAME.get(word) ?? [];

/** [{ word, raw, start, end }]. "M&M" stays one word, and FY27 and FY2027 read the same. */
export function words(text) {
  const out = [];
  for (const m of text.matchAll(/[\p{L}\p{M}\p{N}]+(?:&[\p{L}\p{N}]+)*/gu)) {
    const raw = m[0];
    const low = raw.normalize("NFKC").toLowerCase();
    const year = /^fy(\d\d)$/.exec(low);
    out.push({ word: year ? "fy20" + year[1] : stem(low), raw, start: m.index, end: m.index + raw.length });
  }
  return out;
}
export const isStop = (w) => STOP.has(w);
export const isLatest = (w) => LATEST.has(w);

const SHORT = /(?:^|[\s(])(?:rs|ltd|no|nos|co|corp|pvt|dr|mr|mrs|ms|st|vs|approx|inc|e\.g|i\.e|[A-Za-z])\.$/i;
/** Sentences as [start, end] positions, so that a quotation is always an exact copy. */
export function sentences(text) {
  const out = [];
  let open = null;
  for (const m of text.matchAll(/\S[^]*?(?:[.!?।]+["'”’)\]]*(?=\s|$)|\n|$)/g)) {
    const start = open ?? m.index;
    const end = m.index + m[0].trimEnd().length;
    open = SHORT.test(text.slice(start, end)) && end < text.trimEnd().length && !m[0].endsWith("\n") ? start : null;
    if (open === null) out.push([start, end]);
  }
  return out;
}
