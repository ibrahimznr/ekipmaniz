/**
 * Sync Engine — Çevrimdışı kuyruktaki op'ları /api/sync/batch endpoint'ine push eder.
 *
 * Kullanım:
 *   startSyncEngine();         // App mount olduğunda bir kere çağırılır.
 *   subscribe(fn)              // UI banner state güncellemesi için abone ol.
 *   triggerSync()              // Elle sync başlatmak istersen.
 */

import axios from 'axios';
import { getPendingOps, removeOp, markFailed, countPendingOps } from './offlineDB';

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
    return false;
  }
}

async function runSync() {
  if (state.syncing) return;
  if (!state.online) return;

  const token = localStorage.getItem('token');
  if (!token) return;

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
  const retryable = pending.filter((op) =>
    (op.status === 'pending') &&
    (!op.next_retry_at || new Date(op.next_retry_at).getTime() <= now)
  );
  if (retryable.length === 0) {
    state.syncing = false;
    notify();
    return;
  }

  try {
    for (let i = 0; i < retryable.length; i += BATCH_SIZE) {
      const batch = retryable.slice(i, i + BATCH_SIZE);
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
          base_updated_at: op.base_updated_at || null,
          force: !!op.force,
          client_ts: op.client_ts,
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
          // Token süresi dolmuş: kuyruğu KORU, sadece bu turu bırak.
          state.lastError = '401 — tekrar giriş gerekli';
          try { localStorage.removeItem('token'); } catch {}
          try { window.dispatchEvent(new CustomEvent('ekipmaniz:auth-expired', { detail: { pending: pending.length } })); } catch {}
          // Backoff — kullanıcı yeniden giriş yapınca yeniden çalışacak
          try {
            const { scheduleBackoff } = await import('./offlineDB');
            for (const op of batch) await scheduleBackoff(op.op_id, '401');
          } catch {}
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
            const { deleteLocalRecordsForOp, upsertLocalRecord } = await import('./offlineDB');
            await deleteLocalRecordsForOp(r.op_id);
            // server_doc'u readCache'e yansıt değil — basit tutalım; localRecords zaten temiz.
            if (r.server_doc) {
              // Gerçek sunucu değerlerini yerel kayıtlara yansıt
              try {
                await upsertLocalRecord({
                  entity: batch.find((b) => b.op_id === r.op_id)?.entity,
                  id: r.server_doc.id,
                  data: { ...r.server_doc, _synced: true },
                  op_id: r.op_id, status: 'synced',
                });
                // Yine de hemen sil; sadece UI bir refresh tetiklesin diye event at
              } catch {}
            }
          } catch { /* noop */ }
        } else {
          // conflict / forbidden / invalid / error → statüyü koru, retry yapma
          const kind = ['conflict', 'forbidden', 'invalid'].includes(r.status) ? r.status : 'failed';
          await markFailed(r.op_id, r.detail || r.status, kind);
        }
      }
    }
    state.lastSyncAt = new Date().toISOString();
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
  const onAuth = () => {
    // Kullanıcı yeniden giriş yaptı
    setTimeout(runSyncWithLock, 500);
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('ekipmaniz:post-login', onAuth);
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
