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

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { id } = await context.params;
    const body = (await request.json()) as {
      poNumber?: string;
      vendor?: string;
      restaurant?: string;
      grnNumber?: string;
      receivedBy?: string;
      receivedTime?: string;
      lines?: {
        sku: string;
        itemId?: string;
        name: string;
        unit: string;
        unitCost: number;
        orderedQty: number;
        receivedQty: number;
        acceptedQty?: number;
        expiryDate: string;
        temperature?: string;
        condition?: string;
        notes?: string;
      }[];
      total?: number;
    };

    const now = new Date().toISOString();
    const updatePayload: Record<string, unknown> = {
      status: 'received',
      grnNumber: body.grnNumber || `GRN-${Date.now().toString().slice(-6)}`,
      receivedAt: now,
      receivedBy: body.receivedBy || session.name,
      receivedTime: body.receivedTime || now.slice(11, 16),
      lines: body.lines ?? [],
      total: Number(body.total ?? 0),
    };

    const fields: Record<string, FirestoreValue> = {};
    const mask: string[] = [];
    for (const [k, v] of Object.entries(updatePayload)) {
      fields[k] = encodeFirestoreValue(v);
      mask.push(`updateMask.fieldPaths=${encodeURIComponent(k)}`);
    }

    const res = await fetch(
      `${CK_FIRESTORE_BASE}/ck_purchase_orders/${encodeURIComponent(id)}?${mask.join('&')}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      }
    );
    if (!res.ok) return NextResponse.json({ error: 'Failed to receive PO' }, { status: res.status });

    // Create GRN batch entries in ck_stock_in for each accepted line
    for (const l of body.lines ?? []) {
      const effectiveQty = l.acceptedQty ?? l.receivedQty;
      if (!(effectiveQty > 0)) continue;
      const unit = (l.unit || 'kg').toLowerCase();
      const mult = unit === 'kg' || unit === 'l' ? 1000 : 1;
      const grnFields: Record<string, FirestoreValue> = {
        itemId: encodeFirestoreValue(l.itemId || l.sku),
        itemName: encodeFirestoreValue(l.name),
        supplier: encodeFirestoreValue(body.vendor || 'Supplier'),
        invoiceNumber: encodeFirestoreValue(body.poNumber || id),
        batchCode: encodeFirestoreValue(updatePayload.grnNumber),
        quantityRaw: encodeFirestoreValue(effectiveQty),
        quantityBase: encodeFirestoreValue(effectiveQty * mult),
        receivedQty: encodeFirestoreValue(l.receivedQty),
        acceptedQty: encodeFirestoreValue(effectiveQty),
        temperature: encodeFirestoreValue(l.temperature || ''),
        condition: encodeFirestoreValue(l.condition || 'Good — Accept in full'),
        notes: encodeFirestoreValue(l.notes || ''),
        unitLevelRaw: encodeFirestoreValue(l.unit),
        baseUnitType: encodeFirestoreValue(unit === 'l' || unit === 'ml' ? 'l' : unit === 'pcs' ? 'pcs' : 'kg'),
        pricePaid: encodeFirestoreValue(Number((effectiveQty * l.unitCost).toFixed(2))),
        deliveryDate: encodeFirestoreValue(now.slice(0, 10)),
        expiryDate: encodeFirestoreValue(l.expiryDate || ''),
        receivedBy: encodeFirestoreValue(body.receivedBy || session.name),
        receivedTime: encodeFirestoreValue(body.receivedTime || ''),
        restaurant: encodeFirestoreValue(body.restaurant || 'Central Kitchen'),
        createdAt: encodeFirestoreValue(now),
      };
      await fetch(`${CK_FIRESTORE_BASE}/ck_stock_in`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: grnFields }),
      });
      await adjustInventoryStock({
        ckItemId: l.itemId || l.sku,
        deltaDisplayQty: effectiveQty,
        unit: l.unit,
      });
    }

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'GRN_CONFIRMED',
      module: 'Purchase',
      entity: 'PurchaseOrder',
      entityId: body.poNumber || id,
      details: `Received PO ${body.poNumber || id} under GRN ${String(updatePayload.grnNumber)}`,
      restaurant: body.restaurant || 'All',
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error('Error receiving PO:', err);
    return NextResponse.json({ error: 'Failed to receive PO' }, { status: 500 });
  }
}
