// Tarih yardımcıları. Tarihler yerel 'YYYY-MM-DD' metinleri olarak tutulur (UTC karmaşası yok).

const p2 = n => String(n).padStart(2, '0');
export const ymd = d => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
export const today = () => ymd(new Date());
export const nowTime = () => { const d = new Date(); return p2(d.getHours()) + ':' + p2(d.getMinutes()); };
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const daysInMonth = (y, m0) => new Date(y, m0 + 1, 0).getDate();
export const ym = s => s.slice(0, 7);

/** Gün ekler. */
export function addDays(s, n) { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); }

/** Ay ekler; ayın günü hedef ayda yoksa son güne sabitlenir (31 Ocak + 1 ay = 28/29 Şubat). */
export function addMonths(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(y, m - 1 + n, 1, 12);
  const dim = daysInMonth(t.getFullYear(), t.getMonth());
  return t.getFullYear() + '-' + p2(t.getMonth() + 1) + '-' + p2(Math.min(d, dim));
}

/** İki tarih arası gün farkı (b - a). */
export const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);

/** Belirli ayın belirli günü (ay kısaysa son gün). ymStr: 'YYYY-MM' */
export function dayOf(ymStr, day) {
  const [y, m] = ymStr.split('-').map(Number);
  return ymStr + '-' + p2(Math.min(day, daysInMonth(y, m - 1)));
}

export function addMonthsYM(ymStr, n) { return addMonths(ymStr + '-01', n).slice(0, 7); }
export function monthDiff(a, b) { const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); }

/**
 * Bütçe dönemi. startDay = maaş günü (1 = takvim ayı).
 * Dönem: startDay'den bir sonraki ayın startDay'inin bir gün öncesine kadar.
 */
export function periodOf(dateStr, startDay = 1) {
  startDay = Math.min(Math.max(1, startDay | 0), 31);
  const thisStart = dayOf(ym(dateStr), startDay);
  const start = dateStr >= thisStart ? thisStart : dayOf(addMonthsYM(ym(dateStr), -1), startDay);
  const next = dayOf(addMonthsYM(ym(start), 1), startDay);
  return { start, end: addDays(next, -1), key: ym(start) };
}
export function shiftPeriod(per, n, startDay = 1) { return periodOf(dayOf(addMonthsYM(per.key, n), startDay), startDay); }

/** Pazartesi başlayan hafta */
export function weekOf(dateStr) {
  const d = parse(dateStr); const wd = (d.getDay() + 6) % 7;
  const start = addDays(dateStr, -wd);
  return { start, end: addDays(start, 6) };
}

export const inRange = (s, r) => s >= r.start && s <= r.end;

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const MSHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
export const monthName = ymStr => { const [y, m] = ymStr.split('-').map(Number); return MONTHS[m - 1] + ' ' + y; };
export const monthShort = ymStr => MSHORT[Number(ymStr.slice(5, 7)) - 1];
export function fmtDate(s, opts = {}) {
  if (!s) return '';
  const t = today();
  if (!opts.full) { if (s === t) return 'Bugün'; if (s === addDays(t, -1)) return 'Dün'; if (s === addDays(t, 1)) return 'Yarın'; }
  const d = parse(s);
  return d.toLocaleDateString('tr-TR', opts.weekday ? { weekday: 'long', day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', ...(s.slice(0, 4) !== t.slice(0, 4) ? { year: 'numeric' } : {}) });
}
export const fmtDateShort = s => { const d = parse(s); return d.getDate() + ' ' + MSHORT[d.getMonth()]; };
export const fmtRange = r => fmtDateShort(r.start) + ' – ' + fmtDateShort(r.end);
