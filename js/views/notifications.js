import { computeNotifs, isUnseen, markSeen } from '../notifications.js';
import { esc, attr, empty } from '../ui.js';
import { icon } from '../icons.js';

let markTimer;
export function render(root) {
  const list = computeNotifs();
  const time = n => n.kind === 'alert' ? '' : new Date(n.at).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const lvl = { red: 'warn', orange: 'warn', yellow: 'warn', green: 'good' };
  root.innerHTML = `
    <div class="card">${list.length ? list.map(n => `<a class="ins ${n.kind === 'alert' ? (lvl[n.level] || 'info') : 'info'}" href="${attr(n.href || '#home')}" style="color:inherit;text-decoration:none">
      <span class="ci">${icon(n.icon)}</span><span style="flex:1"><p>${isUnseen(n) ? '<b>' : ''}${esc(n.text)}${isUnseen(n) ? '</b>' : ''}</p>${time(n) ? `<small>${esc(time(n))}</small>` : ''}</span></a>`).join('')
      : empty('bell', 'Bildirim yok', 'Eşiniz bir şey eklediğinde, bütçe sınırına yaklaştığınızda ya da bir fatura yaklaştığında burada görünür.')}</div>
    <p class="muted" style="font-size:13px;padding:0 4px 20px">Bildirimler uygulama açıkken hesaplanır. Telefon kilitliyken anlık bildirim almak için ek kurulum gerekir (Ayarlar → Bildirimler).</p>`;
  clearTimeout(markTimer);
  if (list.some(isUnseen)) markTimer = setTimeout(() => markSeen(list), 1500);
}
