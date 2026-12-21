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

export const dynamic = 'force-dynamic';

const DEFAULT_VENDORS = [
  'KTC Wholesale',
  'Spice Route Foods',
  'Fresh Fields Produce',
  'Dairy Direct UK',
  'Local Cash & Carry',
];

export async function GET() {
  try {
    const [opsDocs, legacyDocs] = await Promise.all([
      fetchCollection('ops_vendors', 150).catch(() => []),
      fetchCollection('ck_vendors', 150).catch(() => []),
    ]);
    const customVendors = [
      ...opsDocs.map((d) => ({
        id: String(d.id),
        name: String(d.name ?? '').trim(),
        defaultCategory: String(d.defaultCategory ?? ''),
        collection: 'ops_vendors' as const,
      })),
      ...legacyDocs.map((d) => ({
        id: String(d.id),
        name: String(d.name ?? '').trim(),
        defaultCategory: String(d.defaultCategory ?? ''),
        collection: 'ck_vendors' as const,
      })),
    ].filter((v) => v.name.length > 0);
    const customNames = customVendors.map((v) => v.name);
    const merged = Array.from(new Set([...DEFAULT_VENDORS, ...customNames])).sort((a, b) =>
      a.localeCompare(b)
    );
    return NextResponse.json({ vendors: merged, customVendors });
  } catch {
    return NextResponse.json({ vendors: DEFAULT_VENDORS, customVendors: [] });
  }
}

export async function POST(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = (await request.json()) as { name?: string; defaultCategory?: string };
    const name = String(body.name ?? '').trim();
    if (!name) {
      return NextResponse.json({ error: 'Vendor name is required' }, { status: 400 });
    }

    const fields: Record<string, FirestoreValue> = {
      name: encodeFirestoreValue(name),
      defaultCategory: encodeFirestoreValue(String(body.defaultCategory ?? '')),
      createdBy: encodeFirestoreValue(session.name),
      createdAt: encodeFirestoreValue(new Date().toISOString()),
    };

    const res = await fetch(`${CK_FIRESTORE_BASE}/ops_vendors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    if (!res.ok) {
      return NextResponse.json({ error: 'Failed to save vendor' }, { status: res.status });
    }
    const created = (await res.json().catch(() => ({}))) as { name?: string };
    const id = created.name?.split('/').pop() ?? '';

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'VENDOR_CREATED',
      module: 'Purchase',
      entity: 'Vendor',
      entityId: name,
      details: `Added vendor "${name}"`,
      restaurant: session.restaurant ?? 'All',
    });

    return NextResponse.json({ ok: true, id, name });
  } catch {
    return NextResponse.json({ error: 'Failed to create vendor' }, { status: 500 });
  }
}
