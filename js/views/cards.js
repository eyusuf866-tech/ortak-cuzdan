// Kredi kartları, taksitler ve 12 aylık ödeme takvimi
import { S, nameOf, state, cat } from '../store.js';
import { create, update, softDelete } from '../firebase.js';
import { today, fmtDate, monthName, monthShort } from '../core/dates.js';
import { cardStatus, paymentPlan, effects } from '../core/finance.js';
import { parseTL, fmtTL } from '../core/money.js';
import { esc, attr, money, bar, sheet, field, opt, moneyInput, bindMoney, once, $, toast, ask, empty } from '../ui.js';
import { icon } from '../icons.js';
import { transferForm, txRow, bindTxRows } from '../forms.js';

const GRADS = ['linear-gradient(135deg,#2b2b30,#0d0d10)', 'linear-gradient(135deg,#e4002b,#8a0019)', 'linear-gradient(135deg,#1c3d8f,#0b1a40)', 'linear-gradient(135deg,#0f6b4f,#06382a)', 'linear-gradient(135deg,#7a4b00,#3d2500)', 'linear-gradient(135deg,#5b2a86,#2a1040)'];

export function render(root) {
  const t0 = today();
  const cards = S.cards.filter(c => !c.archived);
  const plan = paymentPlan(state(), t0, 12);
  const maxP = Math.max(1, ...plan.map(p => p.total));
  root.innerHTML = `
    ${cards.length ? cards.map((c, i) => { const st = cardStatus(c, S.txs, t0); return `
      <div class="ccard" data-card="${attr(c.id)}" style="background:${GRADS[(c.style ?? i) % GRADS.length]}" role="button" tabindex="0">
        <div style="display:flex;justify-content:space-between;position:relative;z-index:1"><div><div class="bank">${esc(c.bank || '')}</div><div class="nm">${esc(c.name)}</div></div><span style="opacity:.8;font-size:13px">${esc(nameOf(c.owner))}</span></div>
        <div style="position:relative;z-index:1"><div style="display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:6px"><div><small style="opacity:.75">Güncel borç</small><div class="bal">${money(st.debt)}</div></div><div style="text-align:end"><small style="opacity:.75">Kullanılabilir</small><div style="font-weight:700">${money(st.available)}</div></div></div>
        ${bar(st.usedPct)}</div>
      </div>
      <div class="card" style="margin-top:-4px">
        <div class="kpis">
          <div class="kpi"><span>Ekstre borcu</span><b>${money(st.statement)}</b><small>son ödeme ${esc(fmtDate(st.due))}</small></div>
          <div class="kpi"><span>Sonraki ekstreye</span><b>${money(st.thisCycle)}</b><small>kesim ${esc(fmtDate(st.nextCut))}</small></div>
          <div class="kpi"><span>Kalan taksitler</span><b>${money(st.futureInstallments)}</b><small>${st.futureCount} taksit</small></div>
          <div class="kpi"><span>Ödenen (toplam)</span><b>${money(st.paid)}</b></div>
        </div>
        <div class="btns" style="margin-top:10px"><button class="btn sm primary" data-pay="${attr(c.id)}" data-k="${st.statement}" type="button">${icon('card')}Borç öde</button><button class="btn sm" data-det="${attr(c.id)}" type="button">Taksitler</button><button class="btn sm" data-edit="${attr(c.id)}" type="button">${icon('edit')}</button></div>
      </div>`; }).join('') : `<div class="card">${empty('card', 'Kredi kartı yok', 'Kart ekleyerek limit, ekstre ve taksitleri takip edin. Kart numarası, CVV ya da şifre istenmez.')}</div>`}
    <button class="btn block" id="card-add" type="button">${icon('plus')}Kart ekle</button>
    <section class="card" style="margin-top:12px"><div class="card-h"><h3>12 aylık ödeme takvimi</h3></div>
      <p class="muted" style="font-size:13px;margin-bottom:8px">Kart taksitleri, ödenmemiş faturalar (tahmini) ve düzenli giderler. Kart borç ödemeleri ayrıca gider sayılmaz.</p>
      <div class="scroll"><table><thead><tr><th>Ay</th><th>Taksit</th><th>Fatura</th><th>Düzenli</th><th>Toplam</th></tr></thead><tbody>
      ${plan.map(p => `<tr><td>${esc(monthName(p.month))}</td><td>${money(p.inst)}</td><td>${money(p.bill)}</td><td>${money(p.rec + p.single)}</td><td><b>${money(p.total)}</b><div class="bar brand" style="height:4px;margin-top:4px"><i style="width:${p.total / maxP * 100}%"></i></div></td></tr>`).join('')}
      </tbody></table></div></section><div style="height:12px"></div>`;
  $('#card-add', root).onclick = () => cardForm();
  root.onclick = e => {
    const p = e.target.closest('[data-pay]'), d = e.target.closest('[data-det]'), ed = e.target.closest('[data-edit]');
    if (p) transferForm('cardpay', { cardId: p.dataset.pay, k: Number(p.dataset.k) || 0 });
    else if (d) cardDetail(S.cards.find(c => c.id === d.dataset.det));
    else if (ed) cardForm(S.cards.find(c => c.id === ed.dataset.edit));
    else { const c = e.target.closest('[data-card]'); if (c) cardDetail(S.cards.find(x => x.id === c.dataset.card)); }
  };
}

