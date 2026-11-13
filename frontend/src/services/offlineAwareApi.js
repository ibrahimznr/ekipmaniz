/**
 * OfflineAwareApi — Axios wrapper that queues writes when offline/unreachable.
 *
 * Amaç: Mevcut kod (POST/PUT/DELETE) internet olmadığında çökmesin, otomatik
 * olarak IndexedDB kuyruğuna eklensin ve UI kullanıcıya "kaydedildi (bekliyor)"
 * geri bildirimi versin.
 *
 * Kullanım örneği (Raporlar.js):
 *   await offlineAwareRequest({
 *     method: 'POST',
 *     url: `/api/raporlar`,
 *     data: raporData,
 *     entity: 'raporlar',
 *     action: 'create',
 *   });
 */

import axios from 'axios';
import { enqueueOp, refreshPendingCount } from './offlineDB';
import { triggerSync } from './syncEngine';

const API = process.env.REACT_APP_BACKEND_URL;

function isNetworkError(err) {
  if (!err) return false;
  if (err.code === 'ERR_NETWORK') return true;
  if (err.code === 'ECONNABORTED') return true;
  if (err.message && /network/i.test(err.message)) return true;
  if (!err.response) return true; // request never reached server
  return false;
}

/**
 * @param {Object} opts
 * @param {'POST'|'PUT'|'DELETE'} opts.method
 * @param {string} opts.url         - `/api/raporlar` veya `/api/raporlar/{id}`
 * @param {Object} [opts.data]      - request body
 * @param {'raporlar'|'metraj'|'iskele_bilesenleri'|'makineler'} opts.entity
 * @param {'create'|'update'|'delete'} opts.action
 */
export async function offlineAwareRequest({ method, url, data, entity, action, localId }) {
  const token = localStorage.getItem('token');
  const cfg = {
    method,
    url: url.startsWith('http') ? url : `${API}${url}`,
    data,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    timeout: 15000,
  };

  const writeLocal = async (op_id) => {
    try {
      const { upsertLocalRecord } = await import('./offlineDB');
      const id = localId || data?.id || op_id;
      await upsertLocalRecord({
        entity,
        id,
        data: action === 'delete' ? { ...data, id, _deleted: true } : { ...data, id },
        op_id,
        status: 'pending',
      });
    } catch { /* noop */ }
  };

  // Online değilse doğrudan kuyruğa
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const op = await enqueueOp({ entity, action, data });
    if (entity && action) await writeLocal(op.op_id);
    await refreshPendingCount();
    return { queued: true, op_id: op.op_id, status: 'queued' };
  }

  try {
    const resp = await axios(cfg);
    return { queued: false, data: resp.data, status: resp.status };
  } catch (err) {
    if (isNetworkError(err) && entity && action) {
      // Network kesildi → kuyruğa ekle
      const op = await enqueueOp({ entity, action, data });
      await writeLocal(op.op_id);
      await refreshPendingCount();
      // Arka planda sync dener (belki gerçekte yalnızca kısa kesinti oldu)
      setTimeout(triggerSync, 2000);
      return { queued: true, op_id: op.op_id, status: 'queued' };
    }
    throw err; // Sunucu döndüyse (4xx/5xx) normal hata olarak fırlat
  }
}
