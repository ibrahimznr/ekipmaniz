/**
 * Çevrimdışı verinin sahibi: o anda giriş yapmış kullanıcı + firması.
 *
 * readCache, localRecords, pendingOps ve pendingFiles kayıtları bu ikiliyle damgalanır;
 * okuma ve senkronizasyon yalnızca damgası o anki sahiple eşleşen kayıtları kullanır.
 * Giriş yoksa (çıkış yapılmış / oturum süresi dolmuş) sahip `null`dır ve hiçbir kayıt dönmez.
 */
export function aktifSahip() {
  try {
    const u = JSON.parse(localStorage.getItem('user') || 'null');
    if (!u || !u.id) return null;
    return { user_id: String(u.id), firma: u.firma_adi || '' };
  } catch {
    return null;
  }
}

/** Kayıt o anki sahibe mi ait? Firma alanı olmayan (eski) kayıtlar eşleşmez. */
export function sahibeAit(kayit, sahip = aktifSahip()) {
  if (!sahip || !kayit) return false;
  return String(kayit.user_id || '') === sahip.user_id && (kayit.firma ?? null) === sahip.firma;
}

/**
 * Bekleyen işlem (pendingOps/pendingFiles) o anki kullanıcıya mı ait? Yalnızca kullanıcı kimliğine
 * bakılır: firma sunucuda zaten oturumdaki kullanıcıdan belirlenir (user_write_firma).
 */
export function kullaniciyaAit(kayit, sahip = aktifSahip()) {
  if (!sahip || !kayit) return false;
  return String(kayit.user_id || '') === sahip.user_id;
}
