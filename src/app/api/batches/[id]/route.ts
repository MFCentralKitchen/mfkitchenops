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

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { id } = await context.params;
    const body = (await request.json()) as {
      status?: 'completed' | 'cancelled' | 'in_progress';
      actualYield?: number;
    };

    const curRes = await fetch(`${CK_FIRESTORE_BASE}/ck_batches/${encodeURIComponent(id)}`, {
      cache: 'no-store',
    });
    if (!curRes.ok) {
      return NextResponse.json({ error: 'Batch not found' }, { status: 404 });
    }
    const existing = docToObject((await curRes.json()) as FirestoreDoc);
    if (!existing) {
      return NextResponse.json({ error: 'Batch not found' }, { status: 404 });
    }

    const wasCompleted = String(existing.status ?? '').toLowerCase() === 'completed';
    const nextStatus = body.status || 'completed';
    const actualYield = Number(body.actualYield ?? existing.plannedYield ?? 0);
    const yieldUnit = String(existing.plannedYieldUnit ?? 'kg');
    const now = new Date().toISOString();

    const updatePayload: Record<string, unknown> = {
      status: nextStatus,
      updatedAt: now,
    };

    if (nextStatus === 'completed') {
      updatePayload.actualYield = actualYield;
      updatePayload.remainingYield = actualYield;
      updatePayload.completedAt = now;
    }

    const fields: Record<string, FirestoreValue> = {};
    const mask: string[] = [];
    for (const [k, v] of Object.entries(updatePayload)) {
      fields[k] = encodeFirestoreValue(v);
      mask.push(`updateMask.fieldPaths=${encodeURIComponent(k)}`);
    }

    const res = await fetch(
      `${CK_FIRESTORE_BASE}/ck_batches/${encodeURIComponent(id)}?${mask.join('&')}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      }
    );
    if (!res.ok) {
      return NextResponse.json({ error: 'Failed to update batch' }, { status: res.status });
    }

    if (nextStatus === 'completed' && !wasCompleted) {
      const producedItemId = String(existing.producedItemId ?? '');
      if (producedItemId && actualYield > 0) {
        await adjustInventoryStock({
          ckItemId: producedItemId,
          deltaDisplayQty: actualYield,
          unit: yieldUnit,
        });
      }
      const ingredients = Array.isArray(existing.ingredients)
        ? (existing.ingredients as Record<string, unknown>[])
        : [];
      for (const ing of ingredients) {
        const itemId = String(ing.itemId ?? '');
        const reqQty = Number(ing.requiredQty ?? 0);
        const unitType = String(ing.unitType ?? 'kg');
        if (itemId && reqQty > 0) {
          const dispQty =
            unitType.toLowerCase() === 'kg' || unitType.toLowerCase() === 'l'
              ? reqQty / 1000
              : reqQty;
          await adjustInventoryStock({
            ckItemId: itemId,
            deltaDisplayQty: -dispQty,
            unit: unitType,
          });
        }
      }
    }

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: `BATCH_${nextStatus.toUpperCase()}`,
      module: 'Production Batches',
      entity: 'Batch',
      entityId: String(existing.batchCode || id),
      details: `Updated batch ${String(existing.batchId || id)} to ${nextStatus} (${actualYield} ${yieldUnit})`,
      restaurant: 'Central Kitchen',
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error('Error updating batch:', err);
    return NextResponse.json({ error: 'Failed to update batch' }, { status: 500 });
  }
}
