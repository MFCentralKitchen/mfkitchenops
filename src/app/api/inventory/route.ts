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
    const body = (await request.json()) as Record<string, unknown>;
    const title = String(body.title ?? '').trim();
    if (!title) {
      return NextResponse.json({ error: 'Item title is required' }, { status: 400 });
    }

    const docId = crypto.randomUUID();
    const now = new Date().toISOString();
    const restId =
      session.roleKey === 'superadmin'
        ? String(body.restaurantId ?? 'all')
        : session.restaurantId || String(body.restaurantId ?? 'all');
    const restName =
      session.roleKey === 'superadmin'
        ? String(body.restaurantName ?? 'All Restaurants')
        : session.restaurant || String(body.restaurantName ?? 'All Restaurants');
    const payload: Record<string, unknown> = {
      id: docId,
      restaurantId: restId,
      restaurantName: restName,
      title,
      brand: String(body.brand ?? 'Madras Flavours'),
      vendor: String(body.vendor ?? 'Madras Flavours'),
      categoryId: String(body.categoryId ?? ''),
      categoryName: body.categoryName ? String(body.categoryName) : '',
      units: String(body.units ?? 'kg'),
      availableQuantity: Number(body.availableQuantity ?? 0),
      quantity: String(body.availableQuantity ?? 0),
      price: Number(body.price ?? 0),
      costPrice: Number(body.costPrice ?? body.price ?? 0),
      soldQuantity: Number(body.soldQuantity ?? 0),
      ckMappedItemId: body.ckMappedItemId ? String(body.ckMappedItemId) : null,
      ckMappedPackingTypeId: body.ckMappedPackingTypeId ? String(body.ckMappedPackingTypeId) : null,
      manualEntry: true,
      opsOnly: true,
      isActive: body.isActive !== false,
      createdAt: now,
      updatedAt: now,
    };

    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(payload)) {
      fields[k] = encodeFirestoreValue(v);
    }

    const res = await fetch(`${CK_FIRESTORE_BASE}/ops_inventory_items?documentId=${encodeURIComponent(docId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Failed to add item (${res.status}): ${errText}` },
        { status: res.status }
      );
    }
    const created = (await res.json().catch(() => ({}))) as { name?: string };
    const createdId = created.name?.split('/').pop() ?? docId;

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.email,
      userRole: session.role,
      action: 'Inventory Item Added',
      module: 'Inventory',
      entity: title,
      entityId: createdId,
      details: `Added MadrasOps item ${title} (${payload.availableQuantity} ${payload.units} @ £${Number(payload.price).toFixed(2)})`,
      severity: 'info',
    });
    return NextResponse.json({ ok: true, id: createdId });
  } catch (err) {
    console.error('Error creating inventory item:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to create inventory item' },
      { status: 500 }
    );
  }
}
