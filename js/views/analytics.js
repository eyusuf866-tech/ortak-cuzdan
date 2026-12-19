// Analiz ve raporlar: dönem seçimi, grafikler, karşılaştırmalar, CSV ve yazdırılabilir rapor
import { S, nameOf, colorOf, cat, state } from '../store.js';
import { today, addDays, diffDays, periodOf, shiftPeriod, weekOf, fmtRange, fmtDate, monthShort, addMonthsYM, ym, dayOf, parse } from '../core/dates.js';
import { expenseRows, sum, incomeIn, savedIn } from '../core/finance.js';
import { insights } from '../core/insights.js';
import { fmtTL, fmtShort } from '../core/money.js';
import { esc, attr, money, sheet, $, empty, toast, field } from '../ui.js';
import { icon } from '../icons.js';
import { txRow, bindTxRows, catIcon, methodName } from '../forms.js';

export const title = () => 'Analiz';

const PERIODS = [['bugun', 'Bugün'], ['hafta', 'Bu hafta'], ['ay', 'Bu ay'], ['gecen', 'Geçen ay'], ['3ay', 'Son 3 ay'], ['6ay', 'Son 6 ay'], ['yil', 'Bu yıl'], ['ozel', 'Özel']];
let pk = 'ay', custom = null;

const startDay = () => S.settings.budget?.startDay || 1;
function rangeOf(key, t0) {
  const sd = startDay(), per = periodOf(t0, sd);
  switch (key) {
    case 'bugun': return { start: t0, end: t0 };
    case 'hafta': return weekOf(t0);
    case 'gecen': { const p = shiftPeriod(per, -1, sd); return { start: p.start, end: p.end }; }
    case '3ay': return { start: shiftPeriod(per, -2, sd).start, end: per.end };
    case '6ay': return { start: shiftPeriod(per, -5, sd).start, end: per.end };
    case 'yil': return { start: t0.slice(0, 4) + '-01-01', end: t0.slice(0, 4) + '-12-31' };
    case 'ozel': return custom || { start: per.start, end: per.end };
    default: return { start: per.start, end: per.end };
  }
}
/** Karşılaştırma için önceki eşit uzunluktaki aralık; içinde bulunulan dönemse bugüne kadarki kısmı karşılaştırılır */
function compareRanges(r, t0) {
  const cur = { start: r.start, end: r.end > t0 && r.start <= t0 ? t0 : r.end };
  const len = diffDays(cur.start, cur.end) + 1;
  // aylık dönemlerde bir önceki dönemin aynı günleri
  if (['ay', 'gecen'].includes(pk)) { const prevPer = shiftPeriod(periodOf(r.start, startDay()), -1, startDay()); const end = addDays(prevPer.start, len - 1); return { cur, prev: { start: prevPer.start, end: end > prevPer.end ? prevPer.end : end } }; }
  if (pk === 'yil') { const py = y => (+y.slice(0, 4) - 1) + y.slice(4); return { cur, prev: { start: py(cur.start), end: py(cur.end) } }; }
  return { cur, prev: { start: addDays(cur.start, -len), end: addDays(cur.start, -1) } };
}
const pctCh = (a, b) => b > 0 ? (a - b) / b * 100 : null;
const chTag = (ch, goodDown = true) => ch == null ? '<small class="muted">önceki dönem verisi yok</small>' : `<small class="${(ch > 0) === goodDown ? 'up' : 'dn'}">${ch > 0 ? '▲' : '▼'} %${Math.abs(ch).toLocaleString('tr-TR', { maximumFractionDigits: 0 })}</small>`;

function groupBy(rows, key) {
  const m = new Map();
  for (const r of rows) { const k = key(r); if (k == null) continue; m.set(k, (m.get(k) || 0) + r.k); }
  return [...m.entries()].filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1]);
}
const hbars = (list, total, color, attrFn = () => '', label = x => esc(x)) => list.map(([k, v]) => `<button class="hbar" type="button" ${attrFn(k)}><span class="ell">${label(k)}</span><span class="tr"><i style="width:${total > 0 ? Math.max(2, v / total * 100).toFixed(1) : 0}%;background:${attr(color(k))}"></i></span><b>${money(v)}</b></button>`).join('');

