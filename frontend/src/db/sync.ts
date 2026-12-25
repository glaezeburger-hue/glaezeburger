import { posApi } from '@/api/endpoints';
import { ApiError } from '@/api/client';
import type { CheckoutPayload, PosBootstrapPayload } from '@/types/api';
import { db, type OfflineOrderRecord } from './schema';

export async function cacheBootstrapData(branchId: number, payload: PosBootstrapPayload, etag: string | null) {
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
  payload: CheckoutPayload;
  summaryTotal: number;
  summaryItems: number;
  customerName: string;
}): Promise<OfflineOrderRecord> {
  const now = new Date().toISOString();
  const record: OfflineOrderRecord = {
    idempotencyKey: params.payload.idempotency_key,
    clientCreatedAt: params.payload.client_created_at,
    branchId: params.branchId,
    payload: params.payload,
    summaryTotal: params.summaryTotal,
    summaryItems: params.summaryItems,
    customerName: params.customerName || 'Pelanggan',
    status: 'pending',
    errorMessage: null,
    serverInvoice: null,
    retryCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  await db.offlineOrders.put(record);
  return record;
}

let isSyncingQueue = false;

export async function syncOfflineQueue(
  onProgress?: (syncedCount: number, failedCount: number) => void
): Promise<{ synced: number; failed: number }> {
  if (isSyncingQueue || !navigator.onLine) {
    return { synced: 0, failed: 0 };
  }

  isSyncingQueue = true;
  let synced = 0;
  let failed = 0;

  try {
    const pending = await db.offlineOrders
      .where('status')
      .anyOf(['pending'])
      .sortBy('createdAt');

    for (const order of pending) {
      await db.offlineOrders.update(order.idempotencyKey, {
        status: 'syncing',
        updatedAt: new Date().toISOString(),
      });

      try {
        const res = await posApi.checkout(order.payload);
        await db.offlineOrders.update(order.idempotencyKey, {
          status: 'synced',
          serverInvoice: res.data.invoice_number,
          errorMessage: null,
          updatedAt: new Date().toISOString(),
        });
        synced++;
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          await db.offlineOrders.update(order.idempotencyKey, {
            status: 'conflict',
            errorMessage: err.message,
            retryCount: order.retryCount + 1,
            updatedAt: new Date().toISOString(),
          });
          failed++;
        } else if (err instanceof ApiError && err.status === 422) {
          await db.offlineOrders.update(order.idempotencyKey, {
            status: 'failed',
            errorMessage: err.message,
            retryCount: order.retryCount + 1,
            updatedAt: new Date().toISOString(),
          });
          failed++;
        } else {
          // Network or 5xx error: keep pending so it retries next time
          await db.offlineOrders.update(order.idempotencyKey, {
            status: 'pending',
            errorMessage: err instanceof Error ? err.message : 'Koneksi terputus saat sinkronisasi.',
            retryCount: order.retryCount + 1,
            updatedAt: new Date().toISOString(),
          });
          break;
        }
      }
    }
  } finally {
    isSyncingQueue = false;
  }

  if (synced > 0 || failed > 0) {
    onProgress?.(synced, failed);
  }
  return { synced, failed };
}
