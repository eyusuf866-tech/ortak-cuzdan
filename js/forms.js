// İşlem formları: harcama, gelir, transfer/borç ödemesi, işlem ayrıntısı, hızlı işlem menüsü, akıllı giriş
import { S, cat, nameOf, colorOf, pathOf, partner } from './store.js';
import { create, update, softDelete, restore, setFields, fetchHistory, newId } from './firebase.js';
import { parseTL, fmtTL, toInput } from './core/money.js';
import { today, nowTime, fmtDate, ym } from './core/dates.js';
import { parseQuick } from './core/parser.js';
import { effects } from './core/finance.js';
import { sheet, esc, attr, money, field, opt, moneyInput, bindMoney, once, toast, ask, $, $$, seg, haptic } from './ui.js';
import { icon } from './icons.js';

export const METHODS = [['nakit', 'Nakit'], ['banka', 'Banka kartı'], ['kart', 'Kredi kartı'], ['havale', 'Havale / EFT'], ['kasa', 'Ortak kasa']];
export const methodName = m => (METHODS.find(x => x[0] === m) || [m, m || ''])[1];
export const memberOpts = (sel, withKasa = false) => S.members.map(m => opt(m.id, m.name, sel)).join('') + (withKasa ? opt('kasa', 'Ortak kasa', sel) : '');
export const catIcon = (c, cls = '') => `<span class="ci ${cls}" style="background:${attr(c.color)}">${icon(c.icon)}</span>`;
export const avatar = (id, cls = 'sm') => `<span class="avatar ${cls}" style="background:${attr(colorOf(id))}">${esc((nameOf(id) || '?').charAt(0).toLocaleUpperCase('tr-TR'))}</span>`;
export const merchants = () => [...new Set(S.txs.map(t => t.merchant).filter(Boolean))].slice(0, 200);

function catGrid(kind, sel) {
  const list = S.cats.filter(c => c.kind === kind && (!c.archived || c.id === sel));
  return `<div class="catpick" role="group" aria-label="Kategori">${list.map(c => `<button type="button" data-cat="${attr(c.id)}" aria-pressed="${c.id === sel}">${catIcon(c)}<span>${esc(c.name)}</span></button>`).join('')}</div>`;
}

const TYPE_TITLES = { expense: 'Harcama', income: 'Gelir' };

/**
 * Harcama / gelir formu. o: {type, tx (düzenleme), preset (ön doldurma), onSaved}
 */
