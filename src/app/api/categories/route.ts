import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  encodeFirestoreValue,
  fetchCollection,
  FirestoreValue,
  invalidateTrackingCache,
} from '@/lib/tracking/centralKitchenClient';
import { recordAuditLog } from '@/lib/tracking/auditLogger';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';

export async function GET() {
  try {
    const docs = await fetchCollection('ops_categories', 100).catch(() => []);
    const categories = docs.map((d) => ({
      id: String(d.id),
      name: String(d.category || d.name || 'Category'),
      vendor: d.vendor ? String(d.vendor) : '',
      isActive: d.isActive !== false,
    }));
    return NextResponse.json({ categories });
  } catch {
    return NextResponse.json({ error: 'Failed to load categories' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as { category?: string; vendor?: string; isActive?: boolean };
    const category = String(body.category ?? '').trim();
    if (!category) {
      return NextResponse.json({ error: 'Category name is required' }, { status: 400 });
    }

    const fields: Record<string, FirestoreValue> = {
      category: encodeFirestoreValue(category),
      vendor: encodeFirestoreValue(String(body.vendor ?? '')),
      isActive: encodeFirestoreValue(body.isActive !== false),
      createdAt: encodeFirestoreValue(new Date().toISOString()),
    };

    const res = await fetch(`${CK_FIRESTORE_BASE}/ops_categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json({ error: `Create category failed: ${errText}` }, { status: res.status });
    }
    const created = (await res.json().catch(() => ({}))) as { name?: string };
    const id = created.name?.split('/').pop() ?? '';

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'CATEGORY_CREATED',
      module: 'Inventory',
      entity: 'Category',
      entityId: category,
      details: `Created inventory category "${category}"`,
      restaurant: session.restaurant ?? 'All',
    });

    return NextResponse.json({ ok: true, id });
  } catch {
    return NextResponse.json({ error: 'Failed to create category' }, { status: 500 });
  }
}
