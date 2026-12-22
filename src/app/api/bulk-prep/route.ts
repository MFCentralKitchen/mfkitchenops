import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  encodeFirestoreValue,
  fetchCollection,
  FirestoreValue,
  getTwoDayCutoffDate,
  invalidateTrackingCache,
} from '@/lib/tracking/centralKitchenClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';
import { recordAuditLog } from '@/lib/tracking/auditLogger';
import {
  PREP_CATEGORIES,
  PreparationMaster,
} from '@/lib/tracking/bulkPrepTypes';

function s(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : v != null ? String(v) : fallback;
}

export async function GET(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const reqRestId = request.nextUrl.searchParams.get('restaurantId')?.trim() || '';
  const scopeId =
    session.roleKey === 'superadmin' ? reqRestId || 'all' : session.restaurantId || reqRestId || 'all';
  const isAll = !scopeId || scopeId === 'all';
  const cutoffDate = getTwoDayCutoffDate();

  try {
    const [rawPreps, rawBatches, rawEvents, rawAudit, rawPrepCategories] = await Promise.all([
      fetchCollection('ops_bulk_preparations', 300).catch(() => []),
      fetchCollection('ops_prep_batches', 300).catch(() => []),
      fetchCollection('ops_prep_events', 400).catch(() => []),
      fetchCollection('ops_prep_audit', 400).catch(() => []),
      fetchCollection('ops_prep_categories', 200).catch(() => []),
    ]);

    const matchScope = (doc: Record<string, unknown>): boolean => {
      if (isAll) return true;
      const rid = s(doc.restaurantId).trim();
      if (rid) return rid === scopeId;
      const rname = s(doc.restaurantName).trim().toLowerCase();
      if (rname && rname === scopeId.toLowerCase()) return true;
      if (session.roleKey !== 'superadmin') {
        const targetName = (session.restaurant || '').trim().toLowerCase();
        return Boolean(targetName && rname === targetName);
      }
      return false;
    };

    const preps = rawPreps
      .filter(matchScope)
      .map((d) => ({
        id: s(d.id),
        restaurantId: s(d.restaurantId),
        restaurantName: s(d.restaurantName, 'Restaurant'),
        name: s(d.name, 'Preparation'),
        category: s(d.category, 'Other'),
        description: s(d.description),
        unit: s(d.unit, 'kg'),
        storageLocation: s(d.storageLocation, 'Walk-in chiller 1'),
        shelfLifeDays: Number(d.shelfLifeDays ?? 3),
        allergens: Array.isArray(d.allergens) ? d.allergens.map((a) => s(a)).filter(Boolean) : [],
        active: d.active !== false,
        versions: Array.isArray(d.versions) ? d.versions : [],
        createdAt: s(d.createdAt),
        createdBy: s(d.createdBy, 'System'),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const batches = rawBatches
      .filter((d) => {
        if (!matchScope(d)) return false;
        const day = s(d.producedAt).slice(0, 10);
        return !day || day >= cutoffDate;
      })
      .sort((a, b) => s(b.producedAt).localeCompare(s(a.producedAt)));

    const events = rawEvents
      .filter((d) => {
        if (!matchScope(d)) return false;
        const day = s(d.at).slice(0, 10);
        return !day || day >= cutoffDate;
      })
      .sort((a, b) => s(b.at).localeCompare(s(a.at)));

    const audit = rawAudit
      .filter((d) => {
        if (!matchScope(d)) return false;
        const day = s(d.at).slice(0, 10);
        return !day || day >= cutoffDate;
      })
      .sort((a, b) => s(b.at).localeCompare(s(a.at)))
      .slice(0, 250);

    const customCategoryNames = rawPrepCategories
      .filter((d) => isAll || matchScope(d))
      .map((d) => s(d.name).trim())
      .filter(Boolean);
    const usedCategoryNames = preps.map((p) => p.category.trim()).filter(Boolean);
    const prepCategories = Array.from(
      new Set([...PREP_CATEGORIES, ...customCategoryNames, ...usedCategoryNames])
    );

    return NextResponse.json({ preps, batches, events, audit, prepCategories });
  } catch (err) {
    console.error('Error fetching bulk prep state:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load Bulk Preparation data' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as {
      type?: 'prep' | 'category';
      categoryName?: string;
      restaurantId?: string;
      restaurantName?: string;
      prep?: PreparationMaster;
      auditDetail?: string;
    };

    if (body.type === 'category') {
      const catName = String(body.categoryName ?? '').trim();
      if (!catName) {
        return NextResponse.json({ error: 'Category name is required' }, { status: 400 });
      }
      const now = new Date().toISOString();
      const restId =
        session.roleKey === 'superadmin'
          ? body.restaurantId || 'all'
          : session.restaurantId || body.restaurantId || 'all';
      const restName =
        session.roleKey === 'superadmin'
          ? body.restaurantName || 'All Restaurants'
          : session.restaurant || body.restaurantName || 'All Restaurants';
      const docId = `${restId}-${catName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
      const catFields: Record<string, FirestoreValue> = {
        id: encodeFirestoreValue(docId),
        name: encodeFirestoreValue(catName),
        restaurantId: encodeFirestoreValue(restId),
        restaurantName: encodeFirestoreValue(restName),
        createdBy: encodeFirestoreValue(session.name || session.email),
        createdAt: encodeFirestoreValue(now),
      };
      const catRes = await fetch(
        `${CK_FIRESTORE_BASE}/ops_prep_categories?documentId=${encodeURIComponent(docId)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields: catFields }),
        }
      );
      if (!catRes.ok && catRes.status !== 409) {
        const errText = await catRes.text();
        return NextResponse.json({ error: `Failed to add category: ${errText}` }, { status: catRes.status });
      }
      return NextResponse.json({ ok: true, categoryName: catName });
    }

    const prep = body.prep;
    if (!prep || !prep.id || !prep.name?.trim()) {
      return NextResponse.json({ error: 'Preparation id and name are required' }, { status: 400 });
    }

    const now = new Date().toISOString();
    const docId = prep.id.trim();
    const payload: Record<string, unknown> = {
      ...prep,
      id: docId,
      name: prep.name.trim(),
      restaurantId: prep.restaurantId || session.restaurantId || 'siwJnQooDjEYtCJ7elZT',
      restaurantName: prep.restaurantName || session.restaurant || 'Madras Flavours Hounslow',
      updatedAt: now,
    };

    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(payload)) {
      fields[k] = encodeFirestoreValue(v);
    }

    const existing = await fetchCollection('ops_bulk_preparations', 200)
      .then((docs) => docs.some((d) => s(d.id) === docId))
      .catch(() => false);

    const url = existing
      ? `${CK_FIRESTORE_BASE}/ops_bulk_preparations/${encodeURIComponent(docId)}`
      : `${CK_FIRESTORE_BASE}/ops_bulk_preparations?documentId=${encodeURIComponent(docId)}`;

    const res = await fetch(url, {
      method: existing ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json({ error: `Failed to save preparation: ${errText}` }, { status: res.status });
    }

    const auditDetail = body.auditDetail?.trim() || `Saved preparation ${prep.name}`;
    const auditDoc: Record<string, unknown> = {
      at: now,
      by: session.name || session.email,
      ref: docId,
      detail: auditDetail,
      restaurantId: payload.restaurantId,
      restaurantName: payload.restaurantName,
    };
    const auditFields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(auditDoc)) {
      auditFields[k] = encodeFirestoreValue(v);
    }
    await fetch(`${CK_FIRESTORE_BASE}/ops_prep_audit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: auditFields }),
    }).catch(() => {});

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.email,
      userRole: session.role,
      action: 'BULK_PREP_MASTER_SAVED',
      module: 'Bulk Preparation',
      entity: prep.name,
      entityId: docId,
      details: auditDetail,
      restaurant: String(payload.restaurantName),
    });

    return NextResponse.json({ ok: true, id: docId });
  } catch (err) {
    console.error('Error saving bulk preparation master:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save bulk preparation' },
      { status: 500 }
    );
  }
}