export function txForm(o = {}) {
  const t = o.tx || null;
  const type = t?.type === 'refund' ? 'expense' : (t?.type || o.type || 'expense');
  const p = { date: today(), time: nowTime(), payer: S.me, scope: 'shared', cat: type === 'income' ? 'maas' : '', method: '', inst: 1, ...o.preset, ...(t || {}) };
  if (!t && p.cat === '' && type === 'expense') p.cat = mostUsedCat() || 'market';
  const id = t?.id || newId();                // form açılırken üretilen kimlik: çift dokunuş mükerrer kayıt oluşturmaz
  const openRev = t?.rev || 0;
  const hasMore = !!(t || o.preset?.more);
  const cards = S.cards.filter(c => !c.archived);
  const vis = t?.private ? 'private' : p.scope === 'personal' ? 'personal' : 'shared';
  const body = `<form id="ftx" autocomplete="off">
    ${moneyInput('k', p.k, 'required autofocus aria-label="Tutar"')}
    <input type="hidden" name="cat" value="${attr(p.cat)}">
    <div style="height:10px"></div>
    ${catGrid(type, p.cat)}
    <details class="more" ${hasMore ? 'open' : ''}><summary>Ayrıntılar <span class="muted" style="font-weight:500;font-size:13px">tarih, kişi, ödeme, not…</span>${icon('down')}</summary><div>
      <div class="grid2">${field('Tarih', `<input type="date" name="date" value="${attr(p.date)}" required>`)}${field('Saat', `<input type="time" name="time" value="${attr(p.time || '')}">`)}</div>
      <div id="subwrap"></div>
      <div class="grid2">
        ${field(type === 'income' ? 'Kime' : 'Ödeyen', `<select name="payer">${memberOpts(p.payer, type === 'expense')}</select>`)}
        ${type === 'expense' ? field('Ödeme yöntemi', `<select name="method">${opt('', 'Seçilmedi', p.method)}${METHODS.map(([v, l]) => opt(v, l, p.method)).join('')}</select>`) : field('Hesap', `<select name="accountId">${opt('', 'Seçilmedi', p.accountId)}${S.accounts.map(a => opt(a.id, a.name, p.accountId)).join('')}</select>`)}
      </div>
      ${type === 'expense' ? `<div id="cardwrap" class="grid2" ${p.method === 'kart' ? '' : 'hidden'}>
        ${field('Kredi kartı', `<select name="cardId">${opt('', cards.length ? 'Seçin' : 'Önce kart ekleyin', p.cardId)}${cards.map(c => opt(c.id, c.name, p.cardId)).join('')}</select>`)}
        ${field('Taksit', `<select name="inst">${[1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 18, 24].map(n => opt(n, n === 1 ? 'Peşin' : n + ' taksit', p.inst)).join('')}</select>`)}
      </div>
      <div id="accwrap" ${p.method === 'banka' || p.method === 'havale' || p.method === 'nakit' ? '' : 'hidden'}>${S.accounts.length ? field('Hesap', `<select name="accountId">${opt('', 'Seçilmedi', p.accountId)}${S.accounts.map(a => opt(a.id, a.name, p.accountId)).join('')}</select>`) : ''}</div>
      ${field('Görünürlük', `<select name="vis">${opt('shared', 'Ortak harcama', vis)}${opt('personal', 'Kişisel (eşim görür, hesaplaşmaya girmez)', vis)}${opt('private', 'Gizli (yalnız ben görürüm)', vis)}</select>`)}
      <div id="splitwrap">${field('Paylaşım', `<select name="split">${opt('', 'Varsayılan (ayarlardaki)', p.split?.mode || '')}${opt('half', 'Yarı yarıya', p.split?.mode)}${opt('payer', 'Tamamı ödeyene ait', p.split?.mode)}${opt('custom', 'Özel yüzde', p.split?.mode)}</select>`)}
        <div id="pctwrap" class="grid2" ${p.split?.mode === 'custom' ? '' : 'hidden'}>${S.members.map(m => field(m.name + ' %', `<input name="pct_${attr(m.id)}" inputmode="numeric" value="${attr(p.split?.pct?.[m.id] ?? (100 / S.members.length))}">`)).join('')}</div></div>` : ''}
      ${field(type === 'income' ? 'Kaynak' : 'İşletme / market', `<input name="merchant" list="dl-merch" value="${attr(p.merchant || '')}" maxlength="60" placeholder="${type === 'income' ? 'ör. Şirket' : 'ör. Migros'}"><datalist id="dl-merch">${merchants().map(m => `<option value="${attr(m)}">`).join('')}</datalist>`)}
      ${field('Açıklama', `<input name="note" value="${attr(p.note || '')}" maxlength="120">`)}
      ${field('Etiketler', `<input name="tags" value="${attr((p.tags || []).join(', '))}" placeholder="virgülle ayırın" maxlength="120">`)}
      ${!t ? field('Tekrarla', `<select name="repeat">${opt('', 'Tekrarlama yok', '')}${opt('1', 'Her ay', '')}${opt('3', '3 ayda bir', '')}${opt('12', 'Her yıl', '')}</select>`, 'Her dönem aynı gün otomatik oluşturulur.') : ''}
      ${!t ? `<label class="sw">Favorilere ekle<input type="checkbox" name="fav"></label>` : ''}
    </div></details>
  </form>`;
  const s = sheet({ title: (t ? 'Düzenle: ' : 'Yeni ') + TYPE_TITLES[type].toLocaleLowerCase('tr-TR'), body, foot: `<button class="btn primary" type="submit" form="ftx">${t ? 'Kaydet' : 'Ekle'}</button>` });
  const f = $('#ftx', s.el);
  bindMoney(f);
  const subwrap = $('#subwrap', f);
  const drawSub = () => {
    const c = cat(f.cat.value);
    subwrap.innerHTML = c.subs?.length ? field('Alt kategori', `<select name="sub">${opt('', 'Seçilmedi', p.sub)}${c.subs.map(x => opt(x, x, p.sub)).join('')}</select>`) : '';
  };
  drawSub();
  $('.catpick', f).onclick = e => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    $$('.catpick [aria-pressed]', f).forEach(x => x.setAttribute('aria-pressed', x === b)); f.cat.value = b.dataset.cat; p.sub = ''; drawSub(); haptic();
  };
  if (type === 'expense') {
    f.method.onchange = () => { $('#cardwrap', f).hidden = f.method.value !== 'kart'; $('#accwrap', f).hidden = !['banka', 'havale', 'nakit'].includes(f.method.value); if (f.method.value === 'kasa') f.payer.value = 'kasa'; };
    f.payer.onchange = () => { if (f.payer.value === 'kasa') f.method.value = 'kasa'; };
    f.split.onchange = () => $('#pctwrap', f).hidden = f.split.value !== 'custom';
    f.vis.onchange = () => $('#splitwrap', f).hidden = f.vis.value !== 'shared';
    $('#splitwrap', f).hidden = vis !== 'shared';
  }
  once(f, async d => {
    const k = parseTL(d.k);
    if (!k) { toast('Geçerli bir tutar girin (ör. 1.850,50)', { error: true }); return; }
    if (!d.cat) { toast('Bir kategori seçin', { error: true }); return; }
    const c = cat(d.cat);
    const rec = {
      type: t?.type === 'refund' ? 'refund' : type, k, amount: k / 100, date: d.date || today(), time: d.time || '', cat: d.cat, sub: d.sub || '', catName: c.name,
      payer: d.payer || S.me, note: d.note.trim(), merchant: d.merchant.trim(), tags: d.tags.split(',').map(x => x.trim()).filter(Boolean).slice(0, 10),
    };
    if (type === 'expense') {
      rec.method = d.method || ''; rec.cardId = d.method === 'kart' ? d.cardId || '' : ''; rec.inst = d.method === 'kart' ? Math.max(1, Number(d.inst) || 1) : 1;
      rec.accountId = ['banka', 'havale', 'nakit'].includes(d.method) ? d.accountId || '' : '';
      rec.scope = d.vis === 'shared' ? 'shared' : 'personal'; rec.shared = rec.scope === 'shared';
      if (rec.scope === 'shared' && d.split) {
        rec.split = { mode: d.split };
        if (d.split === 'custom') {
          rec.split.pct = Object.fromEntries(S.members.map(m => [m.id, Math.max(0, Number(String(d['pct_' + m.id]).replace(',', '.')) || 0)]));
          const tot = Object.values(rec.split.pct).reduce((a, b) => a + b, 0);
          if (Math.abs(tot - 100) > 0.01) { toast('Yüzdelerin toplamı 100 olmalı', { error: true }); return; }
        }
      } else rec.split = null;
      if (rec.method === 'kart' && !rec.cardId && S.cards.length) { toast('Kredi kartını seçin', { error: true }); return; }
    } else { rec.accountId = d.accountId || ''; rec.scope = 'shared'; }
    const priv = type === 'expense' && d.vis === 'private';
    if (t) {
      // Eş zamanlı düzenleme kontrolü
      const live = S.txById.get(t.id);
      if (live && (live.rev || 0) !== openRev && !(await ask('Bu kayıt değiştirildi', `${nameOf(live.updatedBy)} siz düzenlerken bu kaydı güncelledi. Sizin değişiklikleriniz yazılsın mı?`, 'Üzerine yaz'))) return;
      if (!!t.private !== priv) {
        // Görünürlük değişti: kayıt diğer koleksiyona taşınır
        softDelete(pathOf(t), t.id, t);
        create(priv ? `users/${S.me}/tx` : 'tx', { ...rec, by: t.by, createdAt: t.createdAt, movedFrom: t.id });
      } else {
        const patch = {}; for (const [kk, v] of Object.entries(rec)) if (JSON.stringify(v) !== JSON.stringify(t[kk] ?? (Array.isArray(v) ? [] : v === null ? null : ''))) patch[kk] = v;
        if (t.legacy) { patch.amount = k / 100; patch.shared = rec.scope === 'shared'; }
        if (Object.keys(patch).length) update(pathOf(t), t.id, patch, t);
      }
      toast('Güncellendi'); s.close(); o.onSaved?.(); return;
    }
    // Mükerrer kontrolü: aynı tutar + kategori + kişi son 2 dakikada eklendiyse sor
    const dup = S.txs.find(x => x.k === k && x.cat === rec.cat && x.payer === rec.payer && x.type === rec.type && Date.now() - (x.createdAt || 0) < 120000);
    if (dup && !(await ask('Aynı kayıt az önce eklendi', `${fmtTL(k)} · ${c.name} birkaç dakika önce kaydedildi. Yine de eklensin mi?`, 'Yine de ekle'))) return;
    if (d.repeat) {
      const rid = newId();
      create('recur', { kind: type, k, cat: rec.cat, sub: rec.sub, catName: c.name, payer: rec.payer, method: rec.method || '', cardId: rec.cardId || '', accountId: rec.accountId || '', scope: rec.scope, note: rec.note, merchant: rec.merchant, day: Number(rec.date.slice(8, 10)), startMonth: ym(rec.date), freq: Number(d.repeat), active: true }, rid);
      rec.recurId = rid;
      create(priv ? `users/${S.me}/tx` : 'tx', rec, `rec_${rid}_${ym(rec.date)}`);
    } else create(priv ? `users/${S.me}/tx` : 'tx', rec, id);
    if (d.fav) addFav({ type, k, cat: rec.cat, sub: rec.sub, merchant: rec.merchant, note: rec.note, method: rec.method, cardId: rec.cardId, scope: rec.scope });
    haptic();
    toast(`${fmtTL(k)} ${type === 'income' ? 'gelir' : 'harcama'} eklendi`, { undo: () => softDelete(priv ? `users/${S.me}/tx` : 'tx', id, rec) });
    s.close(); o.onSaved?.();
  });
  return s;
}

