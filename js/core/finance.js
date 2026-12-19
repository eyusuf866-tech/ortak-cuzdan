// Finans kuralları. Saf fonksiyonlar: DOM ve Firebase'e bağımlı değildir, testlerle doğrulanır.
//
// İŞLEM TÜRLERİ (tx.type)
//  expense  : gider. Taksitliyse (inst>1) gider etkisi aylara bölünür; toplam bir kez sayılır.
//  refund   : iade. İlgili giderin kategorisinde negatif gider etkisi (refundOf ile bağlı).
//  income   : gelir.
//  transfer : hesaplar/kasa arası transfer. Gelir ya da gider DEĞİLDİR.
//  settle   : eşler arası borç ödemesi. Gelir ya da gider DEĞİLDİR.
//  saving   : birikime para koyma (dir:'in') / çekme (dir:'out'). Gider DEĞİLDİR.
//  cardpay  : kredi kartı borç ödemesi. Gider DEĞİLDİR (gider alışveriş anında sayıldı).

import { splitEven, allocate } from './money.js';
import { addMonths, addDays, inRange, ym, dayOf, addMonthsYM, monthDiff, diffDays, periodOf, shiftPeriod, weekOf, parse, daysInMonth } from './dates.js';

export const live = t => t && !t.deleted;

/** Bir işlemin bütçe/analiz üzerindeki gider etkileri: [{date, k}] */
export function effects(t) {
  if (!live(t)) return [];
  if (t.type === 'expense') {
    const n = Math.max(1, t.inst | 0);
    if (n === 1) return [{ date: t.date, k: t.k }];
    return splitEven(t.k, n).map((k, i) => ({ date: addMonths(t.date, i), k, i: i + 1, n }));
  }
  if (t.type === 'refund') return [{ date: t.date, k: -t.k }];
  return [];
}

/** Aralıktaki gider etki satırları (analiz için): [{t, date, k}] */
export function expenseRows(txs, range, pred = () => true) {
  const out = [];
  for (const t of txs) {
    if (!pred(t)) continue;
    for (const e of effects(t)) if (inRange(e.date, range)) out.push({ t, date: e.date, k: e.k, i: e.i, n: e.n });
  }
  return out;
}
export const sum = (rows, f = r => r.k) => rows.reduce((s, r) => s + f(r), 0);
export const spent = (txs, range, pred) => sum(expenseRows(txs, range, pred));

export function incomeIn(txs, range, pred = () => true) {
  return txs.filter(t => live(t) && t.type === 'income' && inRange(t.date, range) && pred(t)).reduce((s, t) => s + t.k, 0);
}

// ---------- Paylaşım ve hesaplaşma ----------

/**
 * Ortak bir giderin kişilere düşen payları (kuruş, toplamı tam olarak t.k).
 * settings.splitMode: 'pool' (tamamen ortak) | 'half' | 'income' | 'custom'
 * t.split (isteğe bağlı): {mode:'half'|'payer'|'custom', pct:{uid:%}}
 */
export function shares(t, settings, members, incomeByMonth = {}) {
  const mode = t.split?.mode || settings?.splitMode || 'half';
  let w = {};
  if (mode === 'payer') w = { [t.payer]: 1 };
  else if (mode === 'custom') w = { ...(t.split?.pct || settings?.pct || {}) };
  else if (mode === 'income') {
    const inc = incomeByMonth[ym(t.date)] || {};
    members.forEach(u => w[u] = inc[u] || 0);
  }
  members.forEach(u => { if (!(u in w)) w[u] = mode === 'half' || mode === 'pool' ? 1 : 0; });
  if (mode === 'half' || mode === 'pool') members.forEach(u => w[u] = 1);
  const total = members.reduce((s, u) => s + (w[u] > 0 ? w[u] : 0), 0);
  if (total <= 0) members.forEach(u => w[u] = 1); // gelir verisi yoksa yarı yarıya
  const ww = {}; members.forEach(u => ww[u] = w[u] > 0 ? w[u] : 0);
  return allocate(t.k, ww);
}

