import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  docToObject,
  encodeFirestoreValue,
  fetchCollection,
  FirestoreDoc,
  FirestoreValue,
  invalidateTrackingCache,
} from '@/lib/tracking/centralKitchenClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';
import { recordAuditLog } from '@/lib/tracking/auditLogger';
import { computeJulianBatchCode } from '@/lib/tracking/stockSync';
import { IssuePlanAllocation, IssuedPrepIngredientLine, PrepProductionBatch } from '@/lib/tracking/bulkPrepTypes';

async function postPrepAudit(entry: {
  by: string;
  ref: string;
  detail: string;
  restaurantId: string;
  restaurantName: string;
}) {
  const fields: Record<string, FirestoreValue> = {
    at: encodeFirestoreValue(new Date().toISOString()),
    by: encodeFirestoreValue(entry.by),
    ref: encodeFirestoreValue(entry.ref),
    detail: encodeFirestoreValue(entry.detail),
    restaurantId: encodeFirestoreValue(entry.restaurantId),
    restaurantName: encodeFirestoreValue(entry.restaurantName),
  };
  await fetch(`${CK_FIRESTORE_BASE}/ops_prep_audit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  }).catch(() => {});
}

async function applyApprovedProductionDeductions(params: {
  batchNo: string;
  batchCode: string;
  prepName: string;
  restaurantId: string;
  restaurantName: string;
  by: string;
  planAllocations: { isPrep: boolean; sku: string; name: string; allocations: IssuePlanAllocation[] }[];
}) {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  for (const line of params.planAllocations) {
    if (line.isPrep) {
      for (const alloc of line.allocations) {
        if (alloc.qty <= 0) continue;
        const evtFields: Record<string, FirestoreValue> = {
          batchNo: encodeFirestoreValue(alloc.batchCode),
          restaurantId: encodeFirestoreValue(params.restaurantId),
          restaurantName: encodeFirestoreValue(params.restaurantName),
          type: encodeFirestoreValue('transfer-out'),
          quantity: encodeFirestoreValue(alloc.qty),
          at: encodeFirestoreValue(now),
          by: encodeFirestoreValue(params.by),
          note: encodeFirestoreValue(`Used as ingredient in ${params.prepName} (${params.batchNo})`),
        };
        await fetch(`${CK_FIRESTORE_BASE}/ops_prep_events`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields: evtFields }),
        });
      }
    } else {
      // Group FIFO deductions by inventoryItemId/name so Current Inventory drains exact FIFO batches
      const totalInInvUnit = line.allocations.reduce((s, a) => s + a.qtyInInventoryUnit, 0);
      if (totalInInvUnit <= 0) continue;
      const firstAlloc = line.allocations[0];
      const fifoBreakdown = line.allocations.map((a) => ({
        batchCode: a.batchCode,
        deductedQty: a.qtyInInventoryUnit,
      }));
      const usageFields: Record<string, FirestoreValue> = {
        itemName: encodeFirestoreValue(firstAlloc.inventoryItemName || line.name),
        itemId: encodeFirestoreValue(firstAlloc.inventoryItemId || line.sku),
        userId: encodeFirestoreValue(params.restaurantId),
        restaurantName: encodeFirestoreValue(params.restaurantName),
        quantity: encodeFirestoreValue(Number(totalInInvUnit.toFixed(3))),
        unit: encodeFirestoreValue(firstAlloc.inventoryUnit || 'kg'),
        reason: encodeFirestoreValue('Bulk Preparation (FIFO)'),
        notes: encodeFirestoreValue(
          `Batch ${params.batchNo} (Julian ${params.batchCode}) · ${params.prepName}`
        ),
        fifoBreakdown: encodeFirestoreValue(fifoBreakdown),
        usedBy: encodeFirestoreValue(params.by),
        date: encodeFirestoreValue(today),
        createdAt: encodeFirestoreValue(now),
      };
      await fetch(`${CK_FIRESTORE_BASE}/ops_stock_usage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: usageFields }),
      });
    }
  }
}