function mostUsedCat() {
  const c = {}; for (const t of S.txs.slice(-200)) if (t.type === 'expense') c[t.cat] = (c[t.cat] || 0) + 1;
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0]?.[0];
}

// ---------- Favoriler (kişiye özel) ----------
export const favs = () => (S.prefs.favs || []).filter(Boolean);
export function addFav(f) {
  const list = favs().filter(x => !(x.k === f.k && x.cat === f.cat && x.merchant === f.merchant));
  list.unshift({ ...f, id: newId() });
  setFields(`users/${S.me}`, { favs: list.slice(0, 12) });
  toast('Favorilere eklendi');
}
export function removeFav(id) { setFields(`users/${S.me}`, { favs: favs().filter(x => x.id !== id) }); }

// ---------- İşlem ayrıntısı ----------
const TYPE_LABEL = { expense: 'Gider', income: 'Gelir', refund: 'İade', transfer: 'Transfer', settle: 'Borç ödemesi', saving: 'Birikim', cardpay: 'Kart ödemesi' };
export function txTitle(t) {
  if (t.type === 'transfer') return `${accName(t.from)} → ${accName(t.to)}`;
  if (t.type === 'settle') return `${nameOf(t.from)} → ${nameOf(t.to)} borç ödemesi`;
  if (t.type === 'saving') return (t.dir === 'out' ? 'Birikimden çekim: ' : 'Birikim: ') + (S.goals.find(g => g.id === t.goalId)?.name || 'Hedef');
  if (t.type === 'cardpay') return 'Kart ödemesi: ' + (S.cards.find(c => c.id === t.cardId)?.name || 'Kart');
  return t.merchant || t.note || cat(t.cat).name;
}
export const accName = id => id === 'kasa' ? 'Ortak kasa' : S.accounts.find(a => a.id === id)?.name || (S.members.some(m => m.id === id) ? nameOf(id) : 'Hesap');
export function txIcon(t) {
  if (t.type === 'expense' || t.type === 'refund' || t.type === 'income') return catIcon(cat(t.cat));
  const ic = { transfer: 'transfer', settle: 'users', saving: 'piggy', cardpay: 'card' }[t.type] || 'dots';
  return `<span class="ci soft">${icon(ic)}</span>`;
}
export function txAmount(t) {
  const sign = t.type === 'income' || t.type === 'refund' ? 'pos' : t.type === 'expense' ? 'neg' : 'muted';
  return `<span class="${sign}">${t.type === 'income' || t.type === 'refund' ? '+' : t.type === 'expense' ? '−' : ''}${money(t.k)}</span>`;
}
export function txRow(t, extra = '') {
  const c = cat(t.cat);
  const sub = [t.type === 'expense' || t.type === 'income' ? c.name : TYPE_LABEL[t.type], nameOf(t.payer || t.by)];
  if (t.inst > 1) sub.push(t.inst + ' taksit');
  if (t.scope === 'personal' && t.type === 'expense') sub.push(t.private ? 'gizli' : 'kişisel');
  return `<button class="row" data-tx="${attr(t.id)}" type="button">${txIcon(t)}<span class="t"><b>${esc(txTitle(t))}${t._pending ? '<i class="pend" title="Gönderilmeyi bekliyor"></i>' : ''}</b><small>${esc(sub.join(' · '))}${extra}</small></span><span class="v">${txAmount(t)}</span></button>`;
}
export function bindTxRows(root) {
  if (!root || root.dataset.txBound) return; // aynı kapsayıcıya ikinci kez dinleyici eklenmez (yoksa detay birden çok açılır)
  root.dataset.txBound = '1';
  root.addEventListener('click', e => { const b = e.target.closest('[data-tx]'); const t = b && S.txById.get(b.dataset.tx); if (t) txDetail(t); });
}

