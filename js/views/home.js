// Ana sayfa: kişiselleştirilebilir kartlar
import { S, nameOf, colorOf, state, cat } from '../store.js';
import { setFields } from '../firebase.js';
import { today, fmtDate, addDays, diffDays, shiftPeriod, periodOf, fmtRange } from '../core/dates.js';
import { budgetStatus, freeMoney, upcoming, goalStatus, spent, incomeIn, expenseRows, sum } from '../core/finance.js';
import { insights } from '../core/insights.js';
import { fmtTL } from '../core/money.js';
import { esc, attr, money, bar, sheet, $, $$, empty, toast } from '../ui.js';
import { icon } from '../icons.js';
import { txRow, bindTxRows, txForm } from '../forms.js';

export const CARDS = [
  ['summary', 'Aylık özet ve serbest para'], ['people', 'Kişi bazlı harcama dağılımı'], ['upcoming', 'Yaklaşan faturalar ve kart ödemeleri'],
  ['shopping', 'Alışveriş listesi'], ['recent', 'Son işlemler'], ['goals', 'Birikim hedefleri'], ['compare', 'Önceki döneme göre'], ['insights', 'Akıllı öneriler'],
];
const order = () => { const o = S.prefs.home?.order || []; return [...o.filter(id => CARDS.some(c => c[0] === id)), ...CARDS.map(c => c[0]).filter(id => !o.includes(id))]; };
const hidden = () => new Set(S.prefs.home?.hidden || []);

function greet() {
  const h = new Date().getHours();
  return h < 5 ? 'İyi geceler' : h < 12 ? 'Günaydın' : h < 18 ? 'İyi günler' : h < 23 ? 'İyi akşamlar' : 'İyi geceler';
}
export const title = () => greet() + ', ' + (S.members.find(m => m.id === S.me)?.name || '');

