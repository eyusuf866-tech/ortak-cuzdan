// Uygulama dosyalarını önbellekte tutar: internet yokken de açılır.
// Yeni sürüm yayınlarken V değerini artırın; eski önbellek otomatik silinir.
const V = 'cuzdan-v2.0.0';
const FILES = ['./', 'index.html', 'styles.css', 'config.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon.svg',
  'lib/firebase-app.js', 'lib/firebase-auth.js', 'lib/firebase-firestore.js',
  'js/app.js', 'js/auth.js', 'js/core/categories.js', 'js/core/dates.js', 'js/core/finance.js', 'js/core/insights.js', 'js/core/money.js', 'js/core/parser.js', 'js/core/shopping.js', 'js/firebase.js', 'js/forms.js', 'js/icons.js', 'js/notifications.js', 'js/store.js', 'js/ui.js', 'js/views/analytics.js', 'js/views/bills.js', 'js/views/budget.js', 'js/views/cards.js', 'js/views/finance.js', 'js/views/home.js', 'js/views/inventory.js', 'js/views/notifications.js', 'js/views/savings.js', 'js/views/settings.js', 'js/views/settle.js', 'js/views/shopping.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // Önce ağ (güncel sürüm), ağ yoksa önbellek. Sürüm parametresi (?v=) önbellek eşleşmesinde yok sayılır.
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
});
