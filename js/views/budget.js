// Bütçe: aylık / kategori / kişi bütçesi, haftalık takip, maaş günü dönemi, devretme, tahmin
import { S, cat, nameOf } from '../store.js';
import { setFields } from '../firebase.js';
import { today, fmtRange, periodOf, shiftPeriod } from '../core/dates.js';
import { budgetStatus, levelOf } from '../core/finance.js';
import { parseTL, fmtTL, toInput } from '../core/money.js';
import { esc, attr, money, bar, sheet, field, opt, moneyInput, bindMoney, once, $, toast, empty } from '../ui.js';
import { icon } from '../icons.js';
import { catIcon } from '../forms.js';

const LV = { green: 'Yolunda', yellow: 'Dikkat', orange: 'Sınıra yakın', red: 'Aşıldı' };
let off = 0;

export function render(root) {
  const b = S.settings.budget || {};
  const t0 = today();
  const per = shiftPeriod(periodOf(t0, b.startDay || 1), off, b.startDay || 1);
  const st = budgetStatus(S.txs, b, t0, per);
  const nav = `<div class="card" style="display:flex;align-items:center;gap:6px;padding:8px"><button class="ib" id="b-prev" aria-label="Önceki dönem">${icon('left')}</button><div style="flex:1;text-align:center"><b>${esc(fmtRange(per))}</b><br><small class="muted">${off === 0 ? `${st.left} gün kaldı` : off < 0 ? 'Geçmiş dönem' : 'Gelecek dönem'}</small></div><button class="ib" id="b-next" aria-label="Sonraki dönem">${icon('right')}</button></div>`;
  if (!b.monthK && !Object.keys(b.cats || {}).length) {
    root.innerHTML = nav + `<div class="card">${empty('sliders', 'Bütçe belirlenmedi', 'Aylık toplam, kategori ve kişi bütçeleri belirleyin; maaş gününüze göre dönem seçin.', '<button class="btn primary" id="b-edit" type="button">Bütçe oluştur</button>')}</div>`;
  } else {
    const catTop = Object.entries(st.cats).sort((a, b) => b[1] - a[1]);
    root.innerHTML = nav + `
    ${b.monthK ? `<section class="card">
      <div class="card-h"><h3>Aylık bütçe</h3><span class="tag ${st.level === 'green' ? 'ok' : 'warn'} lv-${st.level}">${LV[st.level]}</span></div>
      <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px"><b style="font-size:28px">${money(st.used)}</b><span class="muted">/ ${money(st.budget)}</span></div>
      ${bar(st.pct, st.level)}
      <div class="kpis" style="margin-top:12px">
        <div class="kpi"><span>Kalan</span><b class="${st.remaining < 0 ? 'up' : ''}">${money(st.remaining)}</b></div>
        <div class="kpi"><span>Günlük ortalama</span><b>${money(st.daily)}</b></div>
        <div class="kpi"><span>Ay sonu tahmini</span><b>${st.forecast != null ? money(st.forecast) : '—'}</b><small>${st.forecast != null ? (st.over > 0 ? `<span class="up">${fmtTL(st.over)} aşım bekleniyor</span>` : 'bütçe içinde') : 'en az 5 gün ve 3 harcama gerekir'}</small></div>
        <div class="kpi"><span>Bu hafta</span><b>${money(st.week.used)}</b><small>/ ${money(st.week.budget)} · <span class="lv-${levelOf(st.week.pct)}">%${Math.round(st.week.pct)}</span></small></div>
      </div>
      ${st.future ? `<p class="muted" style="font-size:13px;margin-top:10px">Gelecek tarihli giderler ve taksitler: ${money(st.future)} (kullanıma dahil)</p>` : ''}
      ${st.carried ? `<p class="muted" style="font-size:13px;margin-top:6px">Geçen dönemden devreden: ${money(st.carried)}</p>` : ''}
    </section>` : ''}
    ${st.catStatus.length ? `<section class="card"><div class="card-h"><h3>Kategori bütçeleri</h3></div>${st.catStatus.sort((a, b) => b.pct - a.pct).map(c => `<div style="padding:8px 0"><div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:6px;align-items:center"><span style="display:flex;gap:8px;align-items:center">${catIcon(cat(c.id), 'sm')}<b style="font-weight:600">${esc(cat(c.id).name)}</b></span><span class="lv-${c.level}" style="font-weight:600">${money(c.used)} <small class="muted">/ ${money(c.lim)}</small></span></div>${bar(c.pct, c.level)}</div>`).join('')}</section>` : ''}
    ${st.personStatus.length ? `<section class="card"><div class="card-h"><h3>Kişi bütçeleri</h3></div>${st.personStatus.map(c => `<div style="padding:8px 0"><div style="display:flex;justify-content:space-between;margin-bottom:6px"><b style="font-weight:600">${esc(nameOf(c.id))}</b><span class="lv-${c.level}" style="font-weight:600">${money(c.used)} <small class="muted">/ ${money(c.lim)}</small></span></div>${bar(c.pct, c.level)}</div>`).join('')}</section>` : ''}
    <section class="card"><div class="card-h"><h3>Bu dönem kategoriler</h3></div>${catTop.length ? `<div class="rows">${catTop.map(([id, k]) => `<div class="row" style="min-height:48px">${catIcon(cat(id))}<span class="t"><b>${esc(cat(id).name)}</b></span><span class="v">${money(k)}</span></div>`).join('')}</div>` : '<p class="muted">Harcama yok.</p>'}</section>
    <button class="btn block" id="b-edit" type="button" style="margin-bottom:20px">${icon('sliders')}Bütçeyi düzenle</button>`;
  }
  $('#b-prev', root).onclick = () => { off--; render(root); };
  $('#b-next', root).onclick = () => { off++; render(root); };
  $('#b-edit', root).onclick = editBudget;
}

