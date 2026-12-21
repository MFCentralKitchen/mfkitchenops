import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  docToObject,
  encodeFirestoreValue,
  FirestoreDoc,
  FirestoreValue,
  invalidateTrackingCache,
} from '@/lib/tracking/centralKitchenClient';
import { adjustInventoryStock } from '@/lib/tracking/stockSync';
import { recordAuditLog } from '@/lib/tracking/auditLogger';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';

function computeJulianCode(d: Date): string {
  const start = new Date(d.getFullYear(), 0, 0);
  const diff = d.getTime() - start.getTime();
  const day = Math.floor(diff / (1000 * 60 * 60 * 24));
  return `${String(d.getFullYear()).slice(2)}${String(day).padStart(3, '0')}`;
}

export async function POST(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = (await request.json()) as {
      recipeId?: string;
      recipeName?: string;
      recipeCode?: string;
      category?: string;
      plannedYield?: number;
      plannedYieldUnit?: string;
      expiryDate?: string;
      status?: 'in_progress' | 'completed';
    };

    if (!body.recipeId && !body.recipeName) {
      return NextResponse.json({ error: 'Recipe is required' }, { status: 400 });
    }

    let recipeDoc: Record<string, unknown> | null = null;
    if (body.recipeId) {
      const rRes = await fetch(`${CK_FIRESTORE_BASE}/ck_recipes/${encodeURIComponent(body.recipeId)}`, {
        cache: 'no-store',
      });
      if (rRes.ok) {
        recipeDoc = docToObject((await rRes.json()) as FirestoreDoc);
      }
    }

    const now = new Date();
    const julian = computeJulianCode(now);
    const codePrefix = String(body.recipeCode || recipeDoc?.recipeCode || 'REC')
      .toUpperCase()
      .slice(0, 4);
    const dateStamp = `${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const suffix = String(now.getTime()).slice(-2);
    const batchId = `MF-${codePrefix}-${dateStamp}-${suffix}`;

    const plannedYield = Number(body.plannedYield || recipeDoc?.yieldQty || 10);
    const baseRecipeYield = Number(recipeDoc?.yieldQty || plannedYield || 1);
    const scale = baseRecipeYield > 0 ? plannedYield / baseRecipeYield : 1;
    const yieldUnit = String(body.plannedYieldUnit || recipeDoc?.yieldUnit || 'kg');
    const isCompleted = body.status === 'completed';

    const rawIngredients = Array.isArray(recipeDoc?.ingredients)
      ? (recipeDoc!.ingredients as Record<string, unknown>[])
      : [];
    const scaledIngredients = rawIngredients.map((ing) => {
      const reqBase = Number((Number(ing.quantityBase || ing.requiredQty || 0) * scale).toFixed(2));
      return {
        itemId: String(ing.itemId ?? ''),
        itemName: String(ing.itemName ?? 'Ingredient'),
        unitType: String(ing.baseUnitType ?? 'kg'),
        requiredQty: reqBase,
        issuedQty: isCompleted ? reqBase : 0,
      };
    });

    const payload = {
      batchCode: julian,
      batchId,
      recipeId: body.recipeId || '',
      recipeName: String(body.recipeName || recipeDoc?.name || 'Production Batch'),
      recipeCode: codePrefix,
      category: String(body.category || recipeDoc?.category || 'Central Kitchen'),
      producedItemId: String(recipeDoc?.producedItemId ?? ''),
      status: isCompleted ? 'completed' : 'in_progress',
      plannedYield,
      actualYield: isCompleted ? plannedYield : 0,
      remainingYield: isCompleted ? plannedYield : 0,
      plannedYieldUnit: yieldUnit,
      expiryDate:
        body.expiryDate ||
        new Date(now.getTime() + 4 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      ingredients: scaledIngredients,
      createdBy: session.name,
      createdAt: now.toISOString(),
      ...(isCompleted ? { completedAt: now.toISOString() } : {}),
    };

    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(payload)) {
      fields[k] = encodeFirestoreValue(v);
    }

    const res = await fetch(`${CK_FIRESTORE_BASE}/ck_batches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    if (!res.ok) {
      const err = await res.text();
      return NextResponse.json({ error: `Failed to create batch (${res.status}): ${err}` }, { status: res.status });
    }

    if (isCompleted) {
      if (payload.producedItemId) {
        await adjustInventoryStock({
          ckItemId: payload.producedItemId,
          deltaDisplayQty: plannedYield,
          unit: yieldUnit,
        });
      }
      for (const ing of scaledIngredients) {
        if (ing.itemId && ing.requiredQty > 0) {
          const dispQty =
            ing.unitType.toLowerCase() === 'kg' || ing.unitType.toLowerCase() === 'l'
              ? ing.requiredQty / 1000
              : ing.requiredQty;
          await adjustInventoryStock({
            ckItemId: ing.itemId,
            deltaDisplayQty: -dispQty,
            unit: ing.unitType,
          });
        }
      }
    }

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: isCompleted ? 'BATCH_CREATED_AND_COMPLETED' : 'BATCH_CREATED',
      module: 'Production Batches',
      entity: 'Batch',
      entityId: julian,
      details: `Created ${payload.recipeName} (${batchId}) · Planned ${plannedYield} ${yieldUnit}`,
      restaurant: 'Central Kitchen',
    });

    return NextResponse.json({ ok: true, batchCode: julian, batchId });
  } catch (err) {
    console.error('Error creating batch:', err);
    return NextResponse.json({ error: 'Failed to create production batch' }, { status: 500 });
  }
}
