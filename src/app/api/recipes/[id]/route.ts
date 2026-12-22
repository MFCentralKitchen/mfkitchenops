import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  encodeFirestoreValue,
  FirestoreValue,
  invalidateTrackingCache,
} from '@/lib/tracking/centralKitchenClient';
import { recordAuditLog } from '@/lib/tracking/auditLogger';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';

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
      'name',
      'recipeCode',
      'description',
      'category',
      'yieldQty',
      'yieldUnit',
      'isActive',
      'isDeleted',
      'ingredients',
      'sellingPrice',
      'manualActualPrice',
      'restaurantId',
      'restaurantName',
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

    if (!('updatedAt' in body)) {
      fields.updatedAt = encodeFirestoreValue(new Date().toISOString());
      maskParams.push('updateMask.fieldPaths=updatedAt');
    }

    const opsCheck = await fetch(`${CK_FIRESTORE_BASE}/ops_recipes/${encodeURIComponent(id)}`, {
      cache: 'no-store',
    });
    const ckCheck = !opsCheck.ok
      ? await fetch(`${CK_FIRESTORE_BASE}/ck_recipes/${encodeURIComponent(id)}`, { cache: 'no-store' })
      : null;

    let res: Response;
    if (!opsCheck.ok && ckCheck && !ckCheck.ok) {
      // Auto-create an ops_recipes entry when editing an inventory-mirrored row for the first time
      const createFields: Record<string, FirestoreValue> = {
        ...fields,
        id: encodeFirestoreValue(id),
        opsOnly: encodeFirestoreValue(true),
        isCustom: encodeFirestoreValue(true),
        createdAt: encodeFirestoreValue(new Date().toISOString()),
      };
      res = await fetch(`${CK_FIRESTORE_BASE}/ops_recipes?documentId=${encodeURIComponent(id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: createFields }),
      });
    } else {
      const targetCollection = opsCheck.ok ? 'ops_recipes' : 'ck_recipes';
      const url = `${CK_FIRESTORE_BASE}/${targetCollection}/${encodeURIComponent(id)}?${maskParams.join('&')}`;
      res = await fetch(url, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      });
    }

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json({ error: `Recipe update failed (${res.status}): ${errText}` }, { status: res.status });
    }

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'RECIPE_UPDATED',
      module: 'Recipe Costing',
      entity: 'Recipe',
      entityId: id,
      details: `Updated recipe ${String(body.name ?? id)} pricing & ingredients`,
      restaurant: session.restaurant ?? 'Central Kitchen',
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error('Error updating recipe:', err);
    return NextResponse.json({ error: 'Failed to update recipe' }, { status: 500 });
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
    const opsCheck = await fetch(`${CK_FIRESTORE_BASE}/ops_recipes/${encodeURIComponent(id)}`, {
      cache: 'no-store',
    });
    if (!opsCheck.ok) {
      return NextResponse.json({ error: 'Recipe not found in ops_recipes' }, { status: 404 });
    }
    const delRes = await fetch(`${CK_FIRESTORE_BASE}/ops_recipes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!delRes.ok) {
      const errText = await delRes.text();
      return NextResponse.json({ error: `Recipe delete failed (${delRes.status}): ${errText}` }, { status: delRes.status });
    }

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'RECIPE_DELETED',
      module: 'Recipe Costing',
      entity: 'Recipe',
      entityId: id,
      details: `Deleted recipe ${id}`,
      restaurant: session.restaurant ?? 'All',
    });
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error('Error deleting recipe:', err);
    return NextResponse.json({ error: 'Failed to delete recipe' }, { status: 500 });
  }
}
