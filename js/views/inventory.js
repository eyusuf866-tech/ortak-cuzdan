// Ev stoğu ve ürün fiyat takibi
import { S } from '../store.js';
import { batch, update } from '../firebase.js';
import { today, fmtDate } from '../core/dates.js';
import { fmtTL } from '../core/money.js';
import { stockStatus, priceStats, productKey, aisleOf, unitPrice, UNITS, normName } from '../core/shopping.js';
import { esc, attr, money, sheet, field, opt, once, $, toast, empty } from '../ui.js';
import { icon } from '../icons.js';

const num = n => Number(n ?? 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 });
const pending = key => S.items.some(i => !i.archived && !i.done && i.productKey === key);

export function renderStock(root) {
  const t0 = today();
  const list = S.products.filter(p => p.stock?.on).map(p => ({ p, s: stockStatus(p, t0) })).sort((a, b) => (b.s.critical - a.s.critical) || a.p.name.localeCompare(b.p.name, 'tr'));
  root.innerHTML = `${list.length ? `<div class="card" style="padding:0 14px">${list.map(({ p, s }) => `
    <div class="item"><span class="t" data-st="${attr(p.id)}"><b>${esc(p.name)} ${s.critical ? '<span class="tag warn">Azaldı</span>' : ''} ${s.expired ? '<span class="tag warn" style="color:var(--red)">SKT geçti</span>' : s.expSoon ? '<span class="tag warn">SKT yakın</span>' : ''}</b>
      <small>${s.min != null ? 'min ' + num(s.min) + ' ' + esc(s.unit) : ''}${s.interval ? ' · ~' + s.interval + ' günde bir' : ''}${s.runout ? ' · tahmini bitiş ' + esc(fmtDate(s.runout)) : ''}${s.expiry ? ' · SKT ' + esc(fmtDate(s.expiry, { full: true })) : ''}</small></span>
      <div class="stepper"><button type="button" data-dec="${attr(p.id)}" aria-label="Azalt">${icon('minus')}</button><b>${num(s.qty)}</b><button type="button" data-inc="${attr(p.id)}" aria-label="Artır">${icon('plus')}</button></div>
      ${pending(p.id) ? '<span class="tag ok" title="Listede">Listede</span>' : `<button class="ib" data-tolist="${attr(p.id)}" aria-label="Listeye ekle">${icon('cart')}</button>`}</div>`).join('')}</div>`
    : `<div class="card">${empty('box', 'Stok takibi yok', 'Kedi maması, kum, deterjan gibi rutin ürünlerin stoğunu takip edin; azalınca otomatik olarak listeye eklensin.')}</div>`}
    <button class="btn block" id="st-add" type="button" style="margin:12px 0">${icon('plus')}Stok takibine ürün ekle</button>
    <p class="muted" style="font-size:13px;margin:0 4px 20px">Alışveriş tamamlandığında stok otomatik artar. Tükenme tahmini, elle girdiğiniz tüketim süresinden ya da en az 3 satın almanın ortalama aralığından hesaplanır.</p>`;
  $('#st-add', root).onclick = () => stockForm();
  root.onclick = e => {
    const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]'), tl = e.target.closest('[data-tolist]'), st = e.target.closest('[data-st]');
    if (inc || dec) { const p = S.products.find(x => x.id === (inc || dec).dataset[inc ? 'inc' : 'dec']); const q = Math.max(0, Math.round(((p.stock.qty || 0) + (inc ? 1 : -1)) * 100) / 100); update('products', p.id, { stock: { ...p.stock, qty: q } }, p); }
    else if (tl) { const p = S.products.find(x => x.id === tl.dataset.tolist); import('./shopping.js').then(m => m.addItem({ name: p.name, unit: p.stock?.unit || p.unit, qty: 1 })); }
    else if (st) stockForm(S.products.find(x => x.id === st.dataset.st));
  };
}

