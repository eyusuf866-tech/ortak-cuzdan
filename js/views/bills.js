// Faturalar ve abonelikler: tek dokunuşla ödeme, mükerrer gider engeli (dönem başına deterministik kimlik)
import { S, nameOf, cat } from '../store.js';
import { create, update, softDelete } from '../firebase.js';
import { today, fmtDate, ym, addMonthsYM, monthName, diffDays } from '../core/dates.js';
import { billOccurrences, billTxId, subscriptionTotals } from '../core/finance.js';
import { parseTL, fmtTL } from '../core/money.js';
import { esc, attr, money, sheet, field, opt, moneyInput, bindMoney, once, $, toast, ask, empty } from '../ui.js';
import { icon } from '../icons.js';
import { METHODS, memberOpts, txDetail } from '../forms.js';

export const BILL_TYPES = [
  ['elektrik', 'Elektrik', 'faturalar', 'Elektrik', 'bolt'], ['su', 'Su', 'faturalar', 'Su', 'drop'], ['dogalgaz', 'Doğalgaz', 'faturalar', 'Doğalgaz', 'fuel'],
  ['internet', 'İnternet', 'faturalar', 'İnternet', 'cloud'], ['telefon', 'Telefon', 'faturalar', 'Telefon', 'chip'], ['kira', 'Kira', 'kira', '', 'home'],
  ['aidat', 'Aidat', 'aidat', '', 'building'], ['abonelik', 'Dijital abonelik', 'abonelik', '', 'repeat'], ['sigorta', 'Sigorta', 'diger', 'Sigorta', 'lock'], ['diger', 'Diğer düzenli ödeme', 'diger', '', 'calendar'],
];
const bt = id => BILL_TYPES.find(b => b[0] === id) || BILL_TYPES[BILL_TYPES.length - 1];

export function render(root) {
  const t0 = today(); const m = ym(t0);
  const bills = S.bills;
  const subs = subscriptionTotals(bills.map(b => ({ ...b, isSub: b.type === 'abonelik' })));
  const rows = bills.map(b => {
    const occ = billOccurrences(b, addMonthsYM(m, -1), addMonthsYM(m, 2), S.txById);
    const cur = occ.find(o => !o.paid && o.due >= addMonthsYM(m, -1) + '-01') || occ.find(o => o.period === m) || occ[0];
    return { b, cur, occ };
  }).sort((a, b) => (a.cur?.paid ? 1 : 0) - (b.cur?.paid ? 1 : 0) || (a.cur?.due || '9').localeCompare(b.cur?.due || '9'));
  const pendingTotal = rows.filter(r => r.cur && !r.cur.paid && r.b.active !== false).reduce((s, r) => s + r.cur.estK, 0);
  root.innerHTML = `
    <div class="kpis" style="margin-bottom:12px"><div class="kpi"><span>Bekleyen faturalar</span><b>${money(pendingTotal)}</b><small>tahmini</small></div><div class="kpi"><span>Abonelikler</span><b>${money(subs.monthly)}<small style="display:inline"> /ay</small></b><small>${money(subs.yearly)} / yıl</small></div></div>
    ${rows.length ? `<div class="card rows" style="padding:0 14px">${rows.map(({ b, cur }) => {
      const t = bt(b.type); const d = cur ? diffDays(t0, cur.due) : null;
      const status = !cur ? '<span class="tag">Bu dönem yok</span>' : cur.paid ? '<span class="tag ok">Ödendi</span>' : d < 0 ? '<span class="tag warn" style="color:var(--red)">Gecikti</span>' : `<span class="tag ${d <= 3 ? 'warn' : ''}">${d === 0 ? 'Bugün' : d + ' gün'}</span>`;
      return `<div class="row"><span class="ci soft">${icon(t[4])}</span><button class="t" data-edit="${attr(b.id)}" type="button" style="text-align:start"><b>${esc(b.name)}${b.active === false ? ' <small class="muted" style="display:inline">(durduruldu)</small>' : ''}</b><small>${cur ? esc(fmtDate(cur.due)) + ' · ' : ''}${b.freq > 1 ? b.freq + ' ayda bir' : 'aylık'}${b.auto ? ' · otomatik ödeme' : ''} · ${esc(nameOf(b.payer))}</small></button>
        <span class="v">${cur?.paid ? money(cur.tx.k) : money(b.estK)}<br>${status}${cur && !cur.paid && b.active !== false ? ` <button class="btn sm primary" data-pay="${attr(b.id)}" data-period="${attr(cur.period)}" type="button" style="margin-top:4px">Öde</button>` : cur?.paid ? ` <button class="btn sm" data-tx="${attr(cur.tx.id)}" type="button" style="margin-top:4px">Gör</button>` : ''}</span></div>`;
    }).join('')}</div>` : `<div class="card">${empty('bolt', 'Fatura ya da abonelik yok', 'Elektrik, internet, kira, Netflix gibi düzenli ödemeleri ekleyin; zamanı gelince hatırlatılır ve tek dokunuşla ödenir.')}</div>`}
    <button class="btn block" id="bill-add" type="button" style="margin:12px 0 20px">${icon('plus')}Fatura / abonelik ekle</button>`;
  $('#bill-add', root).onclick = () => billForm();
  root.onclick = e => {
    const p = e.target.closest('[data-pay]'), ed = e.target.closest('[data-edit]'), tx = e.target.closest('[data-tx]');
    if (p) payBill(S.bills.find(b => b.id === p.dataset.pay), p.dataset.period);
    else if (tx) txDetail(S.txById.get(tx.dataset.tx));
    else if (ed) billForm(S.bills.find(b => b.id === ed.dataset.edit));
  };
}

