// Para işlemleri: bütün hesaplar tam sayı kuruş (k) üzerinden yapılır.

/**
 * Türkçe tutar metnini kuruşa çevirir. Geçersizse null döner.
 * Kabul: "1850", "1.850", "1.850,50", "1850,50", "1850.5", "₺1.250", "1250 TL", "12 bin", "1,5 bin"
 * Ret: "12a", "1.85.0", "", "-5", "1,2,3"
 */
export function parseTL(input) {
  if (input == null) return null;
  let s = String(input).trim().toLocaleLowerCase('tr-TR');
  s = s.replace(/₺|\btl\b|\blira\b/g, '').replace(/\s+/g, ' ').trim();
  let mult = 1;
  const bin = s.match(/^(.*?)\s*bin$/);
  if (bin) { s = bin[1].trim(); mult = 1000; }
  s = s.replace(/\s/g, '');
  if (!s || !/^[0-9.,]+$/.test(s)) return null;
  let intPart, frac = '';
  const commas = (s.match(/,/g) || []).length;
  if (commas > 1) return null;
  if (commas === 1) {
    // Virgül ondalık ayırıcıdır; noktalar binlik ayırıcı olmalı.
    const [a, b] = s.split(',');
    if (!/^\d{1,2}$/.test(b) && !(mult > 1 && /^\d+$/.test(b))) return null;
    if (!validThousands(a)) return null;
    intPart = a.replace(/\./g, ''); frac = b;
  } else {
    const dots = (s.match(/\./g) || []).length;
    if (dots === 0) intPart = s;
    else if (validThousands(s) && /\.\d{3}$/.test(s)) intPart = s.replace(/\./g, ''); // 1.850 → 1850
    else if (dots === 1 && /^\d+\.\d{1,2}$/.test(s)) { [intPart, frac] = s.split('.'); } // 18.5 → 18,50
    else return null;
  }
  if (!/^\d+$/.test(intPart)) return null;
  if (mult > 1) {
    // "1,5 bin" → 1500
    const v = Math.round(Number(intPart + '.' + (frac || '0')) * mult * 100);
    return v > 0 && Number.isSafeInteger(v) ? v : null;
  }
  const k = Number(intPart) * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(k) || k <= 0 || k > 1e13) return null;
  return k;
}

function validThousands(s) {
  if (!s.includes('.')) return /^\d+$/.test(s);
  return /^\d{1,3}(\.\d{3})+$/.test(s);
}

const nf0 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Kuruşu "₺1.850,50" biçiminde yazar. Tam liralarda kuruş gösterilmez (opts.full ile her zaman). */
export function fmtTL(k, opts = {}) {
  if (k == null || !Number.isFinite(k)) return '—';
  const neg = k < 0; const a = Math.abs(Math.round(k));
  const lira = Math.floor(a / 100), kr = a % 100;
  let s = (kr || opts.full) ? nf2.format(lira + kr / 100) : nf0.format(lira);
  if (opts.sign && !neg && k > 0) s = '+' + '₺' + s; else s = (neg ? '−' : '') + '₺' + s;
  return s;
}

/** Kısa gösterim: ₺12,4 B */
export function fmtShort(k) {
  const a = Math.abs(k) / 100;
  if (a >= 1e6) return (k < 0 ? '−' : '') + '₺' + (a / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' Mn';
  if (a >= 1e4) return (k < 0 ? '−' : '') + '₺' + (a / 1e3).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' B';
  return fmtTL(k);
}

/** Düzenleme alanı için kuruşu "1850,50" yapar. */
export function toInput(k) {
  if (!k) return '';
  const lira = Math.floor(k / 100), kr = k % 100;
  return nf0.format(lira) + (kr ? ',' + String(kr).padStart(2, '0') : '');
}

/** Eski kayıtlardaki TL (ondalıklı) değeri güvenli biçimde kuruşa çevirir. */
export function legacyToK(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100);
}

/** Toplamı n parçaya böler; artan kuruşlar ilk parçalara eklenir. Toplam her zaman korunur. */
export function splitEven(total, n) {
  n = Math.max(1, Math.floor(n));
  const base = Math.floor(total / n), rem = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}

/**
 * Toplamı oranlara göre (largest remainder) böler. weights: {id: sayı}.
 * Sonuç tam sayı kuruş, toplamı tam olarak total.
 */
export function allocate(total, weights) {
  const ids = Object.keys(weights).filter(id => weights[id] > 0);
  const sum = ids.reduce((s, id) => s + weights[id], 0);
  const out = {};
  if (!ids.length || sum <= 0) return out;
  let used = 0;
  const rems = ids.map(id => {
    const exact = total * weights[id] / sum;
    const fl = Math.floor(exact); out[id] = fl; used += fl;
    return [id, exact - fl];
  }).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  for (let i = 0; i < total - used; i++) out[rems[i % rems.length][0]]++;
  return out;
}

export const pct = (a, b) => (b ? a / b * 100 : 0);
