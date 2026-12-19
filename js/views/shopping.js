// Akıllı ortak alışveriş listesi, alışveriş modu ve alışverişi tamamlama
import { S, nameOf, onChange, cat } from '../store.js';
import { create, update, softDelete, restore, batch, newId } from '../firebase.js';
import { today, fmtDate, diffDays } from '../core/dates.js';
import { parseTL, fmtTL, toInput } from '../core/money.js';
import { aisleOf, productKey, normName, itemTotal, basketTotals, UNITS, AISLES } from '../core/shopping.js';
import { esc, attr, money, sheet, field, opt, moneyInput, bindMoney, once, $, $$, toast, ask, empty, haptic } from '../ui.js';
import { icon } from '../icons.js';
import { METHODS, memberOpts, merchants } from '../forms.js';
import * as inventory from './inventory.js';

export const title = sub => sub === 'stok' ? 'Ev stoğu' : sub === 'fiyat' ? 'Fiyat takibi' : 'Alışveriş';
let curList = (() => { try { return localStorage.getItem('list') || 'main'; } catch { return 'main'; } })();
let q = '';
const PRIO = ['Normal', 'Önemli', 'Acil'];
const setList = id => { curList = id; try { localStorage.setItem('list', id); } catch { } };

const pendingIn = listId => S.items.filter(i => !i.archived && i.listId === listId);
const product = key => S.products.find(p => p.id === key);

