import { NextRequest, NextResponse } from 'next/server';
import {
  CK_FIRESTORE_BASE,
  encodeFirestoreValue,
  FirestoreValue,
  invalidateTrackingCache,
} from '@/lib/tracking/centralKitchenClient';
import { recordAuditLog } from '@/lib/tracking/auditLogger';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';

const ALLOWED_COLS = new Set(['users', 'ck_users', 'adminUsers']);

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.roleKey !== 'superadmin' && session.roleKey !== 'kitchen_admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const body = (await request.json()) as {
      collection?: string;
      name?: string;
      email?: string;
      location?: string;
      status?: 'active' | 'inactive';
      password?: string;
    };

    const col = ALLOWED_COLS.has(String(body.collection)) ? String(body.collection) : 'users';
    const fields: Record<string, FirestoreValue> = {};
    const mask: string[] = [];

    if (body.name !== undefined) {
      const k = col === 'ck_users' ? 'displayName' : 'name';
      fields[k] = encodeFirestoreValue(body.name);
      mask.push(`updateMask.fieldPaths=${k}`);
    }
    if (body.email !== undefined) {
      fields.email = encodeFirestoreValue(body.email.trim().toLowerCase());
      mask.push('updateMask.fieldPaths=email');
    }
    if (body.location !== undefined && col === 'users') {
      fields.restaurantName = encodeFirestoreValue(body.location);
      mask.push('updateMask.fieldPaths=restaurantName');
    }
    if (body.status !== undefined) {
      fields.status = encodeFirestoreValue(body.status);
      mask.push('updateMask.fieldPaths=status');
    }
    if (body.password && body.password.trim()) {
      fields.password = encodeFirestoreValue(body.password.trim());
      mask.push('updateMask.fieldPaths=password');
    }

    if (mask.length === 0) {
      return NextResponse.json({ error: 'No fields to update' }, { status: 400 });
    }

    const res = await fetch(
      `${CK_FIRESTORE_BASE}/${col}/${encodeURIComponent(id)}?${mask.join('&')}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      }
    );
    if (!res.ok) return NextResponse.json({ error: 'Failed to update account' }, { status: res.status });

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'USER_UPDATED',
      module: 'Users & Permissions',
      entity: 'UserAccount',
      entityId: id,
      details: `Updated user ${id} (${Object.keys(fields).join(', ')})`,
      restaurant: body.location || 'All',
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error('Error updating user:', err);
    return NextResponse.json({ error: 'Failed to update user' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.roleKey !== 'superadmin') {
    return NextResponse.json({ error: 'Only Super Admin can delete accounts' }, { status: 403 });
  }

  try {
    const { id } = await context.params;
    const colParam = request.nextUrl.searchParams.get('col') || 'users';
    const col = ALLOWED_COLS.has(colParam) ? colParam : 'users';

    const res = await fetch(`${CK_FIRESTORE_BASE}/${col}/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) return NextResponse.json({ error: 'Delete failed' }, { status: res.status });

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'USER_DELETED',
      module: 'Users & Permissions',
      entity: 'UserAccount',
      entityId: id,
      details: `Deleted account ${id} from ${col}`,
      severity: 'warning',
      restaurant: 'All',
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error('Error deleting user:', err);
    return NextResponse.json({ error: 'Failed to delete user' }, { status: 500 });
  }
}
