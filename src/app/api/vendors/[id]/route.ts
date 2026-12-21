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
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { id } = await context.params;
    const body = (await request.json()) as {
      name?: string;
      defaultCategory?: string;
      collection?: 'ops_vendors' | 'ck_vendors';
    };

    const name = String(body.name ?? '').trim();
    if (!name) return NextResponse.json({ error: 'Vendor name is required' }, { status: 400 });

    const col = body.collection === 'ck_vendors' ? 'ck_vendors' : 'ops_vendors';
    const fields: Record<string, FirestoreValue> = {
      name: encodeFirestoreValue(name),
      updatedAt: encodeFirestoreValue(new Date().toISOString()),
    };
    const mask = ['updateMask.fieldPaths=name', 'updateMask.fieldPaths=updatedAt'];

    if (body.defaultCategory !== undefined) {
      fields.defaultCategory = encodeFirestoreValue(body.defaultCategory);
      mask.push('updateMask.fieldPaths=defaultCategory');
    }

    const res = await fetch(
      `${CK_FIRESTORE_BASE}/${col}/${encodeURIComponent(id)}?${mask.join('&')}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      }
    );
    if (!res.ok) return NextResponse.json({ error: 'Failed to update vendor' }, { status: res.status });

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'VENDOR_UPDATED',
      module: 'Purchase',
      entity: 'Vendor',
      entityId: id,
      details: `Renamed vendor to "${name}"`,
      restaurant: session.restaurant ?? 'All',
    });

    return NextResponse.json({ ok: true, id, name });
  } catch {
    return NextResponse.json({ error: 'Failed to update vendor' }, { status: 500 });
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
    const colParam = request.nextUrl.searchParams.get('col');
    const col = colParam === 'ck_vendors' ? 'ck_vendors' : 'ops_vendors';

    const res = await fetch(`${CK_FIRESTORE_BASE}/${col}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) return NextResponse.json({ error: 'Failed to delete vendor' }, { status: res.status });

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'VENDOR_DELETED',
      module: 'Purchase',
      entity: 'Vendor',
      entityId: id,
      details: `Deleted vendor ${id}`,
      severity: 'warning',
      restaurant: session.restaurant ?? 'All',
    });

    return NextResponse.json({ ok: true, id });
  } catch {
    return NextResponse.json({ error: 'Failed to delete vendor' }, { status: 500 });
  }
}