function stockForm(p = null) {
  const s0 = p?.stock || {};
  const body = `<form id="fs" autocomplete="off">
    ${field('Ürün', `<input name="name" required maxlength="60" value="${attr(p?.name || '')}" list="dl-sp" ${p ? 'readonly' : 'autofocus'} placeholder="ör. Kedi maması"><datalist id="dl-sp">${S.products.filter(x => !x.stock?.on).map(x => `<option value="${attr(x.name)}">`).join('')}</datalist>`)}
    <div class="grid3">${field('Mevcut', `<input name="qty" inputmode="decimal" value="${attr(num(s0.qty ?? 1))}">`)}${field('Minimum', `<input name="min" inputmode="decimal" value="${attr(num(s0.min ?? 1))}">`)}${field('Birim', `<select name="unit">${UNITS.map(u => opt(u, u, s0.unit || p?.unit || 'paket')).join('')}</select>`)}</div>
    <div class="grid2">${field('Ortalama tüketim (gün)', `<input name="consumeDays" inputmode="numeric" value="${attr(s0.consumeDays || '')}" placeholder="otomatik">`)}${field('Son kullanma tarihi', `<input type="date" name="expiry" value="${attr(s0.expiry || '')}">`)}</div>
    <label class="sw">Azalınca listeye otomatik ekle<input type="checkbox" name="autoAdd" ${s0.autoAdd !== false ? 'checked' : ''}></label></form>`;
  const s = sheet({ title: p ? p.name : 'Stok takibi', body, foot: `${p ? '<button class="btn danger" type="button" id="s-off">Takibi bırak</button>' : ''}<button class="btn primary" type="submit" form="fs">Kaydet</button>` });
  const f = $('#fs', s.el);
  once(f, d => {
    const n = x => Math.max(0, Number(String(x).replace(',', '.')) || 0);
    const name = d.name.trim(); const key = p?.id || productKey(name);
    const ex = S.products.find(x => x.id === key);
    const stock = { on: true, qty: n(d.qty), min: n(d.min), unit: d.unit, consumeDays: Math.round(n(d.consumeDays)) || null, expiry: d.expiry || '', autoAdd: !!d.autoAdd };
    batch([{ op: 'set', path: 'products', id: key, data: { name: ex?.name || name, stock, unit: ex?.unit || d.unit, aisle: ex?.aisle || aisleOf(name).id, updatedAt: Date.now(), updatedBy: S.me, ...(ex ? {} : { by: S.me, createdAt: Date.now(), count: 0, prices: [] }) } }]);
    toast('Stok kaydedildi'); s.close();
  });
  $('#s-off', s.el)?.addEventListener('click', () => { update('products', p.id, { stock: { ...p.stock, on: false } }, p); s.close(); });
}

/** Kritik stoktaki ürünleri listeye ekler. Kimlik: auto_{ürün}_{son alım} → aynı ürün mükerrer eklenmez */
const autoDone = new Set();
export function runAutoStock() {
  if (!S.loaded.has('products') || !S.loaded.has('items')) return;
  const t0 = today();
  for (const p of S.products) {
    if (!p.stock?.on || p.stock.autoAdd === false) continue;
    const s = stockStatus(p, t0); if (!s?.critical) continue;
    const id = `auto_${p.id}_${(p.lastAt || 'ilk').replace(/-/g, '')}`.slice(0, 120);
    if (autoDone.has(id) || pending(p.id) || (S.raw.items || []).some(i => i.id === id)) continue;
    autoDone.add(id);
    import('./shopping.js').then(m => m.addItem({ id, name: p.name, unit: p.stock.unit || p.unit, qty: 1, auto: true, note: 'Stok azaldı', listId: 'main' }, true));
  }
}

