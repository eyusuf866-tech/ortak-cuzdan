// Finans: işlemler + alt bölümler (bütçe, hesaplaşma, kartlar, faturalar, birikim, hesaplar)
import { S, cat, nameOf } from '../store.js';
import { update, softDelete } from '../firebase.js';
import { today, fmtDate, periodOf, shiftPeriod, fmtRange, monthName } from '../core/dates.js';
import { fmtTL } from '../core/money.js';
import { esc, attr, money, seg, empty, $, sheet, toast, ask } from '../ui.js';
import { icon } from '../icons.js';
import { txRow, bindTxRows, txForm, catIcon } from '../forms.js';
import * as budget from './budget.js';
import * as settle from './settle.js';
import * as cards from './cards.js';
import * as bills from './bills.js';
import * as savings from './savings.js';

const SUBS = [['', 'İşlemler'], ['butce', 'Bütçe'], ['hesaplasma', 'Hesaplaşma'], ['kartlar', 'Kartlar'], ['faturalar', 'Faturalar'], ['birikim', 'Birikim']];
const MODS = { butce: budget, hesaplasma: settle, kartlar: cards, faturalar: bills, birikim: savings };
export const title = sub => sub ? SUBS.find(s => s[0] === sub)?.[1] || 'Finans' : 'Finans';

let off = 0, filter = 'all', who = 'all', q = '';

export function render(root, sub) {
  const tabs = `<div class="subtabs"><div class="chips" role="tablist">${SUBS.map(([v, l]) => `<a class="chip" href="#finans${v ? '-' + v : ''}" aria-pressed="${v === (sub || '')}" style="text-decoration:none">${l}</a>`).join('')}</div></div>`;
  if (MODS[sub]) { root.innerHTML = tabs + '<div id="subv"></div>'; MODS[sub].render($('#subv', root)); return; }
  const t0 = today(); const sd = S.settings.budget?.startDay || 1;
  const per = shiftPeriod(periodOf(t0, sd), off, sd);
  const pred = t => (filter === 'all' || (filter === 'expense' ? (t.type === 'expense' || t.type === 'refund') : filter === 'other' ? ['transfer', 'settle', 'saving', 'cardpay'].includes(t.type) : t.type === filter))
    && (who === 'all' || t.payer === who || t.by === who || t.from === who)
    && (!q || [t.note, t.merchant, cat(t.cat).name, t.sub, ...(t.tags || [])].join(' ').toLocaleLowerCase('tr-TR').includes(q.toLocaleLowerCase('tr-TR')));
  const list = S.txs.filter(t => t.date >= per.start && t.date <= per.end && pred(t)).sort((a, b) => b.date.localeCompare(a.date) || (b.time || '').localeCompare(a.time || '') || (b.createdAt || 0) - (a.createdAt || 0));
  const future = list.filter(t => t.date > t0), past = list.filter(t => t.date <= t0);
  const exp = list.filter(t => t.type === 'expense').reduce((s, t) => s + t.k, 0) - list.filter(t => t.type === 'refund').reduce((s, t) => s + t.k, 0);
  const inc = list.filter(t => t.type === 'income').reduce((s, t) => s + t.k, 0);
  let html = '', last = '';
  for (const t of past) {
    if (t.date !== last) { last = t.date; const day = past.filter(x => x.date === t.date && x.type === 'expense').reduce((s, x) => s + x.k, 0); html += `${html ? '</div>' : ''}<div class="day-h"><span>${esc(fmtDate(t.date, { weekday: true }))}</span><span>${day ? money(day) : ''}</span></div><div class="card rows" style="padding:0 14px;margin-bottom:6px">`; }
    html += txRow(t);
  }
  if (html) html += '</div>';
  root.innerHTML = tabs + `
    <div class="card" style="display:flex;align-items:center;gap:6px;padding:8px">
      <button class="ib" id="m-prev" aria-label="Önceki dönem">${icon('left')}</button>
      <div style="flex:1;text-align:center"><b>${esc(sd === 1 ? monthName(per.key) : fmtRange(per))}</b><br><small class="muted">Gider ${money(exp)} · Gelir ${money(inc)}</small></div>
      <button class="ib" id="m-next" aria-label="Sonraki dönem">${icon('right')}</button>
    </div>
    <div class="addbar"><input id="fin-q" type="search" placeholder="Ara: not, işletme, etiket" value="${attr(q)}" aria-label="İşlem ara"><button class="btn" id="recur-btn" type="button" aria-label="Düzenli işlemler" title="Düzenli işlemler">${icon('repeat')}</button></div>
    <div class="chips">${[['all', 'Tümü'], ['expense', 'Gider'], ['income', 'Gelir'], ['other', 'Transfer ve ödemeler']].map(([v, l]) => `<button class="chip" data-f="${v}" aria-pressed="${filter === v}" type="button">${l}</button>`).join('')}
      ${S.members.map(m => `<button class="chip" data-w="${attr(m.id)}" aria-pressed="${who === m.id}" type="button">${esc(m.name)}</button>`).join('')}</div>
    ${future.length ? `<div class="day-h"><span>Planlı (gelecek tarihli)</span><span>${money(future.reduce((s, t) => s + (t.type === 'expense' ? t.k : 0), 0))}</span></div><div class="card rows" style="padding:0 14px">${future.map(t => txRow(t, ' · ' + fmtDate(t.date))).join('')}</div>` : ''}
    ${html || empty('wallet', q || filter !== 'all' || who !== 'all' ? 'Sonuç yok' : 'Bu dönemde işlem yok', q ? 'Aramayı değiştirin.' : 'Ortadaki + düğmesiyle ekleyin.')}
    <div style="height:16px"></div>`;
  bindTxRows(root);
  $('#m-prev', root).onclick = () => { off--; render(root, sub); };
  $('#m-next', root).onclick = () => { off++; render(root, sub); };
  $('#fin-q', root).oninput = e => { q = e.target.value; clearTimeout(render.t); render.t = setTimeout(() => render(root, sub), 200); };
  $('#recur-btn', root).onclick = recurList;
  root.querySelector('.chips:not([role])').onclick = e => {
    const f = e.target.closest('[data-f]'), w = e.target.closest('[data-w]');
    if (f) filter = f.dataset.f; if (w) who = who === w.dataset.w ? 'all' : w.dataset.w;
    if (f || w) render(root, sub);
  };
}