export function render(root, sub) {
  const tabs = `<div class="seg" role="tablist">${[['', 'Liste'], ['stok', 'Stok'], ['fiyat', 'Fiyatlar']].map(([v, l]) => `<a role="tab" href="#alisveris${v ? '-' + v : ''}" aria-selected="${(sub || '') === v}" style="flex:1;min-height:36px;border-radius:9px;font-size:14px;font-weight:600;display:grid;place-items:center;text-decoration:none;color:${(sub || '') === v ? 'var(--ink)' : 'var(--mute)'};${(sub || '') === v ? 'background:var(--card);box-shadow:0 1px 3px rgb(0 0 0/.08)' : ''}">${l}</a>`).join('')}</div>`;
  if (sub === 'stok') { root.innerHTML = tabs + '<div id="sv"></div>'; inventory.renderStock($('#sv', root)); return; }
  if (sub === 'fiyat') { root.innerHTML = tabs + '<div id="sv"></div>'; inventory.renderPrices($('#sv', root)); return; }
  if (!S.lists.some(l => l.id === curList)) setList('main');
  const list = S.lists.find(l => l.id === curList);
  const items = pendingIn(curList);
  const qn = normName(q);
  const todo = items.filter(i => !i.done && (!qn || normName(i.name).includes(qn)));
  const done = items.filter(i => i.done);
  const tot = basketTotals(items);
  // gruplama
  const groups = {};
  for (const i of todo.sort((a, b) => (b.priority || 0) - (a.priority || 0) || (a.createdAt || 0) - (b.createdAt || 0))) (groups[i.aisle || aisleOf(i.name).id] ||= []).push(i);
  const aisleLabel = id => (AISLES.find(a => a[0] === id) || [id, 'Diğer'])[1];
  const order = [...AISLES.map(a => a[0]), 'diger'];
  const pendKeys = new Set(S.items.filter(i => !i.archived && !i.done).map(i => i.productKey));
  const favs = S.products.filter(p => p.fav && !pendKeys.has(p.id));
  const freq = S.products.filter(p => !p.fav && (p.count || 0) >= 2 && !pendKeys.has(p.id)).sort((a, b) => (b.count || 0) - (a.count || 0)).slice(0, 10);
  const recent = S.items.filter(i => i.archived && i.listId === curList && (Date.now() - (i.doneAt || 0)) < 21 * 864e5).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 15);
  root.innerHTML = tabs + `
    <div class="chips">${S.lists.map(l => `<button class="chip" data-list="${attr(l.id)}" aria-pressed="${l.id === curList}" type="button">${icon(l.store ? 'store' : 'list')}${esc(l.name)} <small class="muted">${pendingIn(l.id).filter(i => !i.done).length}</small></button>`).join('')}<button class="chip" id="list-add" type="button" aria-label="Liste ekle">${icon('plus')}Liste</button></div>
    <form class="addbar" id="f-add" autocomplete="off"><input id="shop-q" placeholder="Ürün ekle ya da ara (ör. 2 kg domates)" value="${attr(q)}" list="dl-prod" enterkeyhint="done" aria-label="Ürün ekle ya da ara"><datalist id="dl-prod">${S.products.slice(0, 300).map(p => `<option value="${attr(p.name)}">`).join('')}</datalist><button class="btn primary" type="submit" aria-label="Ekle">${icon('plus')}</button></form>
    ${(favs.length || freq.length) && !q ? `<div class="chips">${[...favs, ...freq].map(p => `<button class="chip" data-readd="${attr(p.id)}" type="button">${icon(p.fav ? 'star' : 'repeat')}${esc(p.name)}</button>`).join('')}</div>` : ''}
    <section class="card" style="display:flex;align-items:center;gap:12px">
      <div style="flex:1"><small class="muted">Tahmini sepet</small><div style="font-size:22px;font-weight:750">${money(tot.est)}</div>${done.length ? `<small class="muted">Sepette ${done.length} ürün · ${money(tot.real)}</small>` : `<small class="muted">${todo.length} ürün bekliyor</small>`}</div>
      <button class="btn dark" id="mode" type="button">${icon('cart')}Alışveriş modu</button>
    </section>
    ${todo.length ? order.filter(id => groups[id]).map(id => `<div class="aisle">${esc(aisleLabel(id))}</div><div class="card" style="padding:0 14px;margin-bottom:4px">${groups[id].map(row).join('')}</div>`).join('')
      : empty('cart', q ? 'Bulunamadı' : 'Liste boş', q ? `"${q}" eklemek için + düğmesine dokunun.` : 'Yukarıdan ürün ekleyin; eşiniz eklediğinde anında görünür.')}
    ${done.length ? `<div class="aisle" style="display:flex;justify-content:space-between;align-items:center">Sepette (${done.length}) <button class="link" id="complete" type="button">Alışverişi tamamla</button></div><div class="card" style="padding:0 14px">${done.map(row).join('')}</div>` : ''}
    ${recent.length && !q ? `<details class="more" style="margin-top:12px"><summary>Son alınanlar${icon('down')}</summary><div class="rows">${recent.map(i => `<div class="row" style="min-height:48px"><span class="t"><b style="font-weight:500">${esc(i.name)}</b><small>${esc(fmtDate(new Date(i.doneAt).toISOString().slice(0, 10)))} · ${esc(nameOf(i.boughtBy))}</small></span><button class="btn sm" data-again="${attr(i.id)}" type="button">${icon('plus')}Tekrar</button></div>`).join('')}</div></details>` : ''}
    <div style="display:flex;gap:8px;margin:14px 0 20px">${list.builtin ? '' : `<button class="btn sm ghost" id="list-edit" type="button">${icon('edit')}Listeyi düzenle</button>`}</div>`;

  $('#f-add', root).onsubmit = e => {
    e.preventDefault(); const v = $('#shop-q', root).value.trim(); if (!v) return;
    const m = v.match(/^(\d+(?:[.,]\d+)?)\s*(adet|tane|paket|kg|kilo|g|gr|gram|lt|l|litre|ml|şişe|kutu|demet)?\s+(.+)$/i);
    const it = m ? { qty: Number(m[1].replace(',', '.')), unit: { tane: 'adet', kilo: 'kg', gr: 'g', gram: 'g', l: 'lt', litre: 'lt' }[m[2]?.toLocaleLowerCase('tr-TR')] || m[2]?.toLocaleLowerCase('tr-TR') || 'adet', name: m[3] } : { name: v, qty: 1, unit: '' };
    it.name = it.name.charAt(0).toLocaleUpperCase('tr-TR') + it.name.slice(1);
    if (addItem(it)) { q = ''; $('#shop-q', root).value = ''; }
  };
  $('#shop-q', root).oninput = e => { q = e.target.value; clearTimeout(render.t); render.t = setTimeout(() => render(root, sub), 250); };
  $('#mode', root).onclick = () => shopMode();
  $('#complete', root)?.addEventListener('click', () => completeShopping());
  $('#list-add', root).onclick = () => listForm();
  $('#list-edit', root)?.addEventListener('click', () => listForm(list));
  root.onclick = e => {
    const l = e.target.closest('[data-list]'); if (l) { setList(l.dataset.list); render(root, sub); return; }
    const ra = e.target.closest('[data-readd]'); if (ra) { const p = product(ra.dataset.readd); addItem({ name: p.name, unit: p.unit || '', qty: 1 }); return; }
    const ag = e.target.closest('[data-again]'); if (ag) { const it = S.items.find(i => i.id === ag.dataset.again); addItem({ name: it.name, qty: it.qty, unit: it.unit, brand: it.brand }); return; }
    const ed = e.target.closest('[data-item]'); if (ed && !e.target.matches('input')) itemForm(S.items.find(i => i.id === ed.dataset.item));
  };
  root.onchange = e => { const c = e.target.closest('[data-check]'); if (c) toggle(S.items.find(i => i.id === c.dataset.check), c.checked); };
}

