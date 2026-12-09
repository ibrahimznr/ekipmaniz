/**
 * Sync Engine — Çevrimdışı kuyruktaki op'ları /api/sync/batch endpoint'ine push eder.
 *
 * Kullanım:
 *   startSyncEngine();         // App mount olduğunda bir kere çağırılır.
 *   subscribe(fn)              // UI banner state güncellemesi için abone ol.
 *   triggerSync()              // Elle sync başlatmak istersen.
 */

import axios from 'axios';
import {
  getPendingOps, removeOp, markFailed, countPendingOps, resetAuthBackoffForCurrentUser,
  getPendingFilesForOp, removePendingFile, updateOpData, cakismaliKayitAnahtarlari,
} from './offlineDB';
import { aktifSahip } from './oturumSahibi';
import { oturumSuresiDoldu } from './oturumTemizligi';

const API = process.env.REACT_APP_BACKEND_URL;
const BATCH_SIZE = 100;

// State: { online, syncing, pendingCount, lastSyncAt, lastError }
const state = {
  online: (typeof navigator !== 'undefined') ? navigator.onLine : true,
  syncing: false,
  pendingCount: 0,
  lastSyncAt: null,
  lastError: null,
};

const listeners = new Set();

function notify() {
  listeners.forEach((fn) => {
    try { fn({ ...state }); } catch (_e) { /* ignore */ }
  });
}

export function subscribe(fn) {
  listeners.add(fn);
  fn({ ...state }); // initial push
  return () => listeners.delete(fn);
}

export async function refreshPendingCount() {
  state.pendingCount = await countPendingOps();
  notify();
}

async function pingServer() {
  try {
    const token = localStorage.getItem('token');
    if (!token) return null; // henüz login değil → online state'i değiştirme
    await axios.get(`${API}/api/sync/ping`, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 5000,
    });
    return true;
  } catch (_e) {
    if (_e?.response?.status === 401) {
      oturumSuresiDoldu(); // kuyruk korunur
      return null;
    }
    return false;
  }
}

/**
 * Op'a bağlı bekleyen dosyaları yükle; dönen {url, storage_path} op.data[field]'a eklenir.
 * Dönüş: 'ok' (dosya yok / hepsi yüklendi), 'network' (ağ hatası → op bu tur gönderilmez),
 * '401', ya da { invalid: mesaj } (sunucu dosyayı reddetti → op başarısız işaretlenir).
 */
async function bekleyenDosyalariYukle(op, token) {
  let dosyalar;
  try { dosyalar = await getPendingFilesForOp(op.op_id); } catch { return 'ok'; }
  if (!dosyalar.length) return 'ok';
  let data = { ...(op.data || {}) };
  for (const f of dosyalar) {
    try {
      const fd = new FormData();
      fd.append('file', f.blob, f.name || 'dosya');
      const url = f.upload_url.startsWith('http') ? f.upload_url : `${API}/api${f.upload_url}`;
      const r = await axios.post(url, fd, { headers: { Authorization: `Bearer ${token}` }, timeout: 60000 });
      data = { ...data, [f.field]: [...(data[f.field] || []), { ...(f.meta || {}), ...(r.data || {}) }] };
      await updateOpData(op.op_id, data); // yüklenen dosya tekrar yüklenmesin
      await removePendingFile(f.file_id);
    } catch (err) {
      const st = err?.response?.status;
      if (!st) return 'network';
      if (st === 401) return '401';
      return { invalid: `Dosya yüklenemedi (${st}): ${err?.response?.data?.detail || f.name}` };
    }
  }
  op.data = data;
  return 'ok';
}

/**
 * Yalnızca dosya yükleyen istemci işlemleri (sunucuya /sync/batch ile gitmez). Ör. rapor medyası:
 * /upload/{rapor_id} raporun sunucuda olmasını ister, bu yüzden aynı raporun kuyruktaki
 * oluşturma/güncelleme işlemi gönderildikten SONRA yüklenir.
 */
const YALNIZ_DOSYA = new Set(['rapor_medya']);
const UST_KAYIT = { rapor_medya: { entity: 'raporlar', alan: 'rapor_id' } };

