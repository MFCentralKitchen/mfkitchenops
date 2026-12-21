import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  encodeFirestoreValue,
  FirestoreValue,
  invalidateTrackingCache,
} from '@/lib/tracking/centralKitchenClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';
import { recordAuditLog } from '@/lib/tracking/auditLogger';

export async function POST(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      id?: string;
      restaurantId?: string;
      restaurantName?: string;
      eposItemId?: string;
      eposItemName?: string;
      portion?: string;
      recipeId?: string;
      recipeName?: string;
      recipeCode?: string;
      qtyPerOrder?: number;
      unit?: string;
      unmappedDocId?: string;
      unmappedCollection?: string;
    };

    const eposItemId = String(body.eposItemId ?? '').trim();
    const eposItemName = String(body.eposItemName ?? '').trim();
    const recipeId = String(body.recipeId ?? '').trim();
    const recipeName = String(body.recipeName ?? '').trim();
    if (!eposItemId || !recipeId || !recipeName) {
      return NextResponse.json(
        { error: 'EPOS Item ID and Recipe Menu Item are required' },
        { status: 400 }
      );
    }

    const restaurantId = String(body.restaurantId ?? session.restaurantId ?? 'all').trim();
    const restaurantName = String(body.restaurantName ?? session.restaurant ?? 'Madras Flavours').trim();
    const now = new Date().toISOString();
    const docId = body.id?.trim() || `${restaurantId}_${eposItemId}`.replace(/[^a-zA-Z0-9_-]/g, '_');

    const payload: Record<string, unknown> = {
      id: docId,
      restaurantId,
      restaurantName,
      eposItemId,
      eposItemName: eposItemName || eposItemId,
      portion: String(body.portion ?? 'UNIT').trim() || 'UNIT',
      recipeId,
      recipeName,
      recipeCode: String(body.recipeCode ?? 'REC').trim(),
      qtyPerOrder: Number(body.qtyPerOrder) > 0 ? Number(body.qtyPerOrder) : 1,
      unit: String(body.unit ?? 'kg').trim() || 'kg',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(payload)) {
      fields[k] = encodeFirestoreValue(v);
    }

    const checkRes = await fetch(`${CK_FIRESTORE_BASE}/ops_epos_mappings/${encodeURIComponent(docId)}`, {
      cache: 'no-store',
    });

    const res = checkRes.ok
      ? await fetch(`${CK_FIRESTORE_BASE}/ops_epos_mappings/${encodeURIComponent(docId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields }),
        })
      : await fetch(
          `${CK_FIRESTORE_BASE}/ops_epos_mappings?documentId=${encodeURIComponent(docId)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ fields }),
          }
        );

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Failed to save EPOS mapping (${res.status}): ${errText}` },
        { status: res.status }
      );
    }

    if (body.unmappedDocId) {
      const unmappedCol =
        body.unmappedCollection === 'epos_unmapped_items' ? 'epos_unmapped_items' : 'ops_epos_unmapped';
      await fetch(
        `${CK_FIRESTORE_BASE}/${unmappedCol}/${encodeURIComponent(body.unmappedDocId)}`,
        { method: 'DELETE' }
      ).catch(() => {});
    }

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.email,
      userRole: session.role,
      action: 'EPOS_MAPPING_SAVED',
      module: 'Menu Mapping',
      entity: `${eposItemName || eposItemId} -> ${recipeName}`,
      entityId: docId,
      details: `Mapped EPOS item "${eposItemName || eposItemId}" (${eposItemId}) to Recipe "${recipeName}" (${payload.qtyPerOrder} ${payload.unit}/order)`,
      restaurant: restaurantName,
    });

    return NextResponse.json({ ok: true, id: docId });
  } catch (err) {
    console.error('Error saving EPOS mapping:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save EPOS mapping' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const id = request.nextUrl.searchParams.get('id')?.trim();
  if (!id) {
    return NextResponse.json({ error: 'Mapping id is required' }, { status: 400 });
  }

  const res = await fetch(`${CK_FIRESTORE_BASE}/ops_epos_mappings/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const extRes = await fetch(`${CK_FIRESTORE_BASE}/epos_item_mappings/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!extRes.ok) {
      return NextResponse.json({ error: 'Failed to delete EPOS mapping' }, { status: 500 });
    }
  }

  invalidateTrackingCache();
  void recordAuditLog({
    user: session.email,
    userRole: session.role,
    action: 'EPOS_MAPPING_DELETED',
    module: 'Menu Mapping',
    entity: id,
    entityId: id,
    details: `Removed EPOS mapping ${id}`,
  });

  return NextResponse.json({ ok: true, id });
}