function row(i) {
  const meta = [i.qty && (i.qty !== 1 || i.unit) ? `${toNum(i.qty)} ${i.unit || 'adet'}` : '', i.brand, i.estK ? '~' + fmtTL(itemTotal({ ...i, realK: 0 })) : '', i.assignee ? 'alacak: ' + nameOf(i.assignee) : '', i.note].filter(Boolean);
  if (i.done && i.realK) meta.push('ödenen ' + fmtTL(i.realK));
  return `<div class="item ${i.done ? 'done' : ''}" data-item="${attr(i.id)}"><input type="checkbox" data-check="${attr(i.id)}" ${i.done ? 'checked' : ''} aria-label="${attr(i.name)} alındı">${i.priority ? `<span class="prio p${i.priority}" title="${PRIO[i.priority]}"></span>` : ''}<span class="t"><b>${esc(i.name)}${i._pending ? '<i class="pend"></i>' : ''}</b><small>${esc(meta.join(' · ') || 'ekleyen: ' + nameOf(i.by))}</small></span>${icon('right', 'muted')}</div>`;
}
const toNum = n => Number(n).toLocaleString('tr-TR', { maximumFractionDigits: 2 });

function toggle(i, done) {
  if (!i) return; haptic();
  update('items', i.id, done ? { done: true, doneAt: Date.now(), boughtBy: S.me } : { done: false, doneAt: null, boughtBy: null }, i);
}

/** Ürün ekle. Aynı ürün listede bekliyorsa uyarır. true: eklendi */
export function addItem(it, force = false) {
  const key = productKey(it.name);
  const listId = it.listId || curList;
  const dup = S.items.find(x => !x.archived && !x.done && x.productKey === key && x.listId === listId);
  if (dup && !force) {
    toast(`${it.name} zaten listede (${toNum(dup.qty || 1)} ${dup.unit || 'adet'})`, { undo: () => addItem(it, true), undoText: 'Yine de ekle', ms: 5000 });
    return false;
  }
  const p = product(key);
  const rec = {
    name: it.name.trim(), qty: it.qty || 1, unit: it.unit || p?.unit || 'adet', brand: it.brand || p?.brand || '', estK: it.estK ?? p?.lastK ?? 0, realK: 0,
    priority: it.priority || 0, assignee: it.assignee || '', note: it.note || '', listId, done: false, archived: false, productKey: key, aisle: aisleOf(it.name).id, auto: !!it.auto,
  };
  const id = create('items', rec, it.id);
  haptic();
  if (!it.auto) toast(`${rec.name} eklendi${p?.lastK ? ' · son fiyat ' + fmtTL(p.lastK) : ''}`, { undo: () => softDelete('items', id, rec) });
  return true;
}