function cardDetail(c) {
  const t0 = today();
  const txs = S.txs.filter(t => t.cardId === c.id).sort((a, b) => b.date.localeCompare(a.date));
  const inst = [];
  for (const t of txs) if (t.type === 'expense' && t.inst > 1) for (const e of effects(t)) if (e.date > t0) inst.push({ t, ...e });
  inst.sort((a, b) => a.date.localeCompare(b.date));
  const body = `<h3 style="font-size:15px;margin-bottom:6px">Gelecek taksitler</h3>
    ${inst.length ? `<div class="rows">${inst.slice(0, 40).map(x => `<div class="row" style="min-height:48px"><span class="t"><b>${esc(x.t.merchant || x.t.note || cat(x.t.cat).name)}</b><small>${esc(fmtDate(x.date, { full: true }))} · ${x.i}/${x.n}</small></span><span class="v">${money(x.k)}</span></div>`).join('')}</div>` : '<p class="muted">Gelecek taksit yok.</p>'}
    <h3 style="font-size:15px;margin:16px 0 6px">Kart hareketleri</h3><div class="rows" id="cd-list">${txs.slice(0, 50).map(t => txRow(t, ' · ' + fmtDate(t.date))).join('') || '<p class="muted">Hareket yok.</p>'}</div>`;
  const s = sheet({ title: c.name, body, full: true });
  bindTxRows($('#cd-list', s.el));
}

export function cardForm(c = null) {
  const body = `<form id="fc" autocomplete="off">
    <div class="grid2">${field('Banka', `<input name="bank" maxlength="30" value="${attr(c?.bank || '')}" placeholder="ör. Garanti" autofocus>`)}${field('Kart adı', `<input name="name" required maxlength="30" value="${attr(c?.name || '')}" placeholder="ör. Bonus">`)}</div>
    <div class="grid2">${field('Kart sahibi', `<select name="owner">${S.members.map(m => opt(m.id, m.name, c?.owner || S.me)).join('')}</select>`)}${field('Renk', `<select name="style">${['Siyah', 'Kırmızı', 'Lacivert', 'Yeşil', 'Kahve', 'Mor'].map((n, i) => opt(i, n, c?.style ?? 0)).join('')}</select>`)}</div>
    ${field('Kart limiti', moneyInput('limitK', c?.limitK, 'required'))}
    <div class="grid2">${field('Hesap kesim günü', `<select name="cutDay">${Array.from({ length: 31 }, (_, i) => opt(i + 1, i + 1, c?.cutDay || 1)).join('')}</select>`)}${field('Son ödeme günü', `<select name="dueDay">${Array.from({ length: 31 }, (_, i) => opt(i + 1, i + 1, c?.dueDay || 10)).join('')}</select>`)}</div>
    ${field('Uygulamadan önceki borç', moneyInput('openingK', c?.openingK), 'Takibe başladığınızda kartta bulunan borç (isteğe bağlı).')}
    <p class="hint muted">Güvenlik: kart numarası, CVV, son kullanma tarihi ya da şifre istenmez ve saklanmaz.</p></form>`;
  const s = sheet({ title: c ? 'Kartı düzenle' : 'Yeni kredi kartı', body, foot: `${c ? '<button class="btn danger" type="button" id="c-del">Sil</button>' : ''}<button class="btn primary" type="submit" form="fc">Kaydet</button>` });
  const f = $('#fc', s.el); bindMoney(f);
  once(f, d => {
    const limitK = parseTL(d.limitK); if (!limitK) { toast('Kart limitini girin', { error: true }); return; }
    const rec = { bank: d.bank.trim(), name: d.name.trim(), owner: d.owner, style: Number(d.style), limitK, cutDay: Number(d.cutDay), dueDay: Number(d.dueDay), openingK: parseTL(d.openingK) || 0 };
    if (c) update('cards', c.id, rec, c); else create('cards', rec);
    toast('Kart kaydedildi'); s.close();
  });
  $('#c-del', s.el)?.addEventListener('click', async () => { if (await ask('Kart silinsin mi?', 'Karta bağlı harcamalar silinmez.', 'Sil', true)) { softDelete('cards', c.id, c); s.close(); } });
}
