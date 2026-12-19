// Firebase bağlantısı ve veri işlemleri (çevrimdışı kuyruk, eşitleme durumu, geçmiş, çöp kutusu)
import { initializeApp } from '../lib/firebase-app.js';
import { getAuth, setPersistence, indexedDBLocalPersistence, browserLocalPersistence, connectAuthEmulator } from '../lib/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache, doc, collection,
  setDoc, updateDoc, deleteDoc, onSnapshot, writeBatch, increment, deleteField, getDocs, query, where, connectFirestoreEmulator,
} from '../lib/firebase-firestore.js';
import { firebaseConfig } from '../config.js';
import { uid as newId } from './ui.js';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Oturum cihazda saklanır: "Çıkış yap"a basılana kadar açık kalır.
setPersistence(auth, indexedDBLocalPersistence).catch(() => setPersistence(auth, browserLocalPersistence).catch(() => { }));

let fs;
try { fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
catch { fs = initializeFirestore(app, { localCache: memoryLocalCache() }); }
export const db = fs;
// Yalnız geliştirme: yerel bilgisayarda ?emu=1 ile açılırsa Firebase Emulator'a bağlanır (canlı sitede devre dışı)
const EMU = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).get('emu') === '1';
if (EMU) { connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); connectFirestoreEmulator(fs, '127.0.0.1', 8085); }

let ME = null;
export const setMe = u => { ME = u; };
export const me = () => ME;

// ---------- Eşitleme durumu ----------
const pending = {}; const cacheOnly = {};
const syncListeners = new Set();
let lastError = null;
export const onSync = fn => { syncListeners.add(fn); return () => syncListeners.delete(fn); };
export function syncState() {
  const p = Object.values(pending).reduce((a, b) => a + b, 0);
  const online = navigator.onLine !== false;
  const cached = Object.values(cacheOnly).some(Boolean);
  return { pending: p, online, cached, error: lastError, state: !online ? 'offline' : p ? 'syncing' : cached ? 'connecting' : 'synced' };
}
const emitSync = () => syncListeners.forEach(f => f(syncState()));
addEventListener('online', emitSync); addEventListener('offline', emitSync);

let errorHandler = e => console.error(e);
export const onWriteError = fn => { errorHandler = fn; };
function track(p) { p.then(() => { lastError = null; emitSync(); }).catch(e => { lastError = e; emitSync(); errorHandler(e); }); }

/** Koleksiyona canlı abonelik. cb(docs, info) */
export function subscribe(path, cb, onErr) {
  return onSnapshot(collection(db, path), { includeMetadataChanges: true }, snap => {
    pending[path] = snap.docs.filter(d => d.metadata.hasPendingWrites).length;
    cacheOnly[path] = snap.metadata.fromCache;
    const changed = snap.docChanges().length > 0 || !subscribe.seen.has(path);
    subscribe.seen.add(path);
    if (changed) cb(snap.docs.map(d => ({ id: d.id, ...d.data(), _pending: d.metadata.hasPendingWrites })), { fromCache: snap.metadata.fromCache });
    emitSync();
  }, e => { lastError = e; emitSync(); onErr ? onErr(e) : console.error(path, e); });
}
subscribe.seen = new Set();
export function subscribeDoc(path, cb, onErr) {
  return onSnapshot(doc(db, path), snap => cb(snap.exists() ? snap.data() : null, { fromCache: snap.metadata.fromCache }), e => { lastError = e; emitSync(); onErr ? onErr(e) : console.error(path, e); });
}
export const resetSeen = () => { subscribe.seen.clear(); Object.keys(pending).forEach(k => delete pending[k]); Object.keys(cacheOnly).forEach(k => delete cacheOnly[k]); };

// ---------- Yazma işlemleri ----------
const now = () => Date.now();
const strip = o => { if (!o) return null; const c = { ...o }; for (const k of Object.keys(c)) if (k.startsWith('_') || k === 'src' || k === 'private' || typeof c[k] === 'function') delete c[k]; delete c.id; return c; };
const clean = o => { const c = {}; for (const [k, v] of Object.entries(o)) if (v !== undefined) c[k] = v; return c; };

function history(path, id, action, before, after) {
  if (path.startsWith('users/') || path === 'history') return;
  const h = { path, ref: id, action, by: ME, at: now() };
  if (before) h.before = JSON.stringify(strip(before)).slice(0, 8000);
  if (after) h.after = JSON.stringify(strip(after)).slice(0, 8000);
  track(setDoc(doc(db, 'history', newId()), h));
}

/** Yeni belge. id verilirse (deterministik kimlik) aynı işlem ikinci kez oluşmaz. */
export function create(path, data, id = newId()) {
  const d = clean({ ...strip(data), by: ME, createdAt: now(), updatedAt: now(), updatedBy: ME, rev: 1 });
  track(setDoc(doc(db, path, id), d));
  history(path, id, 'create', null, d);
  return id;
}
/** Kısmi güncelleme: yalnız değişen alanlar yazılır (eş zamanlı düzenlemede veri kaybını önler) */
export function update(path, id, patch, before = null) {
  const p = clean({ ...patch, updatedAt: now(), updatedBy: ME, rev: increment(1) });
  track(updateDoc(doc(db, path, id), p));
  history(path, id, 'update', before, patch);
}
/** Belgenin yalnız verilen üst düzey alanlarını yazar (alanın içeriği tümüyle değiştirilir; diğer alanlar korunur) */
export function setFields(path, data) { const c = clean(data); track(setDoc(doc(db, path), c, { mergeFields: Object.keys(c) })); }
export function softDelete(path, id, before) {
  track(updateDoc(doc(db, path, id), { deleted: true, deletedAt: now(), deletedBy: ME, updatedAt: now(), updatedBy: ME, rev: increment(1) }));
  history(path, id, 'delete', before, null);
}
export function restore(path, id, before) {
  track(updateDoc(doc(db, path, id), { deleted: false, deletedAt: deleteField(), updatedAt: now(), updatedBy: ME, rev: increment(1) }));
  history(path, id, 'restore', before, null);
}
export function hardDelete(path, id) { track(deleteDoc(doc(db, path, id))); }

/** Toplu yazma: hepsi birlikte uygulanır ya da hiçbiri. ops: [{op:'set'|'update'|'create', path, id, data}] */
export function batch(ops) {
  const b = writeBatch(db);
  for (const o of ops) {
    const ref = doc(db, o.path, o.id);
    if (o.op === 'create') b.set(ref, clean({ ...strip(o.data), by: ME, createdAt: now(), updatedAt: now(), updatedBy: ME, rev: 1 }));
    else if (o.op === 'set') b.set(ref, clean(o.data), { merge: true });
    else b.update(ref, clean({ ...o.data, updatedAt: now(), updatedBy: ME, rev: increment(1) }));
  }
  track(b.commit());
  for (const o of ops) if (o.op !== 'set') history(o.path, o.id, o.op === 'create' ? 'create' : 'update', null, o.data);
}

/** 30 günü geçen çöp kutusu kayıtlarını kalıcı siler */
export function purgeTrash(path, docs) {
  const lim = now() - 30 * 86400000;
  for (const d of docs) if (d.deleted && d.deletedAt && d.deletedAt < lim) hardDelete(path, d.id);
}

export async function fetchHistory(limitDays = 90) {
  const since = now() - limitDays * 86400000;
  const snap = await getDocs(query(collection(db, 'history'), where('at', '>', since)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => b.at - a.at);
}
export async function fetchAll(path) {
  const snap = await getDocs(collection(db, path));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
export { newId };
