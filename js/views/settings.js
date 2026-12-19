// Ayarlar ve profil: profil, tema, ana sayfa, kategoriler, bildirimler, paylaşım, yedekleme, çöp kutusu, geçmiş
import { S, COLS, nameOf, colorOf, cat } from '../store.js';
import { setFields, restore, fetchHistory, fetchAll, batch, db } from '../firebase.js';
import { logout } from '../auth.js';
import { PALETTE } from '../core/categories.js';
import { fmtTL } from '../core/money.js';
import { esc, attr, sheet, field, opt, once, $, $$, toast, ask, uid, empty } from '../ui.js';
import { icon, ICON_NAMES } from '../icons.js';
import { avatar, catIcon, txTitle } from '../forms.js';
import { NOTIF_TYPES } from '../notifications.js';
import { editHome } from './home.js';
import { editMode, SPLIT_MODES } from './settle.js';

export const title = () => 'Ayarlar';
const VERSION = '2.0.0';

const row = (id, ic, t, sub = '') => `<button class="row" type="button" data-go="${id}"><span class="ci" style="background:var(--field);color:var(--ink)">${icon(ic)}</span><span class="t"><b>${esc(t)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><span class="v muted">${icon('right')}</span></button>`;
const theme = () => { try { return localStorage.getItem('theme') || 'auto'; } catch { return 'auto'; } };

export function render(root) {
  const meP = S.members.find(m => m.id === S.me);
  const trashN = trashList().length;
  root.innerHTML = `
    <section class="card"><div class="row" style="border:0">${avatar(S.me, 'lg')}<span class="t"><b>${esc(meP?.name || '')}</b><small>${esc(S.email)}</small></span><button class="btn sm" type="button" data-go="profile">Düzenle</button></div></section>
    <section class="card"><div class="card-h"><h3>Görünüm</h3></div>
      <div class="seg" role="tablist">${[['auto', 'Otomatik'], ['light', 'Açık'], ['dark', 'Koyu']].map(([v, l]) => `<button type="button" role="tab" data-theme="${v}" aria-selected="${theme() === v}">${l}</button>`).join('')}</div>
      <div class="rows">${row('home', 'layers', 'Ana sayfa kartları', 'Sıralama ve görünürlük')}</div></section>
    <section class="card"><div class="card-h"><h3>Hane</h3></div><div class="rows">
      ${row('cats', 'tag', 'Kategoriler', 'Ekle, düzenle, arşivle')}
      ${row('split', 'percent', 'Ortak gider paylaşımı', (SPLIT_MODES.find(m => m[0] === (S.settings.splitMode || 'half')) || [])[1] || '')}
      ${row('notif', 'bell', 'Bildirim tercihleri')}
      ${row('members', 'users', 'Hane üyeleri', S.members.map(m => m.name).join(', '))}</div></section>
    <section class="card"><div class="card-h"><h3>Veri ve güvenlik</h3></div><div class="rows">
      ${row('trash', 'trash', 'Çöp kutusu', trashN ? trashN + ' kayıt · 30 gün sonra kalıcı silinir' : 'Boş')}
      ${row('history', 'history', 'Değişiklik geçmişi', 'Son 30 gün')}
      ${row('backup', 'download', 'Yedeği indir (JSON)', 'Tüm verilerin bir kopyası')}
      ${row('restore', 'upload', 'Yedekten geri yükle', 'Önizleme ile; mevcut kayıtlar ezilmez')}</div></section>
    <section class="card"><div class="rows">
      ${row('update', 'refresh', 'Uygulamayı yenile', 'Sürüm ' + VERSION)}
      <button class="row" type="button" data-go="logout"><span class="ci" style="background:var(--field);color:var(--red)">${icon('logout')}</span><span class="t"><b style="color:var(--red)">Çıkış yap</b></span></button></div></section>
    <p class="muted" style="text-align:center;font-size:12px;margin:8px 0 24px">Ortak Cüzdan ${VERSION} · Veriler Firebase'de, yalnız iki hesabınıza açık.</p>
    <input type="file" id="restore-file" accept="application/json,.json" hidden>`;
  root.onclick = e => {
    const th = e.target.closest('[data-theme]');
    if (th) { setTheme(th.dataset.theme); return render(root); }
    const g = e.target.closest('[data-go]')?.dataset.go; if (!g) return;
    ({ profile: profileForm, home: editHome, cats: catsSheet, split: editMode, notif: notifSheet, members: membersSheet, trash: trashSheet, history: historySheet, backup: backup, restore: () => $('#restore-file', root).click(), update: () => location.reload(), logout: async () => { if (await ask('Çıkış yapılsın mı?', 'Bu cihazda yeniden giriş yapmanız gerekir.', 'Çıkış yap', true)) logout(); } })[g]?.();
  };
  $('#restore-file', root).onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) restorePreview(f); };
}