export function editBudget() {
  const b = S.settings.budget || {};
  const cats = S.cats.filter(c => c.kind === 'expense' && !c.archived);
  const body = `<form id="fb" autocomplete="off">
    ${field('Aylık toplam bütçe', moneyInput('monthK', b.monthK, 'aria-label="Aylık bütçe"'))}
    <div class="grid2">${field('Dönem başlangıcı (maaş günü)', `<select name="startDay">${Array.from({ length: 28 }, (_, i) => opt(i + 1, i === 0 ? 'Ayın 1\'i (takvim ayı)' : 'Ayın ' + (i + 1) + '\'i', b.startDay || 1)).join('')}${opt(31, 'Ayın son günü', b.startDay)}</select>`)}
    ${field('Aylık ayrılacak birikim', `<input class="money" name="plannedSavingK" inputmode="decimal" value="${attr(b.plannedSavingK ? toInput(b.plannedSavingK) : '')}" placeholder="0" style="font-size:18px;min-height:48px">`)}</div>
    <label class="sw">Kullanılmayan bütçeyi sonraki döneme devret<input type="checkbox" name="rollover" ${b.rollover ? 'checked' : ''}></label>
    <h3 style="font-size:15px;margin:16px 0 8px">Kişi bütçeleri</h3>
    <div class="grid2">${S.members.map(m => field(m.name, `<input class="money" name="p_${attr(m.id)}" inputmode="decimal" value="${attr(b.persons?.[m.id] ? toInput(b.persons[m.id]) : '')}" placeholder="Yok" style="font-size:17px;min-height:48px">`)).join('')}</div>
    <h3 style="font-size:15px;margin:8px 0 8px">Kategori bütçeleri</h3>
    ${cats.map(c => `<div style="display:flex;gap:10px;align-items:center;margin-bottom:8px">${catIcon(c)}<span style="flex:1;font-weight:500">${esc(c.name)}</span><input class="money" name="c_${attr(c.id)}" inputmode="decimal" value="${attr(b.cats?.[c.id] ? toInput(b.cats[c.id]) : '')}" placeholder="Yok" style="width:130px;font-size:17px;min-height:44px;text-align:end"></div>`).join('')}
  </form>`;
  const s = sheet({ title: 'Bütçe', body, full: true, foot: '<button class="btn primary" type="submit" form="fb">Kaydet</button>' });
  const f = $('#fb', s.el); bindMoney(f);
  once(f, d => {
    const nb = { monthK: parseTL(d.monthK) || 0, startDay: Number(d.startDay) || 1, rollover: !!d.rollover, plannedSavingK: parseTL(d.plannedSavingK) || 0, cats: {}, persons: {} };
    for (const [k, v] of Object.entries(d)) {
      if (k.startsWith('c_') && v) { const x = parseTL(v); if (x) nb.cats[k.slice(2)] = x; }
      if (k.startsWith('p_') && v) { const x = parseTL(v); if (x) nb.persons[k.slice(2)] = x; }
    }
    setFields('household/main', { budget: nb, updatedBy: S.me, updatedAt: Date.now() });
    toast('Bütçe kaydedildi'); s.close();
  });
}
