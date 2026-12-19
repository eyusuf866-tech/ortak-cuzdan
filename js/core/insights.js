// Akıllı finansal asistan: gerçek veriler üzerinde matematiksel çıkarımlar.
// Kural: yeterli veri yoksa öneri üretilmez; karşılaştırmalar eşit uzunlukta aralıklarla yapılır.
import { fmtTL } from './money.js';
import { addDays, diffDays, periodOf, shiftPeriod } from './dates.js';
import { expenseRows, sum, budgetStatus, freeMoney, upcoming, incomeIn, savedIn, live } from './finance.js';
import { purchaseInterval } from './shopping.js';

const pctTxt = p => '%' + Math.round(Math.abs(p)).toLocaleString('tr-TR');

export function insights(state, todayStr, catName = id => id) {
  const out = [];
  const { txs, settings = {} } = state;
  const b = settings.budget || {};
  const per = periodOf(todayStr, b.startDay || 1);
  const elapsed = diffDays(per.start, todayStr) + 1;

  // 1) Kategori değişimi: bu dönemin ilk N günü vs önceki dönemin ilk N günü
  if (elapsed >= 7) {
    const prev = shiftPeriod(per, -1, b.startDay || 1);
    const cur = { start: per.start, end: todayStr };
    const prevEq = { start: prev.start, end: addDays(prev.start, elapsed - 1) > prev.end ? prev.end : addDays(prev.start, elapsed - 1) };
    const a = expenseRows(txs, cur), p = expenseRows(txs, prevEq);
    if (a.length >= 3 && p.length >= 3) {
      const by = rows => rows.reduce((m, r) => (m[r.t.cat] = (m[r.t.cat] || 0) + r.k, m), {});
      const ca = by(a), cp = by(p);
      let best = null;
      for (const id of Object.keys(ca)) {
        if (!cp[id] || cp[id] < 10000) continue; // önceki dönemde anlamlı harcama yoksa karşılaştırma yok
        const ch = (ca[id] - cp[id]) / cp[id] * 100;
        if (Math.abs(ch) >= 10 && (!best || Math.abs(ch) > Math.abs(best.ch))) best = { id, ch };
      }
      if (best) out.push({ id: 'cat-change', level: best.ch > 0 ? 'warn' : 'good', icon: best.ch > 0 ? 'trendUp' : 'trendDown',
        text: `Bu dönem ${catName(best.id).toLocaleLowerCase('tr-TR')} harcamalarınız geçen dönemin aynı günlerine göre ${pctTxt(best.ch)} ${best.ch > 0 ? 'arttı' : 'azaldı'}.` });
      const ta = sum(a), tp = sum(p);
      if (tp > 0 && Math.abs((ta - tp) / tp * 100) >= 10) out.push({ id: 'total-change', level: ta > tp ? 'warn' : 'good', icon: ta > tp ? 'trendUp' : 'trendDown',
        text: `Toplam harcamanız geçen dönemin aynı ${elapsed} gününe göre ${pctTxt((ta - tp) / tp * 100)} ${ta > tp ? 'fazla' : 'az'}.` });
    }
  }

  // 2) Bütçe aşım tahmini
  if (b.monthK) {
    const st = budgetStatus(txs, b, todayStr, per);
    if (st.over != null && st.over > 0) out.push({ id: 'over', level: 'warn', icon: 'alert', text: `Mevcut harcama hızınızla dönem sonunda bütçenizi ${fmtTL(st.over)} aşabilirsiniz.` });
    else if (st.forecast != null && st.budget && st.forecast < st.budget * 0.9) out.push({ id: 'under', level: 'good', icon: 'check', text: `Bu hızla dönemi bütçenin ${fmtTL(st.budget - st.forecast)} altında kapatmanız bekleniyor.` });
  }

  // 3) Son 30 günde dışarıda yeme
  const r30 = { start: addDays(todayStr, -29), end: todayStr };
  const eatOut = expenseRows(txs, r30, t => t.cat === 'restoran' || t.cat === 'kahve');
  if (eatOut.length >= 2) out.push({ id: 'eatout', level: 'info', icon: 'fork', text: `Son 30 günde dışarıda yemek ve kahve için ${fmtTL(sum(eatOut))} harcadınız.` });

  // 4) Tasarruf oranı (dönem geliri varsa)
  const inc = incomeIn(txs, { start: per.start, end: todayStr });
  const sv = savedIn(txs, { start: per.start, end: todayStr });
  if (inc > 0 && sv > 0) out.push({ id: 'saverate', level: 'good', icon: 'piggy', text: `Bu dönem toplam gelirinizin ${pctTxt(sv / inc * 100)}'ünü biriktirdiniz.` });

  // 5) Önümüzdeki 7 gün ödemeleri
  const up = upcoming(state, todayStr, 7).filter(u => !u.overdue);
  if (up.length) out.push({ id: 'next7', level: 'info', icon: 'calendar', text: `Önümüzdeki 7 gün içinde ${fmtTL(up.reduce((s, u) => s + u.k, 0))} tutarında ${up.length} ödemeniz var.` });
  const overdue = upcoming(state, todayStr, 0).filter(u => u.overdue);
  if (overdue.length) out.push({ id: 'overdue', level: 'warn', icon: 'alert', text: `Son ödeme tarihi geçmiş ${overdue.length} ödeme görünüyor (${fmtTL(overdue.reduce((s, u) => s + u.k, 0))}).` });

  // 6) Birikim hedefi için gereken günlük azaltma
  if (b.plannedSavingK) {
    const fm = freeMoney(state, todayStr, per);
    if (fm.free < 0 && fm.daysLeft > 0) out.push({ id: 'save-gap', level: 'warn', icon: 'piggy', text: `Bu dönem planladığınız birikime ulaşmak için günlük harcamanızı ${fmtTL(Math.ceil(-fm.free / fm.daysLeft / 100) * 100)} azaltmanız gerekiyor.` });
  }

  // 7) Ürün satın alma sıklığı (en az 3 alım)
  const products = (state.products || []).filter(p => !p.deleted && (p.prices || []).length >= 3);
  const pets = products.filter(p => /kedi|köpek|mama|kum/i.test(p.name));
  for (const p of (pets.length ? pets : products).slice(0, 2)) {
    const iv = purchaseInterval(p.prices.map(x => x.date));
    if (iv) out.push({ id: 'freq-' + p.id, level: 'info', icon: 'repeat', text: `${p.name} ürününü ortalama ${iv} günde bir satın alıyorsunuz.` });
  }
  return out;
}

export { live };