export function txDetail(t) {
  if (!t) return;
  const c = cat(t.cat);
  const ef = effects(t);
  const lines = [
    ['Tür', TYPE_LABEL[t.type]], ['Tarih', fmtDate(t.date, { full: true }) + (t.time ? ' ' + t.time : '')],
    t.type === 'expense' || t.type === 'income' || t.type === 'refund' ? ['Kategori', c.name + (t.sub ? ' / ' + t.sub : '')] : null,
    t.payer ? [t.type === 'income' ? 'Kime' : 'Ödeyen', nameOf(t.payer)] : null,
    t.method ? ['Ödeme', methodName(t.method) + (t.cardId ? ' · ' + (S.cards.find(x => x.id === t.cardId)?.name || '') : '')] : null,
    t.inst > 1 ? ['Taksit', `${t.inst} × ${fmtTL(ef[0]?.k || 0)} (ilk: ${fmtDate(ef[0]?.date, { full: true })}, son: ${fmtDate(ef[ef.length - 1]?.date, { full: true })})`] : null,
    t.type === 'expense' ? ['Görünürlük', t.private ? 'Gizli (yalnız siz)' : t.scope === 'personal' ? 'Kişisel' : 'Ortak' + (t.split?.mode ? ' · ' + ({ half: 'yarı yarıya', payer: 'tamamı ödeyene', custom: 'özel yüzde' }[t.split.mode]) : '')] : null,
    t.merchant ? ['İşletme', t.merchant] : null, t.note ? ['Açıklama', t.note] : null, t.tags?.length ? ['Etiketler', t.tags.join(', ')] : null,
    t.refundOf ? ['İade edilen', txTitle(S.txById.get(t.refundOf) || {}) || '—'] : null,
    ['Ekleyen', nameOf(t.by) + (t.createdAt ? ' · ' + new Date(t.createdAt).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }) : '')],
    t.updatedBy && t.rev > 1 ? ['Son düzenleyen', nameOf(t.updatedBy) + ' · ' + new Date(t.updatedAt).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })] : null,
    t.billId ? ['Fatura', S.bills.find(b => b.id === t.billId)?.name || 'Fatura'] : null,
    t.shopId ? ['Alışveriş', (t.items?.length || 0) + ' ürün'] : null,
    t._pending ? ['Durum', 'Gönderilmeyi bekliyor (çevrimdışı)'] : null,
  ].filter(Boolean);
  const editable = t.type === 'expense' || t.type === 'income' || t.type === 'refund';
  const body = `<div style="text-align:center;padding:6px 0 14px">${txIcon(t)}<div style="font-size:34px;font-weight:800;margin-top:8px">${txAmount(t)}</div><div class="muted">${esc(txTitle(t))}</div></div>
    <div class="rows">${lines.map(([a, b]) => `<div class="row" style="min-height:44px"><span class="t"><small>${esc(a)}</small></span><span style="text-align:end;max-width:65%">${esc(b)}</span></div>`).join('')}</div>
    ${t.items?.length ? `<details class="more"><summary>Ürünler (${t.items.length})${icon('down')}</summary><div class="rows">${t.items.map(i => `<div class="row" style="min-height:40px"><span class="t">${esc(i.name)} <small>${esc((i.qty || 1) + ' ' + (i.unit || ''))}</small></span>${money(i.k || 0)}</div>`).join('')}</div></details>` : ''}
    <div class="btns" style="margin-top:14px">
      ${editable ? `<button class="btn" data-a="edit" type="button">${icon('edit')}Düzenle</button>` : ''}
      ${t.type === 'expense' || t.type === 'income' ? `<button class="btn" data-a="dup" type="button">${icon('copy')}Tekrar oluştur</button>` : ''}
    </div>
    <div class="btns" style="margin-top:8px">
      ${t.type === 'expense' ? `<button class="btn" data-a="fav" type="button">${icon('star')}Favori</button><button class="btn" data-a="refund" type="button">${icon('undo')}İade</button>` : ''}
      <button class="btn" data-a="hist" type="button">${icon('history')}Geçmiş</button>
      <button class="btn danger" data-a="del" type="button">${icon('trash')}Sil</button>
    </div>
    <div id="hist"></div>`;
  const s = sheet({ title: 'İşlem', body });
  s.body.onclick = async e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'edit') { s.close(); txForm({ tx: t }); }
    else if (a === 'dup') { s.close(); const { id, rev, createdAt, by, billId, shopId, recurId, auto, items, ...rest } = t; txForm({ type: t.type, preset: { ...rest, date: today(), time: nowTime(), private: undefined, more: true }, }); }
    else if (a === 'fav') addFav({ type: t.type, k: t.k, cat: t.cat, sub: t.sub, merchant: t.merchant, note: t.note, method: t.method, cardId: t.cardId, scope: t.scope });
    else if (a === 'refund') { s.close(); refundForm(t); }
    else if (a === 'del') {
      if (t.billId && !(await ask('Fatura ödemesi silinsin mi?', 'Fatura yeniden "bekliyor" durumuna döner.', 'Sil', true))) return;
      if (t.shopId && !(await ask('Alışveriş gideri silinsin mi?', 'Ürünlerin fiyat geçmişi korunur.', 'Sil', true))) return;
      softDelete(pathOf(t), t.id, t); s.close();
      toast('Çöp kutusuna taşındı (30 gün)', { undo: () => restore(pathOf(t), t.id, t) });
    } else if (a === 'hist') {
      const h = $('#hist', s.body); h.innerHTML = '<div class="spinner" style="margin:16px auto"></div>';
      try {
        const all = (await fetchHistory(365)).filter(x => x.ref === t.id || x.ref === t.movedFrom);
        h.innerHTML = all.length ? `<h3 style="margin:16px 0 4px;font-size:15px">Düzenleme geçmişi</h3><div class="rows">${all.map(x => `<div class="row"><span class="t"><b>${esc({ create: 'Oluşturuldu', update: 'Düzenlendi', delete: 'Silindi', restore: 'Geri alındı' }[x.action] || x.action)}</b><small>${esc(nameOf(x.by))} · ${esc(new Date(x.at).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }))}${x.action === 'update' && x.after ? ' · ' + esc(Object.keys(JSON.parse(x.after)).filter(k => !['updatedAt', 'updatedBy', 'rev', 'amount', 'shared', 'catName'].includes(k)).join(', ')) : ''}</small></span></div>`).join('')}</div>` : '<p class="muted" style="padding:12px 0">Kayıtlı geçmiş yok (geçmiş bu sürümden itibaren tutulur).</p>';
      } catch (x) { h.innerHTML = '<p class="muted">Geçmiş yüklenemedi (çevrimdışı olabilir).</p>'; }
    }
  };
}

