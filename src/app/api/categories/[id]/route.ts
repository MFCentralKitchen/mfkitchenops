import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  encodeFirestoreValue,
  FirestoreValue,
  invalidateTrackingCache,
} from '@/lib/tracking/centralKitchenClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { id } = await context.params;
    const body = (await request.json()) as { category?: string; vendor?: string; isActive?: boolean };
    const fields: Record<string, FirestoreValue> = {};
    const mask: string[] = [];
    if (body.category !== undefined) {
      fields.category = encodeFirestoreValue(body.category);
      mask.push('updateMask.fieldPaths=category');
    }
    if (body.vendor !== undefined) {
      fields.vendor = encodeFirestoreValue(body.vendor);
      mask.push('updateMask.fieldPaths=vendor');
    }
    if (body.isActive !== undefined) {
      fields.isActive = encodeFirestoreValue(body.isActive);
      mask.push('updateMask.fieldPaths=isActive');
    }
    const res = await fetch(`${CK_FIRESTORE_BASE}/ops_categories/${encodeURIComponent(id)}?${mask.join('&')}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    if (!res.ok) return NextResponse.json({ error: 'Category update failed' }, { status: res.status });
    invalidateTrackingCache();
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Failed to update category' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { id } = await context.params;
    const res = await fetch(`${CK_FIRESTORE_BASE}/ops_categories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) return NextResponse.json({ error: 'Category delete failed' }, { status: res.status });
    invalidateTrackingCache();
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Failed to delete category' }, { status: 500 });
  }
}
