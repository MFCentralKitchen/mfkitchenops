import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  encodeFirestoreValue,
  fetchCollection,
  FirestoreValue,
  getTwoDayCutoffDate,
  invalidateTrackingCache,
  runQuery,
} from '@/lib/tracking/centralKitchenClient';
import { recordAuditLog } from '@/lib/tracking/auditLogger';
import { adjustInventoryStock } from '@/lib/tracking/stockSync';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [poDocs, quickDocs, stockInDocs] = await Promise.all([
      runQuery({
        from: [{ collectionId: 'ck_purchase_orders' }],
        orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
        limit: 100,
      }).catch(() => fetchCollection('ck_purchase_orders', 100)),
      runQuery({
        from: [{ collectionId: 'ck_quick_purchases' }],
        orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
        limit: 100,
      }).catch(() => []),
      fetchCollection('ck_stock_in', 200),
    ]);

    const orders = poDocs.map((d) => {
      const rawItems = Array.isArray(d.items)
        ? (d.items as Record<string, unknown>[])
        : Array.isArray(d.lines)
          ? (d.lines as Record<string, unknown>[])
          : [];
      const lines = rawItems.map((l) => ({
        sku: String(l.sku ?? l.itemCode ?? l.itemId ?? ''),
        itemId: String(l.itemId ?? ''),
        name: String(l.name ?? l.itemName ?? 'Item'),
        category: String(l.category ?? 'General'),
        unit: String(l.unit ?? l.baseUnitType ?? 'kg'),
        unitCost: Number(l.unitCost ?? l.pricePaid ?? 0) || 0,
        orderedQty: Number(l.orderedQty ?? l.quantity ?? 0) || 0,
        receivedQty: Number(l.receivedQty ?? l.orderedQty ?? l.quantity ?? 0) || 0,
        expiryDate: String(l.expiryDate ?? ''),
      }));
      const computedTotal = lines.reduce((s, l) => s + l.orderedQty * l.unitCost, 0);
      return {
        id: String(d.id),
        poNumber: String(d.poNumber ?? d.id),
        restaurantId: d.restaurantId ? String(d.restaurantId) : undefined,
        restaurant: String(d.restaurant ?? 'Central Kitchen'),
        vendor: String(d.vendor ?? 'Approved Supplier'),
        invoiceNo: String(d.invoiceNo ?? d.invoiceNumber ?? ''),
        invoiceDate: String(d.invoiceDate ?? String(d.createdAt ?? '').slice(0, 10)),
        expectedDate: String(d.expectedDate ?? d.expectedDeliveryDate ?? ''),
        notes: String(d.notes ?? ''),
        status: String(d.status ?? 'pending') === 'received' ? 'received' : 'pending',
        createdAt: String(d.createdAt ?? ''),
        createdBy: String(d.createdBy ?? 'Admin'),
        lines,
        total: Number(d.total ?? d.totalAmount ?? computedTotal) || computedTotal,
        grnNumber: d.grnNumber ? String(d.grnNumber) : undefined,
        receivedAt: d.receivedAt ? String(d.receivedAt) : undefined,
        receivedBy: d.receivedBy ? String(d.receivedBy) : undefined,
      };
    });

    const quickPurchases = quickDocs.map((q) => ({
      id: String(q.id),
      invoiceNo: String(q.invoiceNo ?? q.id),
      restaurant: String(q.restaurant ?? 'Central Kitchen'),
      createdAt: String(q.createdAt ?? ''),
      purchasedBy: String(q.purchasedBy ?? 'Manager'),
      payment: (String(q.payment ?? 'Cash') === 'Card' ? 'Card' : 'Cash') as 'Cash' | 'Card',
      receiptName: String(q.receiptName ?? ''),
      lines: Array.isArray(q.lines) ? q.lines : [],
      total: Number(q.total ?? 0) || 0,
    }));

    const receipts = stockInDocs.map((si) => ({
      id: String(si.id),
      restaurant: String(si.restaurant ?? 'Central Kitchen'),
      sku: String(si.itemId ?? ''),
      name: String(si.itemName ?? 'Item'),
      category: 'Stock In',
      unit: String(si.unitLevelRaw || si.baseUnitType || 'kg'),
      unitCost: Number(si.pricePaid ?? 0) || 0,
      quantity: Number(si.quantityRaw ?? 0) || 0,
      expiryDate: String(si.expiryDate ?? ''),
      grnNumber: String(si.batchCode || si.invoiceNumber || si.id),
      sourceType: 'Purchase Order' as const,
      sourceRef: String(si.invoiceNumber || si.id),
      receivedAt: String(si.createdAt ?? si.deliveryDate ?? ''),
    }));

    const cutoff = getTwoDayCutoffDate();
    return NextResponse.json({
      orders: orders.filter((o) => (o.createdAt || o.invoiceDate || '').slice(0, 10) >= cutoff),
      quickPurchases: quickPurchases.filter((q) => (q.createdAt || '').slice(0, 10) >= cutoff),
      receipts: receipts.filter((r) => (r.receivedAt || '').slice(0, 10) >= cutoff),
    });
  } catch (err) {
    console.error('Error loading purchases:', err);
    return NextResponse.json({ error: 'Failed to load purchases' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = (await request.json()) as {
      type: 'po' | 'quick';
      payload: Record<string, unknown>;
    };

    if (body.type === 'quick') {
      const qp: Record<string, unknown> = { ...body.payload };
      if (session.roleKey !== 'superadmin' && session.restaurantId) {
        qp.restaurantId = session.restaurantId;
        qp.restaurant = session.restaurant || String(qp.restaurant ?? 'Restaurant');
      }
      const fields: Record<string, FirestoreValue> = {};
      for (const [k, v] of Object.entries(qp)) {
        fields[k] = encodeFirestoreValue(v);
      }
      const res = await fetch(`${CK_FIRESTORE_BASE}/ck_quick_purchases`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      });
      if (!res.ok) return NextResponse.json({ error: 'Quick purchase save failed' }, { status: res.status });
      const created = (await res.json()) as { name?: string };
      const id = created.name?.split('/').pop() ?? '';

      // Also post lines as GRN batch records into ck_stock_in
      const lines = Array.isArray(qp.lines) ? (qp.lines as Record<string, unknown>[]) : [];
      for (const l of lines) {
        const qty = Number(l.qty ?? 0);
        const unit = String(l.unit ?? 'kg').toLowerCase();
        const mult = unit === 'kg' || unit === 'l' ? 1000 : 1;
        const grnFields: Record<string, FirestoreValue> = {
          itemId: encodeFirestoreValue(String(l.itemId ?? l.sku ?? '')),
          itemName: encodeFirestoreValue(String(l.name ?? '')),
          supplier: encodeFirestoreValue('Quick Purchase'),
          invoiceNumber: encodeFirestoreValue(String(qp.invoiceNo ?? '')),
          batchCode: encodeFirestoreValue(String(qp.invoiceNo ?? '')),
          quantityRaw: encodeFirestoreValue(qty),
          quantityBase: encodeFirestoreValue(qty * mult),
          unitLevelRaw: encodeFirestoreValue(String(l.unit ?? 'kg')),
          baseUnitType: encodeFirestoreValue(unit === 'l' || unit === 'ml' ? 'l' : unit === 'pcs' ? 'pcs' : 'kg'),
          pricePaid: encodeFirestoreValue(Number(l.unitCost ?? 0) * qty),
          deliveryDate: encodeFirestoreValue(new Date().toISOString().slice(0, 10)),
          expiryDate: encodeFirestoreValue(String(l.expiryDate ?? '')),
          receivedBy: encodeFirestoreValue(session.name),
          restaurantId: encodeFirestoreValue(String(qp.restaurantId ?? '')),
          restaurant: encodeFirestoreValue(String(qp.restaurant ?? '')),
          createdAt: encodeFirestoreValue(new Date().toISOString()),
        };
        await fetch(`${CK_FIRESTORE_BASE}/ck_stock_in`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields: grnFields }),
        });
        await adjustInventoryStock({
          ckItemId: String(l.itemId ?? l.sku ?? '') || undefined,
          deltaDisplayQty: qty,
          unit: String(l.unit ?? 'kg'),
        });
      }

      invalidateTrackingCache();
      void recordAuditLog({
        user: session.name,
        userRole: session.role,
        action: 'QUICK_PURCHASE_CREATED',
        module: 'Purchase',
        entity: 'QuickPurchase',
        entityId: String(qp.invoiceNo ?? id),
        details: `Quick purchase ${String(qp.invoiceNo ?? '')} (£${Number(qp.total ?? 0).toFixed(2)})`,
        restaurant: String(qp.restaurant ?? 'All'),
      });
      return NextResponse.json({ ok: true, id });
    }

    // Create Purchase Order in ck_purchase_orders
    const po: Record<string, unknown> = { ...body.payload };
    if (session.roleKey !== 'superadmin' && session.restaurantId) {
      po.restaurantId = session.restaurantId;
      po.restaurant = session.restaurant || String(po.restaurant ?? 'Restaurant');
    }
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(po)) {
      fields[k] = encodeFirestoreValue(v);
    }
    const res = await fetch(`${CK_FIRESTORE_BASE}/ck_purchase_orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    if (!res.ok) return NextResponse.json({ error: 'PO save failed' }, { status: res.status });
    const created = (await res.json()) as { name?: string };
    const id = created.name?.split('/').pop() ?? '';

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'PURCHASE_ORDER_CREATED',
      module: 'Purchase',
      entity: 'PurchaseOrder',
      entityId: String(po.poNumber ?? id),
      details: `Created PO ${String(po.poNumber ?? '')} for ${String(po.vendor ?? '')} (£${Number(po.total ?? 0).toFixed(2)})`,
      restaurant: String(po.restaurant ?? 'All'),
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error('Error creating purchase:', err);
    return NextResponse.json({ error: 'Failed to create purchase' }, { status: 500 });
  }
}