export function incomeByMonth(txs) {
  const m = {};
  for (const t of txs) if (live(t) && t.type === 'income') { const k = ym(t.date); (m[k] ||= {})[t.payer] = (m[k][t.payer] || 0) + t.k; }
  return m;
}

/**
 * Eşler arası bakiye. bal[u] > 0: u alacaklı. Kasa harcamaları ve kişisel giderler borç doğurmaz.
 * range verilirse yalnız o aralıkta oluşan hareketler.
 */
export function balances(txs, settings, members, range = null) {
  const bal = {}; members.forEach(u => bal[u] = 0);
  if (settings?.splitMode === 'pool' || members.length < 2) return bal;
  const ibm = incomeByMonth(txs);
  for (const t of txs) {
    if (!live(t) || (range && !inRange(t.date, range))) continue;
    if ((t.type === 'expense' || t.type === 'refund') && t.scope === 'shared' && members.includes(t.payer)) {
      const sh = shares(t, settings, members, ibm);
      const sign = t.type === 'refund' ? -1 : 1;
      bal[t.payer] += sign * t.k;
      for (const u of members) bal[u] -= sign * (sh[u] || 0);
    } else if (t.type === 'settle' && members.includes(t.from) && members.includes(t.to)) {
      bal[t.from] += t.k; bal[t.to] -= t.k;
    }
  }
  return bal;
}

/** İki kişilik bakiye → {from, to, k} ya da null */
export function debtOf(bal) {
  const ids = Object.keys(bal);
  if (ids.length < 2) return null;
  const [a, b] = ids;
  if (Math.abs(bal[a]) < 1) return null;
  return bal[a] > 0 ? { from: b, to: a, k: bal[a] } : { from: a, to: b, k: -bal[a] };
}

/** Ortak kasa bakiyesi ve kişi katkıları */
export function kasa(txs) {
  let bal = 0; const contrib = {};
  for (const t of txs) {
    if (!live(t)) continue;
    if (t.type === 'transfer' && t.to === 'kasa') { bal += t.k; contrib[t.from] = (contrib[t.from] || 0) + t.k; }
    else if (t.type === 'transfer' && t.from === 'kasa') { bal -= t.k; contrib[t.to] = (contrib[t.to] || 0) - t.k; }
    else if (t.type === 'expense' && t.payer === 'kasa') bal -= t.k;
    else if (t.type === 'refund' && t.payer === 'kasa') bal += t.k;
    else if (t.type === 'income' && t.payer === 'kasa') bal += t.k;
  }
  return { bal, contrib };
}

/** Hesap bakiyesi (açılış + hareketler) */
export function accountBalance(acc, txs) {
  let b = acc.openingK || 0;
  for (const t of txs) {
    if (!live(t)) continue;
    if (t.type === 'income' && t.accountId === acc.id) b += t.k;
    else if (t.type === 'expense' && t.accountId === acc.id && t.method !== 'kart') b -= t.k;
    else if (t.type === 'refund' && t.accountId === acc.id) b += t.k;
    else if (t.type === 'transfer') { if (t.to === acc.id) b += t.k; if (t.from === acc.id) b -= t.k; }
    else if (t.type === 'cardpay' && t.accountId === acc.id) b -= t.k;
    else if (t.type === 'saving' && t.accountId === acc.id) b += t.dir === 'out' ? t.k : -t.k;
  }
  return b;
}

// ---------- Kredi kartları ----------

/** Belirli tarihe göre en son hesap kesim tarihi (≤ tarih) */
export function lastCut(dateStr, cutDay) {
  const c = dayOf(ym(dateStr), cutDay);
  return c <= dateStr ? c : dayOf(addMonthsYM(ym(dateStr), -1), cutDay);
}
/** Kesim tarihinden sonraki ilk son ödeme günü */
export function dueAfter(cutStr, dueDay) {
  let d = dayOf(ym(cutStr), dueDay);
  if (d <= cutStr) d = dayOf(addMonthsYM(ym(cutStr), 1), dueDay);
  return d;
}

