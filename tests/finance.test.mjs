import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTL, fmtTL, splitEven, allocate, legacyToK, toInput } from '../js/core/money.js';
import { addMonths, periodOf, weekOf, dayOf, diffDays, addDays } from '../js/core/dates.js';
import * as F from '../js/core/finance.js';

test('parseTL: Türkçe tutar biçimleri', () => {
  assert.equal(parseTL('1.850'), 185000);          // eski hata: 1,85 olarak okunuyordu
  assert.equal(parseTL('1850'), 185000);
  assert.equal(parseTL('1.850,50'), 185050);
  assert.equal(parseTL('1850,50'), 185050);
  assert.equal(parseTL('1850,5'), 185050);
  assert.equal(parseTL('0,99'), 99);
  assert.equal(parseTL('12.000'), 1200000);
  assert.equal(parseTL('1.234.567,89'), 123456789);
  assert.equal(parseTL('₺1.250'), 125000);
  assert.equal(parseTL('1250 TL'), 125000);
  assert.equal(parseTL('18.5'), 1850);
  assert.equal(parseTL('12 bin'), 1200000);
  assert.equal(parseTL('1,5 bin'), 150000);
  assert.equal(parseTL(' 350 '), 35000);
});

test('parseTL: geçersiz tutarları reddeder', () => {
  for (const s of ['', 'abc', '12a', '1.85.0', '1,2,3', '-5', '0', '0,00', '1.85,5', '12,345', '1 2 3x', '1e5', '12.34.5', null])
    assert.equal(parseTL(s), null, String(s));
});

test('fmtTL ve toInput', () => {
  assert.equal(fmtTL(185000), '₺1.850');
  assert.equal(fmtTL(185050), '₺1.850,50');
  assert.equal(fmtTL(-1500), '−₺15');
  assert.equal(toInput(185050), '1.850,50');
  assert.equal(parseTL(toInput(123456789)), 123456789);
  assert.equal(legacyToK(1250.5), 125050);
  assert.equal(legacyToK(0.1 + 0.2), 30);
});

test('splitEven ve allocate toplamı korur', () => {
  assert.deepEqual(splitEven(1200000, 6), [200000, 200000, 200000, 200000, 200000, 200000]);
  assert.deepEqual(splitEven(1000, 3), [334, 333, 333]);
  assert.equal(splitEven(99999, 7).reduce((a, b) => a + b), 99999);
  const a = allocate(1001, { a: 1, b: 1 }); assert.equal(a.a + a.b, 1001);
  const c = allocate(10000, { a: 60, b: 40 }); assert.deepEqual(c, { a: 6000, b: 4000 });
  const d = allocate(100, { a: 1, b: 1, c: 1 }); assert.equal(d.a + d.b + d.c, 100);
});

test('tarihler: ay sonu, şubat, artık yıl', () => {
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29');
  assert.equal(addMonths('2027-03-31', -1), '2027-02-28');
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15');
  assert.equal(dayOf('2027-02', 31), '2027-02-28');
  assert.equal(diffDays('2027-02-27', '2027-03-01'), 2);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.deepEqual(periodOf('2027-02-10', 1), { start: '2027-02-01', end: '2027-02-28', key: '2027-02' });
  // maaş günü 15: 10 Şubat → 15 Ocak – 14 Şubat
  assert.deepEqual(periodOf('2027-02-10', 15), { start: '2027-01-15', end: '2027-02-14', key: '2027-01' });
  assert.deepEqual(periodOf('2027-02-15', 15), { start: '2027-02-15', end: '2027-03-14', key: '2027-02' });
  // maaş günü 31: şubatta 28'e sabitlenir
  assert.deepEqual(periodOf('2027-03-05', 31), { start: '2027-02-28', end: '2027-03-30', key: '2027-02' });
  assert.deepEqual(weekOf('2026-12-19'), { start: '2026-12-14', end: '2026-12-20' });
});

const U = ['yusuf', 'selcan'];
const tx = (o) => ({ id: Math.random().toString(36).slice(2), type: 'expense', scope: 'shared', payer: 'yusuf', date: '2027-01-10', cat: 'market', ...o });

