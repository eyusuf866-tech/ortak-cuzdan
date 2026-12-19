// Birikim hedefleri: ortak / kişisel, katkılar, para çekme, aylık gereken tutar, tahmini bitiş
import { S, nameOf, colorOf } from '../store.js';
import { create, update, softDelete } from '../firebase.js';
import { today, fmtDate } from '../core/dates.js';
import { goalStatus } from '../core/finance.js';
import { parseTL, fmtTL } from '../core/money.js';
import { esc, attr, money, bar, sheet, field, opt, moneyInput, bindMoney, once, $, toast, ask, empty, seg, $$ } from '../ui.js';
import { icon } from '../icons.js';
import { memberOpts, txRow, bindTxRows } from '../forms.js';

const visible = g => g.scope !== 'personal' || g.owner === S.me;

export function render(root) {
  const t0 = today();
  const gs = S.goals.filter(visible);
  const active = gs.filter(g => !g.archived), arch = gs.filter(g => g.archived);
  const card = g => { const s = goalStatus(g, S.txs, t0); return `<button class="card" data-goal="${attr(g.id)}" type="button" style="display:block;width:100%;text-align:start">
    <div class="card-h" style="margin-bottom:6px"><h3>${esc(g.name)}</h3><span class="tag ${g.scope === 'personal' ? '' : 'brand'}">${g.scope === 'personal' ? 'Kişisel' : 'Ortak'}</span></div>
    <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px"><b style="font-size:22px">${money(s.bal)}</b><span class="muted">/ ${money(g.targetK)} · %${Math.floor(s.pct)}</span></div>
    ${bar(s.pct, s.done ? '' : 'brand')}
    <div style="display:flex;justify-content:space-between;gap:8px;margin-top:8px;font-size:13px" class="muted"><span>${s.done ? 'Hedefe ulaşıldı' : s.perMonth ? 'Ayda ' + fmtTL(s.perMonth) + ' gerekli' : 'Kalan ' + fmtTL(s.left)}</span><span>${g.date ? 'Hedef: ' + esc(fmtDate(g.date, { full: true })) : ''}${s.eta && !s.done ? ' · tahmini ' + esc(fmtDate(s.eta, { full: true })) : ''}</span></div>
  </button>`; };
  root.innerHTML = `${active.length ? active.map(card).join('') : `<div class="card">${empty('piggy', 'Birikim hedefi yok', 'Tatil, acil durum fonu ya da yeni bir eşya için hedef belirleyin.')}</div>`}
    <button class="btn block" id="goal-add" type="button">${icon('plus')}Hedef ekle</button>
    ${arch.length ? `<details class="more" style="margin-top:12px"><summary>Arşiv (${arch.length})${icon('down')}</summary><div>${arch.map(card).join('')}</div></details>` : ''}
    <p class="muted" style="font-size:13px;margin:12px 4px 20px">Birikime para koymak ve çekmek gider ya da gelir sayılmaz; serbest harcanabilir paradan düşülür.</p>`;
  $('#goal-add', root).onclick = () => goalForm();
  root.onclick = e => { const g = e.target.closest('[data-goal]'); if (g) goalDetail(S.goals.find(x => x.id === g.dataset.goal)); };
}

function goalDetail(g) {
  const t0 = today(); const s = goalStatus(g, S.txs, t0);
  const body = `<div style="text-align:center;padding:4px 0 12px"><div class="prog-ring" style="--p:${s.pct.toFixed(0)};width:86px;height:86px;margin:0 auto 8px;--c:${s.done ? 'var(--green)' : 'var(--brand)'}"><span style="width:70px;height:70px;font-size:16px">%${Math.floor(s.pct)}</span></div><b style="font-size:26px">${money(s.bal)}</b><div class="muted">hedef ${money(g.targetK)}</div></div>
    <div class="kpis"><div class="kpi"><span>Kalan</span><b>${money(s.left)}</b></div><div class="kpi"><span>Aylık gerekli</span><b>${s.perMonth ? money(s.perMonth) : '—'}</b><small>${s.monthsLeft ? s.monthsLeft + ' ay kaldı' : g.date ? 'tarih geçti' : 'hedef tarihi yok'}</small></div>
    <div class="kpi"><span>Tahmini tamamlanma</span><b style="font-size:16px">${s.eta ? esc(fmtDate(s.eta, { full: true })) : '—'}</b><small>${s.eta ? 'son 3 aydaki hıza göre' : 'yeterli veri yok'}</small></div><div class="kpi"><span>Katkılar</span>${Object.entries(s.contrib).map(([id, k]) => `<small><b style="color:${attr(colorOf(id))}">${esc(nameOf(id))}</b> ${money(k)}</small>`).join('') || '<small>—</small>'}</div></div>
    <div class="btns" style="margin:14px 0"><button class="btn primary" data-a="in" type="button">${icon('plus')}Para koy</button><button class="btn" data-a="out" type="button">${icon('minus')}Para çek</button></div>
    <h3 style="font-size:15px;margin-bottom:4px">İşlem geçmişi</h3><div class="rows" id="g-list">${s.moves.slice().reverse().map(t => txRow(t, ' · ' + fmtDate(t.date))).join('') || '<p class="muted">Henüz hareket yok.</p>'}</div>
    <div class="btns" style="margin-top:14px"><button class="btn sm" data-a="edit" type="button">${icon('edit')}Düzenle</button><button class="btn sm" data-a="arch" type="button">${icon('archive')}${g.archived ? 'Arşivden çıkar' : 'Arşivle'}</button></div>`;
  const sh = sheet({ title: g.name, body, full: true });
  bindTxRows($('#g-list', sh.el));
  sh.body.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'in' || a === 'out') { sh.close(); moveForm(g, a); }
    if (a === 'edit') { sh.close(); goalForm(g); }
    if (a === 'arch') { update('goals', g.id, { archived: !g.archived }, g); sh.close(); toast(g.archived ? 'Arşivden çıkarıldı' : 'Arşivlendi'); }
  });
}

