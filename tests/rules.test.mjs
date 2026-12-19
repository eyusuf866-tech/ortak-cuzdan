// Firestore kural testleri (Firebase Emulator, iki kullanıcı + yabancı).
// Çalıştırma: npm i -D firebase@12 @firebase/rules-unit-testing firebase-tools && npx firebase emulators:exec --only firestore --project demo-cuzdan "node --test tests/rules.test.mjs"
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, updateDoc, deleteDoc, getDocs, collection, increment } from 'firebase/firestore';
import { readFileSync } from 'fs';
import test from 'node:test';

const env = await initializeTestEnvironment({ projectId: 'demo-cuzdan', firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8').replace("'ilk@ornek.com', 'ikinci@ornek.com'", "'yusuf@test.com', 'selcan@test.com'"), host: '127.0.0.1', port: 8085 } });
const Y = env.authenticatedContext('uidY', { email: 'yusuf@test.com' }).firestore();
const Sel = env.authenticatedContext('uidS', { email: 'Selcan@Test.com' }).firestore();
const X = env.authenticatedContext('uidX', { email: 'yabanci@test.com' }).firestore();
const anon = env.unauthenticatedContext().firestore();
const tx = (by, extra = {}) => ({ type: 'expense', k: 185000, date: '2026-12-19', by, rev: 1, ...extra });
const now = Date.now();

test('üye ortak işlem ekler, eşi görür ve düzenler', async () => {
  await assertSucceeds(setDoc(doc(Y, 'tx/t1'), tx('uidY')));
  await assertSucceeds(getDoc(doc(Sel, 'tx/t1')));
  await assertSucceeds(updateDoc(doc(Sel, 'tx/t1'), { k: 190000, rev: increment(1) }));
});
test('başkası adına kayıt oluşturulamaz, sahibi değiştirilemez', async () => {
  await assertFails(setDoc(doc(Y, 'tx/t2'), tx('uidS')));
  await assertFails(updateDoc(doc(Sel, 'tx/t1'), { by: 'uidS' }));
});
test('geçersiz tutar / tür reddedilir', async () => {
  await assertFails(setDoc(doc(Y, 'tx/t3'), tx('uidY', { k: 18.5 })));
  await assertFails(setDoc(doc(Y, 'tx/t4'), tx('uidY', { k: 0 })));
  await assertFails(setDoc(doc(Y, 'tx/t5'), tx('uidY', { k: '1850' })));
  await assertFails(setDoc(doc(Y, 'tx/t6'), tx('uidY', { type: 'hack' })));
});
test('yabancı ve oturumsuz kullanıcı hiçbir şeye erişemez', async () => {
  await assertFails(getDoc(doc(X, 'tx/t1')));
  await assertFails(setDoc(doc(X, 'items/i1'), { name: 'x' }));
  await assertFails(getDoc(doc(anon, 'tx/t1')));
  await assertFails(getDocs(collection(X, 'expenses')));
});
test('gizli kayıtları yalnız sahibi görür', async () => {
  await assertSucceeds(setDoc(doc(Y, 'users/uidY/tx/p1'), tx('uidY')));
  await assertFails(getDoc(doc(Sel, 'users/uidY/tx/p1')));
  await assertFails(getDocs(collection(Sel, 'users/uidY/tx')));
  await assertFails(setDoc(doc(Sel, 'users/uidY'), { favs: [] }));
  await assertSucceeds(setDoc(doc(Sel, 'users/uidS'), { favs: [] }));
});
test('silme: yalnız 30 gün çöp kutusunda kalmış kayıt kalıcı silinir', async () => {
  await assertFails(deleteDoc(doc(Y, 'tx/t1')));
  await assertSucceeds(updateDoc(doc(Y, 'tx/t1'), { deleted: true, deletedAt: now }));
  await assertFails(deleteDoc(doc(Y, 'tx/t1')));
  await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), 'tx/old'), tx('uidY', { deleted: true, deletedAt: now - 31 * 864e5 })); });
  await assertSucceeds(deleteDoc(doc(Sel, 'tx/old')));
  await assertSucceeds(setDoc(doc(Y, 'items/i2'), { name: 'süt', by: 'uidY' }));
  await assertFails(deleteDoc(doc(Y, 'items/i2')));
});
test('eski sürüm kayıtları (expenses, items, people) çalışmaya devam eder', async () => {
  await env.withSecurityRulesDisabled(async c => { await setDoc(doc(c.firestore(), 'expenses/e1'), { amount: 1850, cat: 'Market', by: 'uidS', shared: true, date: '2026-11-02', at: now }); });
  await assertSucceeds(getDoc(doc(Y, 'expenses/e1')));
  await assertSucceeds(updateDoc(doc(Y, 'expenses/e1'), { note: 'düzeltildi' }));
  await assertSucceeds(setDoc(doc(Y, 'people/uidY'), { name: 'Yusuf' }));
  await assertFails(setDoc(doc(Y, 'people/uidS'), { name: 'X' }));
  await assertSucceeds(getDoc(doc(Y, 'people/uidS')));
});
test('geçmiş yalnız eklenir; ayarlar ortak', async () => {
  await assertSucceeds(setDoc(doc(Y, 'history/h1'), { by: 'uidY', at: now, path: 'tx', action: 'create' }));
  await assertFails(setDoc(doc(Y, 'history/h2'), { by: 'uidS', at: now }));
  await assertFails(updateDoc(doc(Y, 'history/h1'), { action: 'x' }));
  await assertFails(deleteDoc(doc(Y, 'history/h1')));
  await assertSucceeds(setDoc(doc(Sel, 'household/main'), { splitMode: 'half' }, { merge: true }));
  await assertFails(setDoc(doc(Sel, 'household/other'), { a: 1 }));
  await assertFails(setDoc(doc(Y, 'baska/k1'), { a: 1 }));
});
test('yedekten geri yükleme: eşin kaydı geri yükleyen işaretiyle eklenebilir', async () => {
  await assertSucceeds(setDoc(doc(Y, 'tx/r1'), tx('uidS', { restoredBy: 'uidY' }), { merge: true }));
});
test.after(() => env.cleanup());