/** Basit SVG sütun grafik. items: [{label, v, v2?, title}] */
function vbars(items, { h = 150, color = 'var(--red)', color2 = 'var(--green)', every = 1 } = {}) {
  if (!items.length) return '';
  const W = 340, pad = 22, max = Math.max(1, ...items.map(i => Math.max(i.v, i.v2 || 0)));
  const bw = (W - 8) / items.length, two = items.some(i => i.v2 != null);
  const y = v => (h - pad) - (v / max) * (h - pad - 8);
  let s = `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img" aria-label="Grafik"><line class="gl" x1="0" x2="${W}" y1="${h - pad}" y2="${h - pad}"/>`;
  items.forEach((it, i) => {
    const x = 4 + i * bw, w = two ? bw * 0.36 : bw * 0.66;
    const b1 = Math.max(0, it.v);
    s += `<rect x="${(x + (two ? bw * 0.12 : bw * 0.17)).toFixed(1)}" y="${y(b1).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(0, h - pad - y(b1)).toFixed(1)}" rx="3" fill="${color}"><title>${esc(it.title || it.label)}: ${esc(fmtTL(it.v))}</title></rect>`;
    if (two) { const b2 = Math.max(0, it.v2 || 0); s += `<rect x="${(x + bw * 0.52).toFixed(1)}" y="${y(b2).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(0, h - pad - y(b2)).toFixed(1)}" rx="3" fill="${color2}"><title>${esc(it.title || it.label)} gelir: ${esc(fmtTL(it.v2 || 0))}</title></rect>`; }
    if (i % every === 0) s += `<text x="${(x + bw / 2).toFixed(1)}" y="${h - 6}" text-anchor="middle">${esc(it.label)}</text>`;
  });
  s += `<text x="${W}" y="10" text-anchor="end">${esc(fmtShort(max))}</text></svg>`;
  return s;
}

const card = (t, inner, extra = '') => `<section class="card"><div class="card-h"><h3>${esc(t)}</h3>${extra}</div>${inner}</section>`;
const noData = t => `<p class="muted" style="margin:4px 0">${esc(t)}</p>`;

