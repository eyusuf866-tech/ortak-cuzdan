import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuick } from '../js/core/parser.js';
import { aisleOf, productKey, unitPrice, priceStats, purchaseInterval, stockStatus, basketTotals } from '../js/core/shopping.js';

const ctx = { members: [{ id: 'y', name: 'Yusuf' }, { id: 's', name: 'Selcan' }], me: 'y', today: '2026-12-19' }; // cumartesi

test('hızlı giriş örnekleri', () => {
  let r = parseQuick('Migros 1250 TL market', ctx);
  assert.equal(r.kind, 'expense'); assert.equal(r.k, 125000); assert.equal(r.cat, 'market'); assert.equal(r.merchant, 'Migros');
  r = parseQuick('350 TL benzin', ctx); assert.equal(r.k, 35000); assert.equal(r.cat, 'yakit');
  r = parseQuick('Selcan 850 TL kıyafet', ctx); assert.equal(r.payer, 's'); assert.equal(r.k, 85000); assert.equal(r.cat, 'giyim');
  r = parseQuick('3 litre süt ekle', ctx); assert.equal(r.kind, 'item'); assert.deepEqual(r.item, { name: 'Süt', qty: 3, unit: 'lt' });
  r = parseQuick('2 paket kedi kumu', ctx); assert.equal(r.kind, 'item'); assert.deepEqual(r.item, { name: 'Kedi kumu', qty: 2, unit: 'paket' });
  r = parseQuick('12000 TL telefon 6 taksit', ctx); assert.equal(r.k, 1200000); assert.equal(r.inst, 6); assert.equal(r.cat, 'teknoloji');
  r = parseQuick('Yarın 1500 TL internet faturası', ctx); assert.equal(r.date, '2026-12-20'); assert.equal(r.k, 150000); assert.equal(r.cat, 'faturalar'); assert.equal(r.sub, 'İnternet'); assert.equal(r.bill, true);
  r = parseQuick('1.850 TL market', ctx); assert.equal(r.k, 185000);
  r = parseQuick('maaş 45.000 TL', ctx); assert.equal(r.kind, 'income'); assert.equal(r.cat, 'maas'); assert.equal(r.k, 4500000);
  r = parseQuick('dün 200 tl kahve', ctx); assert.equal(r.date, '2026-12-18'); assert.equal(r.cat, 'kahve');
  r = parseQuick('Selcan\'ın 300 TL kuaför', ctx); assert.equal(r.payer, 's'); assert.equal(r.cat, 'bakim');
  r = parseQuick('15.12 400 tl restoran', ctx); assert.equal(r.date, '2026-12-15'); assert.equal(r.k, 40000);
  r = parseQuick('pazartesi 100 tl taksi', ctx); assert.equal(r.date, '2026-12-14');
  r = parseQuick('kedi maması 2 kg ekle', ctx); assert.equal(r.kind, 'item'); assert.equal(r.item.unit, 'kg');
  r = parseQuick('merhaba', ctx); assert.equal(r.kind, null);
});

test('reyon gruplama ve ürün anahtarı', () => {
  assert.equal(aisleOf('Süt').id, 'sut');
  assert.equal(aisleOf('Kedi kumu').id, 'evcil');
  assert.equal(aisleOf('Domates').id, 'meyve');
  assert.equal(aisleOf('Bulaşık deterjanı').id, 'temizlik');
  assert.equal(aisleOf('Vida').id, 'diger');
  assert.equal(productKey('Çiğ Süt  1 LT'), 'cig-sut-1-lt');
});

test('birim fiyat ve fiyat geçmişi', () => {
  assert.deepEqual(unitPrice(5000, 500, 'g'), { k: 10000, per: 'kg' });
  assert.deepEqual(unitPrice(9000, 1.5, 'lt'), { k: 6000, per: 'lt' });
  const st = priceStats([
    { k: 4000, qty: 1, unit: 'lt', store: 'Migros', date: '2026-10-01' },
    { k: 4500, qty: 1, unit: 'lt', store: 'BİM', date: '2026-11-01' },
    { k: 9000, qty: 2, unit: 'lt', store: 'A101', date: '2026-12-01' },
  ]);
  assert.equal(st.last, 4500); assert.equal(st.prev, 4500); assert.equal(st.change, 0);
  assert.equal(st.min, 4000); assert.equal(st.minStore, 'Migros');
  assert.equal(st.avg, Math.round((4000 + 4500 + 4500) / 3));
  assert.equal(priceStats([]), null);
});

test('stok ve satın alma aralığı', () => {
  assert.equal(purchaseInterval(['2026-10-01', '2026-10-27']), null);            // yetersiz veri
  assert.equal(purchaseInterval(['2026-10-01', '2026-10-27', '2026-11-22']), 26);
  const p = { stock: { on: true, qty: 1, min: 1 }, prices: [{ date: '2026-10-01' }, { date: '2026-10-27' }, { date: '2026-11-22' }], lastAt: '2026-11-22' };
  const s = stockStatus(p, '2026-12-19');
  assert.equal(s.interval, 26); assert.equal(s.runout, '2026-12-18'); assert.equal(s.critical, true);
  assert.equal(stockStatus({ stock: { on: false } }, '2026-12-19'), null);
});

test('sepet toplamları', () => {
  const t = basketTotals([{ estK: 1000, qty: 2, done: true, realK: 2500 }, { estK: 500, qty: 1, done: false }, { estK: 300, qty: 1, done: true }]);
  assert.deepEqual(t, { est: 2800, real: 2800, realCount: 1 });
});
