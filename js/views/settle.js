// Ortak kasa, hesaplaşma (kim kime borçlu), paylaşım modeli ve hesaplar
import { S, nameOf, colorOf } from '../store.js';
import { setFields, create, update, softDelete } from '../firebase.js';
import { today, periodOf, fmtDate } from '../core/dates.js';
import { balances, debtOf, kasa, accountBalance } from '../core/finance.js';
import { parseTL, fmtTL } from '../core/money.js';
import { esc, attr, money, sheet, field, opt, moneyInput, bindMoney, once, $, toast, ask, empty } from '../ui.js';
import { icon } from '../icons.js';
import { transferForm, txRow, bindTxRows } from '../forms.js';

export const SPLIT_MODES = [['pool', 'Tamamen ortak bütçe', 'Her şey ortak; borç hesabı yapılmaz.'], ['half', 'Yarı yarıya', 'Ortak giderler eşit bölünür.'], ['income', 'Gelir oranına göre', 'Her ayın gelirlerine göre paylaştırılır.'], ['custom', 'Özel yüzdeler', 'Belirlediğiniz oranlarla.']];

export function render(root) {
  const s = S.settings;
  const mode = s.splitMode || 'half';
  const t0 = today();
  const per = periodOf(t0, s.budget?.startDay || 1);
  const total = balances(S.txs, s, S.memberIds);
  const month = balances(S.txs, s, S.memberIds, per);
  const debt = debtOf(total), mdebt = debtOf(month);
  const k = kasa(S.txs);
  const paid = {}; for (const t of S.txs) if (t.type === 'expense' && t.scope === 'shared' && t.date >= per.start && t.date <= t0) paid[t.payer] = (paid[t.payer] || 0) + t.k;
  const settles = S.txs.filter(t => t.type === 'settle').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20);
  const kasaMoves = S.txs.filter(t => (t.type === 'transfer' && (t.to === 'kasa' || t.from === 'kasa')) || (t.type === 'expense' && t.payer === 'kasa')).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  root.innerHTML = `
    <section class="card"><div class="card-h"><h3>Paylaşım modeli</h3><button class="link" id="mode-edit" type="button">Değiştir</button></div>
      <b>${esc(SPLIT_MODES.find(m => m[0] === mode)[1])}</b>${mode === 'custom' ? ` <span class="muted">(${S.members.map(m => esc(m.name) + ' %' + (s.pct?.[m.id] ?? 50)).join(', ')})</span>` : ''}
      <p class="muted" style="font-size:13.5px;margin-top:4px">${esc(SPLIT_MODES.find(m => m[0] === mode)[2])} Tek bir harcamada farklı paylaşım seçebilirsiniz.</p></section>
    ${mode !== 'pool' && S.members.length > 1 ? `
    <section class="hero" style="background:linear-gradient(145deg,#1d1d22,#0b0b0d)">
      <div class="lbl">Toplam açık hesap (önceki aylardan devreden dahil)</div>
      <div class="big" style="font-size:26px;line-height:1.25">${debt ? `${esc(nameOf(debt.from))}, ${esc(nameOf(debt.to))}'a<br>${money(debt.k)} borçlu` : 'Ödeşmiş durumdasınız'}</div>
      <div class="grid" style="grid-template-columns:1fr 1fr"><div><span>Bu dönem oluşan</span><b>${mdebt ? esc(nameOf(mdebt.from)) + ' → ' + money(mdebt.k) : 'Yok'}</b></div><div><span>Bu dönem ortak ödemeler</span><b>${S.memberIds.map(id => esc(nameOf(id).charAt(0)) + ' ' + money(paid[id] || 0)).join(' · ')}</b></div></div>
      ${debt ? `<div class="btns" style="margin-top:14px;position:relative;z-index:1"><button class="btn" style="background:#fff;color:#000" id="settle-full" type="button">Borcu kapat</button><button class="btn" style="background:rgb(255 255 255/.15);color:#fff" id="settle-part" type="button">Kısmi öde</button></div>` : ''}
    </section>` : mode === 'pool' ? `<section class="card"><p class="muted">Tamamen ortak bütçe seçili olduğu için borç hesabı gösterilmiyor.</p></section>` : ''}
    <section class="card"><div class="card-h"><h3>Ortak kasa</h3><b>${money(k.bal)}</b></div>
      ${Object.keys(k.contrib).length ? `<div class="rows">${Object.entries(k.contrib).map(([id, v]) => `<div class="row" style="min-height:44px"><span class="avatar sm" style="background:${attr(colorOf(id))}">${esc(nameOf(id).charAt(0))}</span><span class="t"><b>${esc(nameOf(id))}</b><small>net katkı</small></span><span class="v">${money(v)}</span></div>`).join('')}</div>` : '<p class="muted">Kasaya henüz para eklenmedi. Kasadan yapılan harcamalarda "Ödeyen: Ortak kasa" seçin.</p>'}
      <div class="btns" style="margin-top:10px"><button class="btn sm" id="kasa-in" type="button">${icon('plus')}Para ekle</button><button class="btn sm" id="kasa-out" type="button">${icon('minus')}Para çek</button></div>
      ${kasaMoves.length ? `<details class="more" style="margin-top:12px"><summary>Kasa hareketleri${icon('down')}</summary><div class="rows" data-list>${kasaMoves.map(t => txRow(t, ' · ' + fmtDate(t.date))).join('')}</div></details>` : ''}
    </section>
    <section class="card"><div class="card-h"><h3>Hesaplar</h3><button class="link" id="acc-add" type="button">Ekle</button></div>
      ${S.accounts.length ? `<div class="rows">${S.accounts.map(a => `<button class="row" data-acc="${attr(a.id)}" type="button"><span class="ci soft">${icon(a.type === 'nakit' ? 'cash' : 'bank')}</span><span class="t"><b>${esc(a.name)}</b><small>${esc(a.owner === 'shared' ? 'Ortak' : nameOf(a.owner))}</small></span><span class="v">${money(accountBalance(a, S.txs))}</span></button>`).join('')}</div><button class="btn sm" id="acc-tr" type="button" style="margin-top:8px">${icon('transfer')}Hesaplar arası transfer</button>` : '<p class="muted">Banka hesabı ya da nakit ekleyerek bakiyeleri takip edebilirsiniz (isteğe bağlı). Kart numarası ya da şifre istenmez.</p>'}
    </section>
    ${settles.length ? `<section class="card"><div class="card-h"><h3>Hesaplaşma geçmişi</h3></div><div class="rows" data-list>${settles.map(t => txRow(t, ' · ' + fmtDate(t.date))).join('')}</div></section>` : ''}
    <div style="height:12px"></div>`;
  root.querySelectorAll('[data-list]').forEach(bindTxRows);
  $('#mode-edit', root).onclick = editMode;
  $('#kasa-in', root).onclick = () => transferForm('kasa-in');
  $('#kasa-out', root).onclick = () => transferForm('kasa-out');
  $('#acc-add', root).onclick = () => accountForm();
  $('#acc-tr', root)?.addEventListener('click', () => transferForm('account'));
  root.querySelectorAll('[data-acc]').forEach(b => b.onclick = () => accountForm(S.accounts.find(a => a.id === b.dataset.acc)));
  $('#settle-full', root)?.addEventListener('click', async () => {
    if (await ask('Borç kapatılsın mı?', `${nameOf(debt.from)} → ${nameOf(debt.to)}: ${fmtTL(debt.k)}. Bu bir gider ya da gelir sayılmaz.`, 'Kapat')) {
      create('tx', { type: 'settle', from: debt.from, to: debt.to, k: debt.k, amount: debt.k / 100, date: today(), payer: debt.from, scope: 'shared', note: 'Borç kapatma' });
      toast('Borç kapatıldı');
    }
  });
  $('#settle-part', root)?.addEventListener('click', () => transferForm('settle', { from: debt.from, to: debt.to }));
}

