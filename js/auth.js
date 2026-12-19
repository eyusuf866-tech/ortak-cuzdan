// Giriş / çıkış
import { auth } from './firebase.js';
import { onAuthStateChanged, signInWithEmailAndPassword, sendPasswordResetEmail, signOut } from '../lib/firebase-auth.js';
import { $ } from './ui.js';

const ERR = {
  'auth/invalid-credential': 'E-posta ya da şifre hatalı.', 'auth/wrong-password': 'E-posta ya da şifre hatalı.',
  'auth/user-not-found': 'Bu e-postayla kayıtlı hesap yok.', 'auth/invalid-email': 'E-posta adresi geçersiz.',
  'auth/too-many-requests': 'Çok fazla deneme yapıldı. Biraz sonra tekrar deneyin.', 'auth/network-request-failed': 'İnternet bağlantısı yok.',
  'auth/user-disabled': 'Bu hesap devre dışı bırakılmış.',
};

export function initAuth(onUser) {
  const err = $('#lerr');
  $('#flogin').onsubmit = async e => {
    e.preventDefault(); err.textContent = '';
    const mail = $('#l-mail').value.trim(), pass = $('#l-pass').value;
    if (!mail || !pass) { err.textContent = 'E-posta ve şifrenizi yazın.'; return; }
    $('#l-go').disabled = true;
    try { await signInWithEmailAndPassword(auth, mail, pass); $('#l-pass').value = ''; }
    catch (x) { err.textContent = ERR[x.code] || 'Giriş yapılamadı.'; }
    finally { $('#l-go').disabled = false; }
  };
  $('#l-reset').onclick = async () => {
    const m = $('#l-mail').value.trim();
    if (!m) { err.textContent = 'Önce e-posta adresinizi yazın.'; $('#l-mail').focus(); return; }
    try { await sendPasswordResetEmail(auth, m); err.textContent = 'Şifre yenileme bağlantısı e-postanıza gönderildi.'; }
    catch (x) { err.textContent = ERR[x.code] || 'Gönderilemedi.'; }
  };
  onAuthStateChanged(auth, onUser);
}
export const logout = () => signOut(auth);
