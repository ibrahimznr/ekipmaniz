/**
 * İstemci tarafı izin kontrolü — yalnızca arayüzde göster/gizle için.
 * Asıl yetki denetimi backend'de (services/permissions.py has_permission) yapılır;
 * buradaki mantık onunla aynıdır: admin her zaman; diğerleri girişte gelen birleşik
 * `user.permissions` (varsayılanlar + kullanıcıya özel) değerine göre.
 */
export const aktifKullanici = () => {
  try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; }
};

export const izinVar = (user, anahtar) => {
  if (!user) return false;
  if (user.role === 'admin') return true;
  if (!anahtar) return true;
  return !!(user.permissions && user.permissions[anahtar]);
};

export const panoErisimi = (user) => user?.role === 'admin' || user?.role === 'inspector';