export function render(root) {
  const t0 = today();
  const b = S.settings.budget || {};
  const per = periodOf(t0, b.startDay || 1);
  const st = state();
  const bs = budgetStatus(S.txs, b, t0, per);
  const fm = freeMoney(st, t0, per);
  const inc = incomeIn(S.txs, per);
  const H = {};

  H.summary = () => `<section class="hero">
      <div class="lbl">Serbest harcanabilir · ${esc(fmtRange(per))}</div>
      <div class="big">${money(fm.free)}</div>
      ${b.monthK ? `${bar(bs.pct, '')}` : ''}
      <div class="grid">
        <div><span>Gelir</span><b>${money(inc)}</b></div>
        <div><span>Harcama</span><b>${money(bs.used)}</b></div>
        <div><span>${b.monthK ? 'Kalan bütçe' : 'Bütçe'}</span><b>${b.monthK ? money(bs.remaining) : '<a href="#finans-butce" style="color:#fff">Belirle</a>'}</b></div>
      </div>
      <div class="grid" style="margin-top:10px">
        <div><span>Günlük harcanabilir</span><b>${money(fm.dailyFree)}</b></div>
        <div><span>Kalan gün</span><b>${fm.daysLeft}</b></div>
        <div><span>Yükümlülükler</span><b>${money(fm.obligations + fm.savingReserve)}</b></div>
      </div>
    </section>
    ${b.monthK ? `<p class="muted" style="font-size:12.5px;margin:-4px 4px 12px">Bütçenin %${Math.floor(bs.pct)}'i kullanıldı${bs.forecast != null ? ` · ay sonu tahmini ${fmtTL(bs.forecast)}` : ''}. Serbest para; gelirden gerçekleşen giderler, ödenmemiş faturalar, gelecek taksitler ve ayrılacak birikim düşülerek hesaplanır.</p>` : ''}`;

  H.people = () => {
    const rows = expenseRows(S.txs, { start: per.start, end: t0 });
    const by = {}; for (const r of rows) by[r.t.payer] = (by[r.t.payer] || 0) + r.k;
    const tot = Object.values(by).reduce((a, x) => a + Math.max(0, x), 0);
    const ids = [...S.memberIds, ...(by.kasa ? ['kasa'] : [])];
    return `<section class="card"><div class="card-h"><h3>Kim ne kadar harcadı</h3><a href="#finans-hesaplasma">Hesaplaşma</a></div>
      ${tot ? `<div class="stack">${ids.filter(id => by[id] > 0).map(id => `<i style="width:${by[id] / tot * 100}%;background:${attr(colorOf(id))}"></i>`).join('')}</div>
      <div class="rows" style="margin-top:6px">${ids.map(id => `<div class="row" style="min-height:44px"><span class="avatar sm" style="background:${attr(colorOf(id))}">${esc(nameOf(id).charAt(0))}</span><span class="t"><b>${esc(nameOf(id))}</b></span><span class="v">${money(by[id] || 0)}<small>%${tot ? Math.round((by[id] || 0) / tot * 100) : 0}</small></span></div>`).join('')}</div>` : '<p class="muted">Bu dönem henüz harcama yok.</p>'}</section>`;
  };

  H.upcoming = () => {
    const up = upcoming(st, t0, 30).slice(0, 6);
    return `<section class="card"><div class="card-h"><h3>Yaklaşan ödemeler</h3><a href="#finans-faturalar">Tümü</a></div>
      ${up.length ? `<div class="rows">${up.map(u => `<div class="row"><span class="ci soft">${icon(u.kind === 'card' ? 'card' : u.kind === 'bill' ? 'bolt' : 'calendar')}</span><span class="t"><b>${esc(u.title)}</b><small class="${u.overdue ? 'up' : ''}">${u.overdue ? 'Gecikti · ' : ''}${esc(fmtDate(u.date))}${u.kind === 'bill' ? ' · tahmini' : u.kind === 'card' ? ' · ekstre' : ''}</small></span><span class="v">${money(u.k)}${u.kind === 'bill' ? `<button class="btn sm" data-pay="${attr(u.ref.bill.id)}" data-period="${attr(u.ref.period)}" type="button" style="margin-top:4px">Öde</button>` : ''}</span></div>`).join('')}</div>` : '<p class="muted">Önümüzdeki 30 günde bekleyen ödeme yok.</p>'}</section>`;
  };

  H.shopping = () => {
    const pend = S.items.filter(i => !i.done && !i.archived);
    const est = pend.reduce((s, i) => s + (i.estK ? i.estK * (['kg', 'g', 'lt', 'ml'].includes(i.unit) ? 1 : (i.qty || 1)) : 0), 0);
    return `<a class="card" href="#alisveris" style="display:flex;align-items:center;gap:14px;color:inherit;text-decoration:none"><span class="ci" style="background:#f08c00">${icon('cart')}</span><span style="flex:1"><b style="font-size:17px">${pend.length} ürün bekliyor</b><br><small class="muted">${pend.length ? esc(pend.slice(0, 4).map(i => i.name).join(', ')) + (pend.length > 4 ? '…' : '') : 'Liste boş'}${est ? ' · ~' + fmtTL(est) : ''}</small></span>${icon('right')}</a>`;
  };

  H.recent = () => {
    const list = [...S.txs].filter(t => t.date <= t0).sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 5);
    return `<section class="card"><div class="card-h"><h3>Son işlemler</h3><a href="#finans">Tümü</a></div>${list.length ? `<div class="rows" id="recent">${list.map(t => txRow(t, ' · ' + fmtDate(t.date))).join('')}</div>` : empty('wallet', 'Henüz işlem yok', 'İlk harcamanızı ekleyin.', '<button class="btn primary" data-add type="button">Harcama ekle</button>')}</section>`;
  };

  H.goals = () => {
    const gs = S.goals.filter(g => !g.archived && (g.scope !== 'personal' || g.owner === S.me));
    if (!gs.length) return `<section class="card"><div class="card-h"><h3>Birikim hedefleri</h3><a href="#finans-birikim">Ekle</a></div><p class="muted">Ortak ya da kişisel bir hedef belirleyin.</p></section>`;
    return `<section class="card"><div class="card-h"><h3>Birikim hedefleri</h3><a href="#finans-birikim">Tümü</a></div><div class="rows">${gs.slice(0, 4).map(g => { const s = goalStatus(g, S.txs, t0); return `<a class="row" href="#finans-birikim" style="color:inherit;text-decoration:none"><span class="prog-ring" style="--p:${s.pct.toFixed(0)};--c:${s.done ? 'var(--green)' : 'var(--brand)'}"><span>%${Math.floor(s.pct)}</span></span><span class="t"><b>${esc(g.name)}</b><small>${money(s.bal)} / ${money(g.targetK)}${s.perMonth ? ' · ayda ' + fmtTL(s.perMonth) : ''}</small></span></a>`; }).join('')}</div></section>`;
  };

  H.compare = () => {
    const elapsed = diffDays(per.start, t0) + 1;
    const prev = shiftPeriod(per, -1, b.startDay || 1);
    const pe = addDays(prev.start, elapsed - 1) > prev.end ? prev.end : addDays(prev.start, elapsed - 1);
    const a = spent(S.txs, { start: per.start, end: t0 }), p = spent(S.txs, { start: prev.start, end: pe });
    const ch = p ? (a - p) / p * 100 : null;
    return `<section class="card"><div class="card-h"><h3>Önceki döneme göre</h3><span class="muted" style="font-size:13px">ilk ${elapsed} gün</span></div><div class="kpis">
      <div class="kpi"><span>Bu dönem</span><b>${money(a)}</b></div>
      <div class="kpi"><span>Geçen dönem (aynı günler)</span><b>${money(p)}</b>${ch != null ? `<small class="${ch > 0 ? 'up' : 'dn'}">${ch > 0 ? '▲' : '▼'} %${Math.abs(Math.round(ch))}</small>` : '<small>karşılaştırma için veri yok</small>'}</div></div></section>`;
  };

  H.insights = () => {
    const ins = insights(st, t0, id => cat(id).name).slice(0, 3);
    return `<section class="card"><div class="card-h"><h3>Akıllı öneriler</h3><a href="#analiz">Analiz</a></div>${ins.length ? ins.map(i => `<div class="ins ${i.level}"><span class="ci">${icon(i.icon)}</span><p>${esc(i.text)}</p></div>`).join('') : '<p class="muted">Öneri üretmek için henüz yeterli veri yok. Birkaç hafta kullanım sonrası burada görünür.</p>'}</section>`;
  };

  const hid = hidden();
  root.innerHTML = order().filter(id => !hid.has(id)).map(id => H[id]()).join('') +
    `<button class="btn ghost block" id="edit-home" type="button" style="margin:4px 0 20px">${icon('sliders')}Ana sayfayı düzenle</button>`;
  bindTxRows(root);
  root.onclick = async e => {
    if (e.target.closest('#edit-home')) editHome();
    else if (e.target.closest('[data-add]')) txForm({ type: 'expense' });
    const pay = e.target.closest('[data-pay]');
    if (pay) { e.stopPropagation(); const m = await import('./bills.js'); m.payBill(S.bills.find(x => x.id === pay.dataset.pay), pay.dataset.period); }
  };
}

