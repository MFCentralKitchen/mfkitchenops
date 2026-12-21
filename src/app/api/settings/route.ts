import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  docToObject,
  encodeFirestoreValue,
  FirestoreDoc,
  FirestoreValue,
} from '@/lib/tracking/centralKitchenClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';

export const dynamic = 'force-dynamic';

const DEFAULT_SETTINGS = {
  businessName: 'Madras Flavours Kitchens',
  country: 'United Kingdom',
  currency: 'GBP (£)',
  timezone: 'Europe/London (GMT/BST)',
  dateFormat: 'DD/MM/YYYY',
  vatNumber: '',
  consumptionRule: 'FEFO (First Expired, First Out)',
  criticalAlertDays: 1,
  warningAlertDays: 3,
  infoAlertDays: 7,
  defaultVatRate: 20,
};

export async function GET() {
  try {
    const res = await fetch(`${CK_FIRESTORE_BASE}/ck_settings/madrasops_config`, { cache: 'no-store' });
    if (!res.ok) {
      return NextResponse.json({ settings: DEFAULT_SETTINGS });
    }
    const doc = (await res.json()) as FirestoreDoc;
    const obj = docToObject(doc);
    return NextResponse.json({ settings: { ...DEFAULT_SETTINGS, ...(obj ?? {}) } });
  } catch {
    return NextResponse.json({ settings: DEFAULT_SETTINGS });
  }
}

export async function PATCH(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = (await request.json()) as Record<string, unknown>;
    const fields: Record<string, FirestoreValue> = {};
    const mask: string[] = [];
    for (const [k, v] of Object.entries(body)) {
      if (k === 'id') continue;
      fields[k] = encodeFirestoreValue(v);
      mask.push(`updateMask.fieldPaths=${encodeURIComponent(k)}`);
    }
    fields.updatedAt = encodeFirestoreValue(new Date().toISOString());
    mask.push('updateMask.fieldPaths=updatedAt');

    const res = await fetch(
      `${CK_FIRESTORE_BASE}/ck_settings/madrasops_config?${mask.join('&')}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      }
    );
    if (!res.ok) return NextResponse.json({ error: 'Failed to save settings' }, { status: res.status });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Failed to save settings' }, { status: 500 });
  }
}