export function render(root) {
  const t0 = today();
  const r = rangeOf(pk, t0);
  const { cur, prev } = compareRanges(r, t0);
  const txs = S.txs;
  const rows = expenseRows(txs, r);
  const exp = sum(rows), inc = incomeIn(txs, r), sav = savedIn(txs, r);
  const rowsC = expenseRows(txs, cur), rowsP = expenseRows(txs, prev);
  const expC = sum(rowsC), expP = sum(rowsP), incC = incomeIn(txs, cur), incP = incomeIn(txs, prev);
  const days = diffDays(r.start, r.end) + 1;
  const passed = Math.max(1, diffDays(r.start, r.end < t0 ? r.end : t0) + 1);

  const byCat = groupBy(rows, x => x.t.cat);
  const byCatP = new Map(groupBy(rowsP, x => x.t.cat));
  const byPerson = groupBy(rows, x => x.t.payer || x.t.by);
  const byMerchant = groupBy(rows.filter(x => x.t.merchant), x => x.t.merchant).slice(0, 8);
  const topTx = [...new Map(rows.filter(x => x.t.type === 'expense').map(x => [x.t.id, x.t])).values()].sort((a, b) => b.k - a.k).slice(0, 5);
  const fixed = sum(rows.filter(x => cat(x.t.cat).fixed)), variable = exp - fixed;
  const need = sum(rows.filter(x => cat(x.t.cat).need)), optional = exp - need;
  const pet = rows.filter(x => x.t.cat === 'evcil'), petTotal = sum(pet), petSubs = groupBy(pet, x => x.t.sub || 'Diğer');

  // Günlük / aylık seriler
  let series = '', seriesTitle = '';
  if (days <= 45) {
    const m = new Map(); for (const x of rows) m.set(x.date, (m.get(x.date) || 0) + x.k);
    const items = []; for (let d = r.start; d <= r.end; d = addDays(d, 1)) items.push({ label: String(parse(d).getDate()), v: m.get(d) || 0, title: fmtDate(d, { full: true }) });
    series = vbars(items, { every: days > 14 ? 5 : 1 }); seriesTitle = 'Günlük harcama';
  } else {
    const months = []; for (let k = ym(r.start); k <= ym(r.end); k = addMonthsYM(k, 1)) months.push(k);
    const items = months.map(k => { const rr = { start: k + '-01', end: dayOf(k, 31) }; return { label: monthShort(k), v: sum(expenseRows(txs, rr)), v2: incomeIn(txs, rr), title: k }; });
    series = vbars(items) + '<p class="legend"><i style="background:var(--red)"></i>Gider <i style="background:var(--green)"></i>Gelir</p>'; seriesTitle = 'Aylık gelir ve gider';
  }
  // 6 aylık trend (her zaman)
  const per = periodOf(t0, startDay());
  const trend = []; for (let i = -5; i <= 0; i++) { const p = shiftPeriod(per, i, startDay()); trend.push({ label: monthShort(p.key), v: sum(expenseRows(txs, p)), v2: incomeIn(txs, p), title: fmtRange(p) }); }
  const hasTrend = trend.filter(x => x.v || x.v2).length >= 2;

  // Isı haritası (aralık 45 günden kısaysa)
  let heat = '';
  if (days <= 45 && days >= 7) {
    const m = new Map(); for (const x of rows) m.set(x.date, (m.get(x.date) || 0) + x.k);
    const max = Math.max(1, ...m.values());
    const first = (parse(r.start).getDay() + 6) % 7;
    heat = `<div class="heat">${['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pz'].map(d => `<div class="wd">${d}</div>`).join('')}${'<div style="background:none"></div>'.repeat(first)}`;
    for (let d = r.start; d <= r.end; d = addDays(d, 1)) { const v = m.get(d) || 0; const a = v ? 0.15 + 0.85 * v / max : 0; heat += `<div title="${attr(fmtDate(d, { full: true }) + ': ' + fmtTL(v))}" style="${v ? `background:color-mix(in srgb, var(--red) ${(a * 100).toFixed(0)}%, var(--field));color:${a > 0.55 ? '#fff' : 'inherit'}` : ''}">${parse(d).getDate()}</div>`; }
    heat += '</div>';
  }

  // Sık alınan ürünler
  const freq = S.products.filter(p => (p.count || 0) >= 2).sort((a, b) => (b.count || 0) - (a.count || 0)).slice(0, 6);
  const ins = insights(state(), t0, id => cat(id).name);
  const saveRate = inc > 0 ? (inc - exp) / inc * 100 : null;

  root.innerHTML = `
    <div class="chips noprint">${PERIODS.map(([k, l]) => `<button class="chip" type="button" data-p="${k}" aria-pressed="${pk === k}">${l}</button>`).join('')}</div>
    <p class="muted" style="margin:-2px 2px 10px;font-size:13px">${esc(fmtDate(r.start, { full: true }))} – ${esc(fmtDate(r.end, { full: true }))}</p>
    <section class="card hero"><div class="kpis">
      <div class="kpi"><span>Gider</span><b>${money(exp)}</b>${chTag(pctCh(expC, expP))}</div>
      <div class="kpi"><span>Gelir</span><b>${money(inc)}</b>${chTag(pctCh(incC, incP), false)}</div>
      <div class="kpi"><span>Fark</span><b class="${inc - exp >= 0 ? 'pos' : 'neg'}">${money(inc - exp)}</b><small>${saveRate != null ? 'tasarruf oranı %' + Math.round(saveRate).toLocaleString('tr-TR') : 'gelir girilmemiş'}</small></div>
      <div class="kpi"><span>Günlük ortalama</span><b>${money(Math.round(exp / passed))}</b><small>${sav ? 'birikime ' + esc(fmtTL(sav)) : passed + ' gün'}</small></div></div>
      ${expP ? `<p class="muted" style="font-size:13px;margin:10px 0 0">Karşılaştırma: ${esc(fmtRange(cur))} ile ${esc(fmtRange(prev))} (eşit gün sayısı)</p>` : ''}</section>

    ${!rows.length && !inc ? `<div class="card">${empty('chart', 'Bu aralıkta veri yok', 'Başka bir dönem seçin ya da işlem ekleyin.')}</div>` : `
    ${card('Kategoriler', byCat.length ? hbars(byCat, byCat[0][1], k => cat(k).color, k => `data-cat="${attr(k)}"`, k => { const p = byCatP.get(k); const ch = pctCh(byCat.find(x => x[0] === k)[1], p || 0); return esc(cat(k).name) + (p && ch != null && Math.abs(ch) >= 10 ? ` <small class="${ch > 0 ? 'up' : 'dn'}">${ch > 0 ? '▲' : '▼'}${Math.abs(Math.round(ch))}%</small>` : ''); }) : noData('Gider yok.'), '<small class="muted">dokunun: işlemler</small>')}
    ${byPerson.length > 1 || S.members.length > 1 ? card('Kim ne harcadı', hbars(byPerson, exp, k => colorOf(k), k => `data-who="${attr(k)}"`, k => esc(nameOf(k))) || noData('Gider yok.')) : ''}
    ${card(seriesTitle, rows.length || inc ? series : noData('Veri yok.'))}
    ${heat ? card('Harcama takvimi', heat) : ''}
    ${hasTrend && days <= 45 ? card('Son 6 dönem', vbars(trend) + '<p class="legend"><i style="background:var(--red)"></i>Gider <i style="background:var(--green)"></i>Gelir</p>') : ''}
    ${card('Sabit ve değişken', exp > 0 ? `${hbars([['Sabit giderler', fixed], ['Değişken giderler', variable]].filter(x => x[1]), exp, k => k.startsWith('Sabit') ? '#3b5bdb' : '#f59f00')}<div style="height:6px"></div>${hbars([['Zorunlu', need], ['İsteğe bağlı', optional]].filter(x => x[1]), exp, k => k === 'Zorunlu' ? '#2f9e44' : '#c2255c')}` : noData('Gider yok.'))}
    ${byMerchant.length ? card('En çok harcanan yerler', hbars(byMerchant, byMerchant[0][1], () => 'var(--ink2)', k => `data-mer="${attr(k)}"`)) : ''}
    ${topTx.length ? card('En yüksek harcamalar', `<div class="rows" id="an-top">${topTx.map(t => txRow(t)).join('')}</div>`) : ''}
    ${petTotal ? card('Evcil hayvan giderleri', `<p style="margin:0 0 6px">Toplam ${money(petTotal)} · günlük ortalama ${money(Math.round(petTotal / passed))}</p>${hbars(petSubs, petSubs[0][1], () => cat('evcil').color)}`) : ''}
    ${freq.length ? card('Sık alınan ürünler', `<div class="rows">${freq.map(p => `<div class="row" style="min-height:44px"><span class="t"><b>${esc(p.name)}</b><small>${p.count} kez${p.lastStore ? ' · son: ' + esc(p.lastStore) : ''}</small></span><span class="v">${p.lastK ? money(p.lastK) : ''}</span></div>`).join('')}</div>`, '<a href="#alisveris-fiyat">Fiyatlar</a>') : ''}
    `}
    ${card('Öneriler', ins.length ? ins.map(i => `<div class="ins ${i.level}"><span class="ci">${icon(i.icon)}</span><p>${esc(i.text)}</p></div>`).join('') : noData('Öneri üretmek için henüz yeterli veri yok.'))}
    <div class="grid2 noprint" style="margin:6px 0 24px">
      <button class="btn" type="button" id="an-csv">${icon('download')}CSV (Excel)</button>
      <button class="btn" type="button" id="an-pdf">${icon('printer')}Rapor / PDF</button></div>`;

  root.onclick = e => {
    const p = e.target.closest('[data-p]');
    if (p) { if (p.dataset.p === 'ozel') return customRange(root); pk = p.dataset.p; return render(root); }
    const c = e.target.closest('[data-cat]'), w = e.target.closest('[data-who]'), m = e.target.closest('[data-mer]');
    if (c) return listSheet(cat(c.dataset.cat).name, rows.filter(x => x.t.cat === c.dataset.cat));
    if (w) return listSheet(nameOf(w.dataset.who), rows.filter(x => (x.t.payer || x.t.by) === w.dataset.who));
    if (m) return listSheet(m.dataset.mer, rows.filter(x => x.t.merchant === m.dataset.mer));
  };
  const top = $('#an-top', root); if (top) bindTxRows(top);
  $('#an-csv', root).onclick = () => exportCSV(r);
  $('#an-pdf', root).onclick = () => { document.title = 'Rapor ' + r.start + ' ' + r.end; window.print(); setTimeout(() => { document.title = 'Ortak Cüzdan'; }, 500); };
}

