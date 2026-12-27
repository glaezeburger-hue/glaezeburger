import { posApi } from '@/api/endpoints';
import { ApiError } from '@/api/client';
import { reportNetworkFailure } from '@/lib/network';
import { useUiStore } from '@/stores/uiStore';
import type {
  CheckoutPayload,
  PaymentMethod,
  PosBootstrapPayload,
  ReceiptPayload,
} from '@/types/api';
import { db, type OfflineOrderRecord } from './schema';

const STUCK_SYNC_MS = 60_000;
const BACKOFF_STEPS_MS = [5_000, 15_000, 45_000, 120_000, 300_000];
const LOCK_NAME = 'glaeze-offline-sync';

let inMemorySyncLock = false;
let backoffTimer: ReturnType<typeof setTimeout> | null = null;

function getBackoffMs(retryCount: number): number {
  const idx = Math.min(Math.max(0, retryCount - 1), BACKOFF_STEPS_MS.length - 1);
  return BACKOFF_STEPS_MS[idx];
}

export async function cacheBootstrapData(
  branchId: number,
  payload: PosBootstrapPayload,
  etag: string | null
) {
  await db.transaction('rw', db.products, db.categories, db.rawMaterials, db.meta, async () => {
    await db.products.where('branch_id').equals(branchId).delete();
    await db.products.bulkPut(payload.products);
    await db.categories.clear();
    await db.categories.bulkPut(payload.categories);
    await db.rawMaterials.where('branch_id').equals(branchId).delete();
    await db.rawMaterials.bulkPut(payload.raw_materials);
    await db.meta.put({
      key: `bootstrap_branch_${branchId}`,
      value: {
        etag,
        sync_timestamp: payload.sync_timestamp,
        catalog_version: payload.catalog_version,
        branch: payload.branch,
        settings: payload.settings,
        active_shift: payload.active_shift,
      },
      updatedAt: new Date().toISOString(),
    });
  });
}

export async function enqueueOfflineOrder(params: {
  branchId: number;
  branchCode?: string | null;
  shiftId?: number | null;
  localInvoice: string;
  payload: CheckoutPayload;
  summaryTotal: number;
  summaryItems: number;
  summaryPaymentMethod: PaymentMethod | string;
  customerName: string;
  receiptSnapshot?: ReceiptPayload | null;
}): Promise<OfflineOrderRecord> {
  const now = new Date().toISOString();
  const record: OfflineOrderRecord = {
    idempotencyKey: params.payload.idempotency_key,
    clientCreatedAt: params.payload.client_created_at,
    branchId: params.branchId,
    branchCode: params.branchCode ?? null,
    shiftId: params.shiftId ?? null,
    localInvoice: params.localInvoice,
    payload: params.payload,
    summaryTotal: params.summaryTotal,
    summaryItems: params.summaryItems,
    summaryPaymentMethod: params.summaryPaymentMethod,
    customerName: params.customerName || 'Pelanggan',
    receiptSnapshot: params.receiptSnapshot ?? null,
    status: 'pending',
    errorMessage: null,
    serverInvoice: null,
    retryCount: 0,
    nextRetryAt: null,
    syncStartedAt: null,
    lastAttemptAt: null,
    createdAt: now,
    updatedAt: now,
  };
  await db.offlineOrders.put(record);
  return record;
}

/**
 * Safely cancel/delete an offline order that has NOT yet synced to the server.
 * Removing it automatically releases its temporary local stock reservation.
 */
export async function cancelOfflineOrder(
  idempotencyKey: string
): Promise<{ success: boolean; reason?: string }> {
  const existing = await db.offlineOrders.get(idempotencyKey);
  if (!existing) {
    return { success: false, reason: 'Order offline tidak ditemukan.' };
  }
  if (existing.status === 'synced') {
    return { success: false, reason: 'Order sudah tersinkron ke server dan tidak bisa dibatalkan dari antrean offline.' };
  }
  if (existing.status === 'syncing') {
    return { success: false, reason: 'Order sedang dikirim ke server. Tunggu beberapa detik lalu coba lagi.' };
  }
  await db.offlineOrders.delete(idempotencyKey);
  return { success: true };
}

/** Reset a failed/conflict offline order back to pending so it can be retried. */
export async function retryOfflineOrder(idempotencyKey: string): Promise<void> {
  const existing = await db.offlineOrders.get(idempotencyKey);
  if (!existing || existing.status === 'synced') return;
  await db.offlineOrders.update(idempotencyKey, {
    status: 'pending',
    nextRetryAt: null,
    syncStartedAt: null,
    updatedAt: new Date().toISOString(),
  });
}