export function refundForm(t) {
  const body = `<form id="frf">${moneyInput('k', t.k, 'required autofocus')}<p class="muted" style="text-align:center;margin:6px 0 14px">${esc(txTitle(t))} · ${money(t.k)} için iade</p>
    ${field('Tarih', `<input type="date" name="date" value="${today()}" required>`)}${field('Not', '<input name="note" maxlength="100">')}</form>`;
  const s = sheet({ title: 'İade ekle', body, foot: '<button class="btn primary" type="submit" form="frf">Kaydet</button>' });
  const f = $('#frf', s.el); bindMoney(f);
  once(f, d => {
    const k = parseTL(d.k);
    if (!k || k > t.k) { toast('İade tutarı geçersiz ya da harcamadan büyük', { error: true }); return; }
    create(t.private ? `users/${S.me}/tx` : 'tx', { type: 'refund', k, amount: k / 100, date: d.date, cat: t.cat, sub: t.sub || '', catName: cat(t.cat).name, payer: t.payer, method: t.method || '', cardId: t.cardId || '', accountId: t.accountId || '', scope: t.scope, split: t.split || null, refundOf: t.id, note: d.note, merchant: t.merchant || '' });
    toast('İade kaydedildi'); s.close();
  });
}

// ---------- Transfer / borç ödemesi / kasa / kart ödemesi ----------
export function transferForm(kind = 'kasa-in', preset = {}) {
  const pp = partner();
  const kinds = [['kasa-in', 'Kasaya ekle'], ['kasa-out', 'Kasadan çek'], ['settle', 'Borç öde'], ['account', 'Hesaplar arası'], ['cardpay', 'Kart borcu öde']];
  const draw = () => {
    const accs = S.accounts.map(a => opt(a.id, a.name, '')).join('');
    if (kind === 'kasa-in') return field('Kim ekliyor', `<select name="from">${memberOpts(preset.from || S.me)}</select>`);
    if (kind === 'kasa-out') return field('Kime', `<select name="to">${memberOpts(preset.to || S.me)}</select>`);
    if (kind === 'settle') return `<div class="grid2">${field('Ödeyen', `<select name="from">${memberOpts(preset.from || S.me)}</select>`)}${field('Alan', `<select name="to">${memberOpts(preset.to || pp)}</select>`)}</div><p class="hint muted" style="margin:-4px 0 12px">Borç ödemesi gelir ya da gider sayılmaz. Kısmi ödeme yapabilirsiniz.</p>`;
    if (kind === 'account') return S.accounts.length >= 1 ? `<div class="grid2">${field('Nereden', `<select name="from">${opt('kasa', 'Ortak kasa', '')}${accs}</select>`)}${field('Nereye', `<select name="to">${opt('kasa', 'Ortak kasa', '')}${accs}</select>`)}</div>` : '<p class="muted" style="margin-bottom:12px">Hesaplar arası transfer için önce Finans → Hesaplar bölümünden hesap ekleyin.</p>';
    if (kind === 'cardpay') return S.cards.length ? `${field('Kart', `<select name="cardId">${S.cards.map(c => opt(c.id, c.name, preset.cardId)).join('')}</select>`)}<div class="grid2">${field('Ödeyen', `<select name="payer">${memberOpts(S.me, true)}</select>`)}${field('Hesap', `<select name="accountId">${opt('', 'Seçilmedi', '')}${accs}</select>`)}</div><p class="hint muted" style="margin:-4px 0 12px">Kart ödemesi gider sayılmaz; harcamalar alışveriş anında sayıldı.</p>` : '<p class="muted" style="margin-bottom:12px">Önce Finans → Kartlar bölümünden kart ekleyin.</p>';
  };
  const s = sheet({ title: 'Para transferi', body: `${seg('kind', kinds, kind)}<form id="ftr">${moneyInput('k', preset.k, 'required autofocus')}<div style="height:12px"></div><div id="trf"></div>${field('Tarih', `<input type="date" name="date" value="${today()}" required>`)}${field('Not', '<input name="note" maxlength="100">')}</form>`, foot: '<button class="btn primary" type="submit" form="ftr">Kaydet</button>' });
  const f = $('#ftr', s.el); bindMoney(f);
  const redraw = () => { $('#trf', f).innerHTML = draw(); };
  redraw();
  $('.seg', s.el).onclick = e => { const b = e.target.closest('[data-kind]'); if (!b) return; kind = b.dataset.kind; $$('.seg button', s.el).forEach(x => x.setAttribute('aria-selected', x === b)); redraw(); };
  const id = newId();
  once(f, d => {
    const k = parseTL(d.k); if (!k) { toast('Geçerli bir tutar girin', { error: true }); return; }
    let rec;
    if (kind === 'kasa-in') rec = { type: 'transfer', from: d.from, to: 'kasa' };
    else if (kind === 'kasa-out') rec = { type: 'transfer', from: 'kasa', to: d.to };
    else if (kind === 'settle') { if (d.from === d.to) { toast('Ödeyen ve alan farklı olmalı', { error: true }); return; } rec = { type: 'settle', from: d.from, to: d.to }; }
    else if (kind === 'account') { if (!d.from || d.from === d.to) { toast('İki farklı hesap seçin', { error: true }); return; } rec = { type: 'transfer', from: d.from, to: d.to }; }
    else if (kind === 'cardpay') { if (!d.cardId) return; rec = { type: 'cardpay', cardId: d.cardId, payer: d.payer, accountId: d.accountId || '' }; }
    if (!rec) return;
    create('tx', { ...rec, k, amount: k / 100, date: d.date, note: d.note, scope: 'shared', payer: rec.payer || rec.from }, id);
    toast('Kaydedildi', { undo: () => softDelete('tx', id, rec) }); s.close();
  });
}

