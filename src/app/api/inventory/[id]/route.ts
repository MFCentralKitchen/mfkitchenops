import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  encodeFirestoreValue,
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
      'soldQuantity',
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

    if (!('updatedAt' in body)) {
      fields.updatedAt = encodeFirestoreValue(new Date().toISOString());
      maskParams.push('updateMask.fieldPaths=updatedAt');
    }

    if (maskParams.length === 0) {
      return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 });
    }

    const url = `${CK_FIRESTORE_BASE}/inventoryItems/${encodeURIComponent(id)}?${maskParams.join('&')}`;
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
    const res = await fetch(`${CK_FIRESTORE_BASE}/inventoryItems/${encodeURIComponent(id)}`, {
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
