// Uygulama durumu: Firestore aboneliklerinden gelen ham veriler ve türetilmiş görünümler
import { subscribe, subscribeDoc, purgeTrash, resetSeen, me } from './firebase.js';
import { legacyToK } from './core/money.js';
import { ymd, today } from './core/dates.js';
import { mergeCats, LEGACY_MAP } from './core/categories.js';
import { recurringToCreate } from './core/finance.js';

// Koleksiyonlar (Firestore yolları). 'ptx' kullanıcının özel (yalnız kendisinin görebildiği) işlemleri.
export const COLS = ['tx', 'expenses', 'items', 'lists', 'products', 'cats', 'bills', 'recur', 'cards', 'accounts', 'goals', 'people'];

export const S = {
  me: null, email: '', loaded: new Set(), raw: {}, settings: {}, prefs: {},
  txs: [], allTx: [], txById: new Map(), members: [], memberIds: [], people: {}, cats: [], catById: new Map(),
  items: [], lists: [], products: [], bills: [], recurs: [], cards: [], accounts: [], goals: [],
};
const listeners = new Set();
export const onChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };
let raf = 0;
const schedule = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; derive(); listeners.forEach(f => f()); }); };

const COLORS = ['#e4002b', '#3b5bdb', '#2f9e44', '#f59f00'];

export const pathOf = t => t.src === 'ptx' ? `users/${S.me}/tx` : (t.src || 'tx');

/** Eski ve yeni kayıtları tek biçime getirir */
export function normTx(d, src) {
  const t = { ...d, src };
  t.k = Number.isInteger(d.k) && d.k > 0 ? d.k : legacyToK(d.amount);
  t.type = d.type || 'expense';
  t.payer = d.payer || d.by;
  t.scope = d.scope || (d.shared === false ? 'personal' : 'shared');
  if (d.cat && LEGACY_MAP[d.cat] && !S.catById.has(d.cat)) t.cat = LEGACY_MAP[d.cat];
  t.cat = t.cat || (t.type === 'income' ? 'gelir-diger' : 'diger');
  t.date = d.date || ymd(new Date(d.at || d.createdAt || Date.now()));
  t.inst = Math.max(1, d.inst | 0);
  t.tags = Array.isArray(d.tags) ? d.tags : [];
  if (src === 'expenses') t.legacy = true;
  if (src === 'ptx') t.private = true;
  return t;
}

function derive() {
  const r = S.raw;
  S.cats = mergeCats(r.cats || []);
  S.catById = new Map(S.cats.map(c => [c.id, c]));
  S.allTx = [...(r.tx || []).map(d => normTx(d, 'tx')), ...(r.expenses || []).map(d => normTx(d, 'expenses')), ...(r.ptx || []).map(d => normTx(d, 'ptx'))];
  S.txById = new Map(S.allTx.map(t => [t.id, t]));
  S.txs = S.allTx.filter(t => !t.deleted && t.k > 0);
  S.people = Object.fromEntries((r.people || []).map(p => [p.id, p]));
  // Üyeler: profil belgesi olanlar + işlemlerde geçen kişiler (en fazla iki kişilik hane)
  const ids = new Set([S.me, ...Object.keys(S.people).filter(id => !S.people[id].deleted)]);
  for (const t of S.allTx) if (t.by && ids.size < 2) ids.add(t.by);
  const list = [...ids].filter(Boolean).sort((a, b) => a === S.me ? -1 : b === S.me ? 1 : a < b ? -1 : 1).slice(0, 4);
  S.members = list.map((id, i) => ({ id, name: S.people[id]?.name || (id === S.me ? (S.email.split('@')[0] || 'Ben') : 'Eşim'), color: S.people[id]?.color || COLORS[i % COLORS.length] }));
  S.memberIds = S.members.map(m => m.id);
  const live = a => (a || []).filter(x => !x.deleted);
  S.items = live(r.items).map(it => ({ ...it, listId: it.listId || 'main' }));
  S.lists = [{ id: 'main', name: 'Ana liste', builtin: true }, ...live(r.lists).filter(l => l.id !== 'main').sort((a, b) => (a.order || 0) - (b.order || 0))];
  const mainOverride = (r.lists || []).find(l => l.id === 'main' && !l.deleted);
  if (mainOverride) S.lists[0] = { ...S.lists[0], ...mainOverride, builtin: true };
  S.products = live(r.products);
  S.bills = live(r.bills); S.recurs = live(r.recur); S.cards = live(r.cards); S.accounts = live(r.accounts); S.goals = live(r.goals);
}

export const nameOf = id => id === 'kasa' ? 'Ortak kasa' : S.members.find(m => m.id === id)?.name || (id ? 'Eşim' : '—');
export const colorOf = id => id === 'kasa' ? '#868e96' : S.members.find(m => m.id === id)?.color || '#868e96';
export const cat = id => S.catById.get(id) || { id, name: id || 'Diğer', icon: 'dots', color: '#868e96', subs: [] };
export const partner = () => S.memberIds.find(id => id !== S.me) || null;
export const state = () => ({ txs: S.txs, txById: S.txById, bills: S.bills, recurs: S.recurs, cards: S.cards, settings: S.settings, products: S.products });

let unsubs = [];
export function start(user, onErr) {
  stop();
  S.me = user.uid; S.email = user.email || '';
  const sub = (key, path) => unsubs.push(subscribe(path, docs => {
    S.raw[key] = docs; S.loaded.add(key); schedule();
    if (key !== 'people') purgeTrash(path, docs);
  }, onErr));
  for (const c of COLS) sub(c, c);
  sub('ptx', `users/${S.me}/tx`);
  unsubs.push(subscribeDoc('household/main', d => { S.settings = d || {}; S.loaded.add('settings'); schedule(); }, onErr));
  unsubs.push(subscribeDoc(`users/${S.me}`, d => { S.prefs = d || {}; S.loaded.add('prefs'); schedule(); }, onErr));
}
export function stop() {
  unsubs.forEach(f => f()); unsubs = []; resetSeen();
  S.raw = {}; S.loaded = new Set(); S.settings = {}; S.prefs = {}; derive();
}
export const ready = () => ['tx', 'items', 'people'].every(k => S.loaded.has(k));

/** Tekrarlayan gelir/giderlerden zamanı gelenleri oluşturur (deterministik kimlik: mükerrer oluşmaz) */
export function dueRecurring() {
  if (!S.loaded.has('recur') || !S.loaded.has('tx')) return [];
  return recurringToCreate(S.recurs, S.txById, today());
}
export { me };