export function cardStatus(card, txs, todayStr) {
  const mine = txs.filter(t => live(t) && t.cardId === card.id);
  const purchases = mine.filter(t => t.type === 'expense');
  const refunds = mine.filter(t => t.type === 'refund');
  const paid = mine.filter(t => t.type === 'cardpay').reduce((s, t) => s + t.k, 0);
  const opening = card.openingK || 0;
  const totalBought = purchases.reduce((s, t) => s + t.k, 0) - refunds.reduce((s, t) => s + t.k, 0);
  const debt = opening + totalBought - paid;                      // limitten düşen toplam borç (gelecek taksitler dahil)
  const cut = lastCut(todayStr, card.cutDay || 1);
  const due = dueAfter(cut, card.dueDay || 10);
  let postedToCut = opening;
  let future = 0, futureCount = 0;
  for (const t of purchases) for (const e of effects(t)) {
    if (e.date <= cut) postedToCut += e.k; else { future += e.k; if (e.n) futureCount++; }
  }
  for (const t of refunds) if (t.date <= cut) postedToCut -= t.k;
  const paidUntilNow = paid;
  const statement = Math.max(0, postedToCut - paidUntilNow);       // ödenmemiş ekstre borcu
  const thisCycle = Math.max(0, debt - future - statement);         // kesimden sonra harcanan (sonraki ekstreye)
  const nextCut = dayOf(addMonthsYM(ym(cut), 1), card.cutDay || 1);
  return {
    debt, available: (card.limitK || 0) - debt, statement, due, cut, nextCut,
    nextDue: dueAfter(nextCut, card.dueDay || 10), thisCycle, futureInstallments: future, futureCount, paid,
    usedPct: card.limitK ? debt / card.limitK * 100 : 0,
  };
}

// ---------- Faturalar ----------

/** Fatura bu ay dönemine düşüyor mu? freq: kaç ayda bir */
export function billInMonth(bill, ymStr) {
  const start = bill.startMonth || ymStr;
  const d = monthDiff(start, ymStr);
  if (d < 0) return false;
  if (bill.endMonth && ymStr > bill.endMonth) return false;
  return d % Math.max(1, bill.freq || 1) === 0;
}
export const billTxId = (billId, ymStr) => `bill_${billId}_${ymStr}`;

/** Fatura dönemleri [fromYM..toYM] */
export function billOccurrences(bill, fromYM, toYM, txById) {
  const out = [];
  if (!bill.active && bill.active !== undefined) return out;
  for (let m = fromYM; m <= toYM; m = addMonthsYM(m, 1)) {
    if (!billInMonth(bill, m)) continue;
    const tx = txById.get(billTxId(bill.id, m));
    out.push({ bill, period: m, due: dayOf(m, bill.dueDay || 1), paid: !!(tx && live(tx)), tx: tx && live(tx) ? tx : null, estK: bill.estK || 0 });
  }
  return out;
}

export function subscriptionTotals(bills) {
  let monthly = 0;
  for (const b of bills) if (b.active !== false && (b.type === 'abonelik' || b.isSub)) monthly += Math.round((b.estK || 0) / Math.max(1, b.freq || 1));
  return { monthly, yearly: monthly * 12 };
}

// ---------- Tekrarlayan işlemler ----------
export const recurTxId = (rid, ymStr) => `rec_${rid}_${ymStr}`;

/** Bugüne kadar oluşması gereken ama olmayan tekrarlayan kayıtlar (son 2 ay ile sınırlı) */
export function recurringToCreate(recurs, txById, todayStr) {
  const out = [];
  const minYM = addMonthsYM(ym(todayStr), -1);
  for (const r of recurs) {
    if (r.active === false || r.deleted) continue;
    let m = r.startMonth > minYM ? r.startMonth : minYM;
    for (; m <= ym(todayStr); m = addMonthsYM(m, 1)) {
      if (r.endMonth && m > r.endMonth) break;
      if (monthDiff(r.startMonth, m) % Math.max(1, r.freq || 1)) continue;
      const date = dayOf(m, r.day || 1);
      if (date > todayStr) continue;
      const id = recurTxId(r.id, m);
      if (txById.has(id)) continue; // silinmiş (çöp kutusundaki) olsa da yeniden oluşturulmaz
      out.push({ id, date, r });
    }
  }
  return out;
}