export function itemForm(i = null, preset = {}) {
  const p = i ? product(i.productKey) : null;
  const v = { qty: 1, unit: 'adet', listId: curList, ...preset, ...(i || {}) };
  const body = `<form id="fi" autocomplete="off">
    ${field('Ürün', `<input name="name" required maxlength="60" value="${attr(v.name || '')}" list="dl-prod2" ${i ? '' : 'autofocus'}><datalist id="dl-prod2">${S.products.slice(0, 300).map(x => `<option value="${attr(x.name)}">`).join('')}</datalist>`)}
    <div class="grid2">${field('Miktar', `<input name="qty" inputmode="decimal" value="${attr(toNum(v.qty || 1))}">`)}${field('Birim', `<select name="unit">${[...UNITS, 'düzine'].map(u => opt(u, u, v.unit)).join('')}</select>`)}</div>
    <div class="grid2">${field('Tahmini birim fiyat', `<input class="money" name="estK" inputmode="decimal" value="${attr(v.estK ? toInput(v.estK) : '')}" placeholder="${p?.lastK ? toInput(p.lastK) : '0'}" style="font-size:18px;min-height:48px">`, p?.lastK ? 'Son alış: ' + fmtTL(p.lastK) : '')}${field('Gerçek tutar (satır)', `<input class="money" name="realK" inputmode="decimal" value="${attr(v.realK ? toInput(v.realK) : '')}" placeholder="0" style="font-size:18px;min-height:48px">`)}</div>
    ${field('Marka tercihi', `<input name="brand" maxlength="40" value="${attr(v.brand || '')}">`)}
    <div class="grid2">${field('Öncelik', `<select name="priority">${PRIO.map((l, x) => opt(x, l, v.priority || 0)).join('')}</select>`)}${field('Kim alacak', `<select name="assignee">${opt('', 'Fark etmez', v.assignee)}${S.members.map(m => opt(m.id, m.name, v.assignee)).join('')}</select>`)}</div>
    ${field('Liste', `<select name="listId">${S.lists.map(l => opt(l.id, l.name, v.listId)).join('')}</select>`)}
    ${field('Not', `<input name="note" maxlength="80" value="${attr(v.note || '')}">`)}
    ${i ? `<p class="muted" style="font-size:13px">Ekleyen: ${esc(nameOf(i.by))}${i.boughtBy ? ' · Alan: ' + esc(nameOf(i.boughtBy)) : ''}</p>` : ''}
    <label class="sw">Favori ürün<input type="checkbox" name="fav" ${p?.fav ? 'checked' : ''}></label></form>`;
  const s = sheet({ title: i ? 'Ürünü düzenle' : 'Ürün ekle', body, foot: `${i ? '<button class="btn danger" type="button" id="i-del">Sil</button>' : ''}<button class="btn primary" type="submit" form="fi">${i ? 'Kaydet' : 'Ekle'}</button>` });
  const f = $('#fi', s.el); bindMoney(f);
  f.name.onchange = () => { const pp = product(productKey(f.name.value)); if (pp) { if (!f.estK.value && pp.lastK) f.estK.value = toInput(pp.lastK); if (pp.unit) f.unit.value = pp.unit; if (!f.brand.value && pp.brand) f.brand.value = pp.brand; } };
  once(f, d => {
    const qty = Number(String(d.qty).replace(',', '.')) || 1;
    const rec = { name: d.name.trim(), qty, unit: d.unit, estK: parseTL(d.estK) || 0, realK: parseTL(d.realK) || 0, brand: d.brand.trim(), priority: Number(d.priority) || 0, assignee: d.assignee, listId: d.listId, note: d.note.trim() };
    const key = productKey(rec.name);
    if (i) { const patch = {}; for (const [k, x] of Object.entries(rec)) if (x !== i[k]) patch[k] = x; if (patch.name) { patch.productKey = key; patch.aisle = aisleOf(rec.name).id; } if (Object.keys(patch).length) update('items', i.id, patch, i); s.close(); }
    else if (addItem(rec)) s.close();
    const pp = product(key);
    if (!!d.fav !== !!pp?.fav) batch([{ op: 'set', path: 'products', id: key, data: { name: rec.name, fav: !!d.fav, unit: rec.unit, aisle: aisleOf(rec.name).id, updatedAt: Date.now(), updatedBy: S.me, ...(pp ? {} : { by: S.me, createdAt: Date.now(), count: 0, prices: [] }) } }]);
  });
  $('#i-del', s.el)?.addEventListener('click', () => { softDelete('items', i.id, i); s.close(); toast(i.name + ' silindi', { undo: () => restore('items', i.id, i) }); });
}