test('taksit: 12.000 TL 6 taksit aylara 2.000 TL dağılır, toplam bir kez sayılır', () => {
  const t = tx({ k: 1200000, inst: 6, date: '2027-01-31', method: 'kart', cardId: 'c1' });
  const ef = F.effects(t);
  assert.equal(ef.length, 6);
  assert.deepEqual(ef.map(e => e.date), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31', '2027-06-30']);
  assert.ok(ef.every(e => e.k === 200000));
  assert.equal(F.spent([t], { start: '2027-01-01', end: '2027-01-31' }), 200000);
  assert.equal(F.spent([t], { start: '2027-01-01', end: '2027-12-31' }), 1200000);
});

test('transfer, borç ödemesi, birikim ve kart ödemesi gider/gelir sayılmaz', () => {
  const r = { start: '2027-01-01', end: '2027-01-31' };
  const list = [
    tx({ k: 10000 }),
    { id: 'a', type: 'transfer', from: 'yusuf', to: 'kasa', k: 50000, date: '2027-01-05' },
    { id: 'b', type: 'settle', from: 'selcan', to: 'yusuf', k: 5000, date: '2027-01-06' },
    { id: 'c', type: 'saving', goalId: 'g', dir: 'in', k: 70000, date: '2027-01-07', payer: 'yusuf' },
    { id: 'd', type: 'cardpay', cardId: 'c1', k: 90000, date: '2027-01-08' },
  ];
  assert.equal(F.spent(list, r), 10000);
  assert.equal(F.incomeIn(list, r), 0);
});

test('silinen işlem hesaplardan çıkar', () => {
  const a = tx({ k: 10000 }), b = tx({ k: 5000, deleted: true });
  assert.equal(F.spent([a, b], { start: '2027-01-01', end: '2027-01-31' }), 10000);
});

test('iade ilgili kategoriden düşer', () => {
  const a = tx({ id: 'x', k: 10000, cat: 'giyim' });
  const r = { id: 'r', type: 'refund', refundOf: 'x', k: 4000, cat: 'giyim', payer: 'yusuf', scope: 'shared', date: '2027-01-12' };
  const st = F.budgetStatus([a, r], { monthK: 100000 }, '2027-01-20');
  assert.equal(st.cats.giyim, 6000);
});

test('hesaplaşma: yarı yarıya, borç ödemesi, kişisel ve kasa giderleri', () => {
  const s = { splitMode: 'half' };
  const list = [
    tx({ k: 100000, payer: 'yusuf' }),
    tx({ k: 40000, payer: 'selcan' }),
    tx({ k: 99999, payer: 'selcan', scope: 'personal' }),
    tx({ k: 50000, payer: 'kasa' }),
  ];
  let bal = F.balances(list, s, U);
  assert.deepEqual(bal, { yusuf: 30000, selcan: -30000 });
  assert.deepEqual(F.debtOf(bal), { from: 'selcan', to: 'yusuf', k: 30000 });
  // kısmi ödeme
  list.push({ id: 's', type: 'settle', from: 'selcan', to: 'yusuf', k: 10000, date: '2027-01-15' });
  bal = F.balances(list, s, U);
  assert.deepEqual(F.debtOf(bal), { from: 'selcan', to: 'yusuf', k: 20000 });
  // tamamen ortak bütçede borç yok
  assert.equal(F.debtOf(F.balances(list, { splitMode: 'pool' }, U)), null);
});

test('hesaplaşma: gelir oranına ve özel yüzdeye göre', () => {
  const list = [
    { id: 'i1', type: 'income', payer: 'yusuf', k: 6000000, date: '2027-01-01' },
    { id: 'i2', type: 'income', payer: 'selcan', k: 4000000, date: '2027-01-01' },
    tx({ k: 100000, payer: 'yusuf' }),
  ];
  assert.deepEqual(F.balances(list, { splitMode: 'income' }, U), { yusuf: 40000, selcan: -40000 });
  assert.deepEqual(F.balances(list, { splitMode: 'custom', pct: { yusuf: 70, selcan: 30 } }, U), { yusuf: 30000, selcan: -30000 });
  // harcamaya özel: tamamı ödeyene ait
  const one = [tx({ k: 100000, payer: 'yusuf', split: { mode: 'payer' } })];
  assert.deepEqual(F.balances(one, { splitMode: 'half' }, U), { yusuf: 0, selcan: 0 });
});

test('ortak kasa bakiyesi', () => {
  const list = [
    { id: 'a', type: 'transfer', from: 'yusuf', to: 'kasa', k: 100000, date: '2027-01-01' },
    { id: 'b', type: 'transfer', from: 'selcan', to: 'kasa', k: 50000, date: '2027-01-01' },
    tx({ k: 30000, payer: 'kasa' }),
  ];
  const k = F.kasa(list);
  assert.equal(k.bal, 120000);
  assert.deepEqual(k.contrib, { yusuf: 100000, selcan: 50000 });
});

test('kredi kartı: borç, ekstre, kart ödemesi ikinci kez gider sayılmaz', () => {
  const card = { id: 'c1', limitK: 5000000, cutDay: 5, dueDay: 15 };
  const list = [
    tx({ k: 1200000, inst: 6, date: '2026-12-20', method: 'kart', cardId: 'c1' }),
    tx({ k: 30000, date: '2027-01-02', method: 'kart', cardId: 'c1' }),
    tx({ k: 10000, date: '2027-01-07', method: 'kart', cardId: 'c1' }),
  ];
  let st = F.cardStatus(card, list, '2027-01-10');
  assert.equal(st.cut, '2027-01-05');
  assert.equal(st.due, '2027-01-15');
  assert.equal(st.debt, 1240000);
  assert.equal(st.available, 5000000 - 1240000);
  assert.equal(st.statement, 200000 + 30000);       // 1. taksit + kesimden önceki tek çekim
  list.push({ id: 'p', type: 'cardpay', cardId: 'c1', k: 230000, date: '2027-01-12' });
  st = F.cardStatus(card, list, '2027-01-12');
  assert.equal(st.statement, 0);
  assert.equal(st.debt, 1010000);
  assert.equal(F.spent(list, { start: '2027-01-01', end: '2027-01-31' }), 200000 + 30000 + 10000); // ocak taksiti (20 Ocak) + iki tek çekim; kart ödemesi sayılmaz
});

test('faturalar: dönem, ödendi durumu, mükerrer önleme kimliği', () => {
  const bill = { id: 'b1', name: 'Elektrik', estK: 80000, dueDay: 20, freq: 1, startMonth: '2026-11' };
  const paid = { id: F.billTxId('b1', '2027-01'), type: 'expense', k: 85000, date: '2027-01-18', payer: 'yusuf', scope: 'shared', billId: 'b1' };
  const byId = new Map([[paid.id, paid]]);
  const occ = F.billOccurrences(bill, '2027-01', '2027-02', byId);
  assert.equal(occ.length, 2);
  assert.equal(occ[0].paid, true);
  assert.equal(occ[1].paid, false);
  assert.ok(F.billInMonth({ startMonth: '2027-01', freq: 2 }, '2027-03'));
  assert.ok(!F.billInMonth({ startMonth: '2027-01', freq: 2 }, '2027-02'));
});

test('serbest harcanabilir para: aynı gider iki kez düşülmez', () => {
  const bill = { id: 'b1', name: 'İnternet', estK: 50000, dueDay: 25, freq: 1, startMonth: '2027-01' };
  const bill2 = { id: 'b2', name: 'Elektrik', estK: 80000, dueDay: 5, freq: 1, startMonth: '2027-01' };
  const txs = [
    { id: 'i', type: 'income', payer: 'yusuf', k: 5000000, date: '2027-01-01' },
    tx({ id: F.billTxId('b2', '2027-01'), k: 90000, date: '2027-01-05', billId: 'b2' }),   // ödenmiş fatura (gerçek tutar)
    tx({ k: 1200000, inst: 6, date: '2027-01-02' }),                                   // ocak payı 200.000
    tx({ k: 100000, date: '2027-01-25' }),                                             // gelecek tarihli
    { id: 's', type: 'saving', goalId: 'g', dir: 'in', k: 300000, date: '2027-01-03', payer: 'yusuf' },
  ];
  const fm = F.freeMoney({ txs, bills: [bill, bill2], recurs: [], settings: { budget: { plannedSavingK: 500000 } } }, '2027-01-10');
  assert.equal(fm.expReal, 90000 + 200000);
  assert.equal(fm.expFuture, 100000);
  assert.equal(fm.unpaidBills, 50000);     // ödenmiş elektrik tekrar düşülmez
  assert.equal(fm.savingReserve, 500000);  // planlanan > yapılan
  assert.equal(fm.free, 5000000 - 290000 - 100000 - 50000 - 500000);
  assert.equal(fm.daysLeft, 22);
});

test('bütçe: seviye renkleri, tahmin ve devretme', () => {
  assert.equal(F.levelOf(0), 'green'); assert.equal(F.levelOf(69.9), 'green');
  assert.equal(F.levelOf(70), 'yellow'); assert.equal(F.levelOf(89.99), 'yellow');
  assert.equal(F.levelOf(90), 'orange'); assert.equal(F.levelOf(99.9), 'orange');
  assert.equal(F.levelOf(100), 'red'); assert.equal(F.levelOf(150), 'red');
  const txs = [];
  for (let d = 1; d <= 10; d++) txs.push(tx({ k: 10000, date: '2027-01-' + String(d).padStart(2, '0') }));
  const st = F.budgetStatus(txs, { monthK: 200000 }, '2027-01-10');
  assert.equal(st.real, 100000);
  assert.equal(st.forecast, 310000);  // 10.000/gün × 31
  assert.equal(st.over, 110000);
  const st2 = F.budgetStatus([tx({ k: 50000, date: '2026-12-10' })], { monthK: 200000, rollover: true }, '2027-01-05');
  assert.equal(st2.carried, 150000);
  assert.equal(st2.budget, 350000);
  // az veri → tahmin yok
  assert.equal(F.budgetStatus([tx({ k: 1000, date: '2027-01-02' })], { monthK: 1 }, '2027-01-03').forecast, null);
});

test('tekrarlayan kayıtlar: deterministik kimlik, silineni yeniden oluşturmaz', () => {
  const r = { id: 'r1', kind: 'income', k: 5000000, day: 15, startMonth: '2026-10', freq: 1 };
  let todo = F.recurringToCreate([r], new Map(), '2027-01-20');
  assert.deepEqual(todo.map(x => x.id), ['rec_r1_2026-12', 'rec_r1_2027-01']);
  const byId = new Map([['rec_r1_2027-01', { id: 'rec_r1_2027-01', deleted: true }]]);
  todo = F.recurringToCreate([r], byId, '2027-01-20');
  assert.deepEqual(todo.map(x => x.id), ['rec_r1_2026-12']);
  todo = F.recurringToCreate([r], new Map(), '2027-01-10');
  assert.deepEqual(todo.map(x => x.id), ['rec_r1_2026-12']);
});

test('birikim hedefi', () => {
  const g = { id: 'g', targetK: 1200000, date: '2027-07-01' };
  const txs = [
    { id: 'a', type: 'saving', goalId: 'g', dir: 'in', k: 300000, date: '2026-10-01', payer: 'yusuf' },
    { id: 'b', type: 'saving', goalId: 'g', dir: 'in', k: 300000, date: '2026-11-01', payer: 'selcan' },
    { id: 'c', type: 'saving', goalId: 'g', dir: 'out', k: 100000, date: '2026-12-01', payer: 'yusuf' },
  ];
  const s = F.goalStatus(g, txs, '2027-01-01');
  assert.equal(s.bal, 500000);
  assert.equal(s.left, 700000);
  assert.equal(s.monthsLeft, 6);
  assert.equal(s.perMonth, Math.ceil(700000 / 6));
  assert.deepEqual(s.contrib, { yusuf: 200000, selcan: 300000 });
  assert.ok(s.eta);
});

test('ödeme takvimi 12 ay', () => {
  const txs = [tx({ k: 1200000, inst: 6, date: '2027-01-15', method: 'kart', cardId: 'c' })];
  const plan = F.paymentPlan({ txs, bills: [{ id: 'b', estK: 10000, dueDay: 28, freq: 1, startMonth: '2027-01' }], recurs: [] }, '2027-01-20');
  assert.equal(plan.length, 12);
  assert.equal(plan[0].inst, 0);        // ocak taksiti 15'inde, bugünden önce
  assert.equal(plan[1].inst, 200000);
  assert.equal(plan[6].inst, 0);
  assert.equal(plan[0].bill, 10000);
});