/** Faturayı öde → tek işlemle gider kaydı. Kimlik: bill_{fatura}_{dönem} → aynı dönem ikinci kez gider olmaz. */
export function payBill(b, period) {
  if (!b) return;
  const id = billTxId(b.id, period);
  const existing = S.txById.get(id);
  if (existing && !existing.deleted) { toast('Bu dönemin faturası zaten ödenmiş'); return; }
  const t = bt(b.type);
  const body = `<form id="fp">${moneyInput('k', b.estK, 'required autofocus aria-label="Gerçekleşen tutar"')}<p class="muted" style="text-align:center;margin:6px 0 14px">${esc(b.name)} · ${esc(monthName(period))} · tahmini ${money(b.estK)}</p>
    <div class="grid2">${field('Ödeyen', `<select name="payer">${memberOpts(b.payer || S.me, true)}</select>`)}${field('Ödeme yöntemi', `<select name="method">${opt('', 'Seçilmedi', b.method)}${METHODS.map(([v, l]) => opt(v, l, b.method || (b.auto ? 'banka' : ''))).join('')}</select>`)}</div>
    <div id="pc" ${b.method === 'kart' ? '' : 'hidden'}>${field('Kart', `<select name="cardId">${S.cards.map(c => opt(c.id, c.name, b.cardId)).join('')}</select>`)}</div>
    ${field('Ödeme tarihi', `<input type="date" name="date" value="${today()}" required>`)}</form>`;
  const s = sheet({ title: 'Fatura öde', body, foot: '<button class="btn primary" type="submit" form="fp">Ödendi olarak kaydet</button>' });
  const f = $('#fp', s.el); bindMoney(f);
  f.method.onchange = () => $('#pc', f).hidden = f.method.value !== 'kart';
  once(f, d => {
    const k = parseTL(d.k); if (!k) { toast('Tutarı girin', { error: true }); return; }
    const again = S.txById.get(id);
    if (again && !again.deleted) { toast('Bu dönemin faturası zaten ödenmiş'); s.close(); return; }
    const rec = { type: 'expense', k, amount: k / 100, date: d.date, cat: t[2], sub: t[3], catName: cat(t[2]).name, payer: d.payer, method: d.method || '', cardId: d.method === 'kart' ? d.cardId || '' : '', inst: 1, scope: 'shared', shared: true, merchant: b.name, note: monthName(period) + ' faturası', billId: b.id, period, tags: [] };
    if (again && again.deleted) update('tx', id, { ...rec, deleted: false }, again); // çöp kutusundaki kaydı yeniden kullan
    else create('tx', rec, id);
    toast(`${b.name} ödendi: ${fmtTL(k)}`); s.close();
  });
}