function listForm(l = null) {
  const body = `<form id="fl">${field('Liste adı', `<input name="name" required maxlength="30" value="${attr(l?.name || '')}" placeholder="ör. Haftalık market" autofocus>`)}${field('Market (isteğe bağlı)', `<input name="store" maxlength="30" value="${attr(l?.store || '')}" list="dl-st" placeholder="ör. Migros"><datalist id="dl-st">${merchants().map(m => `<option value="${attr(m)}">`).join('')}</datalist>`)}</form>`;
  const s = sheet({ title: l ? 'Listeyi düzenle' : 'Yeni liste', body, foot: `${l ? '<button class="btn danger" type="button" id="l-del">Sil</button>' : ''}<button class="btn primary" type="submit" form="fl">Kaydet</button>` });
  once($('#fl', s.el), d => {
    const rec = { name: d.name.trim(), store: d.store.trim() };
    if (l) update('lists', l.id, rec, l); else { const id = create('lists', { ...rec, order: Date.now() }); setList(id); }
    s.close();
  });
  $('#l-del', s.el)?.addEventListener('click', async () => {
    const n = pendingIn(l.id).length;
    if (await ask('Liste silinsin mi?', n ? `Listedeki ${n} ürün Ana listeye taşınır.` : '', 'Sil', true)) {
      const ops = pendingIn(l.id).map(i => ({ op: 'update', path: 'items', id: i.id, data: { listId: 'main' } }));
      if (ops.length) batch(ops); softDelete('lists', l.id, l); setList('main'); s.close();
    }
  });
}