function listSheet(titleTxt, rows) {
  const byTx = new Map(); for (const x of rows) { const o = byTx.get(x.t.id) || { t: x.t, k: 0, i: x.i, n: x.n }; o.k += x.k; byTx.set(x.t.id, o); }
  const list = [...byTx.values()].sort((a, b) => b.t.date.localeCompare(a.t.date));
  const total = list.reduce((s, o) => s + o.k, 0);
  const s = sheet({ title: titleTxt, body: `<p style="margin:0 0 8px">${list.length} işlem · ${money(total)}</p><div class="rows" id="ls-rows">${list.map(o => txRow(o.t, o.n > 1 ? ` · bu dönem ${esc(fmtTL(o.k))}` : '')).join('')}</div>` });
  bindTxRows($('#ls-rows', s.el));
}

function customRange(root) {
  const t0 = today(), r = custom || { start: addDays(t0, -29), end: t0 };
  const s = sheet({ title: 'Özel aralık', body: `<form id="fcr"><div class="grid2">${field('Başlangıç', `<input type="date" name="start" required value="${attr(r.start)}">`)}${field('Bitiş', `<input type="date" name="end" required value="${attr(r.end)}">`)}</div></form>`, foot: '<button class="btn primary" type="submit" form="fcr">Uygula</button>' });
  $('#fcr', s.el).onsubmit = e => {
    e.preventDefault(); const f = new FormData(e.target); let a = f.get('start'), b = f.get('end');
    if (!a || !b) return; if (a > b) [a, b] = [b, a];
    if (diffDays(a, b) > 3660) return toast('Aralık en fazla 10 yıl olabilir', { error: true });
    custom = { start: a, end: b }; pk = 'ozel'; s.close(); render(root);
  };
}

