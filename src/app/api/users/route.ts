import { NextResponse } from 'next/server';
import { fetchCollection } from '@/lib/tracking/centralKitchenClient';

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
      },
      ...adminUsers.map((a) => ({
        id: String(a.id),
        name: String(a.role || a.userName || 'Admin'),
        email: String(a.email || a.userName || ''),
        role: String(a.role || '').toLowerCase() === 'superadmin' ? 'SaaS Super Admin' : 'Kitchen Manager',
        location: 'All Locations',
        status: 'active' as const,
        source: 'Central Kitchen Admin',
      })),
      ...ckUsers.map((c) => ({
        id: String(c.id),
        name: String(c.displayName || c.userName || 'CK User'),
        email: String(c.email || c.userName || ''),
        role: String(c.role || '').toLowerCase() === 'chef' ? 'Central Kitchen Staff' : 'Central Kitchen Manager',
        location: 'Central Kitchen',
        status: 'active' as const,
        source: 'Central Kitchen',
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
        };
      }),
    ];

    return NextResponse.json({ users: list });
  } catch (err) {
    console.error('Error fetching users:', err);
    return NextResponse.json({ error: 'Failed to load users' }, { status: 500 });
  }
}
