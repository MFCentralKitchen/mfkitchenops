import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  encodeFirestoreValue,
  fetchCollection,
  FirestoreValue,
  invalidateTrackingCache,
  runQuery,
} from '@/lib/tracking/centralKitchenClient';
import { recordAuditLog } from '@/lib/tracking/auditLogger';
import { adjustInventoryStock } from '@/lib/tracking/stockSync';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';
import { HounslowWastageRow } from '@/lib/tracking/types';

export const dynamic = 'force-dynamic';

const s = (v: unknown, fallback = ''): string =>
  typeof v === 'string' ? v : v != null ? String(v) : fallback;
const n = (v: unknown, fallback = 0): number => {
  const num = Number(v);
  return Number.isFinite(num) ? num : fallback;
};

export async function GET(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const reqRestId = request.nextUrl.searchParams.get('restaurantId')?.trim() || 'all';
    const scopeKey =
      session.roleKey === 'superadmin'
        ? reqRestId || 'all'
        : session.restaurantId || 'all';
    const isAll = scopeKey === 'all';
    const isCentralKitchenScope = scopeKey === 'X2GUykwaUnfi8nHiBsaE';

    const [userDocs, restaurantWasteDocs, ckWasteDocs] = await Promise.all([
      fetchCollection('users', 100).catch(() => []),
      isCentralKitchenScope
        ? Promise.resolve([])
        : isAll
          ? runQuery({
              from: [{ collectionId: 'wastage' }],
              orderBy: [{ field: { fieldPath: 'date' }, direction: 'DESCENDING' }],
              limit: 1000,
            }).catch(() => fetchCollection('wastage', 1000))
          : runQuery({
              from: [{ collectionId: 'wastage' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'userId' },
                  op: 'EQUAL',
                  value: { stringValue: scopeKey },
                },
              },
              limit: 1000,
            }).catch(() =>
              fetchCollection('wastage', 1000).then((docs) =>
                docs.filter((d) => s(d.userId) === scopeKey)
              )
            ),
      isAll || isCentralKitchenScope
        ? runQuery({
            from: [{ collectionId: 'ck_waste' }],
            orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
            limit: 300,
          }).catch(() => fetchCollection('ck_waste', 300))
        : Promise.resolve([]),
    ]);

    const nameByUserId = new Map<string, string>();
    for (const u of userDocs) {
      const id = s(u.id);
      const name = s(u.restaurantName || u.name || id).trim();
      if (id && name) nameByUserId.set(id, name);
    }

    const restaurantRows: HounslowWastageRow[] = restaurantWasteDocs.map((w) => {
      const uId = s(w.userId);
      const created = s(w.createdAt);
      const dateStr = s(w.date) || (created ? created.slice(0, 10) : '—');
      const rName = nameByUserId.get(uId) || s(w.restaurantName, 'Restaurant');
      const batchCode = s(w.batchCode);
      return {
        id: s(w.id),
        date: dateStr.slice(0, 10),
        createdAt: created,
        userId: uId,
        restaurantName: rName,
        itemName: s(w.itemName || w.sourceItemName, 'Unknown Item'),
        sourceItemId: s(w.sourceItemId) || undefined,
        itemType: s(w.itemType, 'inventory'),
        quantity: n(w.wastedQuantity),
        unit: s(w.unit, 'kg'),
        estimatedValue: n(w.estimatedValue),
        reason: s(w.reason, 'Other'),
        userName: s(w.userName, 'Staff'),
        description: s(w.description),
        imageUrl: s(w.imageUrl).startsWith('http') ? s(w.imageUrl) : undefined,
        linkedBatchCodes: batchCode ? [batchCode] : [],
      };
    });

    const ckRows: HounslowWastageRow[] = ckWasteDocs.map((w) => {
      const created = s(w.createdAt);
      const dateStr = created ? created.slice(0, 10) : '—';
      const batchCode = s(w.batchCode);
      const grnNumber = s(w.grnNumber);
      const unitRaw = s(w.unitLevelRaw);
      const baseType = s(w.baseUnitType, 'kg');
      const unit = !unitRaw || unitRaw === 'base' || unitRaw === '0' ? baseType : unitRaw;
      const qtyRaw = n(w.quantityRaw);
      const qty = qtyRaw > 0 ? qtyRaw : n(w.quantityBase);
      const locName = s(w.locationName);
      return {
        id: `ck-${s(w.id)}`,
        date: dateStr,
        createdAt: created,
        userId: 'X2GUykwaUnfi8nHiBsaE',
        restaurantName: 'Central Kitchen (MF CPU)',
        itemName: s(w.itemName, 'CK Item'),
        sourceItemId: s(w.itemId) || undefined,
        itemType: 'ck_waste',
        quantity: qty,
        unit,
        estimatedValue: n(w.costValue),
        reason: s(w.reason, 'CK Waste'),
        userName: s(w.recordedBy, locName || 'Central Kitchen'),
        description: [locName, s(w.notes)].filter(Boolean).join(' · '),
        linkedBatchCodes: Array.from(new Set([batchCode, grnNumber].filter(Boolean))),
      };
    });

    const records = [...restaurantRows, ...ckRows]
      .sort((a, b) => {
        const dCmp = b.date.localeCompare(a.date);
        if (dCmp !== 0) return dCmp;
        const ac = (a as HounslowWastageRow & { createdAt?: string }).createdAt ?? '';
        const bc = (b as HounslowWastageRow & { createdAt?: string }).createdAt ?? '';
        return bc.localeCompare(ac);
      })
      .map((r) => {
        const clean = { ...r } as HounslowWastageRow & { createdAt?: string };
        delete clean.createdAt;
        return clean as HounslowWastageRow;
      });

    return NextResponse.json({
      records,
      scope: scopeKey,
      isAll,
    });
  } catch (err) {
    console.error('Error fetching wastage records:', err);
    return NextResponse.json({ error: 'Failed to load wastage records' }, { status: 500 });
  }
}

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