function setTheme(v) {
  try { if (v === 'auto') localStorage.removeItem('theme'); else localStorage.setItem('theme', v); } catch { }
  if (v === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = v;
}

// ---------- Profil ----------
function profileForm() {
  const p = S.people[S.me] || {}; const col = colorOf(S.me);
  const s = sheet({ title: 'Profil', body: `<form id="fp">${field('Adınız', `<input name="name" required maxlength="30" value="${attr(nameOf(S.me))}">`)}
    <span class="lbl">Renk</span><div class="swatches">${PALETTE.map(c => `<label><input type="radio" name="color" value="${c}" ${c === col ? 'checked' : ''}><i style="background:${c}"></i></label>`).join('')}</div></form>`, foot: '<button class="btn primary" type="submit" form="fp">Kaydet</button>' });
  once($('#fp', s.el), d => { setFields(`people/${S.me}`, { name: d.name.trim(), color: d.color || col, updatedAt: Date.now() }); toast('Profil kaydedildi'); s.close(); });
}

function membersSheet() {
  sheet({ title: 'Hane üyeleri', body: `<div class="rows">${S.members.map(m => `<div class="row">${avatar(m.id)}<span class="t"><b>${esc(m.name)}</b><small>${m.id === S.me ? 'Siz' : 'Eşiniz'}</small></span></div>`).join('')}</div>
    <p class="muted" style="font-size:13px;margin-top:12px">Üye eklemek ya da çıkarmak için Firebase Console'da Authentication bölümünden kullanıcıyı ekleyin ve e-posta adresini Firestore kurallarındaki listeye yazın. Uygulama bunu güvenlik nedeniyle kendisi yapamaz.</p>` });
}

// ---------- Kategoriler ----------
function catsSheet() {
  let kind = 'expense', showArch = false;
  const s = sheet({ title: 'Kategoriler', full: true, body: '', foot: '<button class="btn primary" type="button" id="cat-new">Yeni kategori</button>' });
  const draw = () => {
    const list = S.cats.filter(c => (c.kind || 'expense') === kind && (showArch || !c.archived));
    s.body.innerHTML = `<div class="seg">${[['expense', 'Gider'], ['income', 'Gelir']].map(([v, l]) => `<button type="button" data-k="${v}" aria-selected="${kind === v}">${l}</button>`).join('')}</div>
      <div class="rows">${list.map(c => `<button class="row" type="button" data-c="${attr(c.id)}">${catIcon(c)}<span class="t"><b>${esc(c.name)}${c.archived ? ' <span class="tag">arşivde</span>' : ''}</b><small>${esc((c.subs || []).join(', ') || (c.builtin ? 'Varsayılan' : 'Özel'))}</small></span><span class="v muted">${icon('edit')}</span></button>`).join('')}</div>
      <label class="sw" style="margin-top:10px">Arşivlenenleri göster<input type="checkbox" id="cat-arch" ${showArch ? 'checked' : ''}></label>`;
  };
  draw();
  s.body.onclick = e => { const k = e.target.closest('[data-k]'), c = e.target.closest('[data-c]'); if (k) { kind = k.dataset.k; draw(); } if (c) catForm(cat(c.dataset.c), draw); };
  s.body.onchange = e => { if (e.target.id === 'cat-arch') { showArch = e.target.checked; draw(); } };
  $('#cat-new', s.el).onclick = () => catForm({ kind }, draw);
}

function catForm(c, after) {
  const isNew = !c.id;
  const v = { name: '', icon: 'dots', color: PALETTE[0], subs: [], fixed: false, need: false, archived: false, ...c };
  const s = sheet({ title: isNew ? 'Yeni kategori' : v.name, full: true, body: `<form id="fc" autocomplete="off">
    ${field('Ad', `<input name="name" required maxlength="30" value="${attr(v.name)}" ${isNew ? 'autofocus' : ''}>`)}
    ${field('Alt kategoriler', `<input name="subs" maxlength="300" value="${attr((v.subs || []).join(', '))}" placeholder="virgülle ayırın">`)}
    <span class="lbl">Renk</span><div class="swatches">${PALETTE.map(x => `<label><input type="radio" name="color" value="${x}" ${x === v.color ? 'checked' : ''}><i style="background:${x}"></i></label>`).join('')}</div>
    <span class="lbl">Simge</span><div class="iconpick">${ICON_NAMES.map(n => `<label><input type="radio" name="icon" value="${n}" ${n === v.icon ? 'checked' : ''}><i>${icon(n)}</i></label>`).join('')}</div>
    ${(v.kind || 'expense') === 'expense' ? `<label class="sw">Sabit gider (kira, aidat vb.)<input type="checkbox" name="fixed" ${v.fixed ? 'checked' : ''}></label><label class="sw">Zorunlu ihtiyaç<input type="checkbox" name="need" ${v.need ? 'checked' : ''}></label>` : ''}
    ${!isNew ? `<label class="sw">Arşivle (yeni kayıtlarda gösterme, eski kayıtlar korunur)<input type="checkbox" name="archived" ${v.archived ? 'checked' : ''}></label>` : ''}</form>`,
    foot: '<button class="btn primary" type="submit" form="fc">Kaydet</button>' });
  once($('#fc', s.el), d => {
    const name = d.name.trim();
    if (S.cats.some(x => x.id !== c.id && (x.kind || 'expense') === (v.kind || 'expense') && x.name.toLocaleLowerCase('tr-TR') === name.toLocaleLowerCase('tr-TR') && !x.archived)) return toast('Bu adda bir kategori zaten var', { error: true });
    const id = c.id || 'c_' + uid().slice(0, 12);
    const subs = [...new Set(d.subs.split(',').map(x => x.trim()).filter(Boolean))].slice(0, 30);
    setFields(`cats/${id}`, { name, kind: v.kind || 'expense', icon: d.icon || v.icon, color: d.color || v.color, subs, fixed: !!d.fixed, need: !!d.need, archived: !!d.archived, updatedAt: Date.now(), updatedBy: S.me });
    toast(isNew ? 'Kategori eklendi' : 'Kategori güncellendi'); s.close(); setTimeout(after, 50);
  });
}

// ---------- Bildirimler ----------
function notifSheet() {
  const pref = S.prefs.notif || {};
  const s = sheet({ title: 'Bildirim tercihleri', body: `<form id="fn">${NOTIF_TYPES.map(([k, l]) => `<label class="sw">${esc(l)}<input type="checkbox" name="${k}" ${pref[k] !== false ? 'checked' : ''}></label>`).join('')}</form>
    <div class="note" style="margin-top:14px"><b>Uygulama içi bildirimler</b><p class="muted" style="font-size:13px;margin:4px 0 0">Bildirimler uygulamayı açtığınızda zil simgesinde görünür. Uygulama kapalıyken telefona anlık bildirim (push) gönderilmesi için Firebase Cloud Messaging ve Cloud Functions gerekir; bu, Firebase'in ücretli Blaze planını ister ve bu sürümde kurulu değildir.</p></div>`,
    foot: '<button class="btn primary" type="submit" form="fn">Kaydet</button>' });
  once($('#fn', s.el), d => { setFields(`users/${S.me}`, { notif: Object.fromEntries(NOTIF_TYPES.map(([k]) => [k, !!d[k]])) }); toast('Tercihler kaydedildi'); s.close(); });
}

// ---------- Çöp kutusu ----------
const LABEL = { tx: 'İşlem', ptx: 'Gizli işlem', expenses: 'İşlem', items: 'Alışveriş', lists: 'Liste', products: 'Ürün', cats: 'Kategori', bills: 'Fatura', recur: 'Tekrarlayan', cards: 'Kart', accounts: 'Hesap', goals: 'Hedef' };
const pathFor = key => key === 'ptx' ? `users/${S.me}/tx` : key;
function trashList() {
  const out = [];
  for (const key of [...COLS, 'ptx']) for (const d of S.raw[key] || []) if (d.deleted) out.push({ key, d });
  return out.sort((a, b) => (b.d.deletedAt || 0) - (a.d.deletedAt || 0));
}
const docTitle = (key, d) => ['tx', 'ptx', 'expenses'].includes(key) ? (S.txById.get(d.id) ? txTitle(S.txById.get(d.id)) : d.note || d.cat || 'İşlem') : d.name || d.title || d.id;
const docAmount = d => d.k ? fmtTL(d.k) : d.amount ? fmtTL(Math.round(d.amount * 100)) : '';

function trashSheet() {
  const s = sheet({ title: 'Çöp kutusu', full: true, body: '' });
  const draw = () => {
    const list = trashList();
    s.body.innerHTML = list.length ? `<p class="muted" style="font-size:13px;margin:0 0 8px">Silinen kayıtlar 30 gün burada kalır, sonra kalıcı olarak silinir.</p><div class="rows">${list.map(({ key, d }) => {
      const left = d.deletedAt ? Math.max(0, 30 - Math.floor((Date.now() - d.deletedAt) / 864e5)) : 30;
      return `<div class="row"><span class="t"><b>${esc(docTitle(key, d))}</b><small>${esc([LABEL[key] || key, docAmount(d), d.deletedBy ? nameOf(d.deletedBy) + ' sildi' : '', left + ' gün kaldı'].filter(Boolean).join(' · '))}</small></span><button class="btn sm" type="button" data-r="${attr(key)}|${attr(d.id)}">${icon('undo')}Geri al</button></div>`;
    }).join('')}</div>` : empty('trash', 'Çöp kutusu boş');
  };
  draw();
  s.body.onclick = e => {
    const b = e.target.closest('[data-r]'); if (!b) return;
    const [key, id] = b.dataset.r.split('|'); const d = (S.raw[key] || []).find(x => x.id === id);
    restore(pathFor(key), id, d); toast('Geri alındı'); b.disabled = true; setTimeout(draw, 400);
  };
}

// ---------- Değişiklik geçmişi ----------
const ACT = { create: 'ekledi', update: 'düzenledi', delete: 'sildi', restore: 'geri aldı' };
async function historySheet() {
  const s = sheet({ title: 'Değişiklik geçmişi', full: true, body: '<div class="skel" style="height:200px"></div>' });
  let list;
  try { list = await fetchHistory(30); }
  catch (e) { s.body.innerHTML = empty('cloud', 'Geçmiş yüklenemedi', navigator.onLine ? 'Firestore kurallarının güncel olduğundan emin olun.' : 'İnternet bağlantısı gerekiyor.'); return; }
  const parseJ = x => { try { return x ? JSON.parse(x) : null; } catch { return null; } };
  s.body.innerHTML = list.length ? `<div class="rows">${list.slice(0, 300).map((h, i) => {
    const a = parseJ(h.after), b = parseJ(h.before); const d = a || b || {};
    const cur = (S.raw[h.path] || []).find(x => x.id === h.ref) || {};
    const what = d.name || cur.name || d.note || cur.note || d.merchant || cur.merchant || (d.k || cur.k ? fmtTL(d.k || cur.k) : '') || 'kayıt';
    return `<button class="row" type="button" data-h="${i}">${avatar(h.by)}<span class="t"><b>${esc(nameOf(h.by))} ${esc(LABEL[h.path] || h.path)} ${esc(ACT[h.action] || h.action)}</b><small>${esc(what)} · ${esc(new Date(h.at).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</small></span></button>`;
  }).join('')}</div>` : empty('history', 'Son 30 günde değişiklik yok');
  s.body.onclick = e => {
    const b = e.target.closest('[data-h]'); if (!b) return; const h = list[+b.dataset.h];
    const pretty = x => { const o = parseJ(x); return o ? esc(JSON.stringify(o, null, 2)) : ''; };
    sheet({ title: (LABEL[h.path] || h.path) + ' · ' + (ACT[h.action] || h.action), body: `${h.before ? `<span class="lbl">Önce</span><pre class="code">${pretty(h.before)}</pre>` : ''}${h.after ? `<span class="lbl">${h.action === 'update' ? 'Değişen alanlar' : 'Kayıt'}</span><pre class="code">${pretty(h.after)}</pre>` : ''}${!h.before && !h.after ? '<p class="muted">Ayrıntı yok.</p>' : ''}` });
  };
}

// ---------- Yedekleme ----------
async function backup() {
  toast('Yedek hazırlanıyor…');
  try {
    const data = {};
    for (const c of COLS) data[c] = await fetchAll(c);
    data['users/me/tx'] = await fetchAll(`users/${S.me}/tx`);
    data.household = S.settings;
    const out = { app: 'ortak-cuzdan', version: VERSION, exportedAt: new Date().toISOString(), by: S.me, data };
    const blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `cuzdan-yedek-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Yedek indirildi');
  } catch (e) { toast('Yedek alınamadı: ' + (navigator.onLine ? e.message : 'internet bağlantısı gerekiyor'), { error: true }); }
}

const SAFE_ID = /^[A-Za-z0-9_\-]{1,150}$/;
async function restorePreview(file) {
  let j;
  try { j = JSON.parse(await file.text()); } catch { return toast('Dosya okunamadı: geçerli bir JSON değil', { error: true }); }
  if (j?.app !== 'ortak-cuzdan' || typeof j.data !== 'object') return toast('Bu dosya Ortak Cüzdan yedeği değil', { error: true });
  // Yalnız mevcut olmayan kayıtlar eklenir; var olanlar asla ezilmez ya da silinmez.
  const plan = [];
  const keys = [...COLS, 'users/me/tx'];
  for (const key of keys) {
    const docs = Array.isArray(j.data[key]) ? j.data[key] : [];
    const curKey = key === 'users/me/tx' ? 'ptx' : key;
    if (key === 'users/me/tx' && j.by !== S.me) continue; // başkasının gizli kayıtları geri yüklenmez
    const have = new Set((S.raw[curKey] || []).map(d => d.id));
    const add = docs.filter(d => d && typeof d === 'object' && SAFE_ID.test(String(d.id || '')) && !have.has(d.id) && (key !== 'people' || d.id === S.me));
    plan.push({ key, path: key === 'users/me/tx' ? `users/${S.me}/tx` : key, total: docs.length, add });
  }
  const n = plan.reduce((s, p) => s + p.add.length, 0);
  const s = sheet({ title: 'Geri yükleme önizlemesi', full: true, body: `<p>Yedek tarihi: <b>${esc(new Date(j.exportedAt).toLocaleString('tr-TR'))}</b></p>
    <div class="note"><p class="muted" style="font-size:13px;margin:0">Geri yükleme yalnız şu an uygulamada <b>bulunmayan</b> kayıtları ekler. Mevcut kayıtlar değiştirilmez ve silinmez. Ayarlar (bütçe vb.) geri yüklenmez.</p></div>
    <table style="margin-top:12px"><thead><tr><th>Bölüm</th><th>Yedekte</th><th>Eklenecek</th></tr></thead><tbody>${plan.filter(p => p.total).map(p => `<tr><td>${esc(LABEL[p.key] || (p.key === 'users/me/tx' ? 'Gizli işlem' : p.key === 'people' ? 'Kişi' : p.key))}</td><td>${p.total}</td><td><b>${p.add.length}</b></td></tr>`).join('')}</tbody></table>`,
    foot: n ? `<button class="btn primary" type="button" id="do-restore">${n} kaydı ekle</button>` : '<button class="btn" type="button" disabled>Eklenecek kayıt yok</button>' });
  $('#do-restore', s.el)?.addEventListener('click', async () => {
    if (!await ask('Geri yükleme onayı', `${n} kayıt eklenecek. Mevcut veriler değişmeyecek.`, 'Geri yükle')) return;
    const ops = [];
    for (const p of plan) for (const d of p.add) { const { id, ...rest } = d; delete rest._pending; ops.push({ op: 'set', path: p.path, id, data: { ...rest, restoredAt: Date.now(), restoredBy: S.me } }); }
    for (let i = 0; i < ops.length; i += 400) batch(ops.slice(i, i + 400));
    toast(n + ' kayıt geri yüklendi'); s.close();
  });
}
