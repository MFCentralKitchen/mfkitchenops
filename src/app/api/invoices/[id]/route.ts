import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  encodeFirestoreValue,
  FirestoreValue,
  invalidateTrackingCache,
} from '@/lib/tracking/centralKitchenClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';
import { recordAuditLog } from '@/lib/tracking/auditLogger';
import { allocateOrderAcceptFefo } from '@/lib/tracking/stockSync';

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const body = (await request.json()) as Record<string, unknown>;

    const isBillingOrItemEdit =
      'items' in body ||
      'totalPrice' in body ||
      'isBillPaid' in body ||
      'paymentStatus' in body ||
      'discountType' in body ||
      'discountValue' in body ||
      'discountReason' in body ||
      'discountedTotal' in body;

    if (isBillingOrItemEdit && session.roleKey !== 'superadmin') {
      return NextResponse.json(
        { error: 'Only Super Admin can edit invoice amounts, payments, or discounts' },
        { status: 403 }
      );
    }

    let allocatedBatchesCount = 0;
    if (['accepted', 'shipped', 'delivered', 'received'].includes(String(body.orderStatus ?? '').toLowerCase())) {
      const alloc = await allocateOrderAcceptFefo(id, body.items);
      allocatedBatchesCount = alloc.allocatedCount;
      if (alloc.items.length > 0 && alloc.allocatedCount > 0) {
        body.items = alloc.items;
      }
    }

    const allowedKeys = [
      'orderStatus',
      'paymentStatus',
      'isBillPaid',
      'items',
      'totalPrice',
      'discountType',
      'discountValue',
      'discountReason',
      'discountedTotal',
      'receiptDetails',
      'updatedAt',
    ];

    const fields: Record<string, FirestoreValue> = {};
    const maskParams: string[] = [];

    for (const key of allowedKeys) {
      if (key in body) {
        fields[key] = encodeFirestoreValue(body[key]);
        maskParams.push(`updateMask.fieldPaths=${encodeURIComponent(key)}`);
      }
    }

    if (!('updatedAt' in body)) {
      fields.updatedAt = encodeFirestoreValue(new Date().toISOString());
      maskParams.push('updateMask.fieldPaths=updatedAt');
    }

    if (maskParams.length === 0) {
      return NextResponse.json({ error: 'No valid fields to update' }, { status: 400 });
    }

    const url = `${CK_FIRESTORE_BASE}/invoices/${encodeURIComponent(id)}?${maskParams.join('&')}`;
    const res = await fetch(url, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Firestore update failed (${res.status}): ${errText}` },
        { status: res.status }
      );
    }

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.email,
      userRole: session.role,
      action: body.paymentStatus === 'paid' || body.isBillPaid === true ? 'Invoice Marked Paid' : 'Invoice Updated',
      module: 'Orders & Invoices',
      entity: `Invoice ${id}`,
      entityId: id,
      details: `Updated fields: ${Object.keys(fields).join(', ')}${allocatedBatchesCount > 0 ? ` · FEFO allocated ${allocatedBatchesCount} line(s)` : ''}`,
      severity: 'info',
    });
    return NextResponse.json({ ok: true, id, allocatedBatchesCount });
  } catch (err) {
    console.error('Error updating invoice:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update invoice' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.roleKey !== 'superadmin') {
    return NextResponse.json({ error: 'Only Super Admin can delete invoices' }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const res = await fetch(`${CK_FIRESTORE_BASE}/invoices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Firestore delete failed (${res.status}): ${errText}` },
        { status: res.status }
      );
    }

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.email,
      userRole: session.role,
      action: 'Invoice Deleted',
      module: 'Orders & Invoices',
      entity: `Invoice ${id}`,
      entityId: id,
      details: `Removed invoice/order document ${id}`,
      severity: 'warning',
    });
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error('Error deleting invoice:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to delete invoice' },
      { status: 500 }
    );
  }
}
