import type {
  Addon,
  CartItem,
  Product,
  RawMaterial,
  RecipeIngredient,
  SelectedAddon,
  SelectedVariation,
} from '@/types/api';
import type { OfflineOrderRecord } from '@/db/schema';

const EPS = 1e-6;
const LOW_PORTION_THRESHOLD = 10;

export type StockSeverity = 'in_stock' | 'low_stock' | 'out_of_stock';

export interface IngredientStockDetail {
  id: number;
  name: string;
  sku: string | null;
  unit: string;
  requiredPerPortion: number;
  serverStock: number;
  reservedInCart: number;
  remainingStock: number;
  lowStockThreshold: number;
  maxPortionsFromThis: number;
  status: StockSeverity;
}

export interface ProductStockSnapshot {
  productId: number;
  isRecipeBased: boolean;
  hasMissingRecipe: boolean;
  serverStock: number;
  inCartQty: number;
  remainingStock: number;
  effectiveStatus: StockSeverity;
  /** True when server actually has stock, but active cart has consumed it all */
  isLimitReachedByCart: boolean;
  /** True when at least one variation option (e.g. No Cheese) can still be ordered */
  canOrderViaExclusion: boolean;
  ingredients: IngredientStockDetail[];
  problemIngredients: IngredientStockDetail[];
  /** Limiting ingredient name (lowest remaining portions) */
  limitingIngredient: IngredientStockDetail | null;
}

export interface StockReservationPool {
  enabled: boolean;
  productById: Map<number, Product>;
  materialById: Map<number, RawMaterial>;
  materialBySku: Map<string, RawMaterial>;
  serverMaterialStock: Map<number, number>;
  reservedMaterialStock: Map<number, number>;
  remainingMaterialStock: Map<number, number>;
  serverProductStock: Map<number, number>;
  reservedProductStock: Map<number, number>;
  remainingProductStock: Map<number, number>;
  /** Usage breakdown keyed by cart item signature for exact per-item checks */
  cartItems: CartItem[];
}

