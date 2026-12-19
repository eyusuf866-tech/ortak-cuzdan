// Türkçe doğal dil hızlı giriş çözümleyicisi (yerel kurallar, harici servis yok)
import { parseTL } from './money.js';
import { today, addDays, parse as pd, ymd } from './dates.js';
import { UNIT_ALIASES, normName, ub } from './shopping.js';

const STORES = ['migros', 'a101', 'bim', 'şok', 'carrefour', 'carrefoursa', 'macrocenter', 'metro', 'file', 'hakmar', 'onur', 'tarım kredi', 'getir', 'trendyol', 'hepsiburada', 'amazon', 'ikea', 'koçtaş', 'starbucks', 'opet', 'shell', 'bp', 'petrol ofisi', 'total', 'gratis', 'watsons', 'rossmann', 'decathlon', 'lc waikiki', 'koton', 'defacto', 'zara', 'mediamarkt', 'teknosa', 'yemeksepeti'];
const TITLE = s => s.split(' ').map(w => w === 'a101' ? 'A101' : w === 'bim' ? 'BİM' : w === 'bp' ? 'BP' : w.charAt(0).toLocaleUpperCase('tr-TR') + w.slice(1)).join(' ');

// [anahtar kelime regex, kategori, alt kategori]
const CAT_RULES_RAW = [
  [/\b(kedi maması|köpek maması|mama)\b/, 'evcil', 'Mama'],
  [/\b(kedi kumu|kum)\b/, 'evcil', 'Kum'],
  [/\b(veteriner|vet)\b/, 'evcil', 'Veteriner'],
  [/\b(kedi|köpek)\b/, 'evcil', ''],
  [/\b(benzin|mazot|motorin|akaryakıt|yakıt|lpg|opet|shell|bp|petrol ofisi|total)\b/, 'yakit', ''],
  [/\b(elektrik)\b/, 'faturalar', 'Elektrik'], [/\b(doğalgaz|doğal gaz|igdaş)\b/, 'faturalar', 'Doğalgaz'],
  [/\b(su faturası|iski|aski)\b/, 'faturalar', 'Su'], [/\b(internet)\b/, 'faturalar', 'İnternet'],
  [/\b(telefon faturası|gsm|turkcell|vodafone|türk telekom)\b/, 'faturalar', 'Telefon'], [/\bfatura/, 'faturalar', ''],
  [/\b(kira)\b/, 'kira', ''], [/\b(aidat)\b/, 'aidat', ''],
  [/\b(netflix|spotify|youtube|disney|amazon prime|exxen|blutv|icloud|abonelik)\b/, 'abonelik', ''],
  [/\b(market|migros|a101|bim|şok|carrefour|carrefoursa|macrocenter|metro|file|hakmar|getir)\b/, 'market', ''],
  [/\b(kahve|starbucks|kahveci)\b/, 'kahve', ''],
  [/\b(restoran|yemek|döner|pizza|burger|kebap|lahmacun|yemeksepeti|akşam yemeği|öğle yemeği)\b/, 'restoran', ''],
  [/\b(taksi|uber|otobüs|metro|marmaray|istanbulkart|otopark|köprü|otoyol|ulaşım)\b/, 'ulasim', ''],
  [/\b(kıyafet|giyim|elbise|pantolon|gömlek|ayakkabı|mont|ceket|tişört|zara|koton|lc waikiki|defacto)\b/, 'giyim', ''],
  [/\b(eczane|ilaç|doktor|hastane|diş|muayene|sağlık)\b/, 'saglik', ''],
  [/\b(telefon|bilgisayar|laptop|tablet|kulaklık|şarj|teknoloji|mediamarkt|teknosa)\b/, 'teknoloji', ''],
  [/\b(deterjan|temizlik|çamaşır suyu|bulaşık)\b/, 'temizlik', ''],
  [/\b(kuaför|berber|kozmetik|gratis|watsons|rossmann|bakım)\b/, 'bakim', ''],
  [/\b(sinema|konser|tiyatro|eğlence|oyun)\b/, 'eglence', ''],
  [/\b(tatil|otel|uçak|bilet)\b/, 'tatil', ''],
  [/\b(hediye)\b/, 'hediye', ''], [/\b(kurs|okul|kitap|eğitim)\b/, 'egitim', ''],
  [/\b(mobilya|koltuk|masa|dekorasyon|ikea|koçtaş)\b/, 'mobilya', ''],
  [/\b(tamir|servis|lastik|bakım aracı|araç bakım|muayene araç)\b/, 'arac', ''],
];
const INCOME_RULES_RAW = [[/\b(maaş|maas)\b/, 'maas'], [/\b(prim|ikramiye)\b/, 'prim'], [/\b(kira geliri)\b/, 'kiragelir'], [/\b(iade)\b/, 'gelir-iade'], [/\b(ek gelir|freelance|serbest)\b/, 'ek'], [/\b(gelir|aldım|yattı)\b/, 'gelir-diger']];