const TYPE_TR = { expense: 'Gider', refund: 'İade', income: 'Gelir', transfer: 'Transfer', settle: 'Hesaplaşma', saving: 'Birikim', cardpay: 'Kart ödemesi' };
const csvCell = v => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const kToNum = k => (k / 100).toFixed(2).replace('.', ',');

export function exportCSV(r) {
  const list = S.txs.filter(t => t.date >= r.start && t.date <= r.end).sort((a, b) => a.date.localeCompare(b.date));
  if (!list.length) return toast('Bu aralıkta dışa aktarılacak işlem yok');
  const head = ['Tarih', 'Saat', 'Tür', 'Kategori', 'Alt kategori', 'Tutar (TL)', 'Taksit', 'Ödeyen', 'Ödeme yöntemi', 'Yer / Market', 'Not', 'Etiketler', 'Görünürlük'];
  const lines = [head.join(';')];
  for (const t of list) {
    const [y, m, d] = t.date.split('-');
    lines.push([`${d}.${m}.${y}`, t.time || '', TYPE_TR[t.type] || t.type, ['expense', 'income', 'refund'].includes(t.type) ? cat(t.cat).name : '', t.sub || '', (t.type === 'refund' ? '-' : '') + kToNum(t.k), t.inst > 1 ? t.inst : '', nameOf(t.payer || t.by), methodName(t.method), t.merchant || '', t.note || '', (t.tags || []).join(', '), t.private ? 'Gizli' : t.scope === 'personal' ? 'Kişisel' : 'Ortak'].map(csvCell).join(';'));
  }
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `cuzdan_${r.start}_${r.end}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(list.length + ' işlem dışa aktarıldı');
}
