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
      billingOnly?: boolean;
      sourceType?: 'purchase_order' | 'quick_purchase';
      isBillPaid?: boolean;
      paymentStatus?: string;
      orderStatus?: string;
      status?: string;
      discountType?: string | null;
      discountValue?: number | null;
      discountReason?: string | null;
      discountedTotal?: number | null;
      totalPrice?: number;
      items?: {
        sku?: string;
        title?: string;
        name?: string;
        units?: string;
        unit?: string;
        price?: number;
        unitCost?: number;
        quantity?: number;
      }[];
      poNumber?: string;
      vendor?: string;
      restaurant?: string;
      restaurantId?: string;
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

    const isBillingPatch =
      Boolean(body.billingOnly) ||
      (!body.grnNumber &&
        ('isBillPaid' in body ||
          'discountType' in body ||
          'discountedTotal' in body ||
          'orderStatus' in body ||
          'totalPrice' in body));

    if (isBillingPatch) {
      if (session.roleKey !== 'superadmin') {
        return NextResponse.json(
          { error: 'Only Super Admin can edit invoice payments or discounts' },
          { status: 403 }
        );
      }
      const targetCollection =
        body.sourceType === 'quick_purchase' ? 'ck_quick_purchases' : 'ck_purchase_orders';
      const billingPayload: Record<string, unknown> = {
        updatedAt: new Date().toISOString(),
      };
      if ('isBillPaid' in body) billingPayload.isBillPaid = Boolean(body.isBillPaid);
      if ('paymentStatus' in body) billingPayload.paymentStatus = body.paymentStatus;
      if ('orderStatus' in body && body.sourceType !== 'quick_purchase') {
        billingPayload.status = body.orderStatus;
      }
      if ('status' in body && body.sourceType !== 'quick_purchase') {
        billingPayload.status = body.status;
      }
      if ('discountType' in body) billingPayload.discountType = body.discountType;
      if ('discountValue' in body) billingPayload.discountValue = body.discountValue;
      if ('discountReason' in body) billingPayload.discountReason = body.discountReason;
      if ('discountedTotal' in body) billingPayload.discountedTotal = body.discountedTotal;
      if ('totalPrice' in body) billingPayload.total = Number(body.totalPrice) || 0;
      if (Array.isArray(body.items)) {
        billingPayload.lines = body.items.map((it) => ({
          sku: it.sku || '',
          name: it.name || it.title || 'Item',
          unit: it.unit || it.units || 'kg',
          unitCost: Number(it.unitCost ?? it.price ?? 0),
          qty: Number(it.quantity ?? 0),
          orderedQty: Number(it.quantity ?? 0),
          receivedQty: Number(it.quantity ?? 0),
          acceptedQty: Number(it.quantity ?? 0),
          expiryDate: '',
        }));
      }

      const bFields: Record<string, FirestoreValue> = {};
      const bMask: string[] = [];
      for (const [k, v] of Object.entries(billingPayload)) {
        bFields[k] = encodeFirestoreValue(v);
        bMask.push(`updateMask.fieldPaths=${encodeURIComponent(k)}`);
      }
      const bRes = await fetch(
        `${CK_FIRESTORE_BASE}/${targetCollection}/${encodeURIComponent(id)}?${bMask.join('&')}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields: bFields }),
        }
      );
      if (!bRes.ok) {
        return NextResponse.json({ error: 'Failed to update vendor invoice' }, { status: bRes.status });
      }
      invalidateTrackingCache();
      void recordAuditLog({
        user: session.email,
        userRole: session.role,
        action: 'VENDOR_INVOICE_UPDATED',
        module: 'Invoices',
        entity: id,
        entityId: id,
        details: `Updated vendor invoice ${id} (${targetCollection})`,
      });
      return NextResponse.json({ ok: true, id });
    }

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
        restaurantId: encodeFirestoreValue(
          session.roleKey !== 'superadmin' && session.restaurantId
            ? session.restaurantId
            : body.restaurantId || ''
        ),
        restaurant: encodeFirestoreValue(
          session.roleKey !== 'superadmin' && session.restaurant
            ? session.restaurant
            : body.restaurant || 'Central Kitchen'
        ),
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

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.roleKey !== 'superadmin') {
    return NextResponse.json({ error: 'Only Super Admin can delete invoices' }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const sourceType = request.nextUrl.searchParams.get('sourceType');
    const targetCollection =
      sourceType === 'quick_purchase' ? 'ck_quick_purchases' : 'ck_purchase_orders';
    const res = await fetch(`${CK_FIRESTORE_BASE}/${targetCollection}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      return NextResponse.json({ error: 'Failed to delete vendor invoice' }, { status: res.status });
    }
    invalidateTrackingCache();
    void recordAuditLog({
      user: session.email,
      userRole: session.role,
      action: 'VENDOR_INVOICE_DELETED',
      module: 'Invoices',
      entity: id,
      entityId: id,
      details: `Deleted vendor invoice ${id} from ${targetCollection}`,
    });
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error('Error deleting vendor invoice:', err);
    return NextResponse.json({ error: 'Failed to delete vendor invoice' }, { status: 500 });
  }
}