export function editHome() {
  let ord = order(); const hid = hidden();
  const draw = () => `<p class="muted" style="margin-bottom:8px">Kartların sırasını ve görünürlüğünü seçin.</p><div class="rows reorder">${ord.map((id, i) => `<div class="row"><input type="checkbox" data-vis="${id}" ${hid.has(id) ? '' : 'checked'} aria-label="Göster"><span class="t"><b style="font-weight:500">${esc(CARDS.find(c => c[0] === id)[1])}</b></span><button class="ib" data-up="${i}" type="button" aria-label="Yukarı" ${i ? '' : 'disabled'}>${icon('up')}</button><button class="ib" data-dn="${i}" type="button" aria-label="Aşağı" ${i < ord.length - 1 ? '' : 'disabled'}>${icon('down')}</button></div>`).join('')}</div>`;
  const s = sheet({ title: 'Ana sayfayı düzenle', body: draw(), foot: '<button class="btn primary" type="button" id="save-home">Kaydet</button>' });
  s.body.onclick = e => {
    const u = e.target.closest('[data-up]'), d = e.target.closest('[data-dn]');
    if (u) { const i = +u.dataset.up; [ord[i - 1], ord[i]] = [ord[i], ord[i - 1]]; s.body.innerHTML = draw(); }
    if (d) { const i = +d.dataset.dn; [ord[i + 1], ord[i]] = [ord[i], ord[i + 1]]; s.body.innerHTML = draw(); }
  };
  s.body.onchange = e => { const v = e.target.dataset.vis; if (v) e.target.checked ? hid.delete(v) : hid.add(v); };
  $('#save-home', s.el).onclick = () => { setFields(`users/${S.me}`, { home: { order: ord, hidden: [...hid] } }); toast('Ana sayfa güncellendi'); s.close(); };
}