/** Dönem içinde henüz oluşmamış (gelecek) tekrarlayan kayıtlar */
export function recurringPending(recurs, txById, range, todayStr) {
  const out = [];
  for (const r of recurs) {
    if (r.active === false || r.deleted) continue;
    for (let m = ym(range.start); m <= ym(range.end); m = addMonthsYM(m, 1)) {
      if (m < r.startMonth || (r.endMonth && m > r.endMonth)) continue;
      if (monthDiff(r.startMonth, m) % Math.max(1, r.freq || 1)) continue;
      const date = dayOf(m, r.day || 1);
      if (!inRange(date, range) || date <= todayStr) continue;
      if (txById.has(recurTxId(r.id, m))) continue;
      out.push({ date, r, k: r.k, kind: r.kind });
    }
  }
  return out;
}

// ---------- Birikim ----------
export function goalStatus(goal, txs, todayStr) {
  const mv = txs.filter(t => live(t) && t.type === 'saving' && t.goalId === goal.id).sort((a, b) => a.date < b.date ? -1 : 1);
  let bal = goal.openingK || 0; const contrib = {};
  for (const t of mv) { const s = t.dir === 'out' ? -t.k : t.k; bal += s; contrib[t.payer] = (contrib[t.payer] || 0) + s; }
  const left = Math.max(0, (goal.targetK || 0) - bal);
  let monthsLeft = null, perMonth = null;
  if (goal.date && goal.date > todayStr) { monthsLeft = Math.max(1, monthDiff(ym(todayStr), ym(goal.date))); perMonth = Math.ceil(left / monthsLeft); }
  // Son 3 aydaki net katkıya göre tahmini bitiş (yeterli veri varsa)
  const since = addMonths(todayStr, -3);
  const recent = mv.filter(t => t.date > since).reduce((s, t) => s + (t.dir === 'out' ? -t.k : t.k), 0);
  const firstDate = mv[0]?.date;
  let eta = null;
  if (left === 0) eta = todayStr;
  else if (recent > 0 && firstDate && diffDays(firstDate, todayStr) >= 28) {
    const months = Math.min(3, Math.max(1, diffDays(firstDate > since ? firstDate : since, todayStr) / 30));
    const rate = recent / months;
    eta = addMonths(todayStr, Math.ceil(left / rate));
  }
  return { bal, left, pct: goal.targetK ? Math.min(100, bal / goal.targetK * 100) : 0, monthsLeft, perMonth, eta, contrib, moves: mv, done: goal.targetK > 0 && bal >= goal.targetK };
}

export function savedIn(txs, range) {
  return txs.filter(t => live(t) && t.type === 'saving' && inRange(t.date, range)).reduce((s, t) => s + (t.dir === 'out' ? -t.k : t.k), 0);
}

// ---------- Bütçe ----------
export function levelOf(p) { return p >= 100 ? 'red' : p >= 90 ? 'orange' : p >= 70 ? 'yellow' : 'green'; }

/**
 * Bütçe durumu. b = settings.budget: {monthK, cats:{id:k}, persons:{uid:k}, startDay, rollover, plannedSavingK}
 */