async function yalnizDosyaIslemleri(token, oturumAyni) {
  const now = Date.now();
  const tumu = await getPendingOps();
  const islemler = tumu.filter((op) => YALNIZ_DOSYA.has(op.entity) && op.status === 'pending' &&
    (!op.next_retry_at || new Date(op.next_retry_at).getTime() <= now));
  for (const op of islemler) {
    if (!oturumAyni()) break;
    const ust = UST_KAYIT[op.entity];
    const ustId = op.data?.[ust.alan];
    // Üst kayıt henüz gönderilmedi (ya da çakışmada bekliyor) → sonraki tura kalır
    if (tumu.some((o) => o.entity === ust.entity && o.data?.id === ustId)) continue;
    const sonuc = await bekleyenDosyalariYukle(op, token);
    if (sonuc === 'ok') {
      await removeOp(op.op_id);
    } else if (sonuc === 'network') {
      try { const { scheduleBackoff } = await import('./offlineDB'); await scheduleBackoff(op.op_id, 'dosya yüklenemedi (ağ)'); } catch {}
    } else if (sonuc === '401') {
      state.lastError = '401 — tekrar giriş gerekli';
      oturumSuresiDoldu();
      return;
    } else {
      await markFailed(op.op_id, sonuc.invalid, 'invalid');
    }
  }
}

async function runSync() {
  if (state.syncing) return;
  if (!state.online) return;

  const token = localStorage.getItem('token');
  if (!token) return;
  // Kuyruk yalnızca o anki kullanıcınındır (getPendingOps sahibe göre süzer); başka kullanıcının
  // op'u bu token'la ASLA gönderilmez. Tur sırasında oturum değişirse durulur.
  const sahip = aktifSahip();
  if (!sahip) return;
  const oturumAyni = () => {
    const s = aktifSahip();
    return !!s && s.user_id === sahip.user_id && localStorage.getItem('token') === token;
  };

  // Sunucuyla gerçekten konuşabiliyor muyuz?
  const canReach = await pingServer();
  if (canReach === false) {
    // navigator.onLine=true olsa da gerçek bağlantı yok
    state.online = false;
    notify();
    return;
  }
  if (canReach === null) return; // login değil

  const pending = await getPendingOps();
  if (pending.length === 0) {
    state.pendingCount = 0;
    notify();
    return;
  }

  state.syncing = true;
  state.pendingCount = pending.length;
  state.lastError = null;
  notify();

  // Yalnız tekrar denenebilir op'ları seç (failed/conflict/forbidden/invalid → atla; next_retry_at geleceğe set ise atla)
  const now = Date.now();
  // Çakışması çözülmemiş bir kayda ait sonraki işlemler de bekler; diğer kayıtlar gönderilmeye devam eder
  const cakismali = cakismaliKayitAnahtarlari(pending);
  const retryable = pending.filter((op) =>
    (op.status === 'pending') && !YALNIZ_DOSYA.has(op.entity) &&
    !(op.data?.id && cakismali.has(`${op.entity}|${op.data.id}`)) &&
    (!op.next_retry_at || new Date(op.next_retry_at).getTime() <= now)
  );
  if (retryable.length === 0) {
    try { await yalnizDosyaIslemleri(token, oturumAyni); } catch { /* sonraki turda */ }
    state.syncing = false;
    state.pendingCount = await countPendingOps();
    notify();
    return;
  }

  let cakismaVar = false;
  try {
    for (let i = 0; i < retryable.length; i += BATCH_SIZE) {
      if (!oturumAyni()) break;
      const aday = retryable.slice(i, i + BATCH_SIZE).filter((op) => String(op.user_id) === sahip.user_id);
      // Fotoğraflı op'lar: önce dosyalar yüklenir; yüklenemeyen op bu turda gönderilmez
      const batch = [];
      for (const op of aday) {
        const sonuc = await bekleyenDosyalariYukle(op, token);
        if (sonuc === 'ok') batch.push(op);
        else if (sonuc === 'network') {
          try { const { scheduleBackoff } = await import('./offlineDB'); await scheduleBackoff(op.op_id, 'dosya yüklenemedi (ağ)'); } catch {}
        } else if (sonuc === '401') {
          state.lastError = '401 — tekrar giriş gerekli';
          oturumSuresiDoldu();
          throw new Error('401');
        } else {
          await markFailed(op.op_id, sonuc.invalid, 'invalid');
        }
      }
      if (batch.length === 0) continue;
      // İşaretle
      try {
        const { markSyncing } = await import('./offlineDB');
        for (const op of batch) await markSyncing(op.op_id);
      } catch {}
      const payload = {
        operations: batch.map((op) => ({
          op_id: op.op_id,
          entity: op.entity,
          action: op.action,
          data: op.data,
          base_updated_at: op.base_updated_at ?? null,
          force: !!op.force,
          client_ts: op.client_ts,
          owner_user_id: op.user_id, // sunucu, oturumdaki kullanıcıyla eşleşmezse reddeder
        })),
      };
      let resp;
      try {
        resp = await axios.post(`${API}/api/sync/batch`, payload, {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 60000,
        });
      } catch (err) {
        if (err?.response?.status === 401) {
          // Token süresi dolmuş: kuyruğu KORU (beklemeye almadan), girişe yönlendir;
          // aynı kullanıcı yeniden girince 'ekipmaniz:post-login' ile hemen gönderilir.
          state.lastError = '401 — tekrar giriş gerekli';
          try { await resetAuthBackoffForCurrentUser(batch.map((op) => op.op_id)); } catch {}
          oturumSuresiDoldu();
          throw err;
        }
        // Ağ hatası: backoff planla
        try {
          const { scheduleBackoff } = await import('./offlineDB');
          for (const op of batch) await scheduleBackoff(op.op_id, err?.message || 'network');
        } catch {}
        throw err;
      }
      const results = resp.data?.results || [];
      for (const r of results) {
        if (r.status === 'ok' || r.status === 'skipped') {
          await removeOp(r.op_id);
          try {
            // Gönderilen kaydın yerel kopyası silinir: sunucu artık doğru kaynaktır. Kopyayı 'synced'
            // olarak tutmak, sonradan başka yerde yapılan değişikliklerin üstüne eski veriyi yazıyordu.
            const { deleteLocalRecordsForOp } = await import('./offlineDB');
            await deleteLocalRecordsForOp(r.op_id);
          } catch { /* noop */ }
        } else {
          // conflict / forbidden / invalid / error → statüyü koru, retry yapma
          const kind = ['conflict', 'forbidden', 'invalid'].includes(r.status) ? r.status : 'failed';
          await markFailed(r.op_id, r.detail || r.status, kind, kind === 'conflict' ? (r.server_doc ?? null) : undefined);
          if (kind === 'conflict') cakismaVar = true;
        }
      }
    }
    // Kayıtları gönderilen dosya işlemleri (ör. rapor fotoğrafları) şimdi yüklenir
    if (oturumAyni()) await yalnizDosyaIslemleri(token, oturumAyni);
    state.lastSyncAt = new Date().toISOString();
    // Çakışma ekranı (CakismaCozucu) kendini açar
    if (cakismaVar && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('ekipmaniz:cakisma'));
    try { localStorage.setItem('ekipmaniz_last_sync', state.lastSyncAt); } catch {}
  } catch (err) {
    state.lastError = err?.message || 'Sync başarısız';
    // Retry sonraki online eventinde
  } finally {
    state.syncing = false;
    state.pendingCount = await countPendingOps();
    notify();
  }
}

