// Uygulama kabuğu: oturum, gezinme, eşitleme göstergesi, görünümleri çizme
import { initAuth } from './auth.js';
import { setMe, onSync, syncState, onWriteError, create, setFields } from './firebase.js';
import { S, start, stop, onChange, ready, dueRecurring } from './store.js';
import { $, $$, esc, toast, closeAllSheets } from './ui.js';
import { icon } from './icons.js';
import { quickMenu } from './forms.js';
import { computeNotifs, unseenCount } from './notifications.js';
import * as home from './views/home.js';
import * as finance from './views/finance.js';
import * as shopping from './views/shopping.js';
import * as analytics from './views/analytics.js';
import * as settings from './views/settings.js';
import * as notifs from './views/notifications.js';
import { runAutoStock } from './views/inventory.js';

export const VERSION = '2.0.0';

const VIEWS = {
  home: { mod: home, title: 'Ana Sayfa', tab: 'home' },
  finans: { mod: finance, title: 'Finans', tab: 'finans' },
  alisveris: { mod: shopping, title: 'Alışveriş', tab: 'alisveris' },
  analiz: { mod: analytics, title: 'Analiz', tab: 'analiz' },
  ayarlar: { mod: settings, title: 'Ayarlar', tab: null },
  bildirimler: { mod: notifs, title: 'Bildirimler', tab: null },
};

// Gezinme ikonları
const TABS = { home: ['home', 'Ana Sayfa'], finans: ['wallet', 'Finans'], alisveris: ['cart', 'Alışveriş'], analiz: ['chart', 'Analiz'] };
for (const a of $$('nav.tabs a')) { const [ic, l] = TABS[a.dataset.tab]; a.innerHTML = icon(ic) + '<span>' + l + '</span>'; }
$('#fab').innerHTML = icon('plus');
$('#btn-notif').innerHTML = icon('bell') + '<span class="dot" hidden></span>';

function route() {
  const h = (location.hash || '#home').slice(1);
  const [name, ...rest] = h.split('-');
  return { name: VIEWS[name] ? name : 'home', sub: rest.join('-') };
}

let current = null;
export function render(force = false) {
  if ($('#app').hidden) return;
  const r = route();
  const v = VIEWS[r.name];
  const root = $('#view');
  const changed = !current || current.name !== r.name || current.sub !== r.sub;
  // Odak ve imleç konumunu koru (eş zamanlı güncellemede yazılan metin kaybolmasın)
  const a = document.activeElement;
  const keep = a && root.contains(a) && a.id ? { id: a.id, v: a.value, s: a.selectionStart, e: a.selectionEnd } : null;
  if (!ready()) { root.innerHTML = '<div class="skel" style="height:190px"></div><div class="skel" style="height:120px"></div><div class="skel" style="height:220px"></div>'; }
  else {
    try { v.mod.render(root, r.sub, { force }); }
    catch (e) { console.error(e); root.innerHTML = `<div class="empty">${icon('alert', 'big')}<b>Bu sayfa gösterilemedi</b><p>${esc(e.message)}</p></div>`; }
  }
  if (changed) { root.classList.remove('view-enter'); void root.offsetWidth; root.classList.add('view-enter'); if (!force) scrollTo(0, 0); }
  if (keep) { const el = document.getElementById(keep.id); if (el && el !== document.activeElement) { el.value = keep.v; el.focus({ preventScroll: true }); try { el.setSelectionRange(keep.s, keep.e); } catch { } } }
  $('#title').textContent = v.mod.title?.(r.sub) || v.title;
  for (const t of $$('nav.tabs a')) { if (t.dataset.tab === v.tab) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); }
  current = r;
  updateChrome();
}
addEventListener('hashchange', () => { closeAllSheets(); render(); });

function updateChrome() {
  const me = S.members.find(m => m.id === S.me);
  const p = $('#btn-profile');
  if (me) { p.className = 'avatar'; p.style.background = me.color; p.textContent = (me.name || '?').charAt(0).toLocaleUpperCase('tr-TR'); }
  const masked = maskState();
  document.body.classList.toggle('masked', masked);
  $('#btn-mask').innerHTML = icon(masked ? 'eyeOff' : 'eye');
  $('#btn-mask').setAttribute('aria-label', masked ? 'Tutarları göster' : 'Tutarları gizle');
  const n = ready() ? unseenCount(computeNotifs()) : 0;
  const dot = $('#btn-notif .dot'); dot.hidden = !n; dot.textContent = n > 9 ? '9+' : n;
}

const maskState = () => { try { return localStorage.getItem('masked') === '1'; } catch { return false; } };
$('#btn-mask').onclick = () => { try { localStorage.setItem('masked', maskState() ? '0' : '1'); } catch { } updateChrome(); };
$('#fab').onclick = () => quickMenu();

// Eşitleme göstergesi
function showSync(st) {
  const el = $('#sync');
  el.className = 'sync ' + st.state;
  const txt = { offline: st.pending ? `Çevrimdışı · ${st.pending} bekleyen` : 'Çevrimdışı', syncing: `${st.pending} kayıt gönderiliyor`, connecting: 'Bağlanıyor', synced: 'Eşitlendi' }[st.state];
  el.querySelector('span').textContent = txt;
  el.title = st.state === 'offline' ? 'İnternet yok. Kayıtlarınız cihazda saklanıyor ve bağlantı gelince gönderilecek.' : '';
}
onSync(showSync); showSync(syncState());

onWriteError(e => {
  if (e?.code === 'permission-denied') toast('Kaydedilemedi: bu hesabın izni yok ya da veri kurala uymuyor.', { error: true, ms: 5000 });
  else toast('Kaydedilemedi: ' + (e?.message || 'bilinmeyen hata'), { error: true });
});

// Tekrarlayan kayıtları oluştur (deterministik kimlik → iki cihaz aynı anda çalışsa da mükerrer olmaz)
let recurDone = new Set();
function runRecurring() {
  for (const d of dueRecurring()) {
    if (recurDone.has(d.id)) continue; recurDone.add(d.id);
    const r = d.r;
    create('tx', {
      type: r.kind === 'income' ? 'income' : 'expense', k: r.k, date: d.date, time: '', cat: r.cat, sub: r.sub || '', catName: r.catName || '',
      payer: r.payer, method: r.method || '', cardId: r.cardId || '', accountId: r.accountId || '', scope: r.scope || 'shared', note: r.note || '', merchant: r.merchant || '', recurId: r.id, auto: true,
    }, d.id);
  }
}

let started = false;
onChange(() => { render(true); if (ready()) { runRecurring(); runAutoStock(); } });

initAuth(user => {
  $('#boot').hidden = true;
  if (!user) { stop(); setMe(null); started = false; $('#app').hidden = true; $('#login').hidden = false; closeAllSheets(); return; }
  setMe(user.uid);
  $('#login').hidden = true; $('#app').hidden = false;
  if (!started) { start(user, e => { if (e?.code === 'permission-denied') toast('Verilere erişim izni yok. Firestore kurallarını kontrol edin.', { error: true, ms: 6000 }); }); started = true; }
  render();
});

// Service worker ve sürüm güncellemesi
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(reg => {
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) toast('Yeni sürüm hazır', { undo: () => location.reload(), undoText: 'Yenile', ms: 10000 }); });
    });
  }).catch(() => { });
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(true); });
export { setFields };
