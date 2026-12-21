import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  encodeFirestoreValue,
  FirestoreValue,
  invalidateTrackingCache,
} from '@/lib/tracking/centralKitchenClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';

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
    const payload: Record<string, unknown> = {
      id: docId,
      title,
      brand: String(body.brand ?? 'Madras Flavours'),
      vendor: String(body.vendor ?? 'Madras Flavours'),
      categoryId: String(body.categoryId ?? ''),
      units: String(body.units ?? 'kg'),
      availableQuantity: Number(body.availableQuantity ?? 0),
      quantity: String(body.availableQuantity ?? 0),
      price: Number(body.price ?? 0),
      soldQuantity: Number(body.soldQuantity ?? 0),
      isActive: body.isActive !== false,
      createdAt: now,
      updatedAt: now,
    };

    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(payload)) {
      fields[k] = encodeFirestoreValue(v);
    }

    const res = await fetch(`${CK_FIRESTORE_BASE}/inventoryItems`, {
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

    invalidateTrackingCache();
    return NextResponse.json({ ok: true, id: docId });
  } catch (err) {
    console.error('Error creating inventory item:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to create inventory item' },
      { status: 500 }
    );
  }
}