export function billForm(b = null) {
  const body = `<form id="fbl" autocomplete="off">
    ${field('Tür', `<select name="type">${BILL_TYPES.map(x => opt(x[0], x[1], b?.type || 'elektrik')).join('')}</select>`)}
    ${field('Ad', `<input name="name" required maxlength="40" value="${attr(b?.name || '')}" placeholder="ör. Enerjisa elektrik">`)}
    ${field('Tahmini tutar', moneyInput('estK', b?.estK, 'required'))}
    <div class="grid2">${field('Son ödeme günü', `<select name="dueDay">${Array.from({ length: 31 }, (_, i) => opt(i + 1, i + 1, b?.dueDay || 20)).join('')}</select>`)}${field('Sıklık', `<select name="freq">${[[1, 'Her ay'], [2, '2 ayda bir'], [3, '3 ayda bir'], [6, '6 ayda bir'], [12, 'Yılda bir']].map(([v, l]) => opt(v, l, b?.freq || 1)).join('')}</select>`)}</div>
    <div class="grid2">${field('Başlangıç ayı', `<input type="month" name="startMonth" value="${attr(b?.startMonth || ym(today()))}" required>`)}${field('Ödeyen', `<select name="payer">${memberOpts(b?.payer || S.me, true)}</select>`)}</div>
    <div class="grid2">${field('Ödeme yöntemi', `<select name="method">${opt('', 'Seçilmedi', b?.method)}${METHODS.map(([v, l]) => opt(v, l, b?.method)).join('')}</select>`)}${field('Kart', `<select name="cardId">${opt('', '—', b?.cardId)}${S.cards.map(c => opt(c.id, c.name, b?.cardId)).join('')}</select>`)}</div>
    <label class="sw">Otomatik ödeme talimatı var<input type="checkbox" name="auto" ${b?.auto ? 'checked' : ''}></label>
    <label class="sw">Aktif<input type="checkbox" name="active" ${b?.active === false ? '' : 'checked'}></label></form>`;
  const s = sheet({ title: b ? 'Faturayı düzenle' : 'Yeni fatura / abonelik', body, foot: `${b ? '<button class="btn danger" type="button" id="bl-del">Sil</button>' : ''}<button class="btn primary" type="submit" form="fbl">Kaydet</button>` });
  const f = $('#fbl', s.el); bindMoney(f);
  f.type.onchange = () => { if (!f.name.value) f.name.value = bt(f.type.value)[1]; };
  once(f, d => {
    const estK = parseTL(d.estK); if (!estK) { toast('Tahmini tutarı girin', { error: true }); return; }
    const rec = { type: d.type, name: d.name.trim() || bt(d.type)[1], estK, dueDay: Number(d.dueDay), freq: Number(d.freq), startMonth: d.startMonth, payer: d.payer, method: d.method, cardId: d.cardId, auto: !!d.auto, active: !!d.active };
    if (b) update('bills', b.id, rec, b); else create('bills', rec);
    toast('Kaydedildi'); s.close();
  });
  $('#bl-del', s.el)?.addEventListener('click', async () => { if (await ask('Fatura silinsin mi?', 'Geçmiş ödemeler gider olarak kalır.', 'Sil', true)) { softDelete('bills', b.id, b); s.close(); } });
}