let _started = false;
let _syncLockBusy = false;

async function runSyncWithLock() {
  if (_syncLockBusy) return;
  _syncLockBusy = true;
  try {
    if (navigator?.locks?.request) {
      await navigator.locks.request('ekipmaniz-sync', { ifAvailable: true }, async (lock) => {
        if (!lock) return; // başka sekme çalışıyor
        await runSync();
      });
    } else {
      await runSync();
    }
  } finally {
    _syncLockBusy = false;
  }
}

export function startSyncEngine() {
  if (_started) return;
  _started = true;

  // Uygulama açılışında stale 'syncing' op'ları pending'e çevir
  import('./offlineDB').then(({ recoverStaleSyncing }) => recoverStaleSyncing?.()).catch(() => {});

  const onOnline = async () => {
    state.online = true;
    notify();
    setTimeout(runSyncWithLock, 800);
  };
  const onOffline = () => {
    state.online = false;
    notify();
  };
  const onVisibility = () => {
    if (document.visibilityState === 'visible' && state.online) {
      runSyncWithLock();
    }
  };
  const onAuth = async () => {
    // Kullanıcı yeniden giriş yaptı: 401 yüzünden bekleyen op'ları hemen denenebilir yap
    try { await resetAuthBackoffForCurrentUser(); } catch {}
    refreshPendingCount();
    setTimeout(runSyncWithLock, 500);
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('ekipmaniz:post-login', onAuth);
    // Çıkış / oturum sonu: sayaç artık yalnızca (olmayan) yeni sahibin kuyruğunu gösterir
    window.addEventListener('ekipmaniz:auth-expired', () => { refreshPendingCount(); });
    window.addEventListener('ekipmaniz:logout', () => { refreshPendingCount(); });
  }

  // Initial state + pending sayısı
  refreshPendingCount();
  if (state.online) {
    setTimeout(runSyncWithLock, 1500);
  }

  // Periyodik ping + sync (5 dk)
  setInterval(async () => {
    if (state.syncing) return;
    const reachable = await pingServer();
    if (reachable === null) return;
    if (reachable !== state.online) {
      state.online = reachable;
      notify();
    }
    if (state.online) runSyncWithLock();
  }, 5 * 60 * 1000);
}

// triggerSync public API, artık locked runner'ı kullanır
export async function triggerSync() {
  return runSyncWithLock();
}
