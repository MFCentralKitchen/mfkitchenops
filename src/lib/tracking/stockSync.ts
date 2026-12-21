import {
  CK_FIRESTORE_BASE,
  docToObject,
  encodeFirestoreValue,
  fetchCollection,
  FirestoreDoc,
  FirestoreValue,
  runQuery,
} from './centralKitchenClient';

function num(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }
  return fallback;
}

export function unitToBaseMultiplier(unit?: string, baseUnitType?: string): number {
  const u = (unit || '').trim().toLowerCase();
  if (u === 'kg' || u === 'kgs' || u === 'l' || u === 'liter' || u === 'liters') return 1000;
  if (u === 'g' || u === 'gm' || u === 'gram' || u === 'grams' || u === 'ml') return 1;
  if (u === 'pcs' || u === 'pc' || u === 'pieces') return 1;
  const b = (baseUnitType || '').trim().toLowerCase();
  if (b === 'kg' || b === 'l') return 1000;
  return 1;
}

export async function adjustInventoryStock(params: {
  ckItemId?: string | null;
  storeItemId?: string | null;
  deltaDisplayQty: number;
  unit?: string;
}): Promise<void> {
  const { ckItemId, storeItemId, deltaDisplayQty } = params;
  if (!Number.isFinite(deltaDisplayQty) || deltaDisplayQty === 0) return;

  const now = new Date().toISOString();

  // 1. Adjust Central Kitchen stockBase if ckItemId is known
  if (ckItemId) {
    try {
      const ckRes = await fetch(`${CK_FIRESTORE_BASE}/ck_inventory/${encodeURIComponent(ckItemId)}`, {
        cache: 'no-store',
      });
      if (ckRes.ok) {
        const ckDoc = docToObject((await ckRes.json()) as FirestoreDoc);
        if (ckDoc) {
          const mult = unitToBaseMultiplier(params.unit, String(ckDoc.baseUnitType ?? 'kg'));
          const nextStockBase = Number((num(ckDoc.stockBase) + deltaDisplayQty * mult).toFixed(2));
          await fetch(
            `${CK_FIRESTORE_BASE}/ck_inventory/${encodeURIComponent(ckItemId)}?updateMask.fieldPaths=stockBase&updateMask.fieldPaths=updatedAt`,
            {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                fields: {
                  stockBase: encodeFirestoreValue(nextStockBase),
                  updatedAt: encodeFirestoreValue(now),
                },
              }),
            }
          );
        }
      }
    } catch (err) {
      console.warn('[stockSync] ck_inventory stock adjustment failed:', err);
    }
  }

  // 2. Adjust linked Storefront inventoryItems document(s)
  try {
    let sfDocs: Record<string, unknown>[] = [];
    if (storeItemId) {
      const res = await fetch(`${CK_FIRESTORE_BASE}/inventoryItems/${encodeURIComponent(storeItemId)}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const parsed = docToObject((await res.json()) as FirestoreDoc);
        if (parsed) sfDocs.push(parsed);
      }
    } else if (ckItemId) {
      sfDocs = await runQuery({
        from: [{ collectionId: 'inventoryItems' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'ckMappedItemId' },
            op: 'EQUAL',
            value: { stringValue: ckItemId },
          },
        },
        limit: 5,
      }).catch(() => []);
    }

    for (const sf of sfDocs) {
      const sfId = String(sf.id);
      const nextAvail = Number((num(sf.availableQuantity) + deltaDisplayQty).toFixed(2));
      await fetch(
        `${CK_FIRESTORE_BASE}/inventoryItems/${encodeURIComponent(sfId)}?updateMask.fieldPaths=availableQuantity&updateMask.fieldPaths=updatedAt`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fields: {
              availableQuantity: encodeFirestoreValue(nextAvail),
              updatedAt: encodeFirestoreValue(now),
            },
          }),
        }
      );
    }
  } catch (err) {
    console.warn('[stockSync] inventoryItems adjustment failed:', err);
  }
}

export function computeJulianBatchCode(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const start = new Date(safe.getFullYear(), 0, 0);
  const diff = safe.getTime() - start.getTime();
  const day = Math.floor(diff / (1000 * 60 * 60 * 24));
  return `${String(safe.getFullYear()).slice(2)}${String(day).padStart(3, '0')}`;
}

export async function allocateOrderAcceptFefo(
  invoiceId: string,
  incomingItems?: unknown
): Promise<{ items: Record<string, unknown>[]; allocatedCount: number }> {
  let rawItems: Record<string, unknown>[] = Array.isArray(incomingItems)
    ? (incomingItems as Record<string, unknown>[])
    : [];
  let orderCreatedAt: string | undefined;

  const invRes = await fetch(`${CK_FIRESTORE_BASE}/invoices/${encodeURIComponent(invoiceId)}`, {
    cache: 'no-store',
  });
  if (invRes.ok) {
    const invDoc = docToObject((await invRes.json()) as FirestoreDoc);
    if (invDoc) {
      orderCreatedAt = typeof invDoc.createdAt === 'string' ? invDoc.createdAt : undefined;
      if (rawItems.length === 0 && Array.isArray(invDoc.items)) {
        rawItems = invDoc.items as Record<string, unknown>[];
      }
    }
  }

  if (rawItems.length === 0) return { items: [], allocatedCount: 0 };

  const missingBatchWork = rawItems.some((it) => {
    const existingCodes = Array.isArray(it.batchCodes)
      ? (it.batchCodes as unknown[]).map(String).filter(Boolean)
      : [];
    return existingCodes.length === 0 && num(it.quantity) > 0;
  });
  if (!missingBatchWork) {
    return { items: rawItems, allocatedCount: 0 };
  }

  const [storeItems, batches, stockIns] = await Promise.all([
    fetchCollection('inventoryItems', 300).catch(() => []),
    runQuery({
      from: [{ collectionId: 'ck_batches' }],
      limit: 300,
    }).catch(() => []),
    fetchCollection('ck_stock_in', 200).catch(() => []),
  ]);

  const storeByTitle = new Map<string, Record<string, unknown>>();
  for (const s of storeItems) {
    const t = String(s.title ?? '').trim().toLowerCase();
    if (t) storeByTitle.set(t, s);
  }

  const now = new Date().toISOString();
  const orderJulian = computeJulianBatchCode(orderCreatedAt || now);
  let allocatedCount = 0;

  const updatedItems: Record<string, unknown>[] = [];
  for (const it of rawItems) {
    const qty = num(it.quantity);
    const existingCodes = Array.isArray(it.batchCodes)
      ? (it.batchCodes as unknown[]).map(String).filter(Boolean)
      : [];

    // Rule: never touch items that already have batch codes assigned
    if (existingCodes.length > 0 || qty <= 0) {
      updatedItems.push(it);
      continue;
    }

    const titleKey = String(it.title ?? '').trim().toLowerCase();
    const sfItem = storeByTitle.get(titleKey);
    const ckItemId = String(it.ckMappedItemId ?? sfItem?.ckMappedItemId ?? '').trim();
    const packTypeId = String(it.ckMappedPackingTypeId ?? sfItem?.ckMappedPackingTypeId ?? '').trim();
    const unitLabel = String(it.units ?? sfItem?.units ?? 'kg');

    // Unmapped item without batch codes: auto-assign FIFO Julian calendar batch code from order received date
    if (!ckItemId) {
      allocatedCount += 1;
      updatedItems.push({
        ...it,
        _stockProcessed: true,
        batchCodes: [orderJulian],
        batchAllocations: [
          {
            batchCode: orderJulian,
            batchId: `${orderJulian}-${invoiceId.slice(-4)}`,
            batchType: 'production',
            quantity: qty,
            source: 'fifo_julian_auto',
          },
        ],
      });
      continue;
    }

    // FIFO sort candidate production batches then GRN receipts by received/created timestamp first
    const candidateBatches = batches
      .filter(
        (b) =>
          String(b.producedItemId ?? '') === ckItemId &&
          String(b.status ?? '').toLowerCase() !== 'cancelled' &&
          num(b.remainingYield) > 0
      )
      .sort((a, b) =>
        String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')) ||
        String(a.expiryDate ?? '9999-12-31').localeCompare(String(b.expiryDate ?? '9999-12-31'))
      );

    const candidateGrns = stockIns
      .filter((si) => String(si.itemId ?? '') === ckItemId && num(si.quantityRaw) > 0)
      .sort((a, b) =>
        String(a.createdAt ?? a.deliveryDate ?? '').localeCompare(String(b.createdAt ?? b.deliveryDate ?? '')) ||
        String(a.expiryDate ?? '9999-12-31').localeCompare(String(b.expiryDate ?? '9999-12-31'))
      );

    let remainingNeed = qty;
    const allocs: Record<string, unknown>[] = [];
    const batchCodeSet = new Set<string>();

    for (const batch of candidateBatches) {
      if (remainingNeed <= 0) break;
      const avail = num(batch.remainingYield);
      const take = Math.min(remainingNeed, avail);
      if (take <= 0) continue;

      const bCode = String(batch.batchCode || batch.batchId || orderJulian);
      batch.remainingYield = Number((avail - take).toFixed(2));
      remainingNeed = Number((remainingNeed - take).toFixed(2));
      batchCodeSet.add(bCode);
      allocs.push({
        batchCode: bCode,
        batchId: String(batch.batchId || batch.id),
        batchType: 'production',
        ...(packTypeId ? { packingTypeId: packTypeId } : {}),
        quantity: take,
        source: 'ck_batches',
      });

      const fields: Record<string, FirestoreValue> = {
        remainingYield: encodeFirestoreValue(batch.remainingYield),
        updatedAt: encodeFirestoreValue(now),
      };
      await fetch(
        `${CK_FIRESTORE_BASE}/ck_batches/${encodeURIComponent(String(batch.id))}?updateMask.fieldPaths=remainingYield&updateMask.fieldPaths=updatedAt`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields }),
        }
      ).catch(() => {});
    }

    for (const grn of candidateGrns) {
      if (remainingNeed <= 0) break;
      const avail = num(grn.quantityRaw);
      const take = Math.min(remainingNeed, avail);
      if (take <= 0) continue;

      const gCode = String(grn.batchCode || grn.invoiceNumber || orderJulian);
      grn.quantityRaw = Number((avail - take).toFixed(2));
      remainingNeed = Number((remainingNeed - take).toFixed(2));
      batchCodeSet.add(gCode);
      allocs.push({
        batchCode: gCode,
        batchId: String(grn.id),
        batchType: 'raw_grn',
        quantity: take,
        source: 'stock_in',
      });
    }

    // If no existing CK/GRN batch matched, assign FIFO Julian calendar batch code from order received date
    if (remainingNeed > 0) {
      const code = batchCodeSet.size === 0 ? orderJulian : `DEFICIT-${ckItemId.slice(0, 6).toUpperCase()}`;
      batchCodeSet.add(code);
      allocs.push({
        batchCode: code,
        batchId: `${code}-${invoiceId.slice(-4)}`,
        batchType: batchCodeSet.size === 1 && code === orderJulian ? 'production' : 'deficit',
        quantity: remainingNeed,
        source: code === orderJulian ? 'fifo_julian_auto' : 'deficit',
      });
    }

    // Deduct stock from CK inventory and update storefront soldQuantity
    await adjustInventoryStock({
      ckItemId,
      storeItemId: sfItem ? String(sfItem.id) : undefined,
      deltaDisplayQty: -qty,
      unit: unitLabel,
    });

    if (sfItem) {
      const nextSold = Number((num(sfItem.soldQuantity) + qty).toFixed(2));
      await fetch(
        `${CK_FIRESTORE_BASE}/inventoryItems/${encodeURIComponent(String(sfItem.id))}?updateMask.fieldPaths=soldQuantity&updateMask.fieldPaths=updatedAt`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fields: {
              soldQuantity: encodeFirestoreValue(nextSold),
              updatedAt: encodeFirestoreValue(now),
            },
          }),
        }
      ).catch(() => {});
    }

    allocatedCount += 1;
    updatedItems.push({
      ...it,
      ckMappedItemId: ckItemId,
      ...(packTypeId ? { ckMappedPackingTypeId: packTypeId } : {}),
      _stockProcessed: true,
      batchCodes: Array.from(batchCodeSet),
      batchAllocations: allocs,
    });
  }

  return { items: updatedItems, allocatedCount };
}