/** Recover orders left stuck in 'syncing' (e.g. tab closed, crash, or battery died mid-request). */
export async function recoverStuckSyncingOrders(staleMs = STUCK_SYNC_MS): Promise<number> {
  const syncingRows = await db.offlineOrders.where('status').equals('syncing').toArray();
  const nowMs = Date.now();
  let recovered = 0;

  for (const row of syncingRows) {
    const startedMs = row.syncStartedAt
      ? new Date(row.syncStartedAt).getTime()
      : new Date(row.updatedAt).getTime();
    if (!Number.isFinite(startedMs) || nowMs - startedMs >= staleMs) {
      await db.offlineOrders.update(row.idempotencyKey, {
        status: 'pending',
        syncStartedAt: null,
        updatedAt: new Date().toISOString(),
      });
      recovered++;
    }
  }
  return recovered;
}

export interface SyncQueueResult {
  synced: number;
  failed: number;
  authPaused: boolean;
  remainingPending: number;
  nextRetryMs: number | null;
}

async function runSyncCore(options?: {
  force?: boolean;
  onProgress?: (res: SyncQueueResult) => void;
}): Promise<SyncQueueResult> {
  const result: SyncQueueResult = {
    synced: 0,
    failed: 0,
    authPaused: false,
    remainingPending: 0,
    nextRetryMs: null,
  };

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return result;
  }

  await recoverStuckSyncingOrders();

  const nowMs = Date.now();
  const pending = await db.offlineOrders
    .where('status')
    .anyOf(['pending'])
    .sortBy('createdAt');

  for (const order of pending) {
    if (!options?.force && order.nextRetryAt) {
      const nextMs = new Date(order.nextRetryAt).getTime();
      if (Number.isFinite(nextMs) && nextMs > nowMs) {
        const wait = nextMs - nowMs;
        result.nextRetryMs = result.nextRetryMs === null ? wait : Math.min(result.nextRetryMs, wait);
        continue;
      }
    }

    const attemptIso = new Date().toISOString();
    await db.offlineOrders.update(order.idempotencyKey, {
      status: 'syncing',
      syncStartedAt: attemptIso,
      lastAttemptAt: attemptIso,
      updatedAt: attemptIso,
    });

    try {
      // Pin X-Branch-Id to the order's original branchId (prevents cross-branch leakage!)
      const res = await posApi.checkout(order.payload, {
        branchId: order.branchId,
        timeoutMs: 10_000,
        skipAuthRedirect: true,
      });

      useUiStore.getState().setSyncAuthPaused(false);
      useUiStore.getState().setNetworkState('online', new Date().toISOString());

      const updatedReceipt = order.receiptSnapshot
        ? {
            ...order.receiptSnapshot,
            server_invoice: res.data.invoice_number,
            local_invoice: order.localInvoice ?? order.receiptSnapshot.local_invoice ?? null,
            is_offline_temp: false,
          }
        : order.receiptSnapshot;

      await db.offlineOrders.update(order.idempotencyKey, {
        status: 'synced',
        serverInvoice: res.data.invoice_number,
        receiptSnapshot: updatedReceipt,
        errorMessage: null,
        nextRetryAt: null,
        syncStartedAt: null,
        updatedAt: new Date().toISOString(),
      });
      result.synced++;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        // Pause safely without losing offline orders or logging user out harshly
        await db.offlineOrders.update(order.idempotencyKey, {
          status: 'pending',
          syncStartedAt: null,
          errorMessage: 'Sesi login berakhir — masuk kembali untuk melanjutkan sinkronisasi.',
          updatedAt: new Date().toISOString(),
        });
        result.authPaused = true;
        useUiStore.getState().setSyncAuthPaused(true);
        break;
      } else if (err instanceof ApiError && err.status === 409) {
        await db.offlineOrders.update(order.idempotencyKey, {
          status: 'conflict',
          syncStartedAt: null,
          nextRetryAt: null,
          errorMessage: err.message,
          retryCount: order.retryCount + 1,
          updatedAt: new Date().toISOString(),
        });
        result.failed++;
      } else if (err instanceof ApiError && err.status === 422) {
        await db.offlineOrders.update(order.idempotencyKey, {
          status: 'failed',
          syncStartedAt: null,
          nextRetryAt: null,
          errorMessage: err.message,
          retryCount: order.retryCount + 1,
          updatedAt: new Date().toISOString(),
        });
        result.failed++;
      } else {
        // Network / timeout / 5xx error -> exponential backoff
        const nextRetryCount = order.retryCount + 1;
        const backoffMs = getBackoffMs(nextRetryCount);
        const nextRetryIso = new Date(Date.now() + backoffMs).toISOString();
        await db.offlineOrders.update(order.idempotencyKey, {
          status: 'pending',
          syncStartedAt: null,
          nextRetryAt: nextRetryIso,
          errorMessage:
            err instanceof Error ? err.message : 'Koneksi terputus saat sinkronisasi.',
          retryCount: nextRetryCount,
          updatedAt: new Date().toISOString(),
        });
        result.nextRetryMs =
          result.nextRetryMs === null ? backoffMs : Math.min(result.nextRetryMs, backoffMs);
        reportNetworkFailure();
        break;
      }
    }
  }

  result.remainingPending = await db.offlineOrders.where('status').equals('pending').count();

  if (result.synced > 0 || result.failed > 0 || result.authPaused) {
    options?.onProgress?.(result);
  }
  return result;
}