// ---------- Alışveriş modu ----------
let session = null; // aynı alışverişin ikinci kez gider oluşturmasını engelleyen oturum kimliği
export function shopMode() {
  session = session || newId();
  const el = document.createElement('div'); el.className = 'shopmode'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Alışveriş modu');
  document.body.append(el); document.body.classList.add('noscroll');
  const draw = () => {
    const items = pendingIn(curList);
    const todo = items.filter(i => !i.done).sort((a, b) => (a.aisle || '').localeCompare(b.aisle || '') || (b.priority || 0) - (a.priority || 0));
    const done = items.filter(i => i.done).sort((a, b) => (a.doneAt || 0) - (b.doneAt || 0));
    const tot = basketTotals(items);
    const a = document.activeElement; const keep = a && el.contains(a) && a.dataset.price ? { id: a.dataset.price, v: a.value } : null;
    el.innerHTML = `<header><button class="ib" id="sm-close" aria-label="Kapat">${icon('x')}</button><h2>${esc(S.lists.find(l => l.id === curList)?.name || 'Liste')}</h2><span class="muted">${done.length}/${items.length}</span></header>
      <div class="list">${[...todo, ...done].map(i => `<div class="sm-item ${i.done ? 'done' : ''}"><input type="checkbox" data-c="${attr(i.id)}" ${i.done ? 'checked' : ''} aria-label="${attr(i.name)}"><div class="t">${esc(i.name)}<small class="muted">${esc([`${toNum(i.qty || 1)} ${i.unit || 'adet'}`, i.brand, i.estK ? '~' + fmtTL(itemTotal({ ...i, realK: 0 })) : ''].filter(Boolean).join(' · '))}</small></div><input class="price" data-price="${attr(i.id)}" inputmode="decimal" placeholder="₺ fiyat" value="${attr(i.realK ? toInput(i.realK) : '')}" aria-label="${attr(i.name)} fiyatı"></div>`).join('') || empty('cart', 'Liste boş')}</div>
      <footer><div class="tot"><span class="muted">Sepet ${tot.realCount < done.length ? '(tahmini dahil)' : ''}</span><b>${money(tot.real)}</b></div><button class="btn primary block" id="sm-done" type="button" ${done.length ? "" : "disabled"}>ALIŞVERİŞİ TAMAMLA</button></footer>`;
    if (keep) { const x = el.querySelector(`[data-price="${CSS.escape(keep.id)}"]`); if (x) { x.value = keep.v; x.focus({ preventScroll: true }); } }
  };
  draw();
  const off = onChange(() => { if (!el.contains(document.activeElement) || !document.activeElement.dataset.price) draw(); });
  const close = () => { off(); el.remove(); document.body.classList.remove('noscroll'); };
  el.onclick = e => {
    if (e.target.closest('#sm-close')) close();
    if (e.target.closest('#sm-done')) completeShopping(close);
  };
  el.onchange = e => {
    const c = e.target.dataset.c; if (c) toggle(S.items.find(i => i.id === c), e.target.checked);
    const p = e.target.dataset.price;
    if (p) { const it = S.items.find(i => i.id === p); const v = e.target.value.trim(); const k = v ? parseTL(v) : 0; if (v && k == null) { toast('Fiyat geçersiz', { error: true }); return; } if (it && k !== (it.realK || 0)) update('items', it.id, { realK: k || 0, ...(k && !it.done ? { done: true, doneAt: Date.now(), boughtBy: S.me } : {}) }, it); }
  };
}

