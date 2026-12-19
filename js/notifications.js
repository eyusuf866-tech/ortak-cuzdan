// Uygulama içi bildirim merkezi. Bildirimler mevcut verilerden hesaplanır (sunucu gerekmez).
// Not: Uygulama kapalıyken telefona anlık (push) bildirim göndermek için Firebase Cloud Messaging +
// Cloud Functions (ücretli Blaze planı) gerekir; bu sürümde yoktur ve öyleymiş gibi gösterilmez.
import { S, nameOf, cat, state } from './store.js';
import { setFields } from './firebase.js';
import { fmtTL } from './core/money.js';
import { today, diffDays, periodOf, fmtDate } from './core/dates.js';
import { budgetStatus, upcoming, goalStatus } from './core/finance.js';
import { stockStatus } from './core/shopping.js';

export const NOTIF_TYPES = [
  ['tx', 'Eşim harcama ya da gelir eklediğinde'], ['item', 'Alışveriş listesine ürün eklendiğinde'], ['shop', 'Alışveriş tamamlandığında'],
  ['budget', 'Bütçe sınırına yaklaşıldığında'], ['bill', 'Fatura tarihi yaklaştığında'], ['card', 'Kredi kartı ödemesi yaklaştığında'],
  ['stock', 'Stok azaldığında'], ['goal', 'Birikim hedefine ulaşıldığında'],
];

export function computeNotifs() {
  const pref = S.prefs.notif || {}; const on = k => pref[k] !== false;
  const out = []; const t0 = today(); const since = Date.now() - 14 * 864e5;
  const other = x => x.by && x.by !== S.me;
  if (on('tx') || on('shop')) for (const t of S.txs) {
    if (!other(t) || (t.createdAt || 0) < since || t.auto || t.private) continue;
    if (t.shopId) { if (on('shop')) out.push({ kind: 'event', type: 'shop', key: 'tx:' + t.id, at: t.createdAt, icon: 'cart', text: `${nameOf(t.by)} alışverişi tamamladı: ${fmtTL(t.k)}${t.merchant ? ' · ' + t.merchant : ''}`, href: '#finans' }); }
    else if (on('tx') && (t.type === 'expense' || t.type === 'income')) out.push({ kind: 'event', type: 'tx', key: 'tx:' + t.id, at: t.createdAt, icon: t.type === 'income' ? 'plus' : cat(t.cat).icon, text: `${nameOf(t.by)} ${fmtTL(t.k)} ${t.type === 'income' ? 'gelir' : cat(t.cat).name.toLocaleLowerCase('tr-TR') + ' harcaması'} ekledi`, href: '#finans', tx: t.id });
  }
  if (on('item')) {
    const its = S.items.filter(i => other(i) && (i.createdAt || 0) > since && !i.auto);
    for (const i of its) out.push({ kind: 'event', type: 'item', key: 'item:' + i.id, at: i.createdAt, icon: 'cart', text: `${nameOf(i.by)} listeye ${i.name} ekledi`, href: '#alisveris' });
  }
  const st = state();
  const b = S.settings.budget || {};
  if (on('budget') && b.monthK) {
    const bs = budgetStatus(S.txs, b, t0);
    if (bs.pct >= 90) out.push({ kind: 'alert', type: 'budget', key: `budget:${bs.per.key}:${bs.level}`, at: Date.now(), icon: 'alert', level: bs.level, text: bs.pct >= 100 ? `Aylık bütçe aşıldı: ${fmtTL(-bs.remaining)} fazla harcandı.` : `Aylık bütçenin %${Math.floor(bs.pct)}'i kullanıldı. Kalan: ${fmtTL(bs.remaining)}.`, href: '#finans-butce' });
    for (const c of bs.catStatus) if (c.pct >= 90) out.push({ kind: 'alert', type: 'budget', key: `cbudget:${bs.per.key}:${c.id}:${c.level}`, at: Date.now(), icon: 'alert', level: c.level, text: `${cat(c.id).name} bütçesinin %${Math.floor(c.pct)}'i kullanıldı.`, href: '#finans-butce' });
  }
  for (const u of upcoming(st, t0, 5)) {
    const d = diffDays(t0, u.date);
    if (u.kind === 'bill' && on('bill') && d <= 3) out.push({ kind: 'alert', type: 'bill', key: `bill:${u.ref.bill.id}:${u.ref.period}`, at: Date.now(), icon: 'bolt', level: u.overdue ? 'red' : 'orange', text: `${u.title} faturası ${u.overdue ? 'gecikti' : d === 0 ? 'bugün' : d + ' gün sonra'} (${fmtDate(u.date)}) · ~${fmtTL(u.k)}`, href: '#finans-faturalar' });
    if (u.kind === 'card' && on('card')) out.push({ kind: 'alert', type: 'card', key: `card:${u.ref.id}:${u.date}`, at: Date.now(), icon: 'card', level: u.overdue ? 'red' : 'orange', text: `${u.title} son ödeme ${u.overdue ? 'tarihi geçti' : d === 0 ? 'bugün' : fmtDate(u.date)}: ${fmtTL(u.k)}`, href: '#finans-kartlar' });
  }
  if (on('stock')) for (const p of S.products) {
    const ss = stockStatus(p, t0);
    if (ss?.critical) out.push({ kind: 'alert', type: 'stock', key: `stock:${p.id}:${p.stock?.qty}:${ss.runout || ''}`, at: Date.now(), icon: 'box', level: 'orange', text: `${p.name} azaldı${ss.runout ? ' (tahmini bitiş ' + fmtDate(ss.runout) + ')' : ''}.`, href: '#alisveris-stok' });
    if (ss?.expSoon) out.push({ kind: 'alert', type: 'stock', key: `exp:${p.id}:${ss.expiry}`, at: Date.now(), icon: 'clock', level: ss.expired ? 'red' : 'yellow', text: `${p.name} son kullanma tarihi ${ss.expired ? 'geçti' : 'yaklaşıyor'}: ${fmtDate(ss.expiry)}`, href: '#alisveris-stok' });
  }
  if (on('goal')) for (const g of S.goals) { const gs = goalStatus(g, S.txs, t0); if (gs.done && !g.archived) out.push({ kind: 'alert', type: 'goal', key: `goal:${g.id}`, at: Date.now(), icon: 'piggy', level: 'green', text: `Tebrikler! "${g.name}" hedefine ulaşıldı.`, href: '#finans-birikim' }); }
  return out.sort((a, b) => (a.kind === b.kind ? b.at - a.at : a.kind === 'alert' ? -1 : 1));
}

const isUnseen = n => n.kind === 'event' ? n.at > (S.prefs.lastSeen || 0) : !(S.prefs.seenAlerts || []).includes(n.key);
export const unseenCount = list => list.filter(isUnseen).length;
export { isUnseen };
export function markSeen(list) {
  const keys = [...new Set([...list.filter(n => n.kind === 'alert').map(n => n.key), ...(S.prefs.seenAlerts || [])])].slice(0, 150);
  setFields(`users/${S.me}`, { lastSeen: Date.now(), seenAlerts: keys });
}
