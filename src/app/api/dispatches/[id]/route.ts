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
    const body = (await request.json()) as { status?: string };
    const status = String(body.status ?? '').trim();
    if (!status) {
      return NextResponse.json({ error: 'Status is required' }, { status: 400 });
    }

    const now = new Date().toISOString();
    const update: Record<string, unknown> = { status, updatedAt: now };
    if (status.toLowerCase() === 'delivered') update.deliveredAt = now;

    const fields: Record<string, FirestoreValue> = {};
    const mask: string[] = [];
    for (const [k, v] of Object.entries(update)) {
      fields[k] = encodeFirestoreValue(v);
      mask.push(`updateMask.fieldPaths=${encodeURIComponent(k)}`);
    }

    const res = await fetch(
      `${CK_FIRESTORE_BASE}/ck_stock_out/${encodeURIComponent(id)}?${mask.join('&')}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      }
    );
    if (!res.ok) return NextResponse.json({ error: 'Failed to update dispatch' }, { status: res.status });

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: `DISPATCH_${status.toUpperCase()}`,
      module: 'Dispatch Management',
      entity: 'Dispatch',
      entityId: id,
      details: `Updated dispatch ${id} status to ${status}`,
      restaurant: 'Central Kitchen',
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error('Error updating dispatch:', err);
    return NextResponse.json({ error: 'Failed to update dispatch' }, { status: 500 });
  }
}
