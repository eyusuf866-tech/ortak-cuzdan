// Arayüz yardımcıları: kaçışlama, para gösterimi, alt sayfa (sheet), bildirim (toast), onay penceresi
import { fmtTL, parseTL, toInput } from './core/money.js';
import { icon } from './icons.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const attr = esc;

/** Tutarı gizlenebilir biçimde yazar */
export const money = (k, cls = '', opts) => `<span class="amt ${cls}">${esc(fmtTL(k, opts))}</span>`;

export const uid = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 20) : Date.now().toString(36) + Math.random().toString(36).slice(2, 12));

export function haptic() { try { navigator.vibrate?.(8); } catch { } }

// ---------- Toast ----------
let toastT;
export function toast(msg, opts = {}) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.append(el); }
  el.innerHTML = `<span>${esc(msg)}</span>${opts.undo ? `<button type="button">${esc(opts.undoText || 'Geri al')}</button>` : ''}`;
  el.className = 'show' + (opts.error ? ' err' : '');
  if (opts.undo) el.querySelector('button').onclick = () => { el.className = ''; opts.undo(); };
  clearTimeout(toastT); toastT = setTimeout(() => el.className = '', opts.ms || (opts.undo ? 5000 : 2600));
}

// ---------- Sheet (alttan açılan panel) ----------
const stack = [];
export function sheet({ title = '', body = '', foot = '', cls = '', onClose, full = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet ${full ? 'full' : ''} ${cls}" role="dialog" aria-modal="true" aria-label="${attr(title)}">
    <div class="sheet-head"><span class="grab"></span><h2>${esc(title)}</h2><button class="ib close" type="button" aria-label="Kapat">${icon('x')}</button></div>
    <div class="sheet-body">${body}</div>${foot ? `<div class="sheet-foot">${foot}</div>` : ''}</div>`;
  document.body.append(wrap);
  document.body.classList.add('noscroll');
  const panel = wrap.firstElementChild;
  const prevFocus = document.activeElement;
  let closed = false;
  const close = (v) => {
    if (closed) return; closed = true;
    wrap.classList.add('out');
    setTimeout(() => { wrap.remove(); if (!stack.length) document.body.classList.remove('noscroll'); }, 180);
    stack.splice(stack.indexOf(api), 1);
    vv && vv.removeEventListener('resize', fit);
    prevFocus?.focus?.({ preventScroll: true });
    onClose?.(v);
  };
  wrap.addEventListener('click', e => { if (e.target === wrap) close(); });
  panel.querySelector('.close').onclick = () => close();
  // Klavye açıldığında paneli görünür alana sığdır
  const vv = window.visualViewport;
  const fit = () => { if (!vv) return; const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop); panel.style.setProperty('--kb', kb + 'px'); };
  vv && vv.addEventListener('resize', fit); fit();
  panel.addEventListener('focusin', e => { if (e.target.matches('input,textarea,select')) setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250); });
  // Aşağı kaydırarak kapatma (başlıktan)
  let y0 = null;
  const head = panel.querySelector('.sheet-head');
  head.addEventListener('touchstart', e => { y0 = e.touches[0].clientY; }, { passive: true });
  head.addEventListener('touchmove', e => { if (y0 == null) return; const d = e.touches[0].clientY - y0; if (d > 0) panel.style.transform = `translateY(${d}px)`; }, { passive: true });
  head.addEventListener('touchend', e => { if (y0 == null) return; const d = e.changedTouches[0].clientY - y0; y0 = null; panel.style.transform = ''; if (d > 90) close(); });
  const api = { el: panel, body: panel.querySelector('.sheet-body'), foot: panel.querySelector('.sheet-foot'), close };
  stack.push(api);
  requestAnimationFrame(() => { wrap.classList.add('in'); const f = panel.querySelector('[autofocus]'); if (f) f.focus({ preventScroll: true }); });
  return api;
}
export const closeAllSheets = () => [...stack].reverse().forEach(s => s.close());
export const topSheet = () => stack[stack.length - 1];
addEventListener('keydown', e => { if (e.key === 'Escape' && stack.length) stack[stack.length - 1].close(); });

/** Onay penceresi → Promise<boolean> */
export function ask(title, text = '', ok = 'Tamam', danger = false) {
  return new Promise(res => {
    const s = sheet({ title, cls: 'dialog', body: text ? `<p class="muted">${esc(text)}</p>` : '', foot: `<button class="btn ghost" data-a="0" type="button">Vazgeç</button><button class="btn ${danger ? 'danger' : 'primary'}" data-a="1" type="button">${esc(ok)}</button>`, onClose: v => res(v === true) });
    s.foot.onclick = e => { const b = e.target.closest('[data-a]'); if (b) s.close(b.dataset.a === '1'); };
  });
}

// ---------- Form alanları ----------
export const field = (label, inner, hint = '') => `<label class="field"><span class="lbl">${esc(label)}</span>${inner}${hint ? `<small class="hint">${hint}</small>` : ''}</label>`;
export const opt = (v, l, sel) => `<option value="${attr(v)}"${String(v) === String(sel) ? ' selected' : ''}>${esc(l)}</option>`;
export const moneyInput = (name, k, extra = '') => `<input class="money" name="${name}" inputmode="decimal" autocomplete="off" placeholder="0" value="${attr(k ? toInput(k) : '')}" ${extra}>`;

/** Para alanlarında anlık doğrulama: geçersiz karakterlerde uyarı */
export function bindMoney(root) {
  $$('input.money', root).forEach(inp => {
    const chk = () => {
      const v = inp.value.trim();
      const ok = !v || parseTL(v) != null;
      inp.classList.toggle('bad', !ok);
      inp.setCustomValidity(ok ? '' : 'Geçerli bir tutar girin (ör. 1.850,50)');
    };
    inp.addEventListener('input', chk); chk();
  });
}

/** Form verisini nesneye çevirir */
export function formData(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
    else o[el.name] = el.value;
  }
  return o;
}

/** Aynı formun iki kez gönderilmesini engeller */
export function once(form, fn) {
  let busy = false;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (busy) return;
    if (!form.reportValidity()) return;
    busy = true; const btns = $$('button[type=submit]', form.closest('.sheet') || form); btns.forEach(b => b.disabled = true);
    try { await fn(formData(form), form); } finally { busy = false; btns.forEach(b => b.disabled = false); }
  });
}

export const seg = (name, items, val) => `<div class="seg" role="tablist">${items.map(([v, l]) => `<button type="button" role="tab" data-${name}="${attr(v)}" aria-selected="${String(v) === String(val)}">${esc(l)}</button>`).join('')}</div>`;

export function empty(ic, title, text = '', action = '') {
  return `<div class="empty">${icon(ic, 'big')}<b>${esc(title)}</b>${text ? `<p>${esc(text)}</p>` : ''}${action}</div>`;
}

export const bar = (pct, level = '') => `<div class="bar ${level}"><i style="width:${Math.max(0, Math.min(100, pct)).toFixed(1)}%"></i></div>`;