/** Alışverişi tamamla → tek gider kaydı, ürün fiyat geçmişi, stok artışı, alınanlar arşive */
export function completeShopping(onDone) {
  session = session || newId();
  const sid = session;
  const list = S.lists.find(l => l.id === curList);
  const done = pendingIn(curList).filter(i => i.done);
  if (!done.length) { toast('Sepette ürün yok'); return; }
  const sumK = done.reduce((s, i) => s + (i.realK || itemTotal(i)), 0);
  const missing = done.filter(i => !i.realK && !i.estK).length;
  const body = `<form id="fcs" autocomplete="off">
    ${field('Toplam tutar', moneyInput('total', sumK, 'required'), `${done.length} ürün · ürün toplamı ${fmtTL(sumK)}${missing ? ` · ${missing} ürünün fiyatı yok` : ''}. Fişteki tutarı yazın.`)}
    ${field('İndirim', `<input class="money" name="disc" inputmode="decimal" placeholder="0" style="font-size:18px;min-height:48px">`)}
    ${field('Market', `<input name="store" required maxlength="40" value="${attr(list?.store || '')}" list="dl-st2" placeholder="ör. Migros"><datalist id="dl-st2">${merchants().map(m => `<option value="${attr(m)}">`).join('')}</datalist>`)}
    <div class="grid2">${field('Ödeyen', `<select name="payer">${memberOpts(S.me, true)}</select>`)}${field('Ödeme yöntemi', `<select name="method">${METHODS.map(([v, l]) => opt(v, l, 'kart')).join('')}</select>`)}</div>
    <div id="cs-card">${S.cards.length ? field('Kart', `<select name="cardId">${S.cards.map(c => opt(c.id, c.name, '')).join('')}</select>`) : ''}</div>
    <div class="grid2">${field('Tarih', `<input type="date" name="date" value="${today()}" required>`)}${field('Görünürlük', `<select name="scope">${opt('shared', 'Ortak', 'shared')}${opt('personal', 'Kişisel', '')}</select>`)}</div>
    <p class="hint muted">Alınmayan ürünler listede kalır. Bu alışveriş Finans'a tek bir market gideri olarak eklenir.</p></form>`;
  const s = sheet({ title: 'Alışverişi tamamla', body, foot: '<button class="btn primary" type="submit" form="fcs">Tamamla</button>' });
  const f = $('#fcs', s.el); bindMoney(f);
  f.method.onchange = () => $('#cs-card', f).hidden = f.method.value !== 'kart';
  once(f, d => {
    const total = parseTL(d.total); const disc = d.disc ? parseTL(d.disc) : 0;
    if (!total) { toast('Toplam tutarı girin', { error: true }); return; }
    if (d.disc && disc == null) { toast('İndirim geçersiz', { error: true }); return; }
    const k = total - (disc || 0); if (k <= 0) { toast('İndirim toplamdan büyük olamaz', { error: true }); return; }
    const txId = 'shop_' + sid;
    if (S.txById.has(txId)) { toast('Bu alışveriş zaten kaydedildi'); s.close(); return; }
    const now = Date.now(); const date = d.date;
    const ops = [{ op: 'create', path: 'tx', id: txId, data: {
      type: 'expense', k, amount: k / 100, date, time: '', cat: 'market', sub: '', catName: cat('market').name, payer: d.payer, method: d.method, cardId: d.method === 'kart' ? d.cardId || '' : '', inst: 1,
      scope: d.scope, shared: d.scope === 'shared', merchant: d.store.trim(), note: `${done.length} ürün${disc ? ' · ' + fmtTL(disc) + ' indirim' : ''}`, shopId: sid, listId: curList, discK: disc || 0, grossK: total, tags: [],
      items: done.map(i => ({ name: i.name, qty: i.qty || 1, unit: i.unit || 'adet', k: i.realK || itemTotal(i) })).slice(0, 100),
    } }];
    const prodOps = new Map();
    for (const i of done) {
      ops.push({ op: 'update', path: 'items', id: i.id, data: { archived: true, shopId: sid, boughtBy: i.boughtBy || S.me, doneAt: i.doneAt || now } });
      const key = i.productKey || productKey(i.name);
      const lineK = i.realK || 0;
      const p = product(key);
      const prev = prodOps.get(key) || { name: i.name, unit: i.unit || p?.unit || 'adet', aisle: i.aisle || aisleOf(i.name).id, brand: i.brand || p?.brand || '', count: (p?.count || 0), prices: [...(p?.prices || [])], lastAt: date, updatedAt: now, updatedBy: S.me, ...(p ? {} : { by: S.me, createdAt: now, fav: false }) };
      prev.count += 1;
      if (lineK) { prev.prices.push({ k: lineK, qty: i.qty || 1, unit: i.unit || 'adet', store: d.store.trim(), date }); prev.lastK = Math.round(lineK / ((['kg', 'g', 'lt', 'ml'].includes(i.unit)) ? 1 : (i.qty || 1))); prev.lastStore = d.store.trim(); }
      prev.prices = prev.prices.slice(-60);
      if (p?.stock?.on) prev.stock = { ...p.stock, qty: Math.round(((p.stock.qty || 0) + (i.qty || 1)) * 100) / 100 };
      prodOps.set(key, prev);
    }
    for (const [key, data] of prodOps) ops.push({ op: 'set', path: 'products', id: key, data });
    batch(ops);
    session = null;
    toast(`Alışveriş kaydedildi: ${fmtTL(k)}`); s.close(); onDone?.();
  });
}
