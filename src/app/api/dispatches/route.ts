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
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const body = (await request.json()) as {
      destination?: string;
      driverName?: string;
      vehicleNumber?: string;
      temperatureAtDispatch?: string;
      status?: string;
      items?: {
        batchId: string;
        batchCode: string;
        productName: string;
        quantityDispatched: number;
        unit: string;
        expiryDate?: string;
      }[];
    };

    const destination = String(body.destination ?? '').trim();
    if (!destination) {
      return NextResponse.json({ error: 'Destination restaurant is required' }, { status: 400 });
    }
    if (!Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json({ error: 'Add at least one batch item to dispatch' }, { status: 400 });
    }

    const now = new Date();
    const dispatchCode = `DSP-${String(now.getFullYear()).slice(2)}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getTime()).slice(-4)}`;
    const status = String(body.status || 'Dispatched');

    const payload = {
      dispatchCode,
      destination,
      status,
      driverName: String(body.driverName ?? ''),
      vehicleNumber: String(body.vehicleNumber ?? ''),
      temperatureAtDispatch: String(body.temperatureAtDispatch ?? '4°C'),
      items: body.items.map((i) => ({
        batchId: i.batchId,
        batchCode: i.batchCode,
        productName: i.productName,
        quantityDispatched: Number(i.quantityDispatched) || 0,
        unit: i.unit || 'kg',
        expiryDate: i.expiryDate || '',
      })),
      createdBy: session.name,
      createdAt: now.toISOString(),
      dispatchedAt: now.toISOString(),
    };

    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(payload)) {
      fields[k] = encodeFirestoreValue(v);
    }

    const res = await fetch(`${CK_FIRESTORE_BASE}/ck_stock_out`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    });
    if (!res.ok) {
      const err = await res.text();
      return NextResponse.json({ error: `Dispatch creation failed: ${err}` }, { status: res.status });
    }

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'DISPATCH_CREATED',
      module: 'Dispatch Management',
      entity: 'Dispatch',
      entityId: dispatchCode,
      details: `Dispatched ${payload.items.length} batch line(s) to ${destination}`,
      restaurant: destination,
    });

    return NextResponse.json({ ok: true, dispatchCode });
  } catch (err) {
    console.error('Error creating dispatch:', err);
    return NextResponse.json({ error: 'Failed to create dispatch' }, { status: 500 });
  }
}
