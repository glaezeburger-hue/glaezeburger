import Dexie, { type Table } from 'dexie';
import type { Category, CheckoutPayload, Product, RawMaterial } from '@/types/api';

export interface MetaEntry {
  key: string;
  value: unknown;
  updatedAt: string;
}

export type OfflineOrderStatus = 'pending' | 'syncing' | 'synced' | 'conflict' | 'failed';

export interface OfflineOrderRecord {
  idempotencyKey: string;
  clientCreatedAt: string;
  branchId: number;
  payload: CheckoutPayload;
  summaryTotal: number;
  summaryItems: number;
  customerName: string;
  status: OfflineOrderStatus;
  errorMessage: string | null;
  serverInvoice: string | null;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
}

class GlaezePosDatabase extends Dexie {
  products!: Table<Product, number>;
  categories!: Table<Category, number>;
  rawMaterials!: Table<RawMaterial, number>;
  meta!: Table<MetaEntry, string>;
  offlineOrders!: Table<OfflineOrderRecord, string>;

  constructor() {
    super('glaeze_pos_db_v1');
    this.version(1).stores({
      products: 'id, branch_id, category_id, name, is_active',
      categories: 'id, slug, name',
      rawMaterials: 'id, branch_id, sku, name',
      meta: 'key',
      offlineOrders: 'idempotencyKey, branchId, status, createdAt',
    });
  }
}

export const db = new GlaezePosDatabase();
