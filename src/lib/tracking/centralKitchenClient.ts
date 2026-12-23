import {
  BatchType,
  CKInventoryOption,
  EposUnmappedItem,
  EposMenuMappingRow,
  HounslowActivityEvent,
  HounslowAlert,
  HounslowBatchAllocation,
  HounslowDispatchRow,
  HounslowInventoryRow,
  InventoryBatchLot,
  HounslowOrder,
  HounslowOrderLine,
  HounslowOrderTrendPoint,
  HounslowProductJourney,
  HounslowRecipeCostRow,
  RecipeComponentCost,
  HounslowTrackingSnapshot,
  HounslowWastageRow,
  JourneyStep,
  MenuMappingRow,
  RestaurantComparisonRow,
  RestaurantOption,
  TraceNode,
  UnifiedBatchRecord,
} from './types';
import { HierarchyStep, calculateUnitPricing, fromBaseUnits, inferPackMultiplierBase, toBaseUnits } from '@/lib/units/unitConversion';

export const HOUNSLOW_USER_ID = 'siwJnQooDjEYtCJ7elZT';
const CK_PROJECT_ID = 'mf-central-kitchen';
export const CK_FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${CK_PROJECT_ID}/databases/(default)/documents`;

export interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

export interface FirestoreDoc {
  name: string;
  fields?: Record<string, FirestoreValue>;
}

export function parseValue(val?: FirestoreValue): unknown {
  if (!val) return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) return (val.arrayValue?.values ?? []).map(parseValue);
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields ?? {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = parseValue(v);
    }
    return out;
  }
  return undefined;
}

export function docToObject(doc?: FirestoreDoc): Record<string, unknown> | null {
  if (!doc || !doc.name) return null;
  const docId = doc.name.split('/').pop() ?? '';
  const obj: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    obj[k] = parseValue(v);
  }
  if (obj.id && obj.id !== docId) {
    obj.innerId = obj.id;
  }
  obj.id = docId;
  return obj;
}

export async function fetchCollection(
  collectionId: string,
  pageSize = 300
): Promise<Record<string, unknown>[]> {
  const results: Record<string, unknown>[] = [];
  let pageToken = '';
  let pages = 0;

  do {
    const url =
      `${CK_FIRESTORE_BASE}/${collectionId}?pageSize=${pageSize}` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '');
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`Firestore GET ${collectionId} failed (${res.status})`);
    }
    const json = (await res.json()) as { documents?: FirestoreDoc[]; nextPageToken?: string };
    for (const d of json.documents ?? []) {
      const parsed = docToObject(d);
      if (parsed) results.push(parsed);
    }
    pageToken = json.nextPageToken ?? '';
    pages += 1;
  } while (pageToken && pages < 10);

  return results;
}

export async function runQuery(structuredQuery: Record<string, unknown>): Promise<Record<string, unknown>[]> {
  const res = await fetch(`${CK_FIRESTORE_BASE}:runQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery }),
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Firestore runQuery failed (${res.status})`);
  }
  const rows = (await res.json()) as { document?: FirestoreDoc }[];
  return rows
    .map((r) => docToObject(r.document))
    .filter((x): x is Record<string, unknown> => x !== null);
}

function num(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : v != null ? String(v) : fallback;
}

function formatDisplayQty(baseQty: number, baseUnitType: string): { qty: number; unit: string } {
  const u = (baseUnitType || '').toLowerCase();
  if (u === 'kg' || u === 'g') {
    return { qty: Number((baseQty / 1000).toFixed(2)), unit: 'kg' };
  }
  if (u === 'l' || u === 'ml') {
    return { qty: Number((baseQty / 1000).toFixed(2)), unit: 'L' };
  }
  return { qty: Number(baseQty.toFixed(2)), unit: baseUnitType || 'pcs' };
}

function shortDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toISOString().slice(0, 10);
}

export function getTwoDayCutoffDate(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 2);
  return d.toISOString().slice(0, 10);
}

interface SharedCatalog {
  userDocs: Record<string, unknown>[];
  batchDocs: Record<string, unknown>[];
  stockInDocs: Record<string, unknown>[];
  recipeDocs: Record<string, unknown>[];
  opsRecipeDocs: Record<string, unknown>[];
  ckInvDocs: Record<string, unknown>[];
  storeItemDocs: Record<string, unknown>[];
  opsItemDocs: Record<string, unknown>[];
  categoryDocs: Record<string, unknown>[];
  opsCategoryDocs: Record<string, unknown>[];
  dispatchDocs: Record<string, unknown>[];
  poDocs: Record<string, unknown>[];
  qpDocs: Record<string, unknown>[];
  opsPrepBatchDocs: Record<string, unknown>[];
  opsPrepEventDocs: Record<string, unknown>[];
  expiresAt: number;
}

let sharedCatalogCache: SharedCatalog | null = null;
const snapshotCache = new Map<string, { data: HounslowTrackingSnapshot; expiresAt: number }>();
const CACHE_TTL_MS = 30_000;

export function invalidateTrackingCache() {
  sharedCatalogCache = null;
  snapshotCache.clear();
}

export function encodeFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(encodeFirestoreValue) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = encodeFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function getSharedCatalog(forceRefresh = false): Promise<SharedCatalog> {
  if (!forceRefresh && sharedCatalogCache && Date.now() < sharedCatalogCache.expiresAt) {
    return sharedCatalogCache;
  }

  const [
    userDocs,
    batchDocs,
    stockInDocs,
    recipeDocs,
    opsRecipeDocs,
    ckInvDocs,
    storeItemDocs,
    opsItemDocs,
    categoryDocs,
    opsCategoryDocs,
    dispatchDocs,
    poDocs,
    qpDocs,
    opsPrepBatchDocs,
    opsPrepEventDocs,
  ] = await Promise.all([
    fetchCollection('users', 100),
    runQuery({
      from: [{ collectionId: 'ck_batches' }],
      select: {
        fields: [
          { fieldPath: 'batchId' },
          { fieldPath: 'batchCode' },
          { fieldPath: 'recipeId' },
          { fieldPath: 'recipeName' },
          { fieldPath: 'recipeCode' },
          { fieldPath: 'category' },
          { fieldPath: 'status' },
          { fieldPath: 'plannedYield' },
          { fieldPath: 'actualYield' },
          { fieldPath: 'remainingYield' },
          { fieldPath: 'remainingQuantityBase' },
          { fieldPath: 'plannedYieldUnit' },
          { fieldPath: 'expiryDate' },
          { fieldPath: 'createdAt' },
          { fieldPath: 'completedAt' },
          { fieldPath: 'producedItemId' },
          { fieldPath: 'stationId' },
          { fieldPath: 'ingredients' },
          { fieldPath: 'packingResults' },
        ],
      },
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
      limit: 500,
    }),
    fetchCollection('ck_stock_in', 300),
    fetchCollection('ck_recipes', 200),
    fetchCollection('ops_recipes', 200).catch(() => []),
    fetchCollection('ck_inventory', 300),
    fetchCollection('inventoryItems', 300),
    fetchCollection('ops_inventory_items', 200).catch(() => []),
    fetchCollection('inventoryCategory', 100),
    fetchCollection('ops_categories', 100).catch(() => []),
    runQuery({
      from: [{ collectionId: 'ck_stock_out' }],
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
      limit: 100,
    }),
    fetchCollection('ck_purchase_orders', 150).catch(() => []),
    fetchCollection('ck_quick_purchases', 150).catch(() => []),
    fetchCollection('ops_prep_batches', 250).catch(() => []),
    fetchCollection('ops_prep_events', 400).catch(() => []),
  ]);

  sharedCatalogCache = {
    userDocs,
    batchDocs,
    stockInDocs,
    recipeDocs,
    opsRecipeDocs,
    ckInvDocs,
    storeItemDocs,
    opsItemDocs,
    categoryDocs,
    opsCategoryDocs,
    dispatchDocs,
    poDocs,
    qpDocs,
    opsPrepBatchDocs,
    opsPrepEventDocs,
    expiresAt: Date.now() + CACHE_TTL_MS,
  };
  return sharedCatalogCache;
}

export async function getTrackingSnapshot(
  restaurantId = 'all',
  forceRefresh = false
): Promise<HounslowTrackingSnapshot> {
  const scopeKey = restaurantId && restaurantId.trim() ? restaurantId.trim() : 'all';
  const cached = snapshotCache.get(scopeKey);
  if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  const isAll = scopeKey === 'all';
  const cutoffDate = getTwoDayCutoffDate();
  const cutoffIso = `${cutoffDate}T00:00:00.000Z`;

  const [catalog, allRecentInvoices, allRecentWastage] = await Promise.all([
    getSharedCatalog(forceRefresh),
    runQuery({
      from: [{ collectionId: 'invoices' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'createdAt' },
          op: 'GREATER_THAN_OR_EQUAL',
          value: { stringValue: cutoffIso },
        },
      },
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
      limit: 500,
    }),
    runQuery({
      from: [{ collectionId: 'wastage' }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'date' },
          op: 'GREATER_THAN_OR_EQUAL',
          value: { stringValue: cutoffDate },
        },
      },
      limit: 500,
    }),
  ]);

  const invoiceDocs = isAll
    ? allRecentInvoices
    : allRecentInvoices.filter((d) => str(d.userId) === scopeKey);
  const wastageDocs = isAll
    ? allRecentWastage
    : allRecentWastage.filter((d) => str(d.userId) === scopeKey);

  const {
    userDocs,
    batchDocs,
    stockInDocs,
    recipeDocs,
    opsRecipeDocs,
    ckInvDocs,
    storeItemDocs: rawStoreItemDocs,
    opsItemDocs,
    categoryDocs,
    opsCategoryDocs,
    dispatchDocs,
    poDocs,
    qpDocs,
    opsPrepBatchDocs,
    opsPrepEventDocs,
  } = catalog;
  const storeItemDocs: Record<string, unknown>[] = [
    ...opsItemDocs.map((o): Record<string, unknown> => ({ ...o, manualEntry: true, opsOnly: true })),
    ...rawStoreItemDocs,
  ];

  const restaurants: RestaurantOption[] = userDocs
    .map((u) => {
      const id = str(u.id);
      const name = str(u.restaurantName || u.name || id).trim();
      return {
        id,
        name,
        contactName: str(u.name, name).trim(),
        email: str(u.email).trim().toLowerCase(),
        phone: str(u.phone) || undefined,
        address: str(u.address) || undefined,
        isCentralKitchen: id === 'X2GUykwaUnfi8nHiBsaE' || name.toUpperCase() === 'MF CPU',
      };
    })
    .filter((r) => r.name.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name));

  const restaurantById = new Map<string, RestaurantOption>();
  for (const r of restaurants) {
    restaurantById.set(r.id, r);
  }

  const activeRest = isAll ? null : restaurantById.get(scopeKey);
  const restaurant = isAll
    ? {
      id: 'all',
      name: 'All Restaurants',
      email: 'all@madrasflavours.co.uk',
    }
    : {
      id: scopeKey,
      name: activeRest?.name ?? 'Selected Restaurant',
      email: activeRest?.email ?? '',
    };

  // Lookup maps
  const categoryNameById = new Map<string, string>();
  for (const c of [...categoryDocs, ...opsCategoryDocs]) {
    categoryNameById.set(str(c.id), str(c.category || c.name || 'Uncategorized'));
  }

  const packingTypesByProducedId = new Map<
    string,
    { id: string; name: string; totalBaseMultiplier: number }[]
  >();
  for (const r of recipeDocs) {
    const prodId = str(r.producedItemId);
    if (!prodId || !Array.isArray(r.packingTypes)) continue;
    const pts = (r.packingTypes as Record<string, unknown>[]).map((p) => ({
      id: str(p.id),
      name: str(p.name, 'Pack'),
      totalBaseMultiplier: num(p.totalBaseMultiplier, 1000),
    }));
    const existing = packingTypesByProducedId.get(prodId) ?? [];
    packingTypesByProducedId.set(prodId, [...existing, ...pts]);
  }

  const ckInvById = new Map<string, Record<string, unknown>>();
  const ckInventoryCatalog: CKInventoryOption[] = [];
  for (const item of ckInvDocs) {
    const id = str(item.id);
    ckInvById.set(id, item);
    ckInventoryCatalog.push({
      id,
      itemCode: str(item.itemCode, id.slice(0, 6)),
      name: str(item.name, 'Item'),
      baseUnitType: str(item.baseUnitType, 'kg'),
      stockBase: num(item.stockBase),
      actualPriceBase: num(item.actualPriceBase),
      topLevelCostPrice: num(item.topLevelCostPrice),
      packingTypes: packingTypesByProducedId.get(id) ?? [],
    });
  }
  ckInventoryCatalog.sort((a, b) => a.name.localeCompare(b.name));

  const storeItemById = new Map<string, Record<string, unknown>>();
  const storeItemByCkId = new Map<string, Record<string, unknown>>();
  const storeItemByTitle = new Map<string, Record<string, unknown>>();
  for (const s of storeItemDocs) {
    storeItemById.set(str(s.id), s);
    const ckId = str(s.ckMappedItemId);
    if (ckId) storeItemByCkId.set(ckId, s);
    const t = str(s.title).trim().toLowerCase();
    if (t) storeItemByTitle.set(t, s);
  }

  const batchByDocId = new Map<string, Record<string, unknown>>();
  const batchesByCode = new Map<string, Record<string, unknown>[]>();
  for (const b of batchDocs) {
    batchByDocId.set(str(b.id), b);
    const code = str(b.batchCode).trim();
    if (code) {
      const list = batchesByCode.get(code) ?? [];
      list.push(b);
      batchesByCode.set(code, list);
    }
  }

  const stockInByDocId = new Map<string, Record<string, unknown>>();
  const stockInByCode = new Map<string, Record<string, unknown>[]>();
  const stockInByItemId = new Map<string, Record<string, unknown>[]>();
  for (const si of stockInDocs) {
    stockInByDocId.set(str(si.id), si);
    const code = str(si.batchCode || si.invoiceNumber).trim();
    if (code) {
      const list = stockInByCode.get(code) ?? [];
      list.push(si);
      stockInByCode.set(code, list);
    }
    const itemId = str(si.itemId);
    if (itemId) {
      const list = stockInByItemId.get(itemId) ?? [];
      list.push(si);
      stockInByItemId.set(itemId, list);
    }
  }

  const recipeById = new Map<string, Record<string, unknown>>();
  for (const r of recipeDocs) {
    recipeById.set(str(r.id), r);
  }

  // 1. Parse Orders (invoices) — MadrasOps keeps only last 2 days of orders without modifying shared Firestore
  const recentInvoiceDocs = invoiceDocs.filter((inv) => {
    const day = str(inv.createdAt).slice(0, 10);
    return day >= cutoffDate;
  });

  const orders: HounslowOrder[] = recentInvoiceDocs.map((inv) => {
    const rawItems = Array.isArray(inv.items) ? (inv.items as Record<string, unknown>[]) : [];
    const orderBatchSet = new Set<string>();
    let hasDeficit = false;
    const uId = str(inv.userId);
    const rName = str(inv.restaurantName || restaurantById.get(uId)?.name, 'Restaurant').trim();

    const items: HounslowOrderLine[] = rawItems.map((it) => {
      const qty = num(it.quantity);
      const price = num(it.price);
      const rawBatchCodes = Array.isArray(it.batchCodes)
        ? (it.batchCodes as unknown[]).map((c) => str(c)).filter(Boolean)
        : [];
      const rawAllocs = Array.isArray(it.batchAllocations)
        ? (it.batchAllocations as Record<string, unknown>[])
        : [];

      const batchAllocations: HounslowBatchAllocation[] = rawAllocs.map((a) => {
        const bCode = str(a.batchCode || a.batchId);
        const bId = str(a.batchId);
        const source = str(a.source);
        let batchType: BatchType | 'deficit' = 'production';
        if (bCode.startsWith('DEFICIT-') || bId.startsWith('DEFICIT-') || source === 'deficit') {
          batchType = 'deficit';
          hasDeficit = true;
        } else if (source === 'stock_in' || stockInByDocId.has(bId)) {
          batchType = 'raw_grn';
        } else if (batchByDocId.has(bId) || batchesByCode.has(bCode)) {
          batchType = 'production';
        } else if (stockInByCode.has(bCode)) {
          batchType = 'raw_grn';
        }

        if (bCode) orderBatchSet.add(bCode);

        return {
          batchCode: bCode,
          batchId: bId,
          batchType,
          packingTypeId: str(a.packingTypeId) || undefined,
          quantity: num(a.quantity),
          source: source || undefined,
        };
      });

      rawBatchCodes.forEach((c) => {
        orderBatchSet.add(c);
        if (c.startsWith('DEFICIT-')) hasDeficit = true;
      });

      return {
        title: str(it.title).trim(),
        brand: str(it.brand, 'Madras Flavours'),
        units: str(it.units, 'Each'),
        price,
        quantity: qty,
        lineTotal: Number((qty * price).toFixed(2)),
        ckMappedItemId: str(it.ckMappedItemId) || undefined,
        ckMappedPackingTypeId: str(it.ckMappedPackingTypeId) || undefined,
        stockProcessed: Boolean(it._stockProcessed),
        batchCodes: rawBatchCodes,
        batchAllocations,
      };
    });

    const isPaidFlag =
      Boolean(inv.isBillPaid) ||
      str(inv.paymentStatus).toLowerCase() === 'paid';

    const discTypeRaw = str(inv.discountType, 'none').toLowerCase();
    const discountType: 'none' | 'percent' | 'fixed' =
      discTypeRaw === 'percent' ? 'percent' : discTypeRaw === 'fixed' ? 'fixed' : 'none';

    return {
      id: str(inv.id),
      restaurantName: rName,
      userId: uId,
      name: str(inv.name) || undefined,
      email: str(inv.email) || undefined,
      phone: str(inv.phone) || undefined,
      address: str(inv.address) || undefined,
      createdAt: str(inv.createdAt),
      updatedAt: str(inv.updatedAt) || undefined,
      orderStatus: str(inv.orderStatus, 'pending'),
      paymentStatus: str(inv.paymentStatus) || (isPaidFlag ? 'Paid' : 'Pending'),
      isBillPaid: isPaidFlag,
      totalPrice: num(inv.totalPrice),
      discountedTotal: inv.discountedTotal != null ? num(inv.discountedTotal) : undefined,
      discountType,
      discountValue: inv.discountValue != null ? num(inv.discountValue) : undefined,
      discountPercent: inv.discountPercent != null ? num(inv.discountPercent) : undefined,
      discountAmount: inv.discountAmount != null ? num(inv.discountAmount) : undefined,
      discountReason: str(inv.discountReason) || undefined,
      tax: num(inv.tax),
      deliveryCharges: num(inv.deliveryCharges),
      batchCodes: Array.from(orderBatchSet),
      hasDeficit,
      items,
    };
  });

  // 2. Map batch usage from scoped Orders
  const ordersByBatchDocId = new Map<
    string,
    { orderId: string; restaurantName: string; createdAt: string; itemTitle: string; quantity: number; orderStatus: string }[]
  >();
  const ordersByBatchCode = new Map<
    string,
    { orderId: string; restaurantName: string; createdAt: string; itemTitle: string; quantity: number; orderStatus: string }[]
  >();
  const scopedItemStats = new Map<
    string,
    {
      qty: number;
      acceptedQty: number;
      pendingQty: number;
      value: number;
      batchCodes: Set<string>;
      acceptedBatchCodes: Set<string>;
      ckItemId?: string;
      storeItemId?: string;
    }
  >();

  const ACCEPTED_STATUSES = new Set(['accepted', 'shipped', 'delivered', 'received', 'completed']);

  for (const ord of orders) {
    const isAccepted = ACCEPTED_STATUSES.has(ord.orderStatus.toLowerCase());
    const isPending = ord.orderStatus.toLowerCase() === 'pending';

    for (const line of ord.items) {
      const key = line.ckMappedItemId || line.title.toLowerCase();
      const entry = scopedItemStats.get(key) ?? {
        qty: 0,
        acceptedQty: 0,
        pendingQty: 0,
        value: 0,
        batchCodes: new Set<string>(),
        acceptedBatchCodes: new Set<string>(),
        ckItemId: line.ckMappedItemId,
      };
      entry.qty += line.quantity;
      if (isAccepted) entry.acceptedQty += line.quantity;
      if (isPending) entry.pendingQty += line.quantity;
      entry.value += line.lineTotal;
      line.batchCodes.forEach((c) => {
        entry.batchCodes.add(c);
        if (isAccepted) entry.acceptedBatchCodes.add(c);
      });
      scopedItemStats.set(key, entry);

      for (const alloc of line.batchAllocations) {
        const ref = {
          orderId: ord.id,
          restaurantName: ord.restaurantName,
          createdAt: ord.createdAt,
          itemTitle: line.title,
          quantity: alloc.quantity || line.quantity,
          orderStatus: ord.orderStatus,
        };
        if (alloc.batchId) {
          const list = ordersByBatchDocId.get(alloc.batchId) ?? [];
          list.push(ref);
          ordersByBatchDocId.set(alloc.batchId, list);
        }
        if (alloc.batchCode) {
          const list = ordersByBatchCode.get(alloc.batchCode) ?? [];
          list.push(ref);
          ordersByBatchCode.set(alloc.batchCode, list);
        }
      }
    }
  }

  // Fold Received Supplier Purchase Orders & Quick Purchases (last 2 days) into Restaurant Accepted Inventory
  const purchaseMetaByKey = new Map<
    string,
    {
      sku: string;
      name: string;
      category: string;
      vendor: string;
      unit: string;
      unitCost: number;
      expiryDate: string;
    }
  >();

  const matchesSelectedScopeName = (rName: string, docRestId?: string, untaggedOwnerId?: string): boolean => {
    if (isAll) return true;
    const cid = (docRestId ?? '').trim();
    if (cid) {
      return cid === scopeKey;
    }
    const candidate = rName.trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
    if (!candidate || candidate === 'restaurant' || candidate === 'all' || candidate === 'all restaurants') {
      return Boolean(untaggedOwnerId && scopeKey === untaggedOwnerId);
    }
    if (candidate === scopeKey.toLowerCase()) return true;
    const targetName = (restaurantById.get(scopeKey)?.name ?? '').trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
    if (!targetName) return false;
    if (candidate === targetName) return true;
    if (targetName.startsWith('madras flavours ') && candidate === targetName.slice('madras flavours '.length)) {
      return true;
    }
    return false;
  };

  const poLotsByKey = new Map<string, InventoryBatchLot[]>();
  const vendorPoInvoices: HounslowOrder[] = [];
  const sortedPoDocs = [...poDocs].sort((a, b) =>
    (str(a.receivedAt) || str(a.createdAt)).localeCompare(str(b.receivedAt) || str(b.createdAt))
  );
  for (const po of sortedPoDocs) {
    if (str(po.createdAt).slice(0, 10) < cutoffDate && (str(po.receivedAt) || str(po.createdAt)).slice(0, 10) < cutoffDate) continue;
    const rName = str(po.restaurant, 'Restaurant');
    if (!matchesSelectedScopeName(rName, str(po.restaurantId) || undefined)) continue;
    const poDocId = str(po.id);
    const poNum = str(po.poNumber || poDocId);
    const grnCode = str(po.grnNumber || poNum);
    const vendorName = str(po.vendor, 'Supplier');
    const poInvNo = str(po.invoiceNo);
    const poStatus = str(po.status, 'pending').toLowerCase();
    const rawLines = Array.isArray(po.lines)
      ? (po.lines as Record<string, unknown>[])
      : Array.isArray(po.items)
        ? (po.items as Record<string, unknown>[])
        : [];
    const poOrderLines: HounslowOrderLine[] = rawLines.map((l) => {
      const q = num(l.acceptedQty ?? l.receivedQty ?? l.orderedQty);
      const uCost = num(l.unitCost);
      const lBatch = poStatus === 'received' && grnCode ? [grnCode] : [];
      return {
        sku: str(l.sku, poNum),
        title: str(l.name, 'Item').trim(),
        brand: vendorName,
        units: str(l.unit, 'kg'),
        price: uCost,
        quantity: q,
        lineTotal: Number((q * uCost).toFixed(2)),
        ckMappedItemId: str(l.itemId) || undefined,
        stockProcessed: poStatus === 'received',
        batchCodes: lBatch,
        hasDeficit: false,
        batchAllocations: [],
      };
    });
    const matchedRestId =
      restaurants.find((r) => r.name.toLowerCase().includes(rName.toLowerCase()) || rName.toLowerCase().includes(r.name.toLowerCase()))?.id ??
      scopeKey;
    const poTotal = num(po.total) || Number(poOrderLines.reduce((s, l) => s + l.lineTotal, 0).toFixed(2));
    vendorPoInvoices.push({
      id: poNum,
      sourceType: 'purchase_order',
      sourceDocId: poDocId,
      vendorName,
      invoiceNo: poInvNo || poNum,
      restaurantName: rName,
      userId: matchedRestId,
      createdAt: str(po.createdAt || po.receivedAt),
      updatedAt: str(po.receivedAt || po.updatedAt),
      orderStatus: poStatus,
      paymentStatus: po.isBillPaid ? 'Paid' : str(po.paymentStatus, 'Pending'),
      isBillPaid: Boolean(po.isBillPaid),
      totalPrice: poTotal,
      discountedTotal: po.discountedTotal != null ? num(po.discountedTotal) : undefined,
      discountType: (str(po.discountType) as HounslowOrder['discountType']) || undefined,
      discountValue: po.discountValue != null ? num(po.discountValue) : undefined,
      discountReason: str(po.discountReason) || undefined,
      tax: 0,
      deliveryCharges: 0,
      batchCodes: poStatus === 'received' && grnCode ? [grnCode] : [],
      hasDeficit: false,
      items: poOrderLines,
    });

    if (poStatus !== 'received') continue;
    const day = (str(po.receivedAt) || str(po.createdAt)).slice(0, 10);
    if (day < cutoffDate) continue;
    for (const l of rawLines) {
      const qty = num(l.acceptedQty ?? l.receivedQty ?? l.orderedQty);
      if (qty <= 0) continue;
      const name = str(l.name, 'Item').trim();
      const k = str(l.itemId) || name.toLowerCase();
      const unitCost = num(l.unitCost);
      const keysToCredit = Array.from(new Set([k, name.toLowerCase()]));
      const poLot: InventoryBatchLot = {
        lotId: `PO-${str(po.id)}-${grnCode}-${name.toLowerCase()}`,
        batchCode: grnCode,
        initialQty: Number(qty.toFixed(2)),
        usedQty: 0,
        remainingQty: Number(qty.toFixed(2)),
        unit: str(l.unit, 'kg'),
        receivedAt: str(po.receivedAt || po.createdAt),
        sourceType: 'purchase_order',
        sourceRef: str(po.poNumber || po.id),
        expiryDate: str(l.expiryDate) || undefined,
      };
      for (const kk of keysToCredit) {
        const nk = kk.trim().toLowerCase();
        if (nk) {
          const arr = poLotsByKey.get(nk) ?? [];
          arr.push(poLot);
          poLotsByKey.set(nk, arr);
        }
        const entry = scopedItemStats.get(kk) ?? {
          qty: 0,
          acceptedQty: 0,
          pendingQty: 0,
          value: 0,
          batchCodes: new Set<string>(),
          acceptedBatchCodes: new Set<string>(),
          ckItemId: str(l.itemId) || undefined,
        };
        entry.qty += qty;
        entry.acceptedQty += qty;
        entry.value += qty * unitCost;
        if (grnCode) {
          entry.batchCodes.add(grnCode);
          entry.acceptedBatchCodes.add(grnCode);
        }
        scopedItemStats.set(kk, entry);
      }
      const meta = {
        sku: str(l.sku, grnCode),
        name,
        category: str(l.category, 'Purchased Stock'),
        vendor: vendorName,
        unit: str(l.unit, 'kg'),
        unitCost,
        expiryDate: str(l.expiryDate) || '—',
      };
      purchaseMetaByKey.set(k, meta);
      purchaseMetaByKey.set(name.toLowerCase(), meta);
    }
  }

  const vendorQpInvoices: HounslowOrder[] = [];
  const sortedQpDocs = [...qpDocs].sort((a, b) =>
    str(a.createdAt).localeCompare(str(b.createdAt))
  );
  for (const qp of sortedQpDocs) {
    const day = str(qp.createdAt).slice(0, 10);
    if (day < cutoffDate) continue;
    const rName = str(qp.restaurant, 'Restaurant');
    if (!matchesSelectedScopeName(rName, str(qp.restaurantId) || undefined)) continue;
    const qpDocId = str(qp.id);
    const invCode = str(qp.invoiceNo || qpDocId);
    const qpVendor = str(qp.vendor, `Quick Purchase (${str(qp.payment, 'Cash')})`);
    const rawLines = Array.isArray(qp.lines) ? (qp.lines as Record<string, unknown>[]) : [];
    const qpOrderLines: HounslowOrderLine[] = rawLines.map((l) => {
      const q = num(l.qty);
      const uCost = num(l.unitCost);
      return {
        sku: str(l.sku, invCode),
        title: str(l.name, 'Item').trim(),
        brand: qpVendor,
        units: str(l.unit, 'kg'),
        price: uCost,
        quantity: q,
        lineTotal: Number((q * uCost).toFixed(2)),
        ckMappedItemId: str(l.itemId) || undefined,
        stockProcessed: true,
        batchCodes: invCode ? [invCode] : [],
        hasDeficit: false,
        batchAllocations: [],
      };
    });
    const matchedRestId =
      restaurants.find((r) => r.name.toLowerCase().includes(rName.toLowerCase()) || rName.toLowerCase().includes(r.name.toLowerCase()))?.id ??
      scopeKey;
    const qpTotal = num(qp.total) || Number(qpOrderLines.reduce((s, l) => s + l.lineTotal, 0).toFixed(2));
    const qpPaid = qp.isBillPaid !== undefined ? Boolean(qp.isBillPaid) : true;
    vendorQpInvoices.push({
      id: invCode,
      sourceType: 'quick_purchase',
      sourceDocId: qpDocId,
      vendorName: qpVendor,
      invoiceNo: invCode,
      restaurantName: rName,
      userId: matchedRestId,
      createdAt: str(qp.createdAt),
      orderStatus: 'received',
      paymentStatus: qpPaid ? 'Paid' : 'Pending',
      isBillPaid: qpPaid,
      totalPrice: qpTotal,
      discountedTotal: qp.discountedTotal != null ? num(qp.discountedTotal) : undefined,
      discountType: (str(qp.discountType) as HounslowOrder['discountType']) || undefined,
      discountValue: qp.discountValue != null ? num(qp.discountValue) : undefined,
      discountReason: str(qp.discountReason) || undefined,
      tax: 0,
      deliveryCharges: 0,
      batchCodes: invCode ? [invCode] : [],
      hasDeficit: false,
      items: qpOrderLines,
    });
    for (const l of rawLines) {
      const qty = num(l.qty);
      if (qty <= 0) continue;
      const name = str(l.name, 'Item').trim();
      const k = str(l.itemId) || name.toLowerCase();
      const unitCost = num(l.unitCost);
      const keysToCredit = Array.from(new Set([k, name.toLowerCase()]));
      const qpLot: InventoryBatchLot = {
        lotId: `QP-${str(qp.id)}-${invCode}-${name.toLowerCase()}`,
        batchCode: invCode,
        initialQty: Number(qty.toFixed(2)),
        usedQty: 0,
        remainingQty: Number(qty.toFixed(2)),
        unit: str(l.unit, 'kg'),
        receivedAt: str(qp.createdAt),
        sourceType: 'quick_purchase',
        sourceRef: invCode,
        expiryDate: str(l.expiryDate) || undefined,
      };
      for (const kk of keysToCredit) {
        const nk = kk.trim().toLowerCase();
        if (nk) {
          const arr = poLotsByKey.get(nk) ?? [];
          arr.push(qpLot);
          poLotsByKey.set(nk, arr);
        }
        const entry = scopedItemStats.get(kk) ?? {
          qty: 0,
          acceptedQty: 0,
          pendingQty: 0,
          value: 0,
          batchCodes: new Set<string>(),
          acceptedBatchCodes: new Set<string>(),
          ckItemId: str(l.itemId) || undefined,
        };
        entry.qty += qty;
        entry.acceptedQty += qty;
        entry.value += qty * unitCost;
        if (invCode) {
          entry.batchCodes.add(invCode);
          entry.acceptedBatchCodes.add(invCode);
        }
        scopedItemStats.set(kk, entry);
      }
      const qpMeta = {
        sku: str(l.sku, invCode),
        name,
        category: 'Quick Purchase',
        vendor: 'Quick Purchase',
        unit: str(l.unit, 'kg'),
        unitCost,
        expiryDate: str(l.expiryDate) || '—',
      };
      purchaseMetaByKey.set(k, qpMeta);
      purchaseMetaByKey.set(name.toLowerCase(), qpMeta);
    }
  }

  // Fetch MadrasOps-isolated stock usage logs & EPOS mapping data in parallel
  const [
    rawOpsUsageDocs,
    opsEposUnmappedDocs,
    extEposUnmappedDocs,
    opsEposMappingDocs,
    extEposMappingDocs,
    opsEposEventDocs,
    extEposEventDocs,
  ] = await Promise.all([
    fetchCollection('ops_stock_usage', 400).catch(() => [] as Record<string, unknown>[]),
    fetchCollection('ops_epos_unmapped', 300).catch(() => [] as Record<string, unknown>[]),
    fetchCollection('epos_unmapped_items', 300).catch(() => [] as Record<string, unknown>[]),
    fetchCollection('ops_epos_mappings', 300).catch(() => [] as Record<string, unknown>[]),
    fetchCollection('epos_item_mappings', 300).catch(() => [] as Record<string, unknown>[]),
    fetchCollection('ops_epos_events', 300).catch(() => [] as Record<string, unknown>[]),
    fetchCollection('epos_events', 300).catch(() => [] as Record<string, unknown>[]),
  ]);
  const scopedOpsUsage = rawOpsUsageDocs.filter((u) => {
    const day = (str(u.date) || str(u.createdAt)).slice(0, 10);
    if (day < cutoffDate) return false;
    if (isAll) return true;
    const uid = str(u.userId);
    const rid = str(u.restaurantId);
    if (rid) return rid === scopeKey;
    if (uid) return uid === scopeKey;
    return matchesSelectedScopeName(str(u.restaurantName), undefined, HOUNSLOW_USER_ID);
  });

  const lotsByKey = new Map<string, InventoryBatchLot[]>(poLotsByKey);
  const pushLot = (rawKeys: Array<string | undefined>, lot: InventoryBatchLot) => {
    for (const rk of rawKeys) {
      const nk = rk?.trim().toLowerCase();
      if (!nk) continue;
      const arr = lotsByKey.get(nk) ?? [];
      arr.push(lot);
      lotsByKey.set(nk, arr);
    }
  };

  for (const ord of orders) {
    if (!ACCEPTED_STATUSES.has(ord.orderStatus.toLowerCase())) continue;
    ord.items.forEach((line, lIdx) => {
      if (line.quantity <= 0) return;
      const allocs = line.batchAllocations.filter((a) => num(a.quantity) > 0);
      if (allocs.length > 0) {
        let allocSum = 0;
        allocs.forEach((a, aIdx) => {
          const aq = Number(num(a.quantity).toFixed(2));
          allocSum += aq;
          const code = a.batchCode || line.batchCodes[aIdx] || line.batchCodes[0] || ord.id;
          pushLot([line.ckMappedItemId, line.title], {
            lotId: `ORD-${ord.id}-${lIdx}-${aIdx}-${code}`,
            batchCode: code,
            initialQty: aq,
            usedQty: 0,
            remainingQty: aq,
            unit: line.units,
            receivedAt: ord.createdAt,
            sourceType: 'app_order',
            sourceRef: ord.id,
          });
        });
        const rem = Number((line.quantity - allocSum).toFixed(2));
        if (rem > 0.01) {
          const fallbackCode = line.batchCodes[0] || ord.id;
          pushLot([line.ckMappedItemId, line.title], {
            lotId: `ORD-${ord.id}-${lIdx}-REM-${fallbackCode}`,
            batchCode: fallbackCode,
            initialQty: rem,
            usedQty: 0,
            remainingQty: rem,
            unit: line.units,
            receivedAt: ord.createdAt,
            sourceType: 'app_order',
            sourceRef: ord.id,
          });
        }
      } else {
        const code = line.batchCodes[0] || ord.id;
        const q = Number(line.quantity.toFixed(2));
        pushLot([line.ckMappedItemId, line.title], {
          lotId: `ORD-${ord.id}-${lIdx}-${code}`,
          batchCode: code,
          initialQty: q,
          usedQty: 0,
          remainingQty: q,
          unit: line.units,
          receivedAt: ord.createdAt,
          sourceType: 'app_order',
          sourceRef: ord.id,
        });
      }
    });
  }

  // 3. Parse Wastage & link to batch codes (last 2 days only in MadrasOps)
  const wastage: HounslowWastageRow[] = wastageDocs
    .filter((w) => {
      const day = (str(w.date) || str(w.createdAt)).slice(0, 10);
      return day >= cutoffDate;
    })
    .map((w) => {
      const uId = str(w.userId);
      const rName = restaurantById.get(uId)?.name ?? 'Restaurant';
      const sourceItemId = str(w.sourceItemId) || undefined;
      const itemName = str(w.itemName || w.sourceItemName, 'Unknown Item');
      const storeItem = sourceItemId
        ? storeItemById.get(sourceItemId)
        : storeItemByTitle.get(itemName.trim().toLowerCase());
      const ckId = str(storeItem?.ckMappedItemId);
      const stat =
        (ckId ? scopedItemStats.get(ckId) : undefined) ??
        scopedItemStats.get(itemName.trim().toLowerCase());

      return {
        id: str(w.id),
        date: str(w.date) || shortDate(str(w.createdAt)),
        userId: uId,
        restaurantName: rName,
        itemName,
        sourceItemId,
        itemType: str(w.itemType, 'inventory'),
        quantity: num(w.wastedQuantity),
        unit: str(w.unit, 'kg'),
        estimatedValue: num(w.estimatedValue),
        reason: str(w.reason, 'Other'),
        userName: str(w.userName, 'Staff'),
        description: str(w.description),
        imageUrl: str(w.imageUrl).startsWith('http') ? str(w.imageUrl) : undefined,
        linkedBatchCodes: stat ? Array.from(stat.batchCodes) : [],
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const wasteByBatchCode = new Map<string, HounslowWastageRow[]>();
  for (const w of wastage) {
    for (const code of w.linkedBatchCodes) {
      const list = wasteByBatchCode.get(code) ?? [];
      list.push(w);
      wasteByBatchCode.set(code, list);
    }
  }

  // Downstream Restaurant Usage, Bulk Preparation & Event Indices for Complete Continuous Trace
  interface DownstreamUsageTrace {
    id: string;
    date: string;
    itemName: string;
    qty: number;
    unit: string;
    reason: string;
    notes: string;
    usedBy: string;
    restaurantName: string;
  }
  const usageByBatchCode = new Map<string, DownstreamUsageTrace[]>();
  for (const u of scopedOpsUsage) {
    const uEntry = {
      id: str(u.id),
      date: str(u.date) || shortDate(str(u.createdAt)),
      itemName: str(u.itemName, 'Item'),
      qty: num(u.quantity),
      unit: str(u.unit, 'kg'),
      reason: str(u.reason, 'Kitchen Usage'),
      notes: str(u.notes),
      usedBy: str(u.usedBy, 'Chef'),
      restaurantName: str(u.restaurantName, restaurant.name),
    };
    const breakdown = Array.isArray(u.fifoBreakdown)
      ? (u.fifoBreakdown as Record<string, unknown>[])
      : [];
    for (const br of breakdown) {
      const bCode = str(br.batchCode).trim();
      if (!bCode) continue;
      const list = usageByBatchCode.get(bCode) ?? [];
      list.push({ ...uEntry, qty: num(br.deductedQty, uEntry.qty) });
      usageByBatchCode.set(bCode, list);
    }
  }

  interface BulkPrepUsageTrace {
    batchNo: string;
    batchCode: string;
    prepName: string;
    qty: number;
    unit: string;
    date: string;
    status: string;
    restaurantName: string;
  }
  const bulkPrepBySourceBatch = new Map<string, BulkPrepUsageTrace[]>();
  const scopedPrepBatches = opsPrepBatchDocs.filter((b) => {
    const day = str(b.producedAt).slice(0, 10);
    if (day && day < cutoffDate) return false;
    return matchesSelectedScopeName(
      str(b.restaurantName),
      str(b.restaurantId) || undefined,
      HOUNSLOW_USER_ID
    );
  });
  for (const b of scopedPrepBatches) {
    const batchNo = str(b.batchNo || b.id);
    const batchCode = str(b.batchCode);
    const prepName = str(b.prepName, 'Bulk Preparation');
    const date = shortDate(str(b.producedAt));
    const status = str(b.approvalStatus, 'pending-approval');
    const rName = str(b.restaurantName, restaurant.name);
    const issued = Array.isArray(b.issued) ? (b.issued as Record<string, unknown>[]) : [];
    for (const is of issued) {
      const srcCodes = [str(is.rawBatchCode), str(is.prepBatchNo)].filter(Boolean);
      for (const sc of srcCodes) {
        const list = bulkPrepBySourceBatch.get(sc) ?? [];
        list.push({
          batchNo,
          batchCode,
          prepName,
          qty: num(is.quantity),
          unit: str(is.unit, 'kg'),
          date,
          status,
          restaurantName: rName,
        });
        bulkPrepBySourceBatch.set(sc, list);
      }
    }
  }

  const prepEventsByBatchNo = new Map<string, Record<string, unknown>[]>();
  for (const ev of opsPrepEventDocs) {
    const day = str(ev.at).slice(0, 10);
    if (day && day < cutoffDate) continue;
    if (
      !matchesSelectedScopeName(
        str(ev.restaurantName),
        str(ev.restaurantId) || undefined,
        HOUNSLOW_USER_ID
      )
    ) {
      continue;
    }
    const bNo = str(ev.batchNo);
    if (!bNo) continue;
    const arr = prepEventsByBatchNo.get(bNo) ?? [];
    arr.push(ev);
    prepEventsByBatchNo.set(bNo, arr);
  }

  const appendDownstreamNodes = (
    uidPrefix: string,
    batchCodes: string[],
    nodes: TraceNode[],
    linkedOrders: UnifiedBatchRecord['hounslowOrders'],
    itemNameHint?: string
  ) => {
    const acceptedOrds = linkedOrders.filter((o) =>
      ['accepted', 'received', 'delivered'].includes(o.orderStatus.toLowerCase())
    );
    acceptedOrds.slice(0, 5).forEach((ord, idx) => {
      nodes.push({
        id: `${uidPrefix}-rcpt-${idx}`,
        type: 'receipt',
        label: `Received into ${ord.restaurantName} Inventory`,
        detail: `${ord.orderId} accepted · ${ord.itemTitle} ready for FIFO usage`,
        date: shortDate(ord.createdAt),
        quantity: `${ord.quantity} units`,
        location: ord.restaurantName,
        refCode: ord.orderId,
        status: 'ok',
      });
    });

    const seenUsageIds = new Set<string>();
    for (const bc of batchCodes) {
      for (const u of usageByBatchCode.get(bc) ?? []) {
        const uKey = `${u.id}-${bc}`;
        if (seenUsageIds.has(uKey)) continue;
        seenUsageIds.add(uKey);
        if (itemNameHint && u.itemName.toLowerCase() !== itemNameHint.toLowerCase() && !u.notes.includes(bc)) {
          continue;
        }
        nodes.push({
          id: `${uidPrefix}-use-${uKey}`,
          type: 'usage',
          label: `FIFO Stock Usage (${u.reason})`,
          detail: `${u.itemName} · ${u.notes || 'Kitchen deduction'} · by ${u.usedBy}`,
          date: u.date,
          quantity: `-${u.qty} ${u.unit}`,
          location: u.restaurantName,
          refCode: bc,
          status: 'ok',
        });
      }

      for (const bp of bulkPrepBySourceBatch.get(bc) ?? []) {
        const bKey = `${bp.batchNo}-${bc}`;
        if (seenUsageIds.has(bKey)) continue;
        seenUsageIds.add(bKey);
        nodes.push({
          id: `${uidPrefix}-bp-${bKey}`,
          type: 'bulk_prep',
          label: `Used in Bulk Prep: ${bp.prepName}`,
          detail: `Issued FIFO batch ${bc} -> Julian batch ${bp.batchNo} (${bp.status})`,
          date: bp.date,
          quantity: `${bp.qty} ${bp.unit}`,
          location: bp.restaurantName,
          refCode: bp.batchNo,
          status: bp.status === 'rejected' ? 'alert' : 'ok',
        });
      }
    }
  };

  // 4. Unified Batches (Type 1: Production Batches + Type 2: Raw/GRN Batches)
  const productionRecords: UnifiedBatchRecord[] = batchDocs.map((b) => {
    const uid = str(b.id);
    const batchCode = str(b.batchCode);
    const batchId = str(b.batchId || uid);
    const recipeName = str(b.recipeName, 'Production Batch');
    const recipeId = str(b.recipeId) || undefined;
    const recipe = recipeId ? recipeById.get(recipeId) : undefined;
    const producedItemId = str(b.producedItemId || recipe?.producedItemId) || undefined;
    const ckItem = producedItemId ? ckInvById.get(producedItemId) : undefined;

    const rawIngredients = Array.isArray(b.ingredients)
      ? (b.ingredients as Record<string, unknown>[])
      : [];
    const ingredientsUsed = rawIngredients.map((ing) => {
      const grnAllocs = Array.isArray(ing.grnAllocations)
        ? (ing.grnAllocations as Record<string, unknown>[])
        : [];
      const grnBatchNumbers = grnAllocs
        .map((g) => str(g.grnNumber || g.grnLotId))
        .filter(Boolean);
      return {
        itemId: str(ing.itemId),
        itemName: str(ing.itemName, 'Ingredient'),
        unitType: str(ing.unitType, 'kg'),
        requiredQty: num(ing.requiredQty),
        issuedQty: num(ing.issuedQty),
        grnBatchNumbers,
      };
    });

    const rawPacking = Array.isArray(b.packingResults)
      ? (b.packingResults as Record<string, unknown>[])
      : [];
    const packingResults = rawPacking.map((p) => ({
      packingTypeId: str(p.packingTypeId),
      packingTypeName: str(p.packingTypeName || p.name, 'Pack'),
      storefrontItemId: str(p.storefrontItemId) || undefined,
      quantityPacked: num(p.quantityPacked),
      quantityRemaining: num(p.quantityRemaining),
      multiplier: num(p.multiplier),
    }));

    const isCancelled = str(b.status).toLowerCase() === 'cancelled';
    const linkedOrders =
      ordersByBatchDocId.get(uid) ??
      (!isCancelled ? ordersByBatchCode.get(batchCode) : undefined) ??
      [];
    const linkedWaste = wasteByBatchCode.get(batchCode) ?? [];
    const qtyAllocatedToHounslow = linkedOrders.reduce((s, o) => s + o.quantity, 0);

    const nodes: TraceNode[] = [];
    if (ingredientsUsed.length > 0) {
      const grnSummary = ingredientsUsed
        .flatMap((i) => i.grnBatchNumbers)
        .filter((v, idx, arr) => arr.indexOf(v) === idx)
        .slice(0, 4);
      nodes.push({
        id: `${uid}-ing`,
        type: 'ingredient',
        label: 'Raw Ingredients & GRN Lots',
        detail: ingredientsUsed
          .slice(0, 4)
          .map((i) => {
            const d = formatDisplayQty(i.issuedQty || i.requiredQty, i.unitType);
            return `${i.itemName} (${d.qty} ${d.unit})`;
          })
          .join(', '),
        date: shortDate(str(b.createdAt)),
        quantity: `${ingredientsUsed.length} ingredients`,
        location: 'Central Kitchen',
        refCode: grnSummary.join(', ') || undefined,
        status: 'ok',
      });
    }

    nodes.push({
      id: `${uid}-prod`,
      type: 'production',
      label: `CK Production Batch ${batchCode || batchId}`,
      detail: `${recipeName} (${batchId})`,
      date: shortDate(str(b.completedAt || b.createdAt)),
      quantity: `${num(b.actualYield || b.plannedYield)} ${str(b.plannedYieldUnit, 'kg')}`,
      location: 'Central Kitchen',
      refCode: batchCode,
      status: str(b.status) === 'completed' ? 'ok' : 'warning',
    });

    if (packingResults.length > 0) {
      nodes.push({
        id: `${uid}-pack`,
        type: 'packing',
        label: 'Packed Units',
        detail: packingResults
          .map((p) => `${p.packingTypeName}: ${p.quantityPacked} packed (${p.quantityRemaining} left)`)
          .join(' · '),
        date: shortDate(str(b.completedAt || b.createdAt)),
        quantity: `${packingResults.reduce((s, p) => s + p.quantityPacked, 0)} packs`,
        location: 'Central Kitchen',
        status: 'ok',
      });
    }

    linkedOrders.slice(0, 8).forEach((ord, idx) => {
      nodes.push({
        id: `${uid}-ord-${idx}`,
        type: 'order',
        label: `Allocated to ${ord.restaurantName}`,
        detail: `${ord.orderId} · ${ord.itemTitle} × ${ord.quantity} (${ord.orderStatus})`,
        date: shortDate(ord.createdAt),
        quantity: `${ord.quantity} units`,
        location: ord.restaurantName,
        refCode: ord.orderId,
        status: 'ok',
      });
    });

    linkedWaste.slice(0, 4).forEach((w, idx) => {
      nodes.push({
        id: `${uid}-wst-${idx}`,
        type: 'wastage',
        label: `Wastage at ${w.restaurantName}`,
        detail: `${w.itemName} · ${w.reason} (${w.userName})`,
        date: w.date,
        quantity: `${w.quantity} ${w.unit}`,
        location: w.restaurantName,
        refCode: w.id,
        status: 'warning',
      });
    });

    appendDownstreamNodes(uid, [batchCode].filter(Boolean), nodes, linkedOrders, recipeName);

    const unitCost = num(ckItem?.topLevelCostPrice || ckItem?.actualPriceBase);

    return {
      uid,
      batchType: 'production',
      batchCode: batchCode || batchId,
      batchId,
      itemName: recipeName,
      itemId: producedItemId,
      recipeId,
      category: str(b.category, 'Central Kitchen'),
      supplierOrStation: 'Central Kitchen Production',
      date: shortDate(str(b.createdAt)),
      completedAt: str(b.completedAt) || undefined,
      expiryDate: str(b.expiryDate) || undefined,
      unit: str(b.plannedYieldUnit, 'kg'),
      qtyInitial: num(b.actualYield || b.plannedYield),
      qtyRemaining: num(b.remainingYield),
      qtyAllocatedToHounslow,
      unitCost,
      status: str(b.status, 'completed'),
      hounslowOrders: linkedOrders,
      hounslowWaste: linkedWaste.map((w) => ({
        id: w.id,
        date: w.date,
        restaurantName: w.restaurantName,
        itemName: w.itemName,
        quantity: w.quantity,
        unit: w.unit,
        estimatedValue: w.estimatedValue,
        reason: w.reason,
      })),
      ingredientsUsed,
      packingResults,
      nodes,
    };
  });

  const rawGrnRecords: UnifiedBatchRecord[] = stockInDocs.flatMap((si): UnifiedBatchRecord[] => {
    const uid = str(si.id);
    const batchCode = str(si.batchCode || si.invoiceNumber || uid.slice(0, 8)).trim();
    const invoiceNumber = str(si.invoiceNumber, 'GRN');
    const itemId = str(si.itemId);
    const ckItem = ckInvById.get(itemId);
    const baseUnitType = str(si.baseUnitType || ckItem?.baseUnitType, 'kg');
    const disp = formatDisplayQty(num(si.quantityBase), baseUnitType);
    const linkedOrders =
      ordersByBatchDocId.get(uid) ?? ordersByBatchCode.get(batchCode) ?? [];

    if (!isAll) {
      const siRestId = str(si.restaurantId).trim();
      const siRestName = str(si.restaurant).trim();
      const hasExplicitOutlet =
        Boolean(siRestId) ||
        (Boolean(siRestName) &&
          !['central kitchen', 'all', 'all restaurants', 'restaurant'].includes(
            siRestName.toLowerCase()
          ));
      if (hasExplicitOutlet) {
        if (!matchesSelectedScopeName(siRestName, siRestId || undefined, HOUNSLOW_USER_ID)) {
          return [];
        }
      } else if (linkedOrders.length === 0) {
        return [];
      }
    }

    const usedInBatches = productionRecords.filter((pb) =>
      pb.ingredientsUsed.some((ing) => ing.itemId === itemId)
    );

    const nodes: TraceNode[] = [
      {
        id: `${uid}-grn`,
        type: 'ingredient',
        label: `Raw / GRN Intake (${batchCode})`,
        detail: `${str(si.itemName, 'Raw Material')} · Supplier: ${str(si.supplier, 'Supplier')} · Inv ${invoiceNumber}`,
        date: str(si.deliveryDate) || shortDate(str(si.createdAt)),
        quantity: `${num(si.quantityRaw) || disp.qty} ${str(si.unitLevelRaw || disp.unit)}`,
        location: 'Central Kitchen Goods In',
        refCode: batchCode,
        status: 'ok',
      },
    ];

    usedInBatches.slice(0, 5).forEach((pb, idx) => {
      nodes.push({
        id: `${uid}-used-${idx}`,
        type: 'production',
        label: `Used in CK Batch ${pb.batchCode}`,
        detail: `${pb.itemName} (${pb.batchId})`,
        date: pb.date,
        quantity: `${pb.qtyInitial} ${pb.unit}`,
        location: 'Central Kitchen',
        refCode: pb.batchCode,
        status: 'ok',
      });
    });

    linkedOrders.slice(0, 5).forEach((ord, idx) => {
      nodes.push({
        id: `${uid}-ord-${idx}`,
        type: 'order',
        label: `Allocated to ${ord.restaurantName}`,
        detail: `${ord.orderId} · ${ord.itemTitle} × ${ord.quantity}`,
        date: shortDate(ord.createdAt),
        quantity: `${ord.quantity} units`,
        location: ord.restaurantName,
        refCode: ord.orderId,
        status: 'ok',
      });
    });

    appendDownstreamNodes(
      uid,
      [batchCode].filter(Boolean),
      nodes,
      linkedOrders,
      str(si.itemName || ckItem?.name) || undefined
    );

    return [{
      uid,
      batchType: 'raw_grn',
      batchCode,
      batchId: invoiceNumber ? `GRN-${invoiceNumber}` : `GRN-${uid.slice(0, 6).toUpperCase()}`,
      itemName: str(si.itemName || ckItem?.name, 'Raw Material'),
      itemId,
      category: 'Raw / GRN Intake',
      supplierOrStation: str(si.supplier, 'Approved Supplier'),
      date: str(si.deliveryDate) || shortDate(str(si.createdAt)),
      expiryDate: str(si.expiryDate) || undefined,
      unit: disp.unit,
      qtyInitial: disp.qty,
      qtyRemaining: ckItem ? formatDisplayQty(num(ckItem.stockBase), baseUnitType).qty : disp.qty,
      qtyAllocatedToHounslow: linkedOrders.reduce((s, o) => s + o.quantity, 0),
      unitCost: num(si.pricePaid),
      status: 'received',
      hounslowOrders: linkedOrders,
      hounslowWaste: [],
      ingredientsUsed: [],
      packingResults: [],
      nodes,
    }];
  });

  const existingRawCodes = new Set(rawGrnRecords.map((r) => `${r.batchCode}|${r.itemName.toLowerCase()}`));
  const poQpRawRecords: UnifiedBatchRecord[] = [];
  for (const inv of [...vendorPoInvoices, ...vendorQpInvoices]) {
    for (const line of inv.items) {
      const code = line.batchCodes[0] || inv.invoiceNo || inv.id;
      const dedupKey = `${code}|${line.title.trim().toLowerCase()}`;
      if (!code || existingRawCodes.has(dedupKey)) continue;
      existingRawCodes.add(dedupKey);
      const uid = `poqp-${inv.id}-${line.title.replace(/\W+/g, '').slice(0, 8)}`;
      const linkedOrd: UnifiedBatchRecord['hounslowOrders'] = [
        {
          orderId: inv.id,
          restaurantName: inv.restaurantName,
          createdAt: inv.createdAt,
          itemTitle: line.title,
          quantity: line.quantity,
          orderStatus: inv.orderStatus,
        },
      ];
      const nodes: TraceNode[] = [
        {
          id: `${uid}-intake`,
          type: 'ingredient',
          label: `${inv.sourceType === 'quick_purchase' ? 'Quick Purchase' : 'Vendor PO GRN'} (${code})`,
          detail: `${line.title} · Supplier: ${inv.vendorName || line.brand} · Invoice ${inv.invoiceNo || inv.id}`,
          date: shortDate(inv.createdAt),
          quantity: `${line.quantity} ${line.units}`,
          location: inv.restaurantName,
          refCode: code,
          status: 'ok',
        },
      ];
      appendDownstreamNodes(uid, [code], nodes, linkedOrd, line.title);
      poQpRawRecords.push({
        uid,
        batchType: 'raw_grn',
        batchCode: code,
        batchId: inv.invoiceNo || inv.id,
        itemName: line.title,
        itemId: line.ckMappedItemId,
        category: inv.sourceType === 'quick_purchase' ? 'Quick Purchase' : 'Vendor PO GRN',
        supplierOrStation: inv.vendorName || line.brand,
        date: shortDate(inv.createdAt),
        unit: line.units,
        qtyInitial: line.quantity,
        qtyRemaining: line.quantity,
        qtyAllocatedToHounslow: line.quantity,
        unitCost: line.price,
        status: inv.orderStatus || 'received',
        hounslowOrders: linkedOrd,
        hounslowWaste: [],
        ingredientsUsed: [],
        packingResults: [],
        nodes,
      });
    }
  }

  const bulkPrepRecords: UnifiedBatchRecord[] = scopedPrepBatches.map((b) => {
    const batchNo = str(b.batchNo || b.id);
    const julianCode = str(b.batchCode);
    const prepName = str(b.prepName, 'Bulk Preparation');
    const unit = str(b.unit, 'kg');
    const actualYield = num(b.actualYield || b.targetYield);
    const issuedRaw = Array.isArray(b.issued) ? (b.issued as Record<string, unknown>[]) : [];
    const ingredientsUsed = issuedRaw.map((is) => ({
      itemId: str(is.sku),
      itemName: str(is.name, 'Ingredient'),
      unitType: str(is.unit, 'kg'),
      requiredQty: num(is.quantity),
      issuedQty: num(is.quantity),
      grnBatchNumbers: [str(is.rawBatchCode || is.prepBatchNo)].filter(Boolean),
    }));

    const eventsForBatch = prepEventsByBatchNo.get(batchNo) ?? [];
    let consumed = 0;
    const nodes: TraceNode[] = [];
    const allSrcCodes = ingredientsUsed.flatMap((i) => i.grnBatchNumbers);
    if (ingredientsUsed.length > 0) {
      nodes.push({
        id: `bp-${batchNo}-ing`,
        type: 'ingredient',
        label: 'Raw & FIFO Ingredients Issued',
        detail: ingredientsUsed
          .map((i) => `${i.itemName} (${i.issuedQty} ${i.unitType}${i.grnBatchNumbers[0] ? ` · #${i.grnBatchNumbers[0]}` : ''})`)
          .join(', '),
        date: shortDate(str(b.producedAt)),
        quantity: `${ingredientsUsed.length} ingredient(s)`,
        location: str(b.restaurantName, restaurant.name),
        refCode: allSrcCodes.join(', ') || undefined,
        status: 'ok',
      });
    }

    nodes.push({
      id: `bp-${batchNo}-run`,
      type: 'bulk_prep',
      label: `Bulk Preparation Batch ${batchNo}`,
      detail: `${prepName} (Julian ${julianCode}) · Prepared by ${str(b.preparedBy, 'Chef')}${str(b.approvedBy) ? ` · Approved by ${str(b.approvedBy)}` : ''} · £${num(b.unitCost).toFixed(2)}/${unit}`,
      date: shortDate(str(b.producedAt)),
      quantity: `${actualYield} ${unit}`,
      location: `${str(b.restaurantName, restaurant.name)} · ${str(b.storageLocation, 'Kitchen')}`,
      refCode: batchNo,
      status: str(b.approvalStatus) === 'rejected' ? 'alert' : 'ok',
    });

    for (const ev of eventsForBatch) {
      const evType = str(ev.type, 'usage');
      const qty = num(ev.quantity);
      if (['usage', 'wastage', 'expired', 'spoiled', 'rejected', 'transfer-out'].includes(evType)) {
        consumed += qty;
      } else if (evType === 'adjustment') {
        consumed -= qty;
      }
      const isWaste = ['wastage', 'expired', 'spoiled', 'rejected'].includes(evType);
      nodes.push({
        id: `bp-${batchNo}-ev-${str(ev.id)}`,
        type: isWaste ? 'wastage' : evType === 'transfer-out' ? 'bulk_prep' : 'usage',
        label: `Prepared Stock ${evType.toUpperCase()}`,
        detail: `${str(ev.note) || 'Prepared batch movement'} · by ${str(ev.by, 'Staff')}`,
        date: shortDate(str(ev.at)),
        quantity: `${qty} ${unit}`,
        location: str(ev.restaurantName, restaurant.name),
        refCode: batchNo,
        status: isWaste ? 'warning' : 'ok',
      });
    }

    for (const subUse of bulkPrepBySourceBatch.get(batchNo) ?? []) {
      nodes.push({
        id: `bp-${batchNo}-sub-${subUse.batchNo}`,
        type: 'bulk_prep',
        label: `Used in Sub-Prep: ${subUse.prepName}`,
        detail: `Issued to ${subUse.batchNo} (${subUse.status})`,
        date: subUse.date,
        quantity: `${subUse.qty} ${subUse.unit}`,
        location: subUse.restaurantName,
        refCode: subUse.batchNo,
        status: 'ok',
      });
    }

    const approval = str(b.approvalStatus, 'pending-approval');
    return {
      uid: `bulk-${batchNo}`,
      batchType: 'bulk_prep',
      batchCode: batchNo,
      batchId: julianCode || str(b.prepId),
      itemName: prepName,
      itemId: str(b.prepId),
      category: 'Bulk Preparation',
      supplierOrStation: `${str(b.restaurantName, restaurant.name)} Kitchen`,
      date: shortDate(str(b.producedAt)),
      completedAt: str(b.producedAt),
      expiryDate: str(b.expiryDate) || undefined,
      unit,
      qtyInitial: actualYield,
      qtyRemaining: Number(Math.max(0, actualYield - consumed).toFixed(3)),
      qtyAllocatedToHounslow: 0,
      unitCost: num(b.unitCost),
      status: approval === 'approved' ? 'completed' : approval === 'rejected' ? 'cancelled' : 'in_progress',
      hounslowOrders: [],
      hounslowWaste: [],
      ingredientsUsed,
      packingResults: [],
      nodes,
    };
  });

  const batches: UnifiedBatchRecord[] = [
    ...bulkPrepRecords,
    ...productionRecords,
    ...rawGrnRecords,
    ...poQpRawRecords,
  ]
    .filter((b) => b.date >= cutoffDate || b.hounslowOrders.length > 0 || b.batchType === 'bulk_prep')
    .sort((a, b) => {
      const aLinked = a.hounslowOrders.length > 0 || a.batchType === 'bulk_prep' ? 1 : 0;
      const bLinked = b.hounslowOrders.length > 0 || b.batchType === 'bulk_prep' ? 1 : 0;
      if (aLinked !== bLinked) return bLinked - aLinked;
      return b.date.localeCompare(a.date);
    });

  // 5. Inventory (Scoped strictly to Accepted/Ordered App Orders & Restaurant Manual Entries — no MFCPU dump)
  const wastageQtyByKey = new Map<string, number>();
  for (const w of wastage) {
    if (w.sourceItemId) {
      wastageQtyByKey.set(w.sourceItemId, (wastageQtyByKey.get(w.sourceItemId) ?? 0) + w.quantity);
    }
    const nKey = w.itemName.trim().toLowerCase();
    if (nKey) {
      wastageQtyByKey.set(nKey, (wastageQtyByKey.get(nKey) ?? 0) + w.quantity);
    }
  }

  const seenInvKeys = new Set<string>();
  const inventory: HounslowInventoryRow[] = [];

  for (const s of storeItemDocs) {
    const ckId = str(s.ckMappedItemId) || undefined;
    const title = str(s.title).trim();
    if (title && seenInvKeys.has(title.toLowerCase())) continue;
    const stat =
      scopedItemStats.get(str(s.id)) ??
      (ckId ? scopedItemStats.get(ckId) : undefined) ??
      scopedItemStats.get(title.toLowerCase());

    const hasAcceptedStock = (stat?.acceptedQty ?? 0) > 0;
    const manualInScope =
      Boolean(s.manualEntry) &&
      matchesSelectedScopeName(str(s.restaurantName), str(s.restaurantId) || undefined, HOUNSLOW_USER_ID);
    const hasManualPositiveStock = manualInScope && num(s.availableQuantity) > 0;
    // Show strictly items from Accepted Orders / Received POs or explicitly stocked manual entries (never pending orders)
    if (!hasAcceptedStock && !hasManualPositiveStock) continue;

    const ckItem = ckId ? ckInvById.get(ckId) : undefined;
    const pMeta =
      purchaseMetaByKey.get(str(s.id)) ??
      (ckId ? purchaseMetaByKey.get(ckId) : undefined) ??
      purchaseMetaByKey.get(title.toLowerCase());
    const wastedQty =
      wastageQtyByKey.get(str(s.id)) ??
      (ckId ? wastageQtyByKey.get(ckId) : undefined) ??
      wastageQtyByKey.get(title.toLowerCase()) ??
      0;
    const acceptedQty = stat?.acceptedQty ?? 0;
    const availableQuantity = Number(
      Math.max(0, acceptedQty + (hasManualPositiveStock ? num(s.availableQuantity) : 0) - wastedQty).toFixed(2)
    );
    const soldQuantity = num(s.soldQuantity);
    const acceptedUnitCost =
      pMeta && pMeta.unitCost > 0
        ? pMeta.unitCost
        : stat && stat.acceptedQty > 0 && stat.value > 0
          ? Number((stat.value / stat.acceptedQty).toFixed(2))
          : 0;
    const sellingPrice =
      acceptedUnitCost > 0 ? acceptedUnitCost : num(s.price || ckItem?.topLevelSellingPrice);
    const costPerUnit =
      acceptedUnitCost > 0
        ? acceptedUnitCost
        : Boolean(s.opsOnly || s.manualEntry)
          ? num(s.costPrice) || sellingPrice
          : num(ckItem?.topLevelCostPrice) || num(s.costPrice) || sellingPrice;
    const rawVendor = str(s.vendor);
    const resolvedVendor =
      pMeta?.vendor && (!rawVendor || rawVendor === 'Madras Flavours')
        ? pMeta.vendor
        : rawVendor || pMeta?.vendor || 'Madras Flavours';
    const ckStockBase = num(ckItem?.stockBase);
    const baseUnitType = str(ckItem?.baseUnitType, 'kg');
    const unitLabel = str(s.units, 'Units');
    const hierarchy: HierarchyStep[] = Array.isArray(ckItem?.hierarchy)
      ? (ckItem!.hierarchy as Record<string, unknown>[]).map((h) => ({
        label: str(h.label, 'Pack'),
        multiplier: num(h.multiplier, 1),
        baseUnit: str(h.baseUnit) || undefined,
      }))
      : [];
    const packMultiplierBase = inferPackMultiplierBase(title, unitLabel, baseUnitType, hierarchy);

    const activeProdBatches = ckId
      ? productionRecords.filter((b) => b.itemId === ckId && b.batchCode)
      : [];
    const activeRawBatches = ckId
      ? rawGrnRecords.filter((b) => b.itemId === ckId && b.batchCode)
      : [];

    const batchCodeSet = new Set<string>();
    stat?.acceptedBatchCodes.forEach((c) => batchCodeSet.add(c));
    if (batchCodeSet.size === 0 && hasManualPositiveStock) {
      activeProdBatches.slice(0, 3).forEach((b) => batchCodeSet.add(b.batchCode));
      activeRawBatches.slice(0, 2).forEach((b) => batchCodeSet.add(b.batchCode));
    }

    const itemLookupKeys = new Set(
      [str(s.id), ckId, title.trim()].map((v) => (v ?? '').trim().toLowerCase()).filter(Boolean)
    );
    const seenLotIds = new Set<string>();
    const fifoLots: InventoryBatchLot[] = [];
    for (const nk of itemLookupKeys) {
      for (const lot of lotsByKey.get(nk) ?? []) {
        if (seenLotIds.has(lot.lotId)) continue;
        seenLotIds.add(lot.lotId);
        fifoLots.push({ ...lot });
        if (lot.batchCode) batchCodeSet.add(lot.batchCode);
      }
    }
    const manualQty = hasManualPositiveStock ? Number(num(s.availableQuantity).toFixed(2)) : 0;
    if (manualQty > 0) {
      const mCode = activeProdBatches[0]?.batchCode ?? activeRawBatches[0]?.batchCode ?? 'OPENING-STOCK';
      fifoLots.push({
        lotId: `MANUAL-${str(s.id)}`,
        batchCode: mCode,
        initialQty: manualQty,
        usedQty: 0,
        remainingQty: manualQty,
        unit: unitLabel,
        receivedAt: str(s.createdAt) || cutoffDate,
        sourceType: 'manual',
        sourceRef: 'Manual Stock',
      });
    }
    fifoLots.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
    let itemConsumed = 0;
    for (const w of wastage) {
      const wKeys = [w.sourceItemId, w.itemName].map((v) => (v ?? '').trim().toLowerCase()).filter(Boolean);
      if (wKeys.some((wk) => itemLookupKeys.has(wk))) itemConsumed += w.quantity;
    }
    for (const u of scopedOpsUsage) {
      const uKeys = [str(u.itemId), str(u.itemName)].map((v) => v.trim().toLowerCase()).filter(Boolean);
      if (uKeys.some((uk) => itemLookupKeys.has(uk))) {
        const rawQty = num(u.quantity);
        const uUnit = str(u.unit, unitLabel);
        if (uUnit.toLowerCase() === unitLabel.toLowerCase()) {
          itemConsumed += rawQty;
        } else {
          const inBase = toBaseUnits(rawQty, uUnit, packMultiplierBase, baseUnitType);
          itemConsumed += fromBaseUnits(inBase, unitLabel, packMultiplierBase);
        }
      }
    }
    let drainRem = itemConsumed;
    for (const lot of fifoLots) {
      if (drainRem <= 0) break;
      const take = Math.min(lot.initialQty, drainRem);
      lot.usedQty = Number(take.toFixed(2));
      lot.remainingQty = Number(Math.max(0, lot.initialQty - take).toFixed(2));
      drainRem = Number(Math.max(0, drainRem - take).toFixed(4));
    }
    const fifoAvailableQty =
      fifoLots.length > 0
        ? Number(fifoLots.reduce((sum, lot) => sum + lot.remainingQty, 0).toFixed(2))
        : availableQuantity;

    const latestExpiry =
      activeProdBatches.find((b) => b.expiryDate)?.expiryDate ??
      activeRawBatches.find((b) => b.expiryDate)?.expiryDate ??
      '—';

    let status: HounslowInventoryRow['status'] = 'healthy';
    if (Array.from(batchCodeSet).some((c) => c.startsWith('DEFICIT-')) || fifoAvailableQty < 0) status = 'deficit';
    else if (fifoAvailableQty <= 5) status = 'low';

    const rowKey = str(s.id);
    seenInvKeys.add(title.toLowerCase());
    inventory.push({
      id: rowKey,
      sku: str(ckItem?.itemCode, `SF-${rowKey.slice(0, 6).toUpperCase()}`),
      name: title || str(ckItem?.name, 'Item'),
      brand: str(s.brand, 'Madras Flavours'),
      vendor: resolvedVendor,
      category: str(s.categoryName) || (categoryNameById.get(str(s.categoryId)) ?? 'General'),
      categoryId: str(s.categoryId) || undefined,
      isActive: s.isActive !== false,
      opsOnly: Boolean(s.opsOnly),
      ckItemId: ckId,
      ckMappedPackingTypeId: str(s.ckMappedPackingTypeId) || undefined,
      storefrontItemId: rowKey,
      availableQuantity: fifoAvailableQty,
      soldQuantity,
      acceptedOrderQty: stat?.acceptedQty ?? 0,
      pendingOrderQty: stat?.pendingQty ?? 0,
      ckStockBase,
      baseUnitType,
      unit: unitLabel,
      packMultiplierBase,
      hierarchy,
      costPerUnit,
      sellingPrice,
      totalValue: Number((Math.max(fifoAvailableQty, 0) * costPerUnit).toFixed(2)),
      orderedByHounslowQty: stat?.qty ?? 0,
      orderedByHounslowValue: Number((stat?.value ?? 0).toFixed(2)),
      expiryDate: latestExpiry,
      batchCodes: Array.from(batchCodeSet),
      acceptedBatchCodes: stat ? Array.from(stat.acceptedBatchCodes) : [],
      batchLots: fifoLots,
      productionBatchCount: activeProdBatches.length,
      rawBatchCount: activeRawBatches.length,
      status,
    });
  }

  for (const [k, stat] of scopedItemStats.entries()) {
    if (stat.acceptedQty <= 0) continue;
    if (seenInvKeys.has(k)) continue;
    const ckItem = stat.ckItemId ? ckInvById.get(stat.ckItemId) : undefined;
    if (ckItem && seenInvKeys.has(str(ckItem.name).trim().toLowerCase())) continue;

    const pMeta = purchaseMetaByKey.get(k);
    const matchingLine = orders
      .filter((o) => ACCEPTED_STATUSES.has(o.orderStatus.toLowerCase()))
      .flatMap((o) => o.items)
      .find((l) => (l.ckMappedItemId || l.title.toLowerCase()) === k);

    const resolvedName = pMeta?.name ?? matchingLine?.title;
    if (!resolvedName) continue;
    if (seenInvKeys.has(resolvedName.toLowerCase())) continue;
    seenInvKeys.add(resolvedName.toLowerCase());

    const fbLookupKeys = new Set(
      [k, stat.ckItemId, resolvedName.trim()].map((v) => (v ?? '').trim().toLowerCase()).filter(Boolean)
    );
    const fbSeenLotIds = new Set<string>();
    const fbLots: InventoryBatchLot[] = [];
    for (const nk of fbLookupKeys) {
      for (const lot of lotsByKey.get(nk) ?? []) {
        if (fbSeenLotIds.has(lot.lotId)) continue;
        fbSeenLotIds.add(lot.lotId);
        fbLots.push({ ...lot });
      }
    }
    fbLots.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
    let fbConsumed = 0;
    for (const w of wastage) {
      const wKeys = [w.sourceItemId, w.itemName].map((v) => (v ?? '').trim().toLowerCase()).filter(Boolean);
      if (wKeys.some((wk) => fbLookupKeys.has(wk))) fbConsumed += w.quantity;
    }
    for (const u of scopedOpsUsage) {
      const uKeys = [str(u.itemId), str(u.itemName)].map((v) => v.trim().toLowerCase()).filter(Boolean);
      if (uKeys.some((uk) => fbLookupKeys.has(uk))) fbConsumed += num(u.quantity);
    }
    let fbDrain = fbConsumed;
    for (const lot of fbLots) {
      if (fbDrain <= 0) break;
      const take = Math.min(lot.initialQty, fbDrain);
      lot.usedQty = Number(take.toFixed(2));
      lot.remainingQty = Number(Math.max(0, lot.initialQty - take).toFixed(2));
      fbDrain = Number(Math.max(0, fbDrain - take).toFixed(4));
    }
    const avail =
      fbLots.length > 0
        ? Number(fbLots.reduce((sum, lot) => sum + lot.remainingQty, 0).toFixed(2))
        : Number(Math.max(0, stat.acceptedQty - fbConsumed).toFixed(2));
    const fbBatchSet = new Set<string>(stat.acceptedBatchCodes);
    fbLots.forEach((l) => { if (l.batchCode) fbBatchSet.add(l.batchCode); });
    const unitLabel = pMeta?.unit ?? matchingLine?.units ?? 'kg';
    const sellingPrice = pMeta?.unitCost ?? matchingLine?.price ?? 0;
    const costPerUnit = pMeta?.unitCost ?? (num(ckItem?.topLevelCostPrice) || sellingPrice);
    const baseUnitType = str(ckItem?.baseUnitType, 'kg');
    const packMultiplierBase = inferPackMultiplierBase(resolvedName, unitLabel, baseUnitType);
    inventory.push({
      id: stat.ckItemId ?? `ord-${k.slice(0, 8)}`,
      sku: pMeta?.sku ?? str(ckItem?.itemCode, `ORD-${k.slice(0, 6).toUpperCase()}`),
      name: resolvedName,
      brand: matchingLine?.brand || 'Madras Flavours',
      vendor: pMeta?.vendor ?? 'Madras Flavours',
      category: pMeta?.category ?? 'Accepted Orders',
      isActive: true,
      ckItemId: stat.ckItemId,
      availableQuantity: avail,
      soldQuantity: 0,
      acceptedOrderQty: stat.acceptedQty,
      pendingOrderQty: stat.pendingQty,
      ckStockBase: num(ckItem?.stockBase),
      baseUnitType,
      unit: unitLabel,
      packMultiplierBase,
      hierarchy: [],
      costPerUnit,
      sellingPrice,
      totalValue: Number((avail * costPerUnit).toFixed(2)),
      orderedByHounslowQty: stat.qty,
      orderedByHounslowValue: Number(stat.value.toFixed(2)),
      expiryDate: pMeta?.expiryDate ?? '—',
      batchCodes: Array.from(fbBatchSet),
      acceptedBatchCodes: Array.from(stat.acceptedBatchCodes),
      batchLots: fbLots,
      productionBatchCount: 0,
      rawBatchCount: 0,
      status: Array.from(fbBatchSet).some((c) => c.startsWith('DEFICIT-')) ? 'deficit' : 'healthy',
    });
  }

  inventory.sort((a, b) => b.orderedByHounslowValue - a.orderedByHounslowValue);

  // 6. Recipe Costing (only added recipes in ops_recipes within the last 2 days, scoped by restaurant)
  const recentOpsRecipes: Record<string, unknown>[] = [];
  for (const o of opsRecipeDocs) {
    const day = (str(o.updatedAt) || str(o.createdAt)).slice(0, 10);
    if (day && day < cutoffDate) continue;
    if (!matchesSelectedScopeName(str(o.restaurantName), str(o.restaurantId) || undefined, HOUNSLOW_USER_ID)) {
      continue;
    }
    recentOpsRecipes.push(o);
  }

  const inventoryByKey = new Map<string, HounslowInventoryRow>();
  for (const inv of inventory) {
    inventoryByKey.set(inv.id.toLowerCase(), inv);
    inventoryByKey.set(inv.name.trim().toLowerCase(), inv);
    if (inv.ckItemId) inventoryByKey.set(inv.ckItemId.toLowerCase(), inv);
    if (inv.storefrontItemId) inventoryByKey.set(inv.storefrontItemId.toLowerCase(), inv);
  }

  const prepBatchCodesByKey = new Map<string, string[]>();
  const addPrepBatchCode = (key: string, code: string) => {
    const k = key.trim().toLowerCase();
    const c = code.trim();
    if (!k || !c) return;
    const arr = prepBatchCodesByKey.get(k) ?? [];
    if (!arr.includes(c)) arr.push(c);
    prepBatchCodesByKey.set(k, arr);
  };
  for (const b of opsPrepBatchDocs) {
    if (str(b.approvalStatus) !== 'approved') continue;
    if (!matchesSelectedScopeName(str(b.restaurantName), str(b.restaurantId) || undefined, HOUNSLOW_USER_ID)) {
      continue;
    }
    const prepId = str(b.prepId);
    const prepName = str(b.prepName);
    const batchNo = str(b.batchNo);
    const batchCode = str(b.batchCode);
    for (const k of [prepId, prepName]) {
      if (batchNo) addPrepBatchCode(k, batchNo);
      if (batchCode) addPrepBatchCode(k, batchCode);
      if (Array.isArray(b.issued)) {
        for (const is of b.issued as Record<string, unknown>[]) {
          if (str(is.rawBatchCode)) addPrepBatchCode(k, str(is.rawBatchCode));
          if (str(is.prepBatchNo)) addPrepBatchCode(k, str(is.prepBatchNo));
        }
      }
    }
  }

  const buildComponents = (
    rawIngredients: Record<string, unknown>[],
    isOpsCustom: boolean
  ): RecipeComponentCost[] =>
    rawIngredients.map((ing) => {
      const itemId = str(ing.itemId);
      const ingName = str(ing.itemName, 'Ingredient');
      const ingInv = ckInvById.get(itemId);
      const invIngMatch =
        inventoryByKey.get(itemId.toLowerCase()) ??
        inventoryByKey.get(ingName.trim().toLowerCase());
      const qtyBase = num(ing.quantityBase || ing.requiredQty);
      const baseUnitType = str(ing.baseUnitType || ingInv?.baseUnitType, invIngMatch?.baseUnitType || 'kg');
      const disp = formatDisplayQty(qtyBase, baseUnitType);
      const targetUnit = str(ing.unit, invIngMatch?.unit || disp.unit);
      const packMult = invIngMatch?.packMultiplierBase ?? 1000;
      const qtyInTargetUnit = fromBaseUnits(qtyBase, targetUnit, packMult);
      const savedCostPerUnit = num(ing.costPerDisplayUnit);
      const actualPriceBase = num(ingInv?.actualPriceBase);
      const topLevelCost = num(ingInv?.topLevelCostPrice);
      const explicitCost = num(ing.portionCost);
      const invUnitCost = invIngMatch
        ? calculateUnitPricing({
          primaryPrice: invIngMatch.costPerUnit > 0 ? invIngMatch.costPerUnit : invIngMatch.sellingPrice,
          primaryUnit: invIngMatch.unit || 'kg',
          selectedQty: 1,
          selectedUnit: targetUnit,
          packMultiplierBase: packMult,
          baseUnitType,
        }).unitPriceInSelected
        : 0;
      const unitCost =
        (isOpsCustom && savedCostPerUnit > 0 ? savedCostPerUnit : 0) ||
        invUnitCost ||
        topLevelCost ||
        savedCostPerUnit ||
        Number((actualPriceBase * 1000).toFixed(4));
      const portionCost =
        explicitCost > 0 && isOpsCustom
          ? explicitCost
          : unitCost > 0
            ? Number((qtyInTargetUnit * unitCost).toFixed(2))
            : actualPriceBase > 0
              ? Number((qtyBase * actualPriceBase).toFixed(2))
              : 0;
      const grnCodes = (stockInByItemId.get(itemId) ?? [])
        .filter((s) => (str(s.deliveryDate) || str(s.createdAt)).slice(0, 10) >= cutoffDate)
        .map((s) => str(s.batchCode || s.invoiceNumber))
        .filter(Boolean)
        .slice(0, 3);
      const prepCodes = [
        ...(prepBatchCodesByKey.get(itemId.toLowerCase()) ?? []),
        ...(prepBatchCodesByKey.get(ingName.trim().toLowerCase()) ?? []),
      ];
      const savedBatchCodes = Array.isArray(ing.grnBatchCodes)
        ? (ing.grnBatchCodes as unknown[]).map((x) => str(x)).filter(Boolean)
        : [];
      const mergedBatchCodes = Array.from(
        new Set([
          ...prepCodes,
          ...(invIngMatch?.batchCodes ?? []),
          ...grnCodes,
          ...savedBatchCodes,
        ])
      ).slice(0, 5);

      return {
        itemId,
        ingredient: str(ing.itemName || ingInv?.name || invIngMatch?.name, 'Ingredient'),
        quantityBase: qtyBase,
        unit: str(ing.unit, invIngMatch?.unit || disp.unit),
        costPerDisplayUnit: unitCost,
        portionCost,
        availableStockBase: invIngMatch
          ? invIngMatch.availableQuantity * invIngMatch.packMultiplierBase
          : num(ingInv?.stockBase),
        grnBatchCodes: mergedBatchCodes,
      };
    });

  const recipes: HounslowRecipeCostRow[] = [];
  const emittedRecipeIds = new Set<string>();

  for (const r of recentOpsRecipes) {
    const id = str(r.id);
    const name = str(r.name, 'Recipe').trim();
    if (!id || emittedRecipeIds.has(id)) continue;
    emittedRecipeIds.add(id);

    const yieldQty = num(r.yieldQty, 1) || 1;
    const yieldUnit = str(r.yieldUnit, 'kg');
    const rawIngredients = Array.isArray(r.ingredients)
      ? (r.ingredients as Record<string, unknown>[])
      : [];
    const components = buildComponents(rawIngredients, true);
    const ingredientCostTotal = Number(
      components.reduce((s, c) => s + c.portionCost, 0).toFixed(2)
    );
    const hasManualActual =
      r.manualActualPrice !== undefined &&
      r.manualActualPrice !== null &&
      String(r.manualActualPrice) !== '';
    const manualActualPrice = hasManualActual ? num(r.manualActualPrice) : null;
    const autoCostPerUnit = ingredientCostTotal / yieldQty;
    const costPerUnit =
      manualActualPrice !== null
        ? Number(manualActualPrice.toFixed(4))
        : autoCostPerUnit > 0 && autoCostPerUnit < 0.01
          ? Number(autoCostPerUnit.toFixed(4))
          : Number(autoCostPerUnit.toFixed(2));
    const sellingPrice = num(r.sellingPrice);
    const grossProfitPerUnit = Number((sellingPrice - costPerUnit).toFixed(2));
    const grossMarginPct =
      sellingPrice > 0 ? Number(((grossProfitPerUnit / sellingPrice) * 100).toFixed(1)) : 0;
    const foodCostPct =
      sellingPrice > 0 ? Number(((costPerUnit / sellingPrice) * 100).toFixed(1)) : 0;

    const invMatch = inventoryByKey.get(name.toLowerCase());
    const hounslowSoldQty = invMatch?.acceptedOrderQty ?? 0;
    const hounslowTotalSales = Number((hounslowSoldQty * sellingPrice).toFixed(2));
    const hounslowTotalCost = Number((hounslowSoldQty * costPerUnit).toFixed(2));
    const linkedBatches = Array.from(
      new Set(components.flatMap((c) => c.grnBatchCodes).filter((c) => c && !c.startsWith('DEFICIT-')))
    ).slice(0, 6);

    recipes.push({
      id,
      recipeCode: str(r.recipeCode, 'REC'),
      menuItem: name,
      description: str(r.description) || undefined,
      category: str(r.category, 'Central Kitchen'),
      yieldQty,
      yieldUnit,
      sellingPrice,
      manualActualPrice,
      ingredientCostTotal,
      costPerUnit,
      grossProfitPerUnit,
      grossMarginPct,
      foodCostPct,
      hounslowSoldQty,
      hounslowTotalSales,
      hounslowTotalCost,
      batchCodes: linkedBatches,
      isActive: r.isActive !== false && !Boolean(r.isDeleted),
      isDeleted: Boolean(r.isDeleted),
      isCustom: true,
      components,
    });
  }

  recipes.sort((a, b) => b.hounslowTotalSales - a.hounslowTotalSales);

  // Attach downstream Recipe Costing nodes to every matching batch in Batch Genealogy
  const recipesByBatchCode = new Map<string, HounslowRecipeCostRow[]>();
  for (const rec of recipes) {
    if (rec.isDeleted) continue;
    for (const bc of rec.batchCodes) {
      const arr = recipesByBatchCode.get(bc) ?? [];
      if (!arr.some((x) => x.id === rec.id)) arr.push(rec);
      recipesByBatchCode.set(bc, arr);
    }
  }
  for (const batch of batches) {
    const linkedRecs = Array.from(
      new Set([
        ...(recipesByBatchCode.get(batch.batchCode) ?? []),
        ...(recipesByBatchCode.get(batch.batchId) ?? []),
      ])
    );
    for (const rec of linkedRecs) {
      if (batch.nodes.some((n) => n.id === `${batch.uid}-rec-${rec.id}`)) continue;
      batch.nodes.push({
        id: `${batch.uid}-rec-${rec.id}`,
        type: 'recipe',
        label: `Used in Recipe: ${rec.menuItem}`,
        detail: `${rec.recipeCode} (${rec.category}) · Selling £${rec.sellingPrice.toFixed(2)}/${rec.yieldUnit} · Actual Cost £${rec.costPerUnit.toFixed(2)} (${rec.grossMarginPct.toFixed(1)}% margin)`,
        date: batch.date,
        quantity: `${rec.yieldQty} ${rec.yieldUnit}`,
        location: restaurant.name,
        refCode: rec.recipeCode,
        status: 'ok',
      });
    }
  }

  // 7. Product Journeys
  const journeys: HounslowProductJourney[] = [];
  for (const ord of orders.slice(0, 45)) {
    for (const line of ord.items) {
      if (line.batchAllocations.length === 0 && line.batchCodes.length === 0 && !line.ckMappedItemId) {
        continue;
      }

      const steps: JourneyStep[] = [];
      let stepNum = 1;
      const typesUsed = new Set<'production' | 'raw_grn' | 'deficit'>();
      let estimatedUnitCost = 0;

      const primaryAlloc = line.batchAllocations[0];
      const prodBatch = primaryAlloc?.batchId
        ? productionRecords.find((b) => b.uid === primaryAlloc.batchId)
        : line.batchCodes[0]
          ? productionRecords.find((b) => b.batchCode === line.batchCodes[0])
          : undefined;
      const rawBatch = primaryAlloc?.batchId
        ? rawGrnRecords.find((b) => b.uid === primaryAlloc.batchId)
        : line.batchCodes[0]
          ? rawGrnRecords.find((b) => b.batchCode === line.batchCodes[0])
          : undefined;

      if (prodBatch) {
        typesUsed.add('production');
        estimatedUnitCost = prodBatch.unitCost;
        const grnRefs = prodBatch.ingredientsUsed
          .flatMap((i) => i.grnBatchNumbers)
          .filter((v, i, a) => a.indexOf(v) === i);
        if (grnRefs.length > 0) typesUsed.add('raw_grn');

        steps.push({
          step: stepNum++,
          type: 'ingredient',
          title: 'Raw Ingredients & GRN Lots Sourced',
          description:
            prodBatch.ingredientsUsed
              .slice(0, 4)
              .map((i) => i.itemName)
              .join(', ') || 'Raw ingredients issued from Central Kitchen inventory',
          date: prodBatch.date,
          location: 'Central Kitchen Goods In',
          reference: grnRefs.slice(0, 3).join(', ') || 'CK-INVENTORY',
          quantity: `${prodBatch.ingredientsUsed.length} ingredients`,
          status: 'completed',
        });

        steps.push({
          step: stepNum++,
          type: 'production',
          title: `CK Production Batch ${prodBatch.batchCode}`,
          description: `${prodBatch.itemName} (${prodBatch.batchId}) · Status: ${prodBatch.status}`,
          date: prodBatch.completedAt ? shortDate(prodBatch.completedAt) : prodBatch.date,
          location: 'Central Kitchen',
          reference: prodBatch.batchCode,
          quantity: `${prodBatch.qtyInitial} ${prodBatch.unit}`,
          cost: prodBatch.unitCost > 0 ? `£${prodBatch.unitCost.toFixed(2)}/unit` : undefined,
          status: 'completed',
        });

        if (prodBatch.packingResults.length > 0) {
          const pack =
            prodBatch.packingResults.find((p) => p.packingTypeId === line.ckMappedPackingTypeId) ??
            prodBatch.packingResults[0];
          steps.push({
            step: stepNum++,
            type: 'packing',
            title: `Packed (${pack.packingTypeName})`,
            description: `${pack.quantityPacked} packs created · ${pack.quantityRemaining} packs remaining in batch ${prodBatch.batchCode}`,
            date: prodBatch.completedAt ? shortDate(prodBatch.completedAt) : prodBatch.date,
            location: 'Central Kitchen Packing',
            reference: pack.packingTypeId,
            quantity: `${pack.quantityPacked} packs`,
            status: 'completed',
          });
        }
      } else if (rawBatch) {
        typesUsed.add('raw_grn');
        estimatedUnitCost = rawBatch.unitCost;
        steps.push({
          step: stepNum++,
          type: 'ingredient',
          title: `Raw / GRN Batch ${rawBatch.batchCode}`,
          description: `Received from ${rawBatch.supplierOrStation} (${rawBatch.batchId})`,
          date: rawBatch.date,
          location: 'Central Kitchen Goods In',
          reference: rawBatch.batchCode,
          quantity: `${rawBatch.qtyInitial} ${rawBatch.unit}`,
          cost: rawBatch.unitCost > 0 ? `£${rawBatch.unitCost.toFixed(2)}` : undefined,
          status: 'completed',
        });
      } else if (line.batchCodes.some((c) => c.startsWith('DEFICIT-'))) {
        typesUsed.add('deficit');
        steps.push({
          step: stepNum++,
          type: 'production',
          title: 'Stock Deficit Allocation',
          description: `No positive completed batch stock available at allocation time (${line.batchCodes.join(', ')})`,
          date: shortDate(ord.createdAt),
          location: 'Central Kitchen',
          reference: line.batchCodes.join(', '),
          quantity: `${line.quantity} ${line.units}`,
          status: 'warning',
        });
      }

      steps.push({
        step: stepNum++,
        type: 'order',
        title: `${ord.restaurantName} Order ${ord.id}`,
        description: `${line.title} × ${line.quantity} ${line.units} · Status: ${ord.orderStatus}`,
        date: shortDate(ord.createdAt),
        location: ord.restaurantName,
        reference: ord.id,
        quantity: `${line.quantity} ${line.units}`,
        cost: `£${line.lineTotal.toFixed(2)}`,
        status: 'completed',
      });

      if (['accepted', 'received', 'delivered'].includes(ord.orderStatus.toLowerCase())) {
        steps.push({
          step: stepNum++,
          type: 'order',
          title: 'Accepted into Restaurant Inventory',
          description: `${line.title} added to ${ord.restaurantName} FIFO stock (${line.batchCodes.join(', ') || 'No batch'})`,
          date: shortDate(ord.updatedAt || ord.createdAt),
          location: ord.restaurantName,
          reference: ord.id,
          quantity: `${line.quantity} ${line.units}`,
          status: 'completed',
        });
      }

      for (const bc of line.batchCodes) {
        for (const u of usageByBatchCode.get(bc) ?? []) {
          steps.push({
            step: stepNum++,
            type: 'production',
            title: `FIFO Stock Usage (${u.reason})`,
            description: `${u.itemName} · ${u.notes || 'Kitchen consumption'} · by ${u.usedBy}`,
            date: u.date,
            location: u.restaurantName,
            reference: bc,
            quantity: `-${u.qty} ${u.unit}`,
            status: 'completed',
          });
        }
        for (const bp of bulkPrepBySourceBatch.get(bc) ?? []) {
          steps.push({
            step: stepNum++,
            type: 'production',
            title: `Used in Bulk Prep: ${bp.prepName}`,
            description: `FIFO batch ${bc} produced Julian batch ${bp.batchNo} (${bp.status})`,
            date: bp.date,
            location: bp.restaurantName,
            reference: bp.batchNo,
            quantity: `${bp.qty} ${bp.unit}`,
            status: 'completed',
          });
        }
      }

      const matchingWaste = wastage.find(
        (w) =>
          w.userId === ord.userId &&
          (w.itemName.toLowerCase().includes(line.title.toLowerCase().split(' ')[0]) ||
            (line.ckMappedItemId && w.linkedBatchCodes.some((c) => line.batchCodes.includes(c))))
      );
      if (matchingWaste) {
        steps.push({
          step: stepNum++,
          type: 'wastage',
          title: `Wastage (${matchingWaste.reason})`,
          description: `${matchingWaste.itemName} · ${matchingWaste.quantity} ${matchingWaste.unit} logged by ${matchingWaste.userName}`,
          date: matchingWaste.date,
          location: matchingWaste.restaurantName,
          reference: matchingWaste.id,
          quantity: `${matchingWaste.quantity} ${matchingWaste.unit}`,
          cost: `£${matchingWaste.estimatedValue.toFixed(2)}`,
          status: 'warning',
        });
      }

      journeys.push({
        journeyId: `${ord.id}-${line.title}-${journeys.length}`,
        orderId: ord.id,
        menuItem: line.title,
        restaurant: ord.restaurantName,
        orderDate: ord.createdAt,
        orderStatus: ord.orderStatus,
        quantity: line.quantity,
        units: line.units,
        sellingPrice: line.price,
        lineTotal: line.lineTotal,
        ingredientCost: Number((estimatedUnitCost * line.quantity).toFixed(2)),
        batchCodes: line.batchCodes,
        batchTypes: Array.from(typesUsed),
        steps,
      });
    }
  }

  // 8. Dispatches (last 2 days only in MadrasOps)
  const dispatches: HounslowDispatchRow[] = dispatchDocs
    .filter((d) => str(d.createdAt).slice(0, 10) >= cutoffDate)
    .map((d) => {
      const dest = d.destination as Record<string, unknown> | undefined;
      const rawItems = Array.isArray(d.items) ? (d.items as Record<string, unknown>[]) : [];
      return {
        id: str(d.id),
        dispatchCode: str(d.dispatchCode, str(d.id)),
        destination: str(dest?.name || d.destination, 'Central Kitchen Dispatch'),
        status: str(d.status, 'pending'),
        createdAt: str(d.createdAt),
        dispatchedAt: str(d.dispatchedAt) || undefined,
        deliveredAt: str(d.deliveredAt) || undefined,
        driverName: str(d.driverName) || undefined,
        vehicleNumber: str(d.vehicleNumber) || undefined,
        temperatureAtDispatch: str(d.temperatureAtDispatch) || undefined,
        items: rawItems.map((it) => ({
          batchId: str(it.batchId),
          batchCode: str(it.batchCode),
          productName: str(it.productName, 'Item'),
          quantityDispatched: num(it.quantityDispatched),
          unit: str(it.unit, 'kg'),
          expiryDate: str(it.expiryDate) || undefined,
          category: str(it.category) || undefined,
        })),
      };
    });

  // 9. Per-Restaurant Comparison
  const compMap = new Map<string, RestaurantComparisonRow>();
  for (const ord of orders) {
    const row = compMap.get(ord.userId) ?? {
      id: ord.userId,
      name: ord.restaurantName,
      ordersCount: 0,
      totalSales: 0,
      paidAmount: 0,
      pendingAmount: 0,
      wastageCount: 0,
      wastageValue: 0,
      trackedLines: 0,
      deficitLines: 0,
    };
    row.ordersCount += 1;
    row.totalSales = Number((row.totalSales + ord.totalPrice).toFixed(2));
    if (ord.isBillPaid) row.paidAmount = Number((row.paidAmount + ord.totalPrice).toFixed(2));
    else row.pendingAmount = Number((row.pendingAmount + ord.totalPrice).toFixed(2));
    row.trackedLines += ord.items.filter((l) => l.batchCodes.length > 0).length;
    row.deficitLines += ord.items.filter((l) =>
      l.batchCodes.some((c) => c.startsWith('DEFICIT-'))
    ).length;
    compMap.set(ord.userId, row);
  }
  for (const w of wastage) {
    const row = compMap.get(w.userId) ?? {
      id: w.userId,
      name: w.restaurantName,
      ordersCount: 0,
      totalSales: 0,
      paidAmount: 0,
      pendingAmount: 0,
      wastageCount: 0,
      wastageValue: 0,
      trackedLines: 0,
      deficitLines: 0,
    };
    row.wastageCount += 1;
    row.wastageValue = Number((row.wastageValue + w.estimatedValue).toFixed(2));
    compMap.set(w.userId, row);
  }
  const restaurantComparison = Array.from(compMap.values()).sort(
    (a, b) => b.totalSales - a.totalSales
  );

  // 10. Summary, Alerts, Activity & Trend
  const totalOrderValue = Number(orders.reduce((s, o) => s + o.totalPrice, 0).toFixed(2));
  const paidOrderValue = Number(
    orders.filter((o) => o.isBillPaid).reduce((s, o) => s + o.totalPrice, 0).toFixed(2)
  );
  const totalWastageValue = Number(wastage.reduce((s, w) => s + w.estimatedValue, 0).toFixed(2));

  const allOrderLines = orders.flatMap((o) => o.items);
  const trackedLineItemsCount = allOrderLines.filter((l) => l.batchCodes.length > 0).length;
  const deficitLineItemsCount = allOrderLines.filter((l) =>
    l.batchCodes.some((c) => c.startsWith('DEFICIT-'))
  ).length;

  const activeLiveRecipes = recipes.filter((r) => !r.isDeleted);
  const avgRecipeFoodCostPct =
    activeLiveRecipes.length > 0
      ? Number((activeLiveRecipes.reduce((s, r) => s + r.foodCostPct, 0) / activeLiveRecipes.length).toFixed(1))
      : 0;

  const trendByDate = new Map<string, { orders: number; sales: number }>();
  for (const ord of orders) {
    const d = shortDate(ord.createdAt);
    const cur = trendByDate.get(d) ?? { orders: 0, sales: 0 };
    cur.orders += 1;
    cur.sales += ord.totalPrice;
    trendByDate.set(d, cur);
  }
  const orderTrend: HounslowOrderTrendPoint[] = Array.from(trendByDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-14)
    .map(([date, val]) => {
      const estRatio = avgRecipeFoodCostPct > 0 ? avgRecipeFoodCostPct / 100 : 0.31;
      const estimatedCost = Number((val.sales * estRatio).toFixed(2));
      return {
        date: date.slice(5),
        orders: val.orders,
        sales: Number(val.sales.toFixed(2)),
        estimatedCost,
        foodCostPct: Number((estRatio * 100).toFixed(1)),
      };
    });

  const alerts: HounslowAlert[] = [];
  for (const inv of inventory.filter((i) => i.status === 'deficit').slice(0, 5)) {
    alerts.push({
      id: `alt-def-${inv.id}`,
      severity: 'critical',
      type: 'deficit',
      title: `${inv.name} stock deficit`,
      detail: `Available: ${inv.availableQuantity} ${inv.unit} · Ordered: ${inv.orderedByHounslowQty}`,
      refCode: inv.batchCodes[0] || inv.sku,
    });
  }
  for (const w of wastage.slice(0, 4)) {
    alerts.push({
      id: `alt-wst-${w.id}`,
      severity: 'warning',
      type: 'wastage',
      title: `Wastage (${w.restaurantName}): ${w.itemName}`,
      detail: `${w.quantity} ${w.unit} (£${w.estimatedValue.toFixed(2)}) · ${w.reason} · ${w.date}`,
      refCode: w.linkedBatchCodes[0],
    });
  }

  const activityFeed: HounslowActivityEvent[] = [
    ...orders.slice(0, 6).map((o) => ({
      id: `act-ord-${o.id}`,
      type: (o.hasDeficit ? 'deficit' : 'order') as HounslowActivityEvent['type'],
      title: `${o.restaurantName} · ${o.id}`,
      detail: `${o.items.length} items · £${o.totalPrice.toFixed(2)} (${o.orderStatus})`,
      sub: o.batchCodes.length > 0 ? `Batches: ${o.batchCodes.slice(0, 4).join(', ')}` : 'Unmapped items only',
      time: shortDate(o.createdAt),
      batchCodes: o.batchCodes,
    })),
    ...productionRecords.slice(0, 4).map((b) => ({
      id: `act-prod-${b.uid}`,
      type: 'production' as const,
      title: `CK Batch ${b.batchCode} (${b.status})`,
      detail: `${b.itemName} · ${b.qtyInitial} ${b.unit}`,
      sub: `${b.batchId} · ${b.hounslowOrders.length} orders linked`,
      time: b.date,
      batchCodes: [b.batchCode],
    })),
    ...wastage.slice(0, 3).map((w) => ({
      id: `act-wst-${w.id}`,
      type: 'wastage' as const,
      title: `Wastage (${w.restaurantName}): ${w.itemName}`,
      detail: `${w.quantity} ${w.unit} · £${w.estimatedValue.toFixed(2)}`,
      sub: `${w.reason} · ${w.userName}`,
      time: w.date,
      batchCodes: w.linkedBatchCodes,
    })),
  ].sort((a, b) => b.time.localeCompare(a.time));

  const snapshot: HounslowTrackingSnapshot = {
    restaurant,
    selectedRestaurantId: scopeKey,
    restaurants,
    restaurantComparison,
    ckInventoryCatalog,
    storeCategories: [...categoryDocs, ...opsCategoryDocs]
      .map((c) => ({ id: str(c.id), name: str(c.category || c.name, 'General') }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    opsCategories: opsCategoryDocs
      .map((c) => ({
        id: str(c.id),
        name: str(c.category || c.name, 'General'),
        vendor: str(c.vendor) || undefined,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    eposUnmappedItems: [
      ...opsEposUnmappedDocs.map(
        (d): Record<string, unknown> & { _col: 'ops_epos_unmapped' | 'epos_unmapped_items' } => ({
          ...d,
          _col: 'ops_epos_unmapped',
        })
      ),
      ...extEposUnmappedDocs.map(
        (d): Record<string, unknown> & { _col: 'ops_epos_unmapped' | 'epos_unmapped_items' } => ({
          ...d,
          _col: 'epos_unmapped_items',
        })
      ),
    ]
      .filter((d) => {
        const rid = str(d.restaurantId || d.restaurant_id);
        const rname = str(d.restaurantName || d.restaurant_name);
        if (!isAll && rid !== scopeKey && !matchesSelectedScopeName(rname)) return false;
        const day = (str(d.lastSeenAt || d.last_seen_at || d.createdAt || d.created_at)).slice(0, 10);
        return !day || day >= cutoffDate;
      })
      .map((d): EposUnmappedItem => ({
        id: str(d.id),
        restaurantId: str(d.restaurantId || d.restaurant_id),
        restaurantName: str(d.restaurantName || d.restaurant_name, 'Restaurant'),
        eposItemId: str(d.eposItemId || d.epos_item_id || d.id),
        eposItemName: str(d.eposItemName || d.epos_item_name, 'Unknown EPOS Item'),
        portion: str(d.portion, 'UNIT'),
        occurrenceCount: num(d.occurrenceCount ?? d.occurrence_count, 1),
        lastSeenAt: str(d.lastSeenAt || d.last_seen_at || d.createdAt || d.created_at),
        sourceCollection: d._col,
      }))
      .sort((a, b) => b.occurrenceCount - a.occurrenceCount),
    eposMappings: [...opsEposMappingDocs, ...extEposMappingDocs]
      .filter((d) => {
        const rid = str(d.restaurantId || d.restaurant_id);
        const rname = str(d.restaurantName || d.restaurant_name);
        return isAll || rid === scopeKey || matchesSelectedScopeName(rname);
      })
      .map((d): EposMenuMappingRow => ({
        id: str(d.id),
        restaurantId: str(d.restaurantId || d.restaurant_id),
        restaurantName: str(d.restaurantName || d.restaurant_name, 'Restaurant'),
        eposItemId: str(d.eposItemId || d.epos_item_id),
        eposItemName: str(d.eposItemName || d.epos_item_name),
        portion: str(d.portion, 'UNIT'),
        recipeId: str(d.recipeId || d.mapped_menu_item_id),
        recipeName: str(d.recipeName || d.mapped_menu_item_name),
        recipeCode: str(d.recipeCode, 'REC'),
        qtyPerOrder: num(d.qtyPerOrder ?? d.qty_per_order, 1) || 1,
        unit: str(d.unit || d.mapped_portion_name, 'kg'),
        isActive: d.isActive !== false && d.is_active !== false,
        updatedAt: str(d.updatedAt || d.updated_at || d.createdAt || d.created_at),
      }))
      .sort((a, b) => a.eposItemName.localeCompare(b.eposItemName)),
    eposStats: (() => {
      const evs = [...opsEposEventDocs, ...extEposEventDocs].filter((d) => {
        const rid = str(d.restaurantId || d.restaurant_id);
        const rname = str(d.restaurantName || d.restaurant_name);
        if (!isAll && rid && rid !== scopeKey && !matchesSelectedScopeName(rname)) return false;
        const day = str(d.createdAt || d.created_at).slice(0, 10);
        return !day || day >= cutoffDate;
      });
      const processedEvents = evs.filter(
        (d) => Boolean(d.processed) || str(d.status).toLowerCase() === 'processed'
      ).length;
      return { totalEvents: evs.length, processedEvents };
    })(),
    fetchedAt: new Date().toISOString(),
    summary: {
      restaurantId: scopeKey,
      restaurantName: restaurant.name,
      totalOrders: orders.length,
      totalOrderValue,
      paidOrderValue,
      pendingOrderValue: Number((totalOrderValue - paidOrderValue).toFixed(2)),
      totalWastageCount: wastage.length,
      totalWastageValue,
      estimatedFoodCostPct: avgRecipeFoodCostPct,
      productionBatchCount: productionRecords.length,
      rawGrnBatchCount: rawGrnRecords.length,
      trackedLineItemsCount,
      deficitLineItemsCount,
      trackedInventoryItems: inventory.length,
      deficitInventoryItems: inventory.filter((i) => i.status === 'deficit').length,
      activeRecipesCount: activeLiveRecipes.filter((r) => r.isActive).length,
      avgRecipeFoodCostPct,
    },
    orders,
    vendorInvoices: [
      ...orders.map(
        (o): HounslowOrder => ({
          ...o,
          sourceType: 'app_order',
          sourceDocId: o.id,
          vendorName: 'Madras Flavours CK',
          invoiceNo: o.id,
        })
      ),
      ...vendorPoInvoices,
      ...vendorQpInvoices,
    ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    batches,
    inventory,
    menuCatalog: storeItemDocs
      .map((s): MenuMappingRow => {
        const rowKey = str(s.id);
        const title = str(s.title, 'Menu Item').trim();
        const ckId = str(s.ckMappedItemId) || undefined;
        const packId = str(s.ckMappedPackingTypeId) || undefined;
        const ckItem = ckId ? ckInvById.get(ckId) : undefined;
        const packList = ckId ? packingTypesByProducedId.get(ckId) ?? [] : [];
        const packType = packId ? packList.find((p) => p.id === packId) : undefined;
        const stat =
          (ckId ? scopedItemStats.get(ckId) : undefined) ??
          scopedItemStats.get(title.toLowerCase());
        const batchSet = new Set<string>();
        stat?.batchCodes.forEach((c) => batchSet.add(c));
        if (ckId) {
          productionRecords
            .filter((b) => b.itemId === ckId && b.batchCode)
            .slice(0, 4)
            .forEach((b) => batchSet.add(b.batchCode));
          rawGrnRecords
            .filter((b) => b.itemId === ckId && b.batchCode)
            .slice(0, 2)
            .forEach((b) => batchSet.add(b.batchCode));
        }
        return {
          id: rowKey,
          sku: str(ckItem?.itemCode, `SF-${rowKey.slice(0, 6).toUpperCase()}`),
          title,
          brand: str(s.brand, 'Madras Flavours'),
          vendor: str(s.vendor, 'Madras Flavours'),
          categoryId: str(s.categoryId),
          category: str(s.categoryName) || (categoryNameById.get(str(s.categoryId)) ?? 'General'),
          units: str(s.units, 'Each'),
          availableQuantity: num(s.availableQuantity),
          soldQuantity: num(s.soldQuantity),
          price: num(s.price || ckItem?.topLevelSellingPrice),
          isActive: s.isActive !== false,
          opsOnly: Boolean(s.opsOnly),
          isMapped: Boolean(ckId),
          ckMappedItemId: ckId,
          ckMappedItemCode: ckItem ? str(ckItem.itemCode) : undefined,
          ckMappedItemName: ckItem ? str(ckItem.name) : undefined,
          ckMappedPackingTypeId: packId,
          ckMappedPackingTypeName: packType?.name,
          ckStockBase: num(ckItem?.stockBase),
          baseUnitType: str(ckItem?.baseUnitType, 'kg'),
          orderedQty: stat?.qty ?? 0,
          orderedValue: Number((stat?.value ?? 0).toFixed(2)),
          linkedBatchCodes: Array.from(batchSet),
        };
      })
      .sort((a, b) => Number(a.isMapped) - Number(b.isMapped) || a.title.localeCompare(b.title)),
    recipes,
    journeys,
    wastage,
    dispatches,
    activityFeed,
    alerts,
    orderTrend,
  };

  snapshotCache.set(scopeKey, {
    data: snapshot,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });

  return snapshot;
}

export async function getHounslowTrackingSnapshot(
  forceRefresh = false
): Promise<HounslowTrackingSnapshot> {
  return getTrackingSnapshot(HOUNSLOW_USER_ID, forceRefresh);
}
