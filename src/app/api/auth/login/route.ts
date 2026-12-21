import { NextRequest, NextResponse } from 'next/server';
import { fetchCollection } from '@/lib/tracking/centralKitchenClient';
import { SESSION_COOKIE_NAME, signSessionToken, VerifiedSessionPayload } from '@/lib/auth/sessionCookie';
import type { RoleKey } from '@/lib/auth/permissions';

function computeInitials(name: string): string {
  const parts = name.trim().split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return (parts[0]?.slice(0, 2) || 'MF').toUpperCase();
}

const COLOR_PALETTE = ['#2563EB', '#0D9488', '#7C3AED', '#D97706', '#DB2777', '#0EA5E9', '#168447', '#EA580C'];

function pickColor(seed: string): string {
  let sum = 0;
  for (let i = 0; i < seed.length; i += 1) sum += seed.charCodeAt(i);
  return COLOR_PALETTE[sum % COLOR_PALETTE.length];
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      email?: string;
      password?: string;
      rememberMe?: boolean;
      restaurantId?: string;
    };
    const identifier = (body.email ?? '').trim().toLowerCase();
    const password = body.password ?? '';

    if (!identifier || !password) {
      return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
    }

    const [users, ckUsers, adminUsers] = await Promise.all([
      fetchCollection('users', 100),
      fetchCollection('ck_users', 50),
      fetchCollection('adminUsers', 50),
    ]);

    let matched: VerifiedSessionPayload | null = null;
    const ttlMs = body.rememberMe === false ? 1000 * 60 * 60 * 12 : 1000 * 60 * 60 * 24 * 30;
    const exp = Date.now() + ttlMs;

    // 1. Check Central Kitchen adminUsers
    for (const a of adminUsers) {
      const uName = String(a.userName ?? '').trim().toLowerCase();
      const email = String(a.email ?? '').trim().toLowerCase();
      const pwd = String(a.password ?? '');
      if ((uName === identifier || email === identifier) && pwd === password) {
        const isSuper = String(a.role ?? '').toLowerCase() === 'superadmin';
        const roleKey: RoleKey = isSuper ? 'superadmin' : 'kitchen_admin';
        const displayName = isSuper ? 'MF Super Admin' : 'Central Kitchen Admin';
        matched = {
          id: String(a.id),
          role: isSuper ? 'SaaS Super Admin' : 'Kitchen Manager',
          roleKey,
          name: displayName,
          email: email || uName,
          initials: computeInitials(displayName),
          color: '#ED1C24',
          restaurant: null,
          restaurantId: null,
          isCentralKitchen: true,
          isSuperAdmin: isSuper,
          exp,
        };
        break;
      }
    }

    // 2. Check Central Kitchen ck_users (admin / chef)
    if (!matched) {
      for (const c of ckUsers) {
        if (String(c.status ?? 'active').toLowerCase() === 'inactive') continue;
        const uName = String(c.userName ?? '').trim().toLowerCase();
        const email = String(c.email ?? '').trim().toLowerCase();
        const pwd = String(c.password ?? '');
        if ((uName === identifier || email === identifier) && pwd === password) {
          const isChef = String(c.role ?? '').toLowerCase() === 'chef';
          const roleKey: RoleKey = isChef ? 'chef' : 'kitchen_admin';
          const displayName = String(c.displayName || c.userName || (isChef ? 'CK Chef' : 'CK Admin'));
          matched = {
            id: String(c.id),
            role: isChef ? 'Central Kitchen Chef' : 'Kitchen Manager',
            roleKey,
            name: displayName,
            email: email || uName,
            initials: computeInitials(displayName),
            color: '#168447',
            restaurant: null,
            restaurantId: null,
            isCentralKitchen: true,
            isSuperAdmin: false,
            exp,
          };
          break;
        }
      }
    }

    // 3. Check Restaurant accounts in mf-central-kitchen `users`
    if (!matched) {
      const matchingDocs = users.filter((u) => {
        if (String(u.status ?? 'active').toLowerCase() === 'inactive') return false;
        const email = String(u.email ?? '').trim().toLowerCase();
        const pwd = String(u.password ?? '');
        return email === identifier && pwd === password;
      });

      if (matchingDocs.length > 1 && !body.restaurantId) {
        return NextResponse.json({
          requiresLocationPick: true,
          choices: matchingDocs.map((d) => ({
            id: String(d.id),
            name: String(d.restaurantName || d.name || 'Restaurant').trim(),
            email: String(d.email ?? identifier).trim().toLowerCase(),
          })),
        });
      }

      if (matchingDocs.length > 0) {
        const chosen =
          (body.restaurantId
            ? matchingDocs.find((d) => String(d.id) === body.restaurantId)
            : undefined) ??
          matchingDocs.find((d) => String(d.id) === 'siwJnQooDjEYtCJ7elZT') ??
          matchingDocs[0];
        const rId = String(chosen.id);
        const rName = String(chosen.restaurantName || chosen.name || 'Restaurant').trim();
        const isCpu = rId === 'X2GUykwaUnfi8nHiBsaE' || rName.toUpperCase() === 'MF CPU';
        const displayName = String(chosen.name || rName).trim();

        matched = {
          id: rId,
          role: isCpu ? 'Kitchen Manager' : 'Restaurant Manager',
          roleKey: isCpu ? 'kitchen_admin' : 'restaurant_manager',
          name: displayName,
          email: String(chosen.email ?? identifier).trim().toLowerCase(),
          initials: computeInitials(displayName || rName),
          color: isCpu ? '#168447' : pickColor(rId),
          restaurant: isCpu ? null : rName,
          restaurantId: isCpu ? null : rId,
          isCentralKitchen: isCpu,
          isSuperAdmin: false,
          exp,
        };
      }
    }

    if (!matched) {
      return NextResponse.json(
        { error: 'Invalid email or password. Please check your credentials and try again.' },
        { status: 401 }
      );
    }

    const token = signSessionToken(matched);
    const res = NextResponse.json({ user: matched });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: Math.floor(ttlMs / 1000),
      secure: process.env.NODE_ENV === 'production',
    });
    return res;
  } catch (err) {
    console.error('Login verification error:', err);
    return NextResponse.json(
      { error: 'Unable to verify credentials right now. Please try again.' },
      { status: 500 }
    );
  }
}