function normSku(sku?: string | null): string {
  return (sku ?? '').trim().toUpperCase();
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function resolveMaterial(
  ref: { id: number; sku?: string | null },
  pool: Pick<StockReservationPool, 'materialById' | 'materialBySku'>
): RawMaterial | null {
  const byId = pool.materialById.get(ref.id);
  if (byId) return byId;
  const sku = normSku(ref.sku);
  if (sku) {
    const bySku = pool.materialBySku.get(sku);
    if (bySku) return bySku;
  }
  return null;
}

function getIngredientKey(
  ing: RecipeIngredient,
  pool: Pick<StockReservationPool, 'materialById' | 'materialBySku'>
): { key: number; name: string; sku: string | null; unit: string; serverStock: number; threshold: number } {
  const resolved = resolveMaterial(ing, pool);
  if (resolved) {
    return {
      key: resolved.id,
      name: resolved.name,
      sku: resolved.sku,
      unit: resolved.unit,
      serverStock: Number(resolved.stock ?? 0),
      threshold: Number(resolved.low_stock_threshold ?? 0),
    };
  }
  return {
    key: ing.id,
    name: ing.name,
    sku: ing.sku ?? null,
    unit: ing.unit,
    serverStock: Number(ing.stock ?? 0),
    threshold: Number(ing.low_stock_threshold ?? 0),
  };
}

function collectExcludedMaterialKeys(
  product: Product,
  selectedVariations: SelectedVariation[],
  pool: Pick<StockReservationPool, 'materialById' | 'materialBySku'>
): Set<number> {
  const excluded = new Set<number>();
  if (!selectedVariations.length || !product.variation_groups?.length) return excluded;

  for (const sel of selectedVariations) {
    const group = product.variation_groups.find((g) => g.id === sel.groupId);
    const opt = group?.options.find((o) => o.id === sel.optionId);
    if (!opt) continue;

    for (const rawId of opt.excluded_ingredients ?? []) {
      const mat = pool.materialById.get(rawId);
      excluded.add(mat ? mat.id : rawId);
    }
    for (const rawSku of opt.excluded_ingredient_skus ?? []) {
      const mat = pool.materialBySku.get(normSku(rawSku));
      if (mat) excluded.add(mat.id);
    }
  }

  return excluded;
}

function computeIngredientRequirementMap(
  product: Product,
  selectedVariations: SelectedVariation[],
  selectedAddons: SelectedAddon[],
  pool: Pick<StockReservationPool, 'materialById' | 'materialBySku'>
): Map<number, { qty: number; info: ReturnType<typeof getIngredientKey> }> {
  const req = new Map<number, { qty: number; info: ReturnType<typeof getIngredientKey> }>();
  const excluded = collectExcludedMaterialKeys(product, selectedVariations, pool);

  if (product.is_recipe_based && product.raw_materials?.length) {
    for (const ing of product.raw_materials) {
      const qty = Number(ing.quantity ?? 0);
      if (qty <= 0) continue;
      const info = getIngredientKey(ing, pool);
      if (excluded.has(info.key) || excluded.has(ing.id)) continue;
      const prev = req.get(info.key);
      req.set(info.key, { qty: (prev?.qty ?? 0) + qty, info });
    }
  }

  if (selectedAddons.length && product.addons?.length) {
    for (const selAddon of selectedAddons) {
      if (selAddon.quantity <= 0) continue;
      const addonDef = product.addons.find((a) => a.id === selAddon.id);
      if (!addonDef?.raw_materials?.length) continue;
      for (const ing of addonDef.raw_materials) {
        const qty = Number(ing.quantity ?? 0) * selAddon.quantity;
        if (qty <= 0) continue;
        const info = getIngredientKey(ing, pool);
        const prev = req.get(info.key);
        req.set(info.key, { qty: (prev?.qty ?? 0) + qty, info });
      }
    }
  }

  return req;
}

export function buildStockReservationPool(
  products: Product[],
  rawMaterials: RawMaterial[],
  cartItems: CartItem[],
  enabled = true
): StockReservationPool {
  const productById = new Map<number, Product>();
  const materialById = new Map<number, RawMaterial>();
  const materialBySku = new Map<string, RawMaterial>();
  const serverMaterialStock = new Map<number, number>();
  const reservedMaterialStock = new Map<number, number>();
  const remainingMaterialStock = new Map<number, number>();
  const serverProductStock = new Map<number, number>();
  const reservedProductStock = new Map<number, number>();
  const remainingProductStock = new Map<number, number>();

  for (const m of rawMaterials) {
    materialById.set(m.id, m);
    const sku = normSku(m.sku);
    if (sku) materialBySku.set(sku, m);
    const st = Number(m.stock ?? 0);
    serverMaterialStock.set(m.id, st);
    reservedMaterialStock.set(m.id, 0);
    remainingMaterialStock.set(m.id, st);
  }

  for (const p of products) {
    productById.set(p.id, p);
    const directStock = Number(p.stock ?? 0);
    serverProductStock.set(p.id, directStock);
    reservedProductStock.set(p.id, 0);
    remainingProductStock.set(p.id, directStock);

    // Seed fallback material stocks if product carries embedded raw_materials not yet in rawMaterials list
    for (const ing of p.raw_materials ?? []) {
      if (!materialById.has(ing.id) && ing.stock !== undefined) {
        const st = Number(ing.stock);
        if (!serverMaterialStock.has(ing.id)) {
          serverMaterialStock.set(ing.id, st);
          reservedMaterialStock.set(ing.id, 0);
          remainingMaterialStock.set(ing.id, st);
        }
      }
    }
    for (const addon of p.addons ?? []) {
      for (const ing of addon.raw_materials ?? []) {
        if (!materialById.has(ing.id) && ing.stock !== undefined) {
          const st = Number(ing.stock);
          if (!serverMaterialStock.has(ing.id)) {
            serverMaterialStock.set(ing.id, st);
            reservedMaterialStock.set(ing.id, 0);
            remainingMaterialStock.set(ing.id, st);
          }
        }
      }
    }
  }

  const pool: StockReservationPool = {
    enabled,
    productById,
    materialById,
    materialBySku,
    serverMaterialStock,
    reservedMaterialStock,
    remainingMaterialStock,
    serverProductStock,
    reservedProductStock,
    remainingProductStock,
    cartItems,
  };

  if (enabled) {
    for (const item of cartItems) {
      const product = productById.get(item.productId);
      if (!product || item.quantity <= 0) continue;

      if (product.is_recipe_based && product.raw_materials?.length) {
        const reqMap = computeIngredientRequirementMap(product, item.variations, item.addons, pool);
        for (const [matKey, entry] of reqMap.entries()) {
          const consume = entry.qty * item.quantity;
          const prevRes = reservedMaterialStock.get(matKey) ?? 0;
          const nextRes = round2(prevRes + consume);
          const base = serverMaterialStock.get(matKey) ?? entry.info.serverStock;
          reservedMaterialStock.set(matKey, nextRes);
          remainingMaterialStock.set(matKey, Math.max(0, round2(base - nextRes)));
        }
      } else {
        // Non-recipe direct stock product + optional add-ons
        const prevRes = reservedProductStock.get(product.id) ?? 0;
        const nextRes = round2(prevRes + item.quantity);
        const base = serverProductStock.get(product.id) ?? Number(product.stock ?? 0);
        reservedProductStock.set(product.id, nextRes);
        remainingProductStock.set(product.id, Math.max(0, round2(base - nextRes)));

        if (item.addons.length && product.addons?.length) {
          const reqMap = computeIngredientRequirementMap(product, [], item.addons, pool);
          for (const [matKey, entry] of reqMap.entries()) {
            const consume = entry.qty * item.quantity;
            const prevMatRes = reservedMaterialStock.get(matKey) ?? 0;
            const nextMatRes = round2(prevMatRes + consume);
            const baseMat = serverMaterialStock.get(matKey) ?? entry.info.serverStock;
            reservedMaterialStock.set(matKey, nextMatRes);
            remainingMaterialStock.set(matKey, Math.max(0, round2(baseMat - nextMatRes)));
          }
        }
      }
    }
  }

  return pool;
}

export function getMaxAdditionalQtyForSelection(
  product: Product,
  pool: StockReservationPool,
  variations: SelectedVariation[] = [],
  addons: SelectedAddon[] = []
): number {
  if (!pool.enabled) return 9999;

  const caps: number[] = [];

  if (product.is_recipe_based) {
    if (!product.raw_materials?.length) {
      return 0;
    }
    const reqMap = computeIngredientRequirementMap(product, variations, addons, pool);
    if (reqMap.size === 0) {
      // Every ingredient excluded -> fallback to server calculated stock? Keep safe at 99 only if no ingredients left
      return 0;
    }
    for (const [matKey, entry] of reqMap.entries()) {
      const rem = pool.remainingMaterialStock.get(matKey) ?? entry.info.serverStock;
      caps.push(Math.max(0, Math.floor((rem + EPS) / entry.qty)));
    }
  } else {
    const rem = pool.remainingProductStock.get(product.id) ?? Number(product.stock ?? 0);
    caps.push(Math.max(0, Math.floor(rem + EPS)));

    if (addons.length && product.addons?.length) {
      const reqMap = computeIngredientRequirementMap(product, [], addons, pool);
      for (const [matKey, entry] of reqMap.entries()) {
        const matRem = pool.remainingMaterialStock.get(matKey) ?? entry.info.serverStock;
        caps.push(Math.max(0, Math.floor((matRem + EPS) / entry.qty)));
      }
    }
  }

  return caps.length ? Math.min(...caps) : 0;
}

export function getMaxAddonQty(
  product: Product,
  pool: StockReservationPool,
  variations: SelectedVariation[],
  currentAddons: SelectedAddon[],
  targetAddon: Addon,
  productQty: number
): number {
  if (!pool.enabled) return 99;
  if (!targetAddon.is_active || !targetAddon.is_available) return 0;
  if (!targetAddon.raw_materials?.length) return 99;

  const safeProdQty = Math.max(1, productQty);
  // Compute remaining stock after base product & OTHER addons at safeProdQty
  const otherAddons = currentAddons.filter((a) => a.id !== targetAddon.id);
  const usedByOthers = computeIngredientRequirementMap(product, variations, otherAddons, pool);

  let maxQty = 99;
  for (const ing of targetAddon.raw_materials) {
    const perAddon = Number(ing.quantity ?? 0);
    if (perAddon <= 0) continue;
    const info = getIngredientKey(ing, pool);
    const remAfterCart = pool.remainingMaterialStock.get(info.key) ?? info.serverStock;
    const otherConsume = (usedByOthers.get(info.key)?.qty ?? 0) * safeProdQty;
    const availableForThisAddon = Math.max(0, remAfterCart - otherConsume);
    const possible = Math.floor((availableForThisAddon + EPS) / (perAddon * safeProdQty));
    maxQty = Math.min(maxQty, Math.max(0, possible));
  }
  return maxQty;
}

export function canIncrementCartItem(
  item: CartItem,
  pool: StockReservationPool
): { allowed: boolean; maxMore: number; reason?: string } {
  if (!pool.enabled) return { allowed: true, maxMore: 9999 };
  const product = pool.productById.get(item.productId);
  if (!product) return { allowed: false, maxMore: 0, reason: 'Produk tidak ditemukan.' };

  const maxMore = getMaxAdditionalQtyForSelection(product, pool, item.variations, item.addons);
  if (maxMore >= 1) {
    return { allowed: true, maxMore };
  }

  // Find exact blocking ingredient name
  if (product.is_recipe_based && product.raw_materials?.length) {
    const reqMap = computeIngredientRequirementMap(product, item.variations, item.addons, pool);
    for (const [matKey, entry] of reqMap.entries()) {
      const rem = pool.remainingMaterialStock.get(matKey) ?? entry.info.serverStock;
      if (rem + EPS < entry.qty) {
        return {
          allowed: false,
          maxMore: 0,
          reason: `Stok ${entry.info.name} habis (sisa ${round2(rem)} ${entry.info.unit}).`,
        };
      }
    }
  }

  return {
    allowed: false,
    maxMore: 0,
    reason: `Stok ${product.name} sudah mencapai batas maksimum.`,
  };
}

export function hasAvailableExclusionVariant(product: Product, pool: StockReservationPool): boolean {
  if (!pool.enabled || !product.is_recipe_based || !product.raw_materials?.length) return false;
  if (!product.variation_groups?.length) return false;

  // Check if any active variation option excludes at least one ingredient
  const hasExclusionOpt = product.variation_groups.some((g) =>
    g.options.some(
      (o) =>
        o.is_active &&
        ((o.excluded_ingredients?.length ?? 0) > 0 || (o.excluded_ingredient_skus?.length ?? 0) > 0)
    )
  );
  if (!hasExclusionOpt) return false;

  // Test each group's exclusion option combined with defaults from other groups
  for (const g of product.variation_groups) {
    for (const opt of g.options) {
      if (
        !opt.is_active ||
        (!(opt.excluded_ingredients?.length) && !(opt.excluded_ingredient_skus?.length))
      ) {
        continue;
      }
      const testVars: SelectedVariation[] = [
        {
          groupId: g.id,
          groupName: g.name,
          optionId: opt.id,
          optionName: opt.name,
          shortName: opt.short_name || opt.name,
          priceModifier: opt.price_modifier,
        },
      ];
      if (getMaxAdditionalQtyForSelection(product, pool, testVars, []) >= 1) {
        return true;
      }
    }
  }
  return false;
}

export function getProductStockSnapshot(
  product: Product,
  pool: StockReservationPool,
  inCartQty: number
): ProductStockSnapshot {
  const isRecipeBased = Boolean(product.is_recipe_based);
  const hasMissingRecipe = isRecipeBased && !(product.raw_materials?.length);

  if (!isRecipeBased) {
    const serverStock = Math.max(0, Number(product.stock ?? 0));
    const reserved = pool.reservedProductStock.get(product.id) ?? 0;
    const remainingStock = pool.enabled
      ? Math.max(0, Math.floor((pool.remainingProductStock.get(product.id) ?? serverStock) + EPS))
      : Math.max(0, Math.floor(serverStock + EPS));

    const effectiveStatus: StockSeverity =
      remainingStock <= 0
        ? 'out_of_stock'
        : remainingStock <= LOW_PORTION_THRESHOLD
        ? 'low_stock'
        : 'in_stock';

    const directDetail: IngredientStockDetail = {
      id: product.id,
      name: product.name,
      sku: product.sku,
      unit: 'pcs',
      requiredPerPortion: 1,
      serverStock,
      reservedInCart: reserved,
      remainingStock,
      lowStockThreshold: LOW_PORTION_THRESHOLD,
      maxPortionsFromThis: remainingStock,
      status: effectiveStatus,
    };

    return {
      productId: product.id,
      isRecipeBased: false,
      hasMissingRecipe: false,
      serverStock,
      inCartQty,
      remainingStock,
      effectiveStatus,
      isLimitReachedByCart: serverStock > 0 && remainingStock <= 0 && inCartQty > 0,
      canOrderViaExclusion: false,
      ingredients: [directDetail],
      problemIngredients: effectiveStatus === 'in_stock' ? [] : [directDetail],
      limitingIngredient: directDetail,
    };
  }

  if (hasMissingRecipe) {
    return {
      productId: product.id,
      isRecipeBased: true,
      hasMissingRecipe: true,
      serverStock: 0,
      inCartQty,
      remainingStock: 0,
      effectiveStatus: 'out_of_stock',
      isLimitReachedByCart: false,
      canOrderViaExclusion: false,
      ingredients: [],
      problemIngredients: [],
      limitingIngredient: null,
    };
  }

  const serverCaps: number[] = [];
  const remainingCaps: number[] = [];
  const ingredients: IngredientStockDetail[] = [];

  for (const ing of product.raw_materials ?? []) {
    const reqQty = Number(ing.quantity ?? 0);
    if (reqQty <= 0) continue;
    const info = getIngredientKey(ing, pool);
    const serverStock = Math.max(0, round2(pool.serverMaterialStock.get(info.key) ?? info.serverStock));
    const reserved = pool.enabled ? round2(pool.reservedMaterialStock.get(info.key) ?? 0) : 0;
    const remaining = pool.enabled
      ? Math.max(0, round2(pool.remainingMaterialStock.get(info.key) ?? serverStock))
      : serverStock;

    const maxFromServer = Math.max(0, Math.floor((serverStock + EPS) / reqQty));
    const maxFromRemaining = Math.max(0, Math.floor((remaining + EPS) / reqQty));
    serverCaps.push(maxFromServer);
    remainingCaps.push(maxFromRemaining);

    const status: StockSeverity =
      maxFromRemaining <= 0
        ? 'out_of_stock'
        : maxFromRemaining <= LOW_PORTION_THRESHOLD ||
          (info.threshold > 0 && remaining <= info.threshold)
        ? 'low_stock'
        : 'in_stock';

    ingredients.push({
      id: info.key,
      name: info.name,
      sku: info.sku,
      unit: info.unit,
      requiredPerPortion: reqQty,
      serverStock,
      reservedInCart: reserved,
      remainingStock: remaining,
      lowStockThreshold: info.threshold,
      maxPortionsFromThis: maxFromRemaining,
      status,
    });
  }

  const severityOrder: Record<StockSeverity, number> = {
    out_of_stock: 0,
    low_stock: 1,
    in_stock: 2,
  };
  ingredients.sort((a, b) => {
    const sDiff = severityOrder[a.status] - severityOrder[b.status];
    if (sDiff !== 0) return sDiff;
    return a.maxPortionsFromThis - b.maxPortionsFromThis;
  });

  const serverStock = serverCaps.length ? Math.min(...serverCaps) : 0;
  const remainingStock = remainingCaps.length ? Math.min(...remainingCaps) : 0;
  const effectiveStatus: StockSeverity =
    remainingStock <= 0
      ? 'out_of_stock'
      : remainingStock <= LOW_PORTION_THRESHOLD
      ? 'low_stock'
      : 'in_stock';

  const problemIngredients = ingredients.filter((i) => i.status !== 'in_stock');
  const canOrderViaExclusion = remainingStock <= 0 ? hasAvailableExclusionVariant(product, pool) : false;

  return {
    productId: product.id,
    isRecipeBased: true,
    hasMissingRecipe: false,
    serverStock,
    inCartQty,
    remainingStock,
    effectiveStatus,
    isLimitReachedByCart: serverStock > 0 && remainingStock <= 0,
    canOrderViaExclusion,
    ingredients,
    problemIngredients,
    limitingIngredient: ingredients[0] ?? null,
  };
}

/**
 * Convert un-synced offline orders (pending/syncing/conflict/failed) for a branch
 * into pseudo CartItem[] so `buildStockReservationPool` reserves their ingredients
 * and prevents offline overselling.
 */
export function offlineOrdersToCartItems(
  orders: OfflineOrderRecord[],
  branchId: number | null,
  products: Product[]
): CartItem[] {
  if (branchId === null || !orders.length) return [];
  const productById = new Map<number, Product>();
  for (const p of products) productById.set(p.id, p);

  const reservedItems: CartItem[] = [];
  for (const order of orders) {
    if (order.branchId !== branchId) continue;
    if (order.status === 'synced') continue;

    for (const line of order.payload.cart ?? []) {
      const product = productById.get(line.id);
      const variations: SelectedVariation[] = [];
      for (const [groupIdStr, groupVal] of Object.entries(line.variations ?? {})) {
        const groupId = Number(groupIdStr);
        const groupDef = product?.variation_groups?.find((g) => g.id === groupId);
        const selectedIds = Array.isArray(groupVal?.selected) ? groupVal.selected : [];
        for (const optId of selectedIds) {
          const optDef = groupDef?.options.find((o) => o.id === optId);
          variations.push({
            groupId,
            groupName: groupDef?.name ?? '',
            optionId: optId,
            optionName: optDef?.name ?? '',
            shortName: optDef?.short_name || optDef?.name || '',
            priceModifier: optDef?.price_modifier ?? 0,
          });
        }
      }

      const addons: SelectedAddon[] = (line.addons ?? []).map((a) => ({
        id: a.id,
        name: product?.addons?.find((ad) => ad.id === a.id)?.name ?? '',
        price: 0,
        quantity: a.quantity,
      }));

      reservedItems.push({
        signature: `offline:${order.idempotencyKey}:${line.id}`,
        productId: line.id,
        productName: product?.name ?? `#${line.id}`,
        imageUrl: product?.image_url ?? null,
        basePrice: product?.selling_price ?? 0,
        quantity: line.quantity,
        notes: line.notes ?? '',
        variations,
        addons,
      });
    }
  }

  return reservedItems;
}