let pq = '';
export function renderPrices(root) {
  const qn = normName(pq);
  const list = S.products.filter(p => (p.prices || []).length && (!qn || normName(p.name).includes(qn))).map(p => ({ p, s: priceStats(p.prices) })).sort((a, b) => b.s.lastDate.localeCompare(a.s.lastDate));
  root.innerHTML = `<div class="addbar"><input id="pr-q" type="search" placeholder="Ürün ara" value="${attr(pq)}" aria-label="Ürün ara"></div>
    ${list.length ? `<div class="card rows" style="padding:0 14px">${list.map(({ p, s }) => `<button class="row" data-p="${attr(p.id)}" type="button"><span class="t"><b>${esc(p.name)}</b><small>${esc([s.lastStore, fmtDate(s.lastDate), s.count + ' alım', s.lastUnit && ['kg', 'lt'].includes(s.lastUnit.per) ? fmtTL(s.lastUnit.k) + '/' + s.lastUnit.per : ''].filter(Boolean).join(' · '))}</small></span><span class="v">${money(s.last)}${s.change != null && Math.abs(s.change) >= 0.5 ? `<small class="${s.change > 0 ? 'up' : 'dn'}">${s.change > 0 ? '▲' : '▼'} %${Math.abs(s.change).toFixed(0)}</small>` : '<small class="muted">birim</small>'}</span></button>`).join('')}</div>`
      : `<div class="card">${empty('tag', 'Fiyat geçmişi yok', 'Alışveriş modunda ürün fiyatlarını girip alışverişi tamamladığınızda burada birikir.')}</div>`}<div style="height:16px"></div>`;
  $('#pr-q', root).oninput = e => { pq = e.target.value; clearTimeout(renderPrices.t); renderPrices.t = setTimeout(() => renderPrices(root), 200); };
  root.onclick = e => { const b = e.target.closest('[data-p]'); if (b) priceDetail(S.products.find(p => p.id === b.dataset.p)); };
}

function priceDetail(p) {
  const s = priceStats(p.prices);
  const rows = [...p.prices].sort((a, b) => b.date.localeCompare(a.date));
  const stores = Object.entries(s.byStore).sort((a, b) => a[1].sum / a[1].n - b[1].sum / b[1].n);
  const body = `<div class="kpis">
      <div class="kpi"><span>Son fiyat (birim)</span><b>${money(s.last)}</b><small>${esc(s.lastStore || '')}</small></div>
      <div class="kpi"><span>Önceki</span><b>${s.prev != null ? money(s.prev) : '—'}</b>${s.change != null ? `<small class="${s.change > 0 ? 'up' : 'dn'}">%${s.change.toFixed(1)}</small>` : ''}</div>
      <div class="kpi"><span>En düşük</span><b>${money(s.min)}</b><small>${esc(s.minStore || '')}</small></div>
      <div class="kpi"><span>Ortalama</span><b>${money(s.avg)}</b><small>${s.monthly != null ? 'aylık değişim %' + s.monthly.toFixed(1) : 'aylık değişim için veri yok'}</small></div></div>
    ${stores.length > 1 ? `<h3 style="font-size:15px;margin:16px 0 6px">Marketlere göre ortalama</h3><div class="rows">${stores.map(([st, v], i) => `<div class="row" style="min-height:44px"><span class="t"><b>${esc(st)}</b><small>${v.n} alım</small></span><span class="v ${i === 0 ? 'dn' : ''}">${money(Math.round(v.sum / v.n))}</span></div>`).join('')}</div>` : ''}
    <h3 style="font-size:15px;margin:16px 0 6px">Satın alma geçmişi</h3>
    <div class="scroll"><table><thead><tr><th>Tarih</th><th>Market</th><th>Miktar</th><th>Tutar</th><th>Birim fiyat</th></tr></thead><tbody>${rows.map(r => { const u = unitPrice(r.k, r.qty || 1, r.unit); return `<tr><td>${esc(fmtDate(r.date, { full: true }))}</td><td>${esc(r.store || '')}</td><td>${num(r.qty)} ${esc(r.unit || '')}</td><td>${money(r.k)}</td><td>${u ? money(u.k) + '/' + esc(u.per) : ''}</td></tr>`; }).join('')}</tbody></table></div>`;
  sheet({ title: p.name, body, full: true });
}