const CAT_RULES = CAT_RULES_RAW.map(([re, c, sub]) => [ub(re), c, sub]);
const INCOME_RULES = INCOME_RULES_RAW.map(([re, c]) => [ub(re), c]);

const DAYS = ['pazar', 'pazartesi', 'salı', 'çarşamba', 'perşembe', 'cuma', 'cumartesi'];
const MONTHS = ['ocak', 'şubat', 'mart', 'nisan', 'mayıs', 'haziran', 'temmuz', 'ağustos', 'eylül', 'ekim', 'kasım', 'aralık'];

/**
 * @param {string} text
 * @param {{members: {id:string,name:string}[], me:string, today?:string}} ctx
 * @returns {{kind:'expense'|'income'|'item'|null, k?, cat?, sub?, payer?, date, inst?, merchant?, note?, item?, bill?, confidence:number, parts:string[]}}
 */
export function parseQuick(text, ctx = {}) {
  const t0 = ctx.today || today();
  let s = ' ' + normName(text) + ' ';
  const r = { kind: null, date: t0, parts: [], confidence: 0 };

  // Tarih
  const dateWords = [[ub(/\bevvelsi gün\b|\bönceki gün\b/), -2], [ub(/\bdün\b/), -1], [ub(/\bbugün\b/), 0], [ub(/\byarın\b/), 1]];
  for (const [re, d] of dateWords) if (re.test(s)) { r.date = addDays(t0, d); s = s.replace(re, ' '); break; }
  const dm = s.match(ub(/\b(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\b/));
  if (dm && Number(dm[2]) <= 12 && !/\d[.,]\d{3}/.test(dm[0])) {
    let y = dm[3] ? Number(dm[3].length === 2 ? '20' + dm[3] : dm[3]) : Number(t0.slice(0, 4));
    const cand = new Date(y, Number(dm[2]) - 1, Number(dm[1]), 12);
    if (cand.getDate() === Number(dm[1])) { r.date = ymd(cand); s = s.replace(dm[0], ' '); }
  }
  const mm = s.match(ub('\\b(\\d{1,2})\\s+(' + MONTHS.join('|') + ')\\b'));
  if (mm) { const y = Number(t0.slice(0, 4)); const c = new Date(y, MONTHS.indexOf(mm[2]), Number(mm[1]), 12); if (c.getDate() === Number(mm[1])) { r.date = ymd(c); s = s.replace(mm[0], ' '); } }
  const wd = s.match(ub('\\b(geçen\\s+|gelecek\\s+|önümüzdeki\\s+)?(' + DAYS.join('|') + ')\\b'));
  if (wd) {
    const target = DAYS.indexOf(wd[2]); const cur = pd(t0).getDay();
    let diff;
    if (wd[1] && !wd[1].startsWith('geçen')) diff = ((target - cur + 7) % 7) || 7;   // gelecek/önümüzdeki → ileri
    else diff = -((cur - target + 7) % 7);                                            // varsayılan: en yakın geçmiş (bugün dahil)
    if (wd[1]?.startsWith('geçen') && diff === 0) diff = -7;
    r.date = addDays(t0, diff); s = s.replace(wd[0], ' ');
  }

  // Taksit
  const ins = s.match(ub(/\b(\d{1,2})\s*taksit(le|li)?\b/));
  if (ins) { r.inst = Math.min(36, Number(ins[1])); s = s.replace(ins[0], ' '); }
  if (ub(/\bpeşin\b/).test(s)) { r.inst = 1; s = s.replace(ub(/\bpeşin\b/), ' '); }

  // Kişi
  for (const m of ctx.members || []) {
    const n = normName(m.name); if (!n) continue;
    const re = ub('(^|\\s)' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "('?(nin|nın|nun|nün|in|ın|un|ün|e|a|ye|ya))?(\\s|$)");
    if (re.test(s)) { r.payer = m.id; s = s.replace(re, ' '); break; }
  }
  if (!r.payer && ub(/\b(ben|benim)\b/).test(s)) { r.payer = ctx.me; s = s.replace(ub(/\b(ben|benim)\b/), ' '); }

  // Tutar (TL işaretli olan öncelikli)
  let amtMatch = s.match(ub(/(\d[\d.,]*)\s*(bin\s*)?(tl|₺|lira)\b/)) || s.match(/₺\s*(\d[\d.,]*)/);
  let k = null;
  if (amtMatch) { k = parseTL(amtMatch[1] + (amtMatch[2] ? ' bin' : '')); s = s.replace(amtMatch[0], ' '); }

  // Alışveriş ürünü: "3 litre süt ekle", "2 paket kedi kumu", "süt ekle"
  const unitRe = ub('\\b(\\d+(?:[.,]\\d+)?)\\s*(' + Object.keys(UNIT_ALIASES).sort((a, b) => b.length - a.length).join('|') + ')\\b');
  const um = s.match(unitRe);
  const wantsAdd = ub(/\b(ekle|listeye|al(ın)?acak|lazım|alınsın)\b/).test(s);
  if (!k && (um || wantsAdd)) {
    let qty = 1, unit = 'adet';
    if (um) { qty = Number(um[1].replace(',', '.')); unit = UNIT_ALIASES[um[2]]; s = s.replace(um[0], ' '); }
    else { const n = s.match(ub(/\b(\d+)\s+(?=\S)/)); if (n) { qty = Number(n[1]); s = s.replace(n[0], ' '); } }
    const name = s.replace(ub(/\b(ekle|listeye|alınacak|alacak|lazım|alınsın|bir)\b/g), ' ').replace(/\s+/g, ' ').trim();
    if (name) {
      r.kind = 'item'; r.item = { name: name.charAt(0).toLocaleUpperCase('tr-TR') + name.slice(1), qty, unit };
      r.parts.push('Alışveriş listesine'); r.confidence = um ? 0.9 : 0.7; return r;
    }
  }

  // TL'siz tek sayı tutar olabilir ("350 benzin")
  if (!k) { const n = s.match(/(^|\s)(\d[\d.,]*)(\s|$)/); if (n) { k = parseTL(n[2]); if (k) s = s.replace(n[2], ' '); } }
  if (!k) return r;
  r.k = k;

  // Gelir mi?
  for (const [re, cat] of INCOME_RULES) if (re.test(s) && !ub(/\bfatura/).test(s)) { r.kind = 'income'; r.cat = cat; break; }

  // Mağaza
  for (const st of STORES.sort((a, b) => b.length - a.length)) {
    const re = ub('(^|\\s)' + st + "('?\\w*)?(\\s|$)");
    if (re.test(s)) { r.merchant = TITLE(st); break; }
  }
  if (!r.kind) {
    r.kind = 'expense';
    for (const [re, cat, sub] of CAT_RULES) if (re.test(s)) { r.cat = cat; r.sub = sub || ''; break; }
    if (ub(/\bfatura/).test(s)) r.bill = true;
  }
  const note = s.replace(ub(/\b(tl|lira|ödedim|harcadım|aldım|için|ile|ve)\b/g), ' ').replace(/\s+/g, ' ').trim();
  if (note && (!r.merchant || normName(note) !== normName(r.merchant))) r.note = note.charAt(0).toLocaleUpperCase('tr-TR') + note.slice(1);
  r.confidence = r.cat ? 0.9 : 0.6;
  return r;
}