export function moveForm(g, dir = 'in') {
  const s = goalStatus(g, S.txs, today());
  const body = `${seg('dir', [['in', 'Para koy'], ['out', 'Para çek']], dir)}<form id="fmv">${moneyInput('k', 0, 'required autofocus')}<p class="muted" style="text-align:center;margin:6px 0 14px">${esc(g.name)} · mevcut ${money(s.bal)}</p>
    <div class="grid2">${field('Kim', `<select name="payer">${memberOpts(S.me, true)}</select>`)}${field('Tarih', `<input type="date" name="date" value="${today()}" required>`)}</div>
    ${S.accounts.length ? field('Hesap', `<select name="accountId">${opt('', 'Seçilmedi', '')}${S.accounts.map(a => opt(a.id, a.name, '')).join('')}</select>`) : ''}
    ${field('Not', '<input name="note" maxlength="80">')}</form>`;
  const sh = sheet({ title: 'Birikim', body, foot: '<button class="btn primary" type="submit" form="fmv">Kaydet</button>' });
  $('.seg', sh.el).onclick = e => { const b = e.target.closest('[data-dir]'); if (b) { dir = b.dataset.dir; $$('.seg button', sh.el).forEach(x => x.setAttribute('aria-selected', x === b)); } };
  const f = $('#fmv', sh.el); bindMoney(f);
  once(f, d => {
    const k = parseTL(d.k); if (!k) { toast('Tutarı girin', { error: true }); return; }
    if (dir === 'out' && k > s.bal) { toast('Birikimdeki tutardan fazla çekilemez', { error: true }); return; }
    create('tx', { type: 'saving', goalId: g.id, dir, k, amount: k / 100, date: d.date, payer: d.payer, accountId: d.accountId || '', note: d.note, scope: g.scope === 'personal' ? 'personal' : 'shared' });
    const after = s.bal + (dir === 'in' ? k : -k);
    toast(after >= g.targetK && s.bal < g.targetK ? 'Tebrikler! Hedefe ulaşıldı' : 'Kaydedildi'); sh.close();
  });
}

export function goalForm(g = null) {
  const body = `<form id="fg">${field('Hedef adı', `<input name="name" required maxlength="40" value="${attr(g?.name || '')}" placeholder="ör. Yaz tatili" autofocus>`)}
    ${field('Hedef tutar', moneyInput('targetK', g?.targetK, 'required'))}
    <div class="grid2">${field('Hedef tarihi', `<input type="date" name="date" value="${attr(g?.date || '')}">`)}${field('Tür', `<select name="scope">${opt('shared', 'Ortak', g?.scope)}${opt('personal', 'Kişisel (yalnız ben)', g?.scope)}</select>`)}</div>
    ${field('Başlangıçtaki birikim', moneyInput('openingK', g?.openingK), 'Şu anda bu hedef için ayrılmış tutar (isteğe bağlı).')}</form>`;
  const s = sheet({ title: g ? 'Hedefi düzenle' : 'Yeni birikim hedefi', body, foot: `${g ? '<button class="btn danger" type="button" id="g-del">Sil</button>' : ''}<button class="btn primary" type="submit" form="fg">Kaydet</button>` });
  const f = $('#fg', s.el); bindMoney(f);
  once(f, d => {
    const targetK = parseTL(d.targetK); if (!targetK) { toast('Hedef tutarı girin', { error: true }); return; }
    const rec = { name: d.name.trim(), targetK, date: d.date || '', scope: d.scope, owner: d.scope === 'personal' ? (g?.owner || S.me) : '', openingK: parseTL(d.openingK) || 0 };
    if (g) update('goals', g.id, rec, g); else create('goals', rec);
    toast('Hedef kaydedildi'); s.close();
  });
  $('#g-del', s.el)?.addEventListener('click', async () => { if (await ask('Hedef silinsin mi?', 'Birikim hareketleri kayıtlarda kalır.', 'Sil', true)) { softDelete('goals', g.id, g); s.close(); } });
}

/** Hızlı menüden "Birikim ekle" */
export function savingPicker() {
  const gs = S.goals.filter(g => visible(g) && !g.archived);
  if (!gs.length) { goalForm(); return; }
  if (gs.length === 1) { moveForm(gs[0], 'in'); return; }
  const s = sheet({ title: 'Hangi hedefe?', body: `<div class="rows">${gs.map(g => { const st = goalStatus(g, S.txs, today()); return `<button class="row" data-g="${attr(g.id)}" type="button"><span class="ci soft">${icon('piggy')}</span><span class="t"><b>${esc(g.name)}</b><small>${money(st.bal)} / ${money(g.targetK)}</small></span>${icon('right')}</button>`; }).join('')}</div>` });
  s.body.onclick = e => { const b = e.target.closest('[data-g]'); if (b) { s.close(); moveForm(S.goals.find(g => g.id === b.dataset.g), 'in'); } };
}
