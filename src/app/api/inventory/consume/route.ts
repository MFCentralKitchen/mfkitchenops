import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  encodeFirestoreValue,
  FirestoreValue,
  invalidateTrackingCache,
} from '@/lib/tracking/centralKitchenClient';
import { recordAuditLog } from '@/lib/tracking/auditLogger';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';

export async function POST(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = (await request.json()) as {
      itemName?: string;
      itemId?: string;
      restaurantId?: string;
      restaurantName?: string;
      quantity?: number;
      unit?: string;
      reason?: string;
      notes?: string;
      fifoBreakdown?: { batchCode: string; deductedQty: number }[];
    };

    const itemName = String(body.itemName ?? '').trim();
    const quantity = Number(body.quantity ?? 0);
    if (!itemName || !(quantity > 0)) {
      return NextResponse.json({ error: 'Valid item name and quantity > 0 are required' }, { status: 400 });
    }

    const now = new Date().toISOString();
    const restId =
      session.roleKey === 'superadmin'
        ? String(body.restaurantId ?? '')
        : session.restaurantId || String(body.restaurantId ?? '');
    const restName =
      session.roleKey === 'superadmin'
        ? String(body.restaurantName ?? 'All Restaurants')
        : session.restaurant || String(body.restaurantName ?? 'All Restaurants');
    const payload = {
      itemName,
      itemId: String(body.itemId ?? ''),
      userId: restId,
      restaurantId: restId,
      restaurantName: restName,
      quantity,
      unit: String(body.unit ?? 'kg'),
      reason: String(body.reason ?? 'Kitchen Usage'),
      notes: String(body.notes ?? ''),
      fifoBreakdown: body.fifoBreakdown ?? [],
      usedBy: session.name,
      date: now.slice(0, 10),
      createdAt: now,
    };

    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(payload)) {
      fields[k] = encodeFirestoreValue(v);
    }

    const res = await fetch(`${CK_FIRESTORE_BASE}/ops_stock_usage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json({ error: `Failed to log usage: ${errText}` }, { status: res.status });
    }

    const breakdownText =
      payload.fifoBreakdown.length > 0
        ? payload.fifoBreakdown.map((b) => `${b.batchCode}: -${b.deductedQty} ${payload.unit}`).join(', ')
        : `-${quantity} ${payload.unit}`;

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'FIFO_STOCK_USED',
      module: 'Inventory',
      entity: itemName,
      entityId: itemName,
      details: `Used ${quantity} ${payload.unit} of ${itemName} (${breakdownText}) · ${payload.reason}`,
      restaurant: payload.restaurantName,
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Error logging FIFO usage:', err);
    return NextResponse.json({ error: 'Failed to record stock usage' }, { status: 500 });
  }
}
