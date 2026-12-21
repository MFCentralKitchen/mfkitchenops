import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  encodeFirestoreValue,
  FirestoreValue,
  invalidateTrackingCache,
} from '@/lib/tracking/centralKitchenClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';
import { recordAuditLog } from '@/lib/tracking/auditLogger';
import { PrepMovementType } from '@/lib/tracking/bulkPrepTypes';

export async function POST(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      batchNo: string;
      prepName?: string;
      restaurantId: string;
      restaurantName: string;
      type: PrepMovementType;
      quantity: number;
      unit?: string;
      note?: string;
    };

    const batchNo = String(body.batchNo ?? '').trim();
    const qty = Number(body.quantity);
    if (!batchNo || !Number.isFinite(qty) || (body.type !== 'adjustment' && qty <= 0) || qty === 0) {
      return NextResponse.json({ error: 'Valid batchNo and quantity are required' }, { status: 400 });
    }

    const now = new Date().toISOString();
    const docId = `pe-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const byName = session.name || session.email;
    const restaurantId = body.restaurantId || session.restaurantId || 'siwJnQooDjEYtCJ7elZT';
    const restaurantName = body.restaurantName || session.restaurant || 'Madras Flavours Hounslow';

    const eventPayload: Record<string, unknown> = {
      id: docId,
      batchNo,
      restaurantId,
      restaurantName,
      type: body.type,
      quantity: qty,
      at: now,
      by: byName,
      note: String(body.note ?? '').trim(),
    };

    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(eventPayload)) {
      fields[k] = encodeFirestoreValue(v);
    }

    const res = await fetch(
      `${CK_FIRESTORE_BASE}/ops_prep_events?documentId=${encodeURIComponent(docId)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json({ error: `Failed to record movement: ${errText}` }, { status: res.status });
    }

    const detail = `${body.type} ${qty} ${body.unit || ''} on batch ${batchNo} (${body.prepName || 'Prepared Stock'})${body.note ? ` — ${body.note}` : ''}`;
    const auditFields: Record<string, FirestoreValue> = {
      at: encodeFirestoreValue(now),
      by: encodeFirestoreValue(byName),
      ref: encodeFirestoreValue(batchNo),
      detail: encodeFirestoreValue(detail),
      restaurantId: encodeFirestoreValue(restaurantId),
      restaurantName: encodeFirestoreValue(restaurantName),
    };
    await fetch(`${CK_FIRESTORE_BASE}/ops_prep_audit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: auditFields }),
    }).catch(() => {});

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.email,
      userRole: session.role,
      action: `PREPARED_STOCK_${body.type.toUpperCase()}`,
      module: 'Bulk Preparation',
      entity: batchNo,
      entityId: docId,
      details: detail,
      severity: body.type === 'wastage' || body.type === 'spoiled' || body.type === 'expired' ? 'warning' : 'info',
      restaurant: restaurantName,
    });

    return NextResponse.json({ ok: true, id: docId });
  } catch (err) {
    console.error('Error recording prepared stock movement:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to record movement' },
      { status: 500 }
    );
  }
}