/**
 * Cross-tab locked sync runner.
 * Uses Web Locks API (`navigator.locks`) when available, falling back to an in-memory lock.
 */
export async function syncOfflineQueue(
  onProgress?: (res: SyncQueueResult) => void,
  options?: { force?: boolean }
): Promise<SyncQueueResult> {
  const empty: SyncQueueResult = {
    synced: 0,
    failed: 0,
    authPaused: false,
    remainingPending: 0,
    nextRetryMs: null,
  };

  if (typeof navigator !== 'undefined' && 'locks' in navigator && navigator.locks?.request) {
    let outcome = empty;
    await navigator.locks.request(LOCK_NAME, { ifAvailable: true }, async (lock) => {
      if (!lock) return;
      outcome = await runSyncCore({ force: options?.force, onProgress });
    });
    return outcome;
  }

  if (inMemorySyncLock) {
    return empty;
  }
  inMemorySyncLock = true;
  try {
    return await runSyncCore({ force: options?.force, onProgress });
  } finally {
    inMemorySyncLock = false;
  }
}

export function scheduleNextBackoffSync(
  onProgress?: (res: SyncQueueResult) => void,
  delayMs?: number | null
): void {
  if (backoffTimer) {
    clearTimeout(backoffTimer);
    backoffTimer = null;
  }
  if (!delayMs || delayMs <= 0) return;

  backoffTimer = setTimeout(async () => {
    backoffTimer = null;
    if (typeof document !== 'undefined' && document.hidden) return;
    const res = await syncOfflineQueue(onProgress);
    if (res.remainingPending > 0 && !res.authPaused) {
      scheduleNextBackoffSync(onProgress, res.nextRetryMs ?? 30_000);
    }
  }, delayMs);
}

export function clearBackoffTimer(): void {
  if (backoffTimer) {
    clearTimeout(backoffTimer);
    backoffTimer = null;
  }
}

/** Human-readable Indonesian label for offline order status. */
export function translateOfflineStatus(status: string): string {
  switch (status) {
    case 'pending':
      return 'Menunggu';
    case 'syncing':
      return 'Mengirim';
    case 'synced':
      return 'Tersinkron';
    case 'conflict':
      return 'Konflik';
    case 'failed':
      return 'Gagal';
    default:
      return status;
  }
}

/** Auto-prune synced offline order logs older than N days to keep IndexedDB lean. */
export async function pruneSyncedOfflineOrders(olderThanDays = 7): Promise<number> {
  const cutoffMs = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
  const syncedRows = await db.offlineOrders.where('status').equals('synced').toArray();
  const keysToDelete = syncedRows
    .filter((row) => {
      const ts = new Date(row.updatedAt || row.createdAt).getTime();
      return Number.isFinite(ts) && ts < cutoffMs;
    })
    .map((row) => row.idempotencyKey);

  if (keysToDelete.length > 0) {
    await db.offlineOrders.bulkDelete(keysToDelete);
  }
  return keysToDelete.length;
}

/** Clear all already-synced records from local IndexedDB history. */
export async function clearAllSyncedOfflineOrders(): Promise<number> {
  const syncedKeys = await db.offlineOrders.where('status').equals('synced').primaryKeys();
  if (syncedKeys.length > 0) {
    await db.offlineOrders.bulkDelete(syncedKeys);
  }
  return syncedKeys.length;
}
