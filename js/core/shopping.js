// Alışveriş listesi, ürün fiyat geçmişi ve stok kuralları (saf fonksiyonlar)
import { diffDays, addDays } from './dates.js';

const B = '(?:(?<![\\p{L}\\d])(?=[\\p{L}\\d])|(?<=[\\p{L}\\d])(?![\\p{L}\\d]))';
/** \\b Türkçe harflerde çalışmadığı için Unicode uyumlu kelime sınırı */
export const ub = re => new RegExp((typeof re === 'string' ? re : re.source).replaceAll('\\b', B), (typeof re === 'string' ? '' : re.flags.replace('u', '')) + 'u');

export const UNITS = ['adet', 'paket', 'kg', 'g', 'lt', 'ml', 'şişe', 'kutu', 'demet'];
export const UNIT_ALIASES = {
  adet: 'adet', tane: 'adet', ad: 'adet', paket: 'paket', pk: 'paket', kg: 'kg', kilo: 'kg', kilogram: 'kg',
  g: 'g', gr: 'g', gram: 'g', l: 'lt', lt: 'lt', litre: 'lt', ml: 'ml', mililitre: 'ml', şişe: 'şişe', kutu: 'kutu', demet: 'demet', düzine: 'düzine',
};

/** Ürün adını karşılaştırma ve belge kimliği için normalleştirir */
export function normName(s) {
  return String(s || '').toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ').trim();
}
export function productKey(s) {
  const map = { ç: 'c', ğ: 'g', ı: 'i', i: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
  return normName(s).replace(/[çğıöşüâîû]/g, c => map[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'urun';
}

// Market reyonları (otomatik gruplama)
export const AISLES = [
  ['meyve', 'Meyve ve sebze', /\b(elma|armut|muz|portakal|mandalina|limon|çilek|üzüm|karpuz|kavun|şeftali|kayısı|erik|kiraz|nar|kivi|domates|salatalık|biber|patlıcan|kabak|soğan|sarımsak|patates|havuç|marul|ıspanak|maydanoz|dereotu|nane|roka|lahana|brokoli|karnabahar|mantar|fasulye taze|bezelye|avokado|ananas|greyfurt|turp|pırasa|kereviz|yeşillik|meyve|sebze)/],
  ['sut', 'Süt ve kahvaltılık', /\b(süt|yoğurt|ayran|peynir|kaşar|beyaz peynir|labne|krema|tereyağ|tereyağı|yumurta|zeytin|bal|reçel|tahin|pekmez|kaymak|lor|çökelek|margarin|nutella|fıstık ezmesi|kefir)/],
  ['et', 'Et, tavuk ve balık', /\b(et|kıyma|tavuk|but|göğüs|kanat|köfte|sucuk|salam|sosis|pastırma|balık|somon|ton|hamsi|levrek|çipura|hindi|kuşbaşı|biftek|pirzola)/],
  ['firin', 'Fırın', /\b(ekmek|simit|poğaça|lavaş|tortilla|bazlama|pide|yufka|kruvasan|tost ekmeği|galeta)/],
  ['temel', 'Temel gıda', /\b(pirinç|bulgur|makarna|un|şeker|tuz|yağ|zeytinyağı|ayçiçek|mercimek|nohut|fasulye|salça|baharat|pul biber|karabiber|kimyon|sirke|maya|irmik|nişasta|konserve|sos|ketçap|mayonez|hardal|çorba|bulyon|yulaf|müsli|mısır gevreği)/],
  ['icecek', 'İçecek', /\b(su|maden suyu|soda|kola|gazoz|meyve suyu|çay|kahve|nescafe|limonata|enerji içeceği|şalgam)/],
  ['atistirma', 'Atıştırmalık', /\b(çikolata|bisküvi|kraker|cips|kuruyemiş|fındık|ceviz|badem|fıstık|leblebi|gofret|kek|dondurma|şekerleme|sakız|lokum|helva)/],
  ['temizlik', 'Temizlik', /\b(deterjan|bulaşık|çamaşır|yumuşatıcı|çamaşır suyu|sıvı sabun|cam sil|yüzey|tuvalet kağıdı|kağıt havlu|peçete|çöp poşeti|sünger|bez|tablet|kireç|klor|domestos|mendil|ıslak mendil|oda kokusu|temizleyici)/],
  ['bakim', 'Kişisel bakım', /\b(şampuan|sabun|duş jeli|diş macunu|diş fırçası|deodorant|parfüm|krem|tıraş|jilet|ped|hijyenik|pamuk|kulak çubuğu|saç|losyon|güneş kremi|makyaj|tarak)/],
  ['evcil', 'Evcil hayvan', /\b(kedi|köpek|mama|kum|ödül maması|yaş mama|kuru mama|tasma|tırmalama)/],
  ['bebek', 'Bebek', /\b(bebek|bez bebek|biberon|emzik|mama bebek)/],
];
const AISLES_U = AISLES.map(([a, b, re]) => [a, b, ub(re)]);
export function aisleOf(name) {
  const n = ' ' + normName(name);
  for (const [id, label, re] of AISLES_U) if (re.test(n)) return { id, label };
  return { id: 'diger', label: 'Diğer' };
}

/** Birim fiyat: kg / lt başına ya da adet başına kuruş. qty birim cinsinden */
export function unitPrice(totalK, qty, unit) {
  if (!totalK || !qty) return null;
  if (unit === 'g') return { k: Math.round(totalK / (qty / 1000)), per: 'kg' };
  if (unit === 'kg') return { k: Math.round(totalK / qty), per: 'kg' };
  if (unit === 'ml') return { k: Math.round(totalK / (qty / 1000)), per: 'lt' };
  if (unit === 'lt') return { k: Math.round(totalK / qty), per: 'lt' };
  return { k: Math.round(totalK / qty), per: unit || 'adet' };
}

/** Ürün fiyat geçmişi istatistikleri. prices: [{k (satır toplamı), qty, unit, store, date}] */
export function priceStats(prices = []) {
  const ps = prices.filter(p => p && p.k > 0).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  if (!ps.length) return null;
  const per = p => (p.qty > 0 ? Math.round(p.k / p.qty) : p.k);           // birim başına (aynı birimde)
  const unitP = p => unitPrice(p.k, p.qty || 1, p.unit);                    // kg/lt'ye çevrilmiş
  const last = ps[ps.length - 1], prev = ps.length > 1 ? ps[ps.length - 2] : null;
  const lastU = per(last), prevU = prev ? per(prev) : null;
  const all = ps.map(per);
  const min = Math.min(...all), avg = Math.round(all.reduce((a, b) => a + b, 0) / all.length);
  const minP = ps[all.indexOf(min)];
  const change = prevU ? (lastU - prevU) / prevU * 100 : null;
  // aylık değişim: son 30 gün ortalaması vs önceki 30 gün
  const lastDate = last.date;
  const a = ps.filter(p => diffDays(p.date, lastDate) < 30).map(per);
  const b = ps.filter(p => { const d = diffDays(p.date, lastDate); return d >= 30 && d < 60; }).map(per);
  const monthly = a.length && b.length ? ((a.reduce((x, y) => x + y, 0) / a.length) / (b.reduce((x, y) => x + y, 0) / b.length) - 1) * 100 : null;
  const byStore = {};
  for (const p of ps) if (p.store) { const s = byStore[p.store] ||= { n: 0, sum: 0, min: Infinity }; s.n++; s.sum += per(p); s.min = Math.min(s.min, per(p)); }
  return { last: lastU, lastStore: last.store, lastDate, lastUnit: unitP(last), prev: prevU, change, min, minStore: minP.store, avg, monthly, count: ps.length, byStore };
}

/** Satın alma aralığı (gün). En az 3 satın alma gerekir; yoksa null. */
export function purchaseInterval(dates = []) {
  const ds = [...new Set(dates)].sort();
  if (ds.length < 3) return null;
  let s = 0; for (let i = 1; i < ds.length; i++) s += diffDays(ds[i - 1], ds[i]);
  return Math.round(s / (ds.length - 1));
}

/**
 * Stok durumu. stock: {on, qty, min, unit, expiry, consumeDays}
 * Tükenme tahmini: (a) elle girilen tüketim süresi ya da (b) satın alma aralığı, son alıştan itibaren.
 */
export function stockStatus(product, todayStr) {
  const st = product.stock || {};
  if (!st.on) return null;
  const interval = st.consumeDays || purchaseInterval((product.prices || []).map(p => p.date));
  const lastBuy = product.lastAt || null;
  let runout = null;
  if (interval && lastBuy) runout = addDays(lastBuy, interval);
  const critical = (st.min != null && st.qty != null && st.qty <= st.min) || (runout && diffDays(todayStr, runout) <= 2);
  const expSoon = st.expiry && diffDays(todayStr, st.expiry) <= 7;
  return { qty: st.qty ?? null, min: st.min ?? null, unit: st.unit || product.unit || 'adet', interval, runout, critical: !!critical, expiry: st.expiry || null, expSoon: !!expSoon, expired: st.expiry && st.expiry < todayStr };
}

/** Kalem tutarı: gerçek fiyat varsa o, yoksa tahmini × adet */
export function itemTotal(it) {
  if (it.realK) return it.realK;
  if (it.estK) return Math.round(it.estK * (it.unit === 'g' || it.unit === 'ml' || it.unit === 'kg' || it.unit === 'lt' ? 1 : (it.qty || 1)));
  return 0;
}

export function basketTotals(items) {
  let est = 0, real = 0, realCount = 0;
  for (const it of items) {
    const e = it.estK ? itemTotal({ ...it, realK: 0 }) : 0;
    est += e;
    if (it.done) { real += it.realK || e; if (it.realK) realCount++; }
  }
  return { est, real, realCount };
}
