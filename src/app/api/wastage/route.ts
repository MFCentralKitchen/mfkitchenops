import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  encodeFirestoreValue,
  FirestoreValue,
  invalidateTrackingCache,
} from '@/lib/tracking/centralKitchenClient';
import { recordAuditLog } from '@/lib/tracking/auditLogger';
import { adjustInventoryStock } from '@/lib/tracking/stockSync';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';

export async function POST(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = (await request.json()) as {
      userId?: string;
      itemName?: string;
      sourceItemId?: string;
      wastedQuantity?: number;
      unit?: string;
      estimatedValue?: number;
      reason?: string;
      description?: string;
      date?: string;
    };

    const itemName = String(body.itemName ?? '').trim();
    if (!itemName) {
      return NextResponse.json({ error: 'Item name is required' }, { status: 400 });
    }

    const userId =
      session.roleKey === 'superadmin'
        ? body.userId || 'siwJnQooDjEYtCJ7elZT'
        : session.restaurantId || body.userId || 'siwJnQooDjEYtCJ7elZT';
    const now = new Date();
    const dateStr = body.date || now.toISOString().slice(0, 10);

    const payload = {
      userId,
      userName: session.name,
      itemName,
      sourceItemName: itemName,
      sourceItemId: body.sourceItemId || null,
      itemType: body.sourceItemId ? 'inventory' : 'custom',
      wastedQuantity: Number(body.wastedQuantity) || 0,
      unit: String(body.unit ?? 'kg'),
      estimatedValue: Number(body.estimatedValue) || 0,
      reason: String(body.reason ?? 'Other'),
      description: String(body.description ?? ''),
      date: dateStr,
      createdAt: now.toISOString(),
    };

    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(payload)) {
      fields[k] = encodeFirestoreValue(v);
    }

    const res = await fetch(`${CK_FIRESTORE_BASE}/wastage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json({ error: `Failed to record wastage: ${errText}` }, { status: res.status });
    }

    if (payload.sourceItemId && payload.wastedQuantity > 0) {
      await adjustInventoryStock({
        ckItemId: payload.sourceItemId,
        deltaDisplayQty: -payload.wastedQuantity,
        unit: payload.unit,
      });
    }

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'WASTAGE_RECORDED',
      module: 'Wastage',
      entity: 'WastageRecord',
      entityId: itemName,
      details: `Logged wastage: ${itemName} ${payload.wastedQuantity} ${payload.unit} (£${payload.estimatedValue.toFixed(2)}) · ${payload.reason}`,
      severity: 'warning',
      restaurant: session.restaurant ?? userId,
    });

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Failed to record wastage' }, { status: 500 });
  }
}