// ---------- Hızlı işlem menüsü ----------
export function quickMenu() {
  const fl = favs();
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const acts = [['exp', 'Harcama ekle', 'minus', '#e4002b'], ['inc', 'Gelir ekle', 'plus', '#1f9d55'], ['item', 'Alışveriş ürünü', 'cart', '#f08c00'], ['bill', 'Fatura ekle', 'bolt', '#3b5bdb'], ['tr', 'Para transferi', 'transfer', '#495057'], ['save', 'Birikim ekle', 'piggy', '#9c36b5']];
  const body = `<form id="fq" class="qbox"><input id="q-in" placeholder="ör. Migros 1250 TL market" autocomplete="off" enterkeyhint="go" aria-label="Akıllı giriş">${SR ? `<button class="btn sm" type="button" id="q-mic" aria-label="Sesli giriş" style="width:48px;min-height:48px">${icon('mic')}</button>` : ''}</form>
    <p class="hint muted" style="margin:6px 2px 0">Yazın: "350 TL benzin", "Selcan 850 TL kıyafet", "3 litre süt ekle", "12000 TL telefon 6 taksit"</p>
    <div class="qa">${acts.map(([a, l, ic, c]) => `<button type="button" data-q="${a}"><span class="ci" style="background:${c}">${icon(ic)}</span>${l}</button>`).join('')}</div>
    ${fl.length ? `<h3 style="font-size:15px;margin:18px 0 4px">Favoriler</h3><div class="rows">${fl.map(f => `<div class="row"><button type="button" class="t" data-fav="${attr(f.id)}" style="display:flex;gap:12px;align-items:center;text-align:start">${catIcon(cat(f.cat))}<span class="t"><b>${esc(f.merchant || f.note || cat(f.cat).name)}</b><small>${esc(cat(f.cat).name)}</small></span><span class="v">${money(f.k)}</span></button><button class="ib" type="button" data-unfav="${attr(f.id)}" aria-label="Favoriden çıkar">${icon('x')}</button></div>`).join('')}</div>` : ''}`;
  const s = sheet({ title: 'Hızlı işlem', body });
  s.body.onclick = async e => {
    const q = e.target.closest('[data-q]')?.dataset.q;
    if (q) {
      s.close();
      const go = {
        exp: () => txForm({ type: 'expense' }), inc: () => txForm({ type: 'income' }), tr: () => transferForm(),
        item: async () => (await import('./views/shopping.js')).itemForm(), bill: async () => (await import('./views/bills.js')).billForm(), save: async () => (await import('./views/savings.js')).savingPicker(),
      }[q]; go?.(); return;
    }
    const fv = e.target.closest('[data-fav]')?.dataset.fav;
    if (fv) { const f = fl.find(x => x.id === fv); s.close(); txForm({ type: f.type || 'expense', preset: { ...f, id: undefined } }); return; }
    const un = e.target.closest('[data-unfav]')?.dataset.unfav;
    if (un) { removeFav(un); e.target.closest('.row').remove(); }
  };
  $('#fq', s.el).onsubmit = e => { e.preventDefault(); const v = $('#q-in', s.el).value.trim(); if (v) { s.close(); smartEntry(v); } };
  if (SR) $('#q-mic', s.el).onclick = () => listen(SR, txt => { $('#q-in', s.el).value = txt; s.close(); smartEntry(txt); });
}

