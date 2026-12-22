import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  docToObject,
  encodeFirestoreValue,
  fetchCollection,
  FirestoreDoc,
  FirestoreValue,
  invalidateTrackingCache,
} from '@/lib/tracking/centralKitchenClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';
import { recordAuditLog } from '@/lib/tracking/auditLogger';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const body = (await request.json()) as Record<string, unknown>;

    const allowedKeys = [
      'title',
      'brand',
      'vendor',
      'categoryId',
      'units',
      'availableQuantity',
      'price',
      'costPrice',
      'soldQuantity',
      'ckMappedItemId',
      'ckMappedPackingTypeId',
      'restaurantId',
      'restaurantName',
      'isActive',
      'updatedAt',
    ];

    const fields: Record<string, FirestoreValue> = {};
    const maskParams: string[] = [];

    for (const key of allowedKeys) {
      if (key in body) {
        fields[key] = encodeFirestoreValue(body[key]);
        maskParams.push(`updateMask.fieldPaths=${encodeURIComponent(key)}`);
      }
    }

    if (session.roleKey !== 'superadmin' && session.restaurantId) {
      fields.restaurantId = encodeFirestoreValue(session.restaurantId);
      maskParams.push('updateMask.fieldPaths=restaurantId');
      fields.restaurantName = encodeFirestoreValue(session.restaurant || 'Restaurant');
      maskParams.push('updateMask.fieldPaths=restaurantName');
    }

    if ('price' in body && !('costPrice' in body)) {
      fields.costPrice = encodeFirestoreValue(body.price);
      maskParams.push('updateMask.fieldPaths=costPrice');
    }

    if ('availableQuantity' in body) {
      fields.manualEntry = encodeFirestoreValue(true);
      maskParams.push('updateMask.fieldPaths=manualEntry');
    }

    if (!('updatedAt' in body)) {
      fields.updatedAt = encodeFirestoreValue(new Date().toISOString());
      maskParams.push('updateMask.fieldPaths=updatedAt');
    }

    if (maskParams.length === 0) {
      return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 });
    }

    const opsCheck = await fetch(`${CK_FIRESTORE_BASE}/ops_inventory_items/${encodeURIComponent(id)}`, {
      cache: 'no-store',
    });
    const targetCollection = opsCheck.ok ? 'ops_inventory_items' : 'inventoryItems';
    const url = `${CK_FIRESTORE_BASE}/${targetCollection}/${encodeURIComponent(id)}?${maskParams.join('&')}`;
    const res = await fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Inventory update failed (${res.status}): ${errText}` },
        { status: res.status }
      );
    }

    // Optional bidirectional stock sync back to Central Kitchen (ck_inventory.stockBase)
    const syncDelta = Number(body.syncCkStockDelta ?? 0);
    const mappedCkId = body.ckMappedItemId ? String(body.ckMappedItemId) : '';
    const mappedPackId = body.ckMappedPackingTypeId ? String(body.ckMappedPackingTypeId) : '';
    if (syncDelta !== 0 && mappedCkId) {
      try {
        const ckRes = await fetch(`${CK_FIRESTORE_BASE}/ck_inventory/${encodeURIComponent(mappedCkId)}`, {
          cache: 'no-store',
        });
        if (ckRes.ok) {
          const ckDoc = docToObject((await ckRes.json()) as FirestoreDoc);
          if (ckDoc) {
            let multiplier = 1;
            const baseType = String(ckDoc.baseUnitType ?? 'kg').toLowerCase();
            if (mappedPackId) {
              const recipes = await fetchCollection('ck_recipes', 200).catch(() => []);
              for (const rec of recipes) {
                if (rec.producedItemId === mappedCkId && Array.isArray(rec.packingTypes)) {
                  const pt = (rec.packingTypes as Record<string, unknown>[]).find(
                    (p) => String(p.id) === mappedPackId
                  );
                  if (pt && Number(pt.totalBaseMultiplier) > 0) {
                    multiplier = Number(pt.totalBaseMultiplier);
                    break;
                  }
                }
              }
            } else if (baseType === 'kg' || baseType === 'l') {
              multiplier = 1000;
            }
            const nextStockBase = Number(ckDoc.stockBase ?? 0) + syncDelta * multiplier;
            await fetch(
              `${CK_FIRESTORE_BASE}/ck_inventory/${encodeURIComponent(mappedCkId)}?updateMask.fieldPaths=stockBase&updateMask.fieldPaths=updatedAt`,
              {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  fields: {
                    stockBase: encodeFirestoreValue(nextStockBase),
                    updatedAt: encodeFirestoreValue(new Date().toISOString()),
                  },
                }),
              }
            );
          }
        }
      } catch (syncErr) {
        console.warn('[api/inventory PATCH] CK stock sync skipped:', syncErr);
      }
    }

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.email,
      userRole: session.role,
      action: 'Inventory Item Updated',
      module: 'Inventory',
      entity: String(body.title ?? id),
      entityId: id,
      details: `Updated fields: ${Object.keys(fields).join(', ')}`,
      severity: 'info',
    });
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error('Error updating inventory item:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update inventory item' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const opsCheck = await fetch(`${CK_FIRESTORE_BASE}/ops_inventory_items/${encodeURIComponent(id)}`, {
      cache: 'no-store',
    });
    const targetCollection = opsCheck.ok ? 'ops_inventory_items' : 'inventoryItems';
    const res = await fetch(`${CK_FIRESTORE_BASE}/${targetCollection}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Inventory delete failed (${res.status}): ${errText}` },
        { status: res.status }
      );
    }

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.email,
      userRole: session.role,
      action: 'Inventory Item Deleted',
      module: 'Inventory',
      entity: `Item ${id}`,
      entityId: id,
      details: `Deleted inventory item ${id}`,
      severity: 'warning',
    });
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error('Error deleting inventory item:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to delete inventory item' },
      { status: 500 }
    );
  }
}
