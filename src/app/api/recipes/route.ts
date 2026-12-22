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
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      name?: string;
      recipeCode?: string;
      description?: string;
      category?: string;
      yieldQty?: number;
      yieldUnit?: string;
      sellingPrice?: number;
      manualActualPrice?: number | null;
      isActive?: boolean;
      isDeleted?: boolean;
      restaurantId?: string;
      restaurantName?: string;
      ingredients?: {
        itemId: string;
        itemName: string;
        quantityBase: number;
        baseUnitType: string;
        unit?: string;
        costPerDisplayUnit?: number;
        portionCost?: number;
        grnBatchCodes?: string[];
      }[];
    };

    const name = String(body.name ?? '').trim();
    if (!name) {
      return NextResponse.json({ error: 'Recipe name is required' }, { status: 400 });
    }

    const now = new Date().toISOString();
    const restId =
      session.roleKey === 'superadmin'
        ? String(body.restaurantId ?? 'all')
        : session.restaurantId || String(body.restaurantId ?? 'all');
    const restName =
      session.roleKey === 'superadmin'
        ? String(body.restaurantName ?? 'All Restaurants')
        : session.restaurant || String(body.restaurantName ?? 'All Restaurants');
    const recipePayload = {
      name,
      restaurantId: restId,
      restaurantName: restName,
      recipeCode: String(body.recipeCode ?? 'REC').trim().toUpperCase(),
      description: String(body.description ?? '').trim(),
      category: String(body.category ?? 'Central Kitchen').trim(),
      yieldQty: Number(body.yieldQty) || 1,
      yieldUnit: String(body.yieldUnit ?? 'kg'),
      isActive: body.isActive !== false,
      isDeleted: Boolean(body.isDeleted),
      ingredients: (body.ingredients ?? []).map((i) => ({
        itemId: i.itemId,
        itemName: i.itemName,
        quantityBase: Number(i.quantityBase) || 0,
        baseUnitType: i.baseUnitType || 'kg',
        unit: i.unit || i.baseUnitType || 'kg',
        costPerDisplayUnit: Number(i.costPerDisplayUnit) || 0,
        portionCost: Number(i.portionCost) || 0,
        grnBatchCodes: Array.isArray(i.grnBatchCodes) ? i.grnBatchCodes.map(String).filter(Boolean) : [],
      })),
      packingTypes: [
        {
          id: 'default',
          name,
          totalBaseMultiplier: (Number(body.yieldQty) || 1) * 1000,
        },
      ],
      sellingPrice: Number(body.sellingPrice) || 0,
      manualActualPrice:
        body.manualActualPrice !== undefined && body.manualActualPrice !== null && Number.isFinite(Number(body.manualActualPrice))
          ? Number(body.manualActualPrice)
          : null,
      opsOnly: true,
      isCustom: true,
      createdAt: now,
      updatedAt: now,
    };

    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(recipePayload)) {
      fields[k] = encodeFirestoreValue(v);
    }

    const res = await fetch(`${CK_FIRESTORE_BASE}/ops_recipes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json({ error: `Failed to save recipe (${res.status}): ${errText}` }, { status: res.status });
    }

    const created = (await res.json()) as { name?: string };
    const id = created.name?.split('/').pop() ?? '';

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'RECIPE_CREATED',
      module: 'Recipe Costing',
      entity: 'Recipe',
      entityId: id || recipePayload.recipeCode,
      details: `Created recipe "${name}" (${recipePayload.recipeCode}) · Yield ${recipePayload.yieldQty} ${recipePayload.yieldUnit}`,
      restaurant: session.restaurant ?? 'Central Kitchen',
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error('Error creating recipe:', err);
    return NextResponse.json({ error: 'Failed to create recipe' }, { status: 500 });
  }
}