function listen(SR, cb) {
  try {
    const r = new SR(); r.lang = 'tr-TR'; r.interimResults = false; r.maxAlternatives = 1;
    toast('Dinliyorum…', { ms: 6000 });
    r.onresult = e => cb(e.results[0][0].transcript);
    r.onerror = e => toast(e.error === 'not-allowed' ? 'Mikrofon izni verilmedi' : 'Ses anlaşılamadı', { error: true });
    r.start();
  } catch { toast('Sesli giriş bu cihazda kullanılamıyor', { error: true }); }
}

/** Akıllı giriş: çözümle → kullanıcıya göster → onayla */
export function smartEntry(text) {
  const r = parseQuick(text, { members: S.members, me: S.me });
  if (!r.kind) { toast('Anlaşılamadı. Tutarı ve ne için olduğunu yazın, ör. "350 TL benzin"', { error: true, ms: 4500 }); return; }
  const rows = [];
  if (r.kind === 'item') rows.push(['İşlem', 'Alışveriş listesine ürün'], ['Ürün', r.item.name], ['Miktar', r.item.qty + ' ' + r.item.unit]);
  else {
    rows.push(['İşlem', r.kind === 'income' ? 'Gelir' : r.date > today() ? 'Planlı gider (gelecek tarihli)' : 'Gider'], ['Tutar', fmtTL(r.k)], ['Kategori', r.cat ? cat(r.cat).name + (r.sub ? ' / ' + r.sub : '') : 'Belirlenemedi']);
    rows.push([r.kind === 'income' ? 'Kime' : 'Ödeyen', nameOf(r.payer || S.me)], ['Tarih', fmtDate(r.date, { full: true })]);
    if (r.inst > 1) rows.push(['Taksit', `${r.inst} × ${fmtTL(Math.floor(r.k / r.inst))} (kredi kartı)`]);
    if (r.merchant) rows.push(['İşletme', r.merchant]);
    if (r.note) rows.push(['Açıklama', r.note]);
  }
  const s = sheet({ title: 'Doğru anladım mı?', body: `<p class="muted" style="margin-bottom:10px">"${esc(text)}"</p><div class="parse">${rows.map(([a, b]) => `<div><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('')}</div>${r.inst > 1 && !S.cards.length ? '<p class="hint muted" style="margin-top:8px">Taksit için kart seçmek üzere "Düzenle"ye dokunun.</p>' : ''}`, foot: `<button class="btn" type="button" data-a="edit">Düzenle</button><button class="btn primary" type="button" data-a="ok">Kaydet</button>` });
  s.foot.onclick = async e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    s.close();
    if (r.kind === 'item') { const sh = await import('./views/shopping.js'); if (a === 'ok') sh.addItem({ name: r.item.name, qty: r.item.qty, unit: r.item.unit }); else sh.itemForm(null, { name: r.item.name, qty: r.item.qty, unit: r.item.unit }); return; }
    const preset = { k: r.k, cat: r.cat || (r.kind === 'income' ? 'gelir-diger' : 'diger'), sub: r.sub || '', payer: r.payer || S.me, date: r.date, merchant: r.merchant || '', note: r.note || '', more: true };
    if (r.inst > 1) { preset.method = 'kart'; preset.inst = r.inst; preset.cardId = S.cards[0]?.id || ''; }
    if (a === 'edit' || (r.inst > 1 && S.cards.length > 1)) { txForm({ type: r.kind, preset }); return; }
    const id = newId();
    create('tx', { type: r.kind, k: r.k, amount: r.k / 100, date: r.date, time: r.date === today() ? nowTime() : '', cat: preset.cat, sub: preset.sub, catName: cat(preset.cat).name, payer: preset.payer, method: preset.method || '', cardId: preset.cardId || '', inst: preset.inst || 1, scope: 'shared', shared: true, merchant: preset.merchant, note: preset.note, tags: [] }, id);
    toast(`${fmtTL(r.k)} kaydedildi`, { undo: () => softDelete('tx', id, {}) });
  };
}