export function editMode() {
  const s = S.settings; let mode = s.splitMode || 'half';
  const body = `<form id="fm">${SPLIT_MODES.map(([v, l, d]) => `<label class="row" style="cursor:pointer"><input type="radio" name="mode" value="${v}" ${v === mode ? 'checked' : ''} style="width:22px;height:22px;min-height:0;accent-color:var(--brand);appearance:auto"><span class="t"><b>${l}</b><small style="white-space:normal">${d}</small></span></label>`).join('')}
    <div class="grid2" id="pcts" style="margin-top:12px" ${mode === 'custom' ? '' : 'hidden'}>${S.members.map(m => field(m.name + ' (%)', `<input name="p_${attr(m.id)}" inputmode="decimal" value="${attr(s.pct?.[m.id] ?? (100 / S.members.length))}">`)).join('')}</div></form>`;
  const sh = sheet({ title: 'Paylaşım modeli', body, foot: '<button class="btn primary" type="submit" form="fm">Kaydet</button>' });
  const f = $('#fm', sh.el);
  f.onchange = () => $('#pcts', f).hidden = f.mode.value !== 'custom';
  once(f, d => {
    const data = { splitMode: d.mode, updatedBy: S.me, updatedAt: Date.now() };
    if (d.mode === 'custom') {
      data.pct = Object.fromEntries(S.members.map(m => [m.id, Number(String(d['p_' + m.id]).replace(',', '.')) || 0]));
      if (Math.abs(Object.values(data.pct).reduce((a, b) => a + b, 0) - 100) > 0.01) { toast('Yüzdelerin toplamı 100 olmalı', { error: true }); return; }
    }
    setFields('household/main', data); toast('Paylaşım modeli güncellendi'); sh.close();
  });
}

export function accountForm(a = null) {
  const body = `<form id="fa">${field('Hesap adı', `<input name="name" required maxlength="40" value="${attr(a?.name || '')}" placeholder="ör. Ziraat vadesiz" autofocus>`)}
    <div class="grid2">${field('Tür', `<select name="type">${opt('banka', 'Banka hesabı', a?.type)}${opt('nakit', 'Nakit', a?.type)}${opt('birikim', 'Birikim hesabı', a?.type)}</select>`)}${field('Sahibi', `<select name="owner">${opt('shared', 'Ortak', a?.owner)}${S.members.map(m => opt(m.id, m.name, a?.owner)).join('')}</select>`)}</div>
    ${field('Açılış bakiyesi', moneyInput('openingK', a?.openingK), 'Takibe başladığınız andaki bakiye.')}
    <p class="hint muted">Hesap numarası, IBAN ya da şifre saklanmaz.</p></form>`;
  const s = sheet({ title: a ? 'Hesabı düzenle' : 'Yeni hesap', body, foot: `${a ? '<button class="btn danger" type="button" id="a-del">Sil</button>' : ''}<button class="btn primary" type="submit" form="fa">Kaydet</button>` });
  const f = $('#fa', s.el); bindMoney(f);
  once(f, d => {
    const rec = { name: d.name.trim(), type: d.type, owner: d.owner, openingK: parseTL(d.openingK) || 0 };
    if (a) update('accounts', a.id, rec, a); else create('accounts', rec);
    toast('Kaydedildi'); s.close();
  });
  $('#a-del', s.el)?.addEventListener('click', async () => { if (await ask('Hesap silinsin mi?', 'Bu hesaba bağlı işlemler silinmez.', 'Sil', true)) { softDelete('accounts', a.id, a); s.close(); } });
}
