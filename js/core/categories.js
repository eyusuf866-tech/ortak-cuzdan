// Varsayılan kategoriler. Kullanıcının değişiklikleri Firestore 'cats/{id}' belgelerinde tutulur
// ve varsayılanın üzerine yazılır; varsayılanlar veritabanına kopyalanmaz.
// fixed: sabit gider, need: zorunlu gider

const C = (id, name, icon, color, o = {}) => ({ id, name, icon, color, kind: 'expense', subs: [], fixed: false, need: false, ...o });

export const DEFAULT_CATS = [
  C('market', 'Market', 'cart', '#2f9e44', { need: true, subs: ['Gıda', 'Temizlik', 'Kişisel bakım', 'İçecek'] }),
  C('kira', 'Kira', 'home', '#5c5f66', { fixed: true, need: true }),
  C('aidat', 'Aidat', 'building', '#868e96', { fixed: true, need: true }),
  C('faturalar', 'Faturalar', 'bolt', '#f08c00', { fixed: true, need: true, subs: ['Elektrik', 'Su', 'Doğalgaz', 'İnternet', 'Telefon'] }),
  C('ev', 'Ev ihtiyaçları', 'box', '#1c7ed6', { need: true }),
  C('temizlik', 'Temizlik', 'sparkle', '#15aabf', { need: true }),
  C('mobilya', 'Mobilya ve dekorasyon', 'sofa', '#9c36b5'),
  C('ulasim', 'Ulaşım', 'bus', '#3b5bdb', { need: true, subs: ['Toplu taşıma', 'Taksi', 'Otopark', 'Köprü/Otoyol'] }),
  C('yakit', 'Yakıt', 'fuel', '#e8590c', { need: true }),
  C('arac', 'Araç bakım', 'wrench', '#495057'),
  C('restoran', 'Restoran', 'fork', '#e03131'),
  C('kahve', 'Kahve', 'cup', '#8d5524'),
  C('saglik', 'Sağlık', 'heart', '#c2255c', { need: true, subs: ['Doktor', 'İlaç', 'Diş', 'Sigorta'] }),
  C('giyim', 'Giyim', 'shirt', '#7048e8'),
  C('bakim', 'Kişisel bakım', 'drop', '#d6336c'),
  C('eglence', 'Eğlence', 'ticket', '#f59f00'),
  C('tatil', 'Tatil', 'plane', '#1098ad'),
  C('abonelik', 'Abonelikler', 'repeat', '#4263eb', { fixed: true }),
  C('evcil', 'Evcil hayvan', 'paw', '#a0522d', { need: true, subs: ['Mama', 'Kum', 'Veteriner', 'İlaç', 'Oyuncak', 'Aksesuar'] }),
  C('hediye', 'Hediye', 'gift', '#e64980'),
  C('egitim', 'Eğitim', 'book', '#0b7285'),
  C('teknoloji', 'Teknoloji', 'chip', '#364fc7'),
  C('diger', 'Diğer', 'dots', '#868e96'),
];

export const INCOME_CATS = [
  C('maas', 'Maaş', 'wallet', '#2f9e44', { kind: 'income' }),
  C('ek', 'Ek gelir', 'plus', '#37b24d', { kind: 'income' }),
  C('prim', 'Prim', 'star', '#f59f00', { kind: 'income' }),
  C('kiragelir', 'Kira geliri', 'home', '#1c7ed6', { kind: 'income' }),
  C('gelir-iade', 'İade', 'undo', '#15aabf', { kind: 'income' }),
  C('gelir-diger', 'Diğer gelir', 'dots', '#868e96', { kind: 'income' }),
];

// İlk sürümdeki kategori adlarının yeni kimliklere karşılığı (eski kayıtlar için)
export const LEGACY_MAP = {
  'Market': 'market', 'Fatura': 'faturalar', 'Kira': 'kira', 'Ulaşım': 'ulasim', 'Yemek': 'restoran',
  'Sağlık': 'saglik', 'Giyim': 'giyim', 'Ev': 'ev', 'Çocuk': 'cocuk', 'Eğlence': 'eglence', 'Diğer': 'diger',
};
export const LEGACY_EXTRA = [C('cocuk', 'Çocuk', 'smile', '#f76707')];

export const PALETTE = ['#e4002b', '#e8590c', '#f59f00', '#2f9e44', '#0ca678', '#1098ad', '#1c7ed6', '#3b5bdb', '#7048e8', '#9c36b5', '#c2255c', '#8d5524', '#495057', '#868e96'];

/** Varsayılanlar + kullanıcı belgeleri → birleşik liste */
export function mergeCats(stored = []) {
  const map = new Map();
  for (const c of [...DEFAULT_CATS, ...INCOME_CATS, ...LEGACY_EXTRA]) map.set(c.id, { ...c, builtin: true, archived: c.id === 'cocuk' });
  for (const s of stored) {
    if (!s || !s.id || s.deleted) continue;
    const base = map.get(s.id) || { kind: 'expense', subs: [], icon: 'dots', color: '#868e96' };
    map.set(s.id, { ...base, ...s, subs: s.subs || base.subs || [] });
  }
  return [...map.values()];
}