export async function POST(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      prepId: string;
      prepName: string;
      recipeVersion: number;
      restaurantId: string;
      restaurantName: string;
      unit: string;
      shelfLifeDays: number;
      storageLocation: string;
      tempC: string;
      allergens: string[];
      targetYield: number;
      actualYield: number;
      otherCost: number;
      planAllocations: { isPrep: boolean; sku: string; name: string; unit: string; allocations: IssuePlanAllocation[] }[];
    };

    if (!body.prepId || !body.prepName || !(body.actualYield > 0)) {
      return NextResponse.json(
        { error: 'Valid preparation and positive actual yield are required' },
        { status: 400 }
      );
    }

    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const julianCode = computeJulianBatchCode(now);

    const existingBatches = await fetchCollection('ops_prep_batches', 300).catch(() => []);
    const sameDayCount = existingBatches.filter(
      (b) => String(b.batchCode ?? '') === julianCode
    ).length;
    const seq = String(sameDayCount + 1).padStart(3, '0');
    const batchNo = `${julianCode}-${seq}`;

    const canAutoApprove =
      session.roleKey === 'superadmin' ||
      session.roleKey === 'kitchen_admin' ||
      session.roleKey === 'restaurant_manager';

    const issued: IssuedPrepIngredientLine[] = (body.planAllocations ?? []).flatMap((line) =>
      line.allocations.map((a) => ({
        sku: line.sku,
        name: line.name,
        isPrep: line.isPrep,
        rawBatchCode: line.isPrep ? undefined : a.batchCode,
        prepBatchNo: line.isPrep ? a.batchCode : undefined,
        sourceRef: a.sourceRef,
        supplier: a.supplier,
        quantity: a.qty,
        unit: line.unit,
        unitCost: a.unitCost,
        cost: Number((a.qty * a.unitCost).toFixed(4)),
      }))
    );

    const issuedCost = issued.reduce((s, l) => s + l.cost, 0);
    const otherCost = Number(body.otherCost) || 0;
    const totalCost = Number((issuedCost + otherCost).toFixed(2));
    const actualYield = Number(body.actualYield);
    const targetYield = Number(body.targetYield) || actualYield;
    const unitCost = actualYield > 0 ? Number((totalCost / actualYield).toFixed(4)) : 0;

    const expDate = new Date();
    expDate.setUTCDate(expDate.getUTCDate() + Math.max(0, Number(body.shelfLifeDays) || 0));
    const expiryDate = expDate.toISOString().slice(0, 10);

    const restaurantId = body.restaurantId || session.restaurantId || 'siwJnQooDjEYtCJ7elZT';
    const restaurantName = body.restaurantName || session.restaurant || 'Madras Flavours Hounslow';
    const byName = session.name || session.email;

    const batchPayload: PrepProductionBatch & { planAllocations?: unknown } = {
      batchNo,
      batchCode: julianCode,
      prepId: body.prepId,
      prepName: body.prepName,
      recipeVersion: Number(body.recipeVersion) || 1,
      restaurantId,
      restaurantName,
      unit: body.unit || 'kg',
      targetYield,
      actualYield,
      productionLoss: Number(Math.max(0, targetYield - actualYield).toFixed(3)),
      issued,
      totalCost,
      otherCost,
      unitCost,
      producedAt: now,
      expiryDate,
      preparedBy: byName,
      approvedBy: canAutoApprove ? byName : null,
      approvalStatus: canAutoApprove ? 'approved' : 'pending-approval',
      storageLocation: body.storageLocation || 'Walk-in chiller 1',
      tempC: body.tempC || '',
      allergens: body.allergens ?? [],
      planAllocations: canAutoApprove ? undefined : body.planAllocations,
    };

    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(batchPayload)) {
      if (v !== undefined) fields[k] = encodeFirestoreValue(v);
    }

    const res = await fetch(
      `${CK_FIRESTORE_BASE}/ops_prep_batches?documentId=${encodeURIComponent(batchNo)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json({ error: `Failed to record batch: ${errText}` }, { status: res.status });
    }

    if (canAutoApprove) {
      await applyApprovedProductionDeductions({
        batchNo,
        batchCode: julianCode,
        prepName: body.prepName,
        restaurantId,
        restaurantName,
        by: byName,
        planAllocations: body.planAllocations ?? [],
      });
    }

    const detail = `Production recorded for ${body.prepName} (${today}): ${actualYield} ${body.unit} @ £${unitCost.toFixed(4)}/${body.unit} · Julian Batch ${batchNo} (${batchPayload.approvalStatus})`;
    await postPrepAudit({
      by: byName,
      ref: batchNo,
      detail,
      restaurantId,
      restaurantName,
    });

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.email,
      userRole: session.role,
      action: 'BULK_PREP_PRODUCED',
      module: 'Bulk Preparation',
      entity: `${body.prepName} (${batchNo})`,
      entityId: batchNo,
      details: detail,
      restaurant: restaurantName,
    });

    return NextResponse.json({
      ok: true,
      batchNo,
      batchCode: julianCode,
      approvalStatus: batchPayload.approvalStatus,
    });
  } catch (err) {
    console.error('Error producing bulk prep batch:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to produce batch' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const canApprove =
    session.roleKey === 'superadmin' ||
    session.roleKey === 'kitchen_admin' ||
    session.roleKey === 'restaurant_manager';
  if (!canApprove) {
    return NextResponse.json({ error: 'Insufficient role permissions to approve batch' }, { status: 403 });
  }

  try {
    const body = (await request.json()) as {
      batchNo?: string;
      decision?: 'approved' | 'rejected';
    };
    const batchNo = String(body.batchNo ?? '').trim();
    const decision = body.decision;
    if (!batchNo || (decision !== 'approved' && decision !== 'rejected')) {
      return NextResponse.json({ error: 'batchNo and decision required' }, { status: 400 });
    }

    const docRes = await fetch(
      `${CK_FIRESTORE_BASE}/ops_prep_batches/${encodeURIComponent(batchNo)}`,
      { cache: 'no-store' }
    );
    if (!docRes.ok) {
      return NextResponse.json({ error: 'Batch not found' }, { status: 404 });
    }
    const batchDoc = docToObject((await docRes.json()) as FirestoreDoc);
    if (!batchDoc || batchDoc.approvalStatus !== 'pending-approval') {
      return NextResponse.json({ error: 'Batch already decided' }, { status: 400 });
    }

    const byName = session.name || session.email;
    const patchFields: Record<string, FirestoreValue> = {
      approvalStatus: encodeFirestoreValue(decision),
      approvedBy: encodeFirestoreValue(byName),
      planAllocations: encodeFirestoreValue([]),
    };
    const res = await fetch(
      `${CK_FIRESTORE_BASE}/ops_prep_batches/${encodeURIComponent(batchNo)}?updateMask.fieldPaths=approvalStatus&updateMask.fieldPaths=approvedBy&updateMask.fieldPaths=planAllocations`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: patchFields }),
      }
    );
    if (!res.ok) {
      return NextResponse.json({ error: 'Failed to update batch decision' }, { status: res.status });
    }

    const restaurantId = String(batchDoc.restaurantId ?? session.restaurantId ?? '');
    const restaurantName = String(batchDoc.restaurantName ?? session.restaurant ?? 'Restaurant');

    if (decision === 'approved' && Array.isArray(batchDoc.planAllocations)) {
      await applyApprovedProductionDeductions({
        batchNo,
        batchCode: String(batchDoc.batchCode ?? batchNo.split('-')[0]),
        prepName: String(batchDoc.prepName ?? 'Preparation'),
        restaurantId,
        restaurantName,
        by: byName,
        planAllocations: batchDoc.planAllocations as {
          isPrep: boolean;
          sku: string;
          name: string;
          allocations: IssuePlanAllocation[];
        }[],
      });
    }

    await postPrepAudit({
      by: byName,
      ref: batchNo,
      detail: `Production batch ${batchNo} (${String(batchDoc.prepName ?? '')}) ${decision}`,
      restaurantId,
      restaurantName,
    });

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.email,
      userRole: session.role,
      action: `BULK_PREP_${decision.toUpperCase()}`,
      module: 'Bulk Preparation',
      entity: batchNo,
      entityId: batchNo,
      details: `Batch ${batchNo} marked ${decision}`,
      restaurant: restaurantName,
    });

    return NextResponse.json({ ok: true, batchNo, decision });
  } catch (err) {
    console.error('Error deciding batch:', err);
    return NextResponse.json({ error: 'Failed to update batch decision' }, { status: 500 });
  }
}