/** Düzenli (tekrarlayan) gelir ve giderler */
function recurList() {
  const draw = () => {
    const rs = S.recurs;
    return rs.length ? `<div class="rows">${rs.map(r => `<div class="row">${catIcon(cat(r.cat))}<span class="t"><b>${esc(r.merchant || r.note || cat(r.cat).name)}</b><small>${r.kind === 'income' ? 'Gelir' : 'Gider'} · ${esc(nameOf(r.payer))} · ${r.freq > 1 ? r.freq + ' ayda bir' : 'her ay'} ${r.day}. gün${r.active === false ? ' · durduruldu' : ''}</small></span><span class="v">${money(r.k)}<br><button class="btn sm" data-tog="${attr(r.id)}" type="button">${r.active === false ? 'Başlat' : 'Durdur'}</button> <button class="btn sm danger" data-del="${attr(r.id)}" type="button" aria-label="Sil">${icon('trash')}</button></span></div>`).join('')}</div>`
      : empty('repeat', 'Düzenli işlem yok', 'Maaş, kira gibi kayıtları eklerken "Tekrarla" seçeneğini kullanın.');
  };
  const s = sheet({ title: 'Düzenli işlemler', body: draw(), foot: '<button class="btn" data-n="income" type="button">Düzenli gelir</button><button class="btn primary" data-n="expense" type="button">Düzenli gider</button>' });
  s.body.onclick = async e => {
    const tg = e.target.closest('[data-tog]'), dl = e.target.closest('[data-del]');
    if (tg) { const r = S.recurs.find(x => x.id === tg.dataset.tog); update('recur', r.id, { active: r.active === false }, r); setTimeout(() => s.body.innerHTML = draw(), 50); }
    if (dl) { const r = S.recurs.find(x => x.id === dl.dataset.del); if (await ask('Düzenli işlem silinsin mi?', 'Daha önce oluşturulmuş kayıtlar silinmez.', 'Sil', true)) { softDelete('recur', r.id, r); setTimeout(() => s.body.innerHTML = draw(), 50); } }
  };
  s.foot.onclick = e => { const n = e.target.closest('[data-n]'); if (n) { s.close(); txForm({ type: n.dataset.n, preset: { more: true } }); toast('"Tekrarla" alanından sıklığı seçin'); } };
}