export function budgetStatus(txs, b = {}, todayStr, per = null) {
  const startDay = b.startDay || 1;
  per = per || periodOf(todayStr, startDay);
  const total = per.end >= per.start ? diffDays(per.start, per.end) + 1 : 1;
  const isCurrent = inRange(todayStr, per);
  const elapsed = isCurrent ? diffDays(per.start, todayStr) + 1 : (todayStr > per.end ? total : 0);
  const left = Math.max(0, total - elapsed);
  const realRange = { start: per.start, end: isCurrent ? todayStr : per.end };
  const real = todayStr < per.start ? 0 : spent(txs, realRange);
  const future = isCurrent ? spent(txs, { start: addDays(todayStr, 1), end: per.end }) : (todayStr < per.start ? spent(txs, per) : 0);
  let budget = b.monthK || 0, carried = 0;
  if (b.rollover && budget) {
    const prev = shiftPeriod(per, -1, startDay);
    const prevSpent = spent(txs, prev);
    carried = Math.max(0, budget - prevSpent);
    budget += carried;
  }
  const used = real + future;
  const p = budget ? used / budget * 100 : 0;
  // Harcama hızı tahmini: yalnız yeterli veri varsa (en az 5 gün ve 3 gider)
  const nReal = expenseRows(txs, realRange).length;
  const forecast = isCurrent && elapsed >= 5 && nReal >= 3 ? Math.round(real / elapsed * total) + future : null;
  const cats = {};
  for (const r of expenseRows(txs, per)) cats[r.t.cat] = (cats[r.t.cat] || 0) + r.k;
  const catStatus = Object.entries(b.cats || {}).filter(([, v]) => v > 0).map(([id, lim]) => {
    const u = cats[id] || 0; const pp = u / lim * 100; return { id, lim, used: u, pct: pp, level: levelOf(pp) };
  });
  const persons = {};
  for (const r of expenseRows(txs, per)) persons[r.t.payer] = (persons[r.t.payer] || 0) + r.k;
  const personStatus = Object.entries(b.persons || {}).filter(([, v]) => v > 0).map(([id, lim]) => {
    const u = persons[id] || 0; const pp = u / lim * 100; return { id, lim, used: u, pct: pp, level: levelOf(pp) };
  });
  const wk = weekOf(isCurrent ? todayStr : per.end);
  const weekRange = { start: wk.start < per.start ? per.start : wk.start, end: wk.end > per.end ? per.end : wk.end };
  const weekDays = diffDays(weekRange.start, weekRange.end) + 1;
  const weekBudget = budget ? Math.round(budget * weekDays / total) : 0;
  const weekUsed = spent(txs, weekRange);
  return {
    per, total, elapsed, left, budget, carried, real, future, used, remaining: budget - used, pct: p, level: levelOf(p),
    daily: elapsed ? Math.round(real / elapsed) : 0, forecast, over: forecast != null && budget ? forecast - budget : null,
    cats, catStatus, persons, personStatus, week: { ...weekRange, budget: weekBudget, used: weekUsed, pct: weekBudget ? weekUsed / weekBudget * 100 : 0 },
  };
}

/**
 * Serbest harcanabilir para (dönem için).
 * = gelir (gerçekleşen + beklenen) − gerçekleşen gider − gelecek tarihli giderler/taksitler
 *   − ödenmemiş faturalar − bekleyen tekrarlayan giderler − ayrılacak birikim
 * Aynı yükümlülük iki kez düşülmez: ödenmiş fatura zaten gider kaydıdır; ödenmemiş fatura tahmini tutarla düşülür.
 */
export function freeMoney(state, todayStr, per) {
  const { txs, bills = [], recurs = [], settings = {} } = state;
  const b = settings.budget || {};
  per = per || periodOf(todayStr, b.startDay || 1);
  const txById = state.txById || new Map(txs.map(t => [t.id, t]));
  const isCurrent = inRange(todayStr, per);
  const realEnd = isCurrent ? todayStr : per.end;
  const incReal = incomeIn(txs, { start: per.start, end: realEnd });
  const incFuture = isCurrent ? incomeIn(txs, { start: addDays(todayStr, 1), end: per.end }) : 0;
  const pend = recurringPending(recurs, txById, per, todayStr);
  const incExpected = incFuture + pend.filter(p => p.kind === 'income').reduce((s, p) => s + p.k, 0);
  const expReal = spent(txs, { start: per.start, end: realEnd });
  const expFuture = isCurrent ? spent(txs, { start: addDays(todayStr, 1), end: per.end }) : 0;
  const recExp = pend.filter(p => p.kind === 'expense').reduce((s, p) => s + p.k, 0);
  let unpaidBills = 0; const billList = [];
  for (let m = ym(per.start); m <= ym(per.end); m = addMonthsYM(m, 1)) {
    for (const bill of bills) for (const o of billOccurrences(bill, m, m, txById)) {
      if (!inRange(o.due, per) || o.paid) continue;
      unpaidBills += o.estK; billList.push(o);
    }
  }
  const plannedSaving = b.plannedSavingK || 0;
  const saved = savedIn(txs, per);
  const savingReserve = Math.max(plannedSaving, saved);
  const income = incReal + incExpected;
  const obligations = expFuture + recExp + unpaidBills;
  const free = income - expReal - obligations - savingReserve;
  const daysLeft = isCurrent ? diffDays(todayStr, per.end) + 1 : 0;
  return {
    per, incReal, incExpected, income, expReal, expFuture, recExp, unpaidBills, billList, plannedSaving, saved, savingReserve, obligations, free,
    daysLeft, dailyFree: daysLeft ? Math.floor(Math.max(0, free) / daysLeft) : 0,
  };
}

