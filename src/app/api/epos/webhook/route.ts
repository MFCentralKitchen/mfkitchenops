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
import { toBaseUnits } from '@/lib/units/unitConversion';

interface IncomingEposItem {
  eposItemId?: string;
  epos_item_id?: string;
  id?: string;
  eposItemName?: string;
  epos_item_name?: string;
  name?: string;
  portion?: string;
  quantity?: number;
  qty?: number;
}

export async function POST(request: NextRequest) {
  try {
    const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
    const body = (await request.json()) as {
      restaurantId?: string;
      restaurant_id?: string;
      restaurantName?: string;
      restaurant_name?: string;
      items?: IncomingEposItem[];
      eposItemId?: string;
      epos_item_id?: string;
      eposItemName?: string;
      epos_item_name?: string;
      portion?: string;
      quantity?: number;
    };

    const restaurantId = String(
      body.restaurantId ?? body.restaurant_id ?? session?.restaurantId ?? 'siwJnQooDjEYtCJ7elZT'
    ).trim();
    const restaurantName = String(
      body.restaurantName ?? body.restaurant_name ?? session?.restaurant ?? 'Madras Flavours Hounslow'
    ).trim();

    const rawItems: IncomingEposItem[] = Array.isArray(body.items) && body.items.length > 0
      ? body.items
      : [
          {
            eposItemId: body.eposItemId ?? body.epos_item_id,
            eposItemName: body.eposItemName ?? body.epos_item_name,
            portion: body.portion,
            quantity: body.quantity,
          },
        ];

    const normalizedItems = rawItems
      .map((it) => ({
        eposItemId: String(it.eposItemId ?? it.epos_item_id ?? it.id ?? '').trim(),
        eposItemName: String(it.eposItemName ?? it.epos_item_name ?? it.name ?? '').trim(),
        portion: String(it.portion ?? 'UNIT').trim() || 'UNIT',
        quantity: Number(it.quantity ?? it.qty ?? 1) || 1,
      }))
      .filter((it) => it.eposItemId || it.eposItemName);

    if (normalizedItems.length === 0) {
      return NextResponse.json(
        { error: 'At least one EPOS item (eposItemId or eposItemName) is required' },
        { status: 400 }
      );
    }

    const [mappings, recipes] = await Promise.all([
      fetchCollection('ops_epos_mappings', 300).catch(() => []),
      fetchCollection('ops_recipes', 200).catch(() => []),
    ]);

    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    let mappedHits = 0;
    let unmappedHits = 0;

    for (const it of normalizedItems) {
      const code = it.eposItemId || `EPOS-${it.eposItemName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)}`;
      const mapping = mappings.find(
        (m) =>
          (String(m.restaurantId ?? 'all') === restaurantId || String(m.restaurantId ?? '') === 'all') &&
          (String(m.eposItemId ?? '').toLowerCase() === code.toLowerCase() ||
            String(m.eposItemName ?? '').trim().toLowerCase() === it.eposItemName.toLowerCase())
      );

      if (mapping && mapping.isActive !== false) {
        mappedHits += 1;
        const recipeId = String(mapping.recipeId ?? '');
        const qtyPerOrder = Number(mapping.qtyPerOrder ?? 1) || 1;
        const recipeDoc = recipes.find((r) => String(r.id ?? '') === recipeId);
        const ingredients = Array.isArray(recipeDoc?.ingredients)
          ? (recipeDoc.ingredients as Record<string, unknown>[])
          : [];
        const yieldQty = Number(recipeDoc?.yieldQty ?? 1) || 1;
        const yieldUnit = String(recipeDoc?.yieldUnit ?? 'kg');
        const yieldBase = toBaseUnits(yieldQty, yieldUnit, 1000, yieldUnit) || 1;
        const mappedUnit = String(mapping.unit ?? yieldUnit);
        const mappedBase = toBaseUnits(qtyPerOrder, mappedUnit, 1000, mappedUnit) || 1;
        const scale = (mappedBase * it.quantity) / yieldBase;

        if (ingredients.length > 0) {
          for (const ing of ingredients) {
            const ingName = String(ing.itemName ?? '');
            const ingId = String(ing.itemId ?? '');
            const ingQtyBase = Number(ing.quantityBase ?? 0);
            const ingUnit = String(ing.unit ?? 'kg');
            const oneInBase = toBaseUnits(1, ingUnit, 1000, String(ing.baseUnitType ?? 'kg')) || 1000;
            const deductQty = Number(((ingQtyBase / oneInBase) * scale).toFixed(3));
            if (deductQty <= 0) continue;

            const usagePayload: Record<string, unknown> = {
              itemName: ingName,
              itemId: ingId || ingName,
              userId: restaurantId,
              restaurantName,
              quantity: deductQty,
              unit: ingUnit,
              reason: 'EPOS Sale (FIFO)',
              notes: `EPOS ${it.eposItemName || code} × ${it.quantity} -> ${String(mapping.recipeName ?? '')}`,
              usedBy: session?.email ?? 'epos-webhook',
              date: today,
              createdAt: now,
            };
            const usageFields: Record<string, FirestoreValue> = {};
            for (const [k, v] of Object.entries(usagePayload)) {
              usageFields[k] = encodeFirestoreValue(v);
            }
            await fetch(`${CK_FIRESTORE_BASE}/ops_stock_usage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ fields: usageFields }),
            });
          }
        }
      } else {
        unmappedHits += 1;
        const unmappedDocId = `${restaurantId}_${code}`.replace(/[^a-zA-Z0-9_-]/g, '_');
        const existingRes = await fetch(
          `${CK_FIRESTORE_BASE}/ops_epos_unmapped/${encodeURIComponent(unmappedDocId)}`,
          { cache: 'no-store' }
        );
        let prevCount = 0;
        if (existingRes.ok) {
          const existingObj = docToObject((await existingRes.json()) as FirestoreDoc);
          prevCount = Number(existingObj?.occurrenceCount ?? 0) || 0;
        }
        const unmappedPayload: Record<string, unknown> = {
          id: unmappedDocId,
          restaurantId,
          restaurantName,
          eposItemId: code,
          eposItemName: it.eposItemName || code,
          portion: it.portion,
          occurrenceCount: prevCount + Math.max(1, Math.round(it.quantity)),
          lastSeenAt: now,
          createdAt: now,
        };
        const uFields: Record<string, FirestoreValue> = {};
        for (const [k, v] of Object.entries(unmappedPayload)) {
          uFields[k] = encodeFirestoreValue(v);
        }
        await fetch(
          existingRes.ok
            ? `${CK_FIRESTORE_BASE}/ops_epos_unmapped/${encodeURIComponent(unmappedDocId)}`
            : `${CK_FIRESTORE_BASE}/ops_epos_unmapped?documentId=${encodeURIComponent(unmappedDocId)}`,
          {
            method: existingRes.ok ? 'PATCH' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields: uFields }),
          }
        );
      }
    }

    const eventPayload: Record<string, unknown> = {
      restaurantId,
      restaurantName,
      itemCount: normalizedItems.length,
      mappedHits,
      unmappedHits,
      processed: unmappedHits === 0,
      status: unmappedHits === 0 ? 'processed' : 'unmapped',
      createdAt: now,
    };
    const eFields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(eventPayload)) {
      eFields[k] = encodeFirestoreValue(v);
    }
    await fetch(`${CK_FIRESTORE_BASE}/ops_epos_events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: eFields }),
    });

    invalidateTrackingCache();
    return NextResponse.json({
      ok: true,
      received: normalizedItems.length,
      mappedHits,
      unmappedHits,
    });
  } catch (err) {
    console.error('EPOS webhook error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'EPOS webhook failed' },
      { status: 500 }
    );
  }
}
