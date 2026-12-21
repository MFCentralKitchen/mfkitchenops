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

export async function GET() {
  try {
    const [users, ckUsers, adminUsers] = await Promise.all([
      fetchCollection('users', 100),
      fetchCollection('ck_users', 50),
      fetchCollection('adminUsers', 50),
    ]);

    const list = [
      {
        id: 'firebase-superadmin',
        name: 'MadrasOps Super Admin',
        email: 'mfopssuperadmin@gmail.com',
        role: 'SaaS Super Admin',
        location: 'All Locations',
        status: 'active' as const,
        source: 'Firebase Auth',
        collection: 'readonly',
      },
      ...[
        { id: 'portal-owner', name: 'Rajesh Kumar', email: 'owner@madrasflavours.co.uk', role: 'Business Owner', location: 'All Locations' },
        { id: 'portal-kitchen', name: 'Priya Sharma', email: 'kitchen@madrasflavours.co.uk', role: 'Kitchen Manager', location: 'All Locations' },
        { id: 'portal-finance', name: 'Vikram Nair', email: 'finance@madrasflavours.co.uk', role: 'Finance / Auditor', location: 'All Locations' },
        { id: 'portal-hounslow', name: 'Anita Menon', email: 'hounslow@madrasflavours.co.uk', role: 'Restaurant Manager', location: 'Madras Flavours Hounslow' },
        { id: 'portal-reading', name: 'Suresh Pillai', email: 'reading@madrasflavours.co.uk', role: 'Restaurant Manager', location: 'Madras Flavours Reading' },
        { id: 'portal-dartford', name: 'Kumar Rajan', email: 'dartford@madrasflavours.co.uk', role: 'Restaurant Manager', location: 'Madras Flavours Dartford' },
        { id: 'portal-leicester', name: 'Meena Lakshmi', email: 'leicester@madrasflavours.co.uk', role: 'Restaurant Manager', location: 'Madras Flavours Leicester' },
        { id: 'portal-sgh', name: 'Lakshmi Narayanan', email: 'sangeetha.hounslow@madrasflavours.co.uk', role: 'Restaurant Manager', location: 'Sangeetha Restaurant Hounslow' },
        { id: 'portal-sgp', name: 'Ramesh Iyer', email: 'sangeetha.pinner@madrasflavours.co.uk', role: 'Restaurant Manager', location: 'Sangeetha Veg Restaurant Pinner' },
        { id: 'portal-sgl', name: 'Deepa Krishnan', email: 'sangeetha.langley@madrasflavours.co.uk', role: 'Restaurant Manager', location: 'Sangeetha Restaurant Langley' },
        { id: 'portal-sgb', name: 'Arun Venkat', email: 'sangeetha.bracknell@madrasflavours.co.uk', role: 'Restaurant Manager', location: 'Sangeetha Restaurant Bracknell' },
        { id: 'portal-dct', name: 'Bhavani Shankar', email: 'dosa.tolworth@madrasflavours.co.uk', role: 'Restaurant Manager', location: 'Dosa Company Tolworth' },
        { id: 'portal-dcm', name: 'Gopal Ramachandran', email: 'dosa.miltonkeynes@madrasflavours.co.uk', role: 'Restaurant Manager', location: 'Dosa Company MK Ltd' },
      ].map((p) => ({
        ...p,
        status: 'active' as const,
        source: 'MadrasOps Portal Account',
        collection: 'readonly',
      })),
      ...adminUsers.map((a) => ({
        id: String(a.id),
        name: String(a.role || a.userName || 'Admin'),
        email: String(a.email || a.userName || ''),
        role: String(a.role || '').toLowerCase() === 'superadmin' ? 'SaaS Super Admin' : 'Kitchen Manager',
        location: 'All Locations',
        status: (String(a.status || 'active').toLowerCase() === 'inactive' ? 'inactive' : 'active') as 'active' | 'inactive',
        source: 'Central Kitchen Admin',
        collection: 'adminUsers',
      })),
      ...ckUsers.map((c) => ({
        id: String(c.id),
        name: String(c.displayName || c.userName || 'CK User'),
        email: String(c.email || c.userName || ''),
        role: String(c.role || '').toLowerCase() === 'chef' ? 'Central Kitchen Staff' : 'Central Kitchen Manager',
        location: 'Central Kitchen',
        status: (String(c.status || 'active').toLowerCase() === 'inactive' ? 'inactive' : 'active') as 'active' | 'inactive',
        source: 'Central Kitchen',
        collection: 'ck_users',
      })),
      ...users.map((u) => {
        const rName = String(u.restaurantName || u.name || 'Restaurant').trim();
        const isCpu = String(u.id) === 'X2GUykwaUnfi8nHiBsaE' || rName.toUpperCase() === 'MF CPU';
        return {
          id: String(u.id),
          name: String(u.name || rName).trim(),
          email: String(u.email || '').trim().toLowerCase(),
          role: isCpu ? 'Central Kitchen Manager' : 'Restaurant Manager',
          location: isCpu ? 'Central Kitchen' : rName,
          status: (String(u.status || 'active').toLowerCase() === 'inactive' ? 'inactive' : 'active') as 'active' | 'inactive',
          source: 'Restaurant Account',
          collection: 'users',
        };
      }),
    ];

    return NextResponse.json({ users: list });
  } catch (err) {
    console.error('Error fetching users:', err);
    return NextResponse.json({ error: 'Failed to load users' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.roleKey !== 'superadmin' && session.roleKey !== 'kitchen_admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = (await request.json()) as {
      name?: string;
      email?: string;
      password?: string;
      roleType?: 'restaurant' | 'ck_admin' | 'ck_chef';
      restaurantName?: string;
    };

    const name = String(body.name ?? '').trim();
    const email = String(body.email ?? '').trim().toLowerCase();
    const password = String(body.password ?? '').trim();
    if (!name || !email || !password) {
      return NextResponse.json({ error: 'Name, email, and password are required' }, { status: 400 });
    }

    const now = new Date().toISOString();
    const roleType = body.roleType || 'restaurant';

    if (roleType === 'ck_admin' || roleType === 'ck_chef') {
      const fields: Record<string, FirestoreValue> = {
        displayName: encodeFirestoreValue(name),
        userName: encodeFirestoreValue(email),
        email: encodeFirestoreValue(email),
        password: encodeFirestoreValue(password),
        role: encodeFirestoreValue(roleType === 'ck_chef' ? 'chef' : 'admin'),
        status: encodeFirestoreValue('active'),
        createdAt: encodeFirestoreValue(now),
      };
      const res = await fetch(`${CK_FIRESTORE_BASE}/ck_users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      });
      if (!res.ok) return NextResponse.json({ error: 'Failed to create CK account' }, { status: res.status });
    } else {
      const restaurantName = String(body.restaurantName || name).trim();
      const fields: Record<string, FirestoreValue> = {
        name: encodeFirestoreValue(name),
        restaurantName: encodeFirestoreValue(restaurantName),
        email: encodeFirestoreValue(email),
        password: encodeFirestoreValue(password),
        status: encodeFirestoreValue('active'),
        createdAt: encodeFirestoreValue(now),
      };
      const res = await fetch(`${CK_FIRESTORE_BASE}/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields }),
      });
      if (!res.ok) return NextResponse.json({ error: 'Failed to create restaurant user' }, { status: res.status });
    }

    invalidateTrackingCache();
    void recordAuditLog({
      user: session.name,
      userRole: session.role,
      action: 'USER_CREATED',
      module: 'Users & Permissions',
      entity: 'UserAccount',
      entityId: email,
      details: `Created ${roleType} user "${name}" (${email})`,
      restaurant: body.restaurantName || 'Central Kitchen',
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('Error creating user:', err);
    return NextResponse.json({ error: 'Failed to create user' }, { status: 500 });
  }
}