/** Önümüzdeki N günün ödemeleri: faturalar, kart son ödemeleri, gelecek tarihli giderler */
export function upcoming(state, todayStr, days = 30) {
  const { txs, bills = [], cards = [] } = state;
  const txById = state.txById || new Map(txs.map(t => [t.id, t]));
  const end = addDays(todayStr, days); const out = [];
  for (const bill of bills) for (const o of billOccurrences(bill, addMonthsYM(ym(todayStr), -1), ym(end), txById)) {
    if (o.paid || o.due > end) continue;
    if (o.due < addDays(todayStr, -45)) continue;
    out.push({ kind: 'bill', date: o.due, k: o.estK, title: bill.name, overdue: o.due < todayStr, ref: o });
  }
  for (const c of cards) {
    if (c.deleted) continue;
    const st = cardStatus(c, txs, todayStr);
    if (st.statement > 0 && st.due >= todayStr && st.due <= end) out.push({ kind: 'card', date: st.due, k: st.statement, title: c.name, ref: c });
    else if (st.statement > 0 && st.due < todayStr) out.push({ kind: 'card', date: st.due, k: st.statement, title: c.name, overdue: true, ref: c });
  }
  for (const t of txs) if (live(t) && t.type === 'expense' && t.date > todayStr && t.date <= end && !(t.inst > 1)) out.push({ kind: 'tx', date: t.date, k: t.k, title: t.merchant || t.note || t.catName || 'Planlı gider', ref: t });
  return out.sort((a, b) => a.date < b.date ? -1 : 1);
}

/** 12 aylık ödeme takvimi: kart taksitleri + faturalar (tahmini) + tekrarlayan giderler */
export function paymentPlan(state, todayStr, months = 12) {
  const { txs, bills = [], recurs = [] } = state;
  const txById = state.txById || new Map(txs.map(t => [t.id, t]));
  const rows = [];
  for (let i = 0; i < months; i++) {
    const m = addMonthsYM(ym(todayStr), i);
    let inst = 0, single = 0, bill = 0, rec = 0;
    for (const t of txs) {
      if (!live(t) || t.type !== 'expense') continue;
      for (const e of effects(t)) if (ym(e.date) === m && (i > 0 || e.date >= todayStr)) { if (e.n) inst += e.k; else if (t.date > todayStr) single += e.k; }
    }
    for (const b of bills) for (const o of billOccurrences(b, m, m, txById)) if (!o.paid && (i > 0 || o.due >= todayStr)) bill += o.estK;
    for (const r of recurs) {
      if (r.active === false || r.deleted || r.kind !== 'expense') continue;
      if (m < r.startMonth || (r.endMonth && m > r.endMonth) || monthDiff(r.startMonth, m) % Math.max(1, r.freq || 1)) continue;
      if (txById.has(recurTxId(r.id, m))) continue;
      if (i === 0 && dayOf(m, r.day || 1) < todayStr) continue;
      rec += r.k;
    }
    rows.push({ month: m, inst, single, bill, rec, total: inst + single + bill + rec });
  }
  return rows;
}

export { periodOf, shiftPeriod, weekOf, daysInMonth, parse };
