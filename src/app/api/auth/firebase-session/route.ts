import { NextRequest, NextResponse } from 'next/server';
import { firebaseConfig } from '@/lib/firebase';
import { SESSION_COOKIE_NAME, signSessionToken, VerifiedSessionPayload } from '@/lib/auth/sessionCookie';

const SUPER_ADMIN_EMAILS = new Set([
  'mfopssuperadmin@gmail.coom',
  'mfopssuperadmin@gmail.com',
]);

export async function POST(request: NextRequest) {
  try {
    const { idToken, rememberMe } = (await request.json()) as {
      idToken?: string;
      rememberMe?: boolean;
    };
    if (!idToken) {
      return NextResponse.json({ error: 'Missing idToken' }, { status: 400 });
    }

    const apiKey = firebaseConfig.apiKey;
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(String(apiKey))}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!verifyRes.ok) {
      return NextResponse.json({ error: 'Invalid Firebase ID token' }, { status: 401 });
    }

    const lookup = (await verifyRes.json()) as {
      users?: { localId: string; email?: string; displayName?: string }[];
    };
    const fbUser = lookup.users?.[0];
    if (!fbUser) {
      return NextResponse.json({ error: 'User not found' }, { status: 401 });
    }

    const email = (fbUser.email ?? '').trim().toLowerCase();
    const isSuper = SUPER_ADMIN_EMAILS.has(email);
    const ttlMs = rememberMe === false ? 1000 * 60 * 60 * 12 : 1000 * 60 * 60 * 24 * 30;
    const name = fbUser.displayName || (isSuper ? 'MadrasOps Super Admin' : email.split('@')[0] || 'User');

    const payload: VerifiedSessionPayload = {
      id: fbUser.localId,
      role: isSuper ? 'SaaS Super Admin' : 'Restaurant Manager',
      roleKey: isSuper ? 'superadmin' : 'restaurant_manager',
      name,
      email,
      initials: isSuper ? 'SA' : name.slice(0, 2).toUpperCase(),
      color: '#ED1C24',
      restaurant: null,
      restaurantId: null,
      isSuperAdmin: isSuper,
      exp: Date.now() + ttlMs,
    };

    const token = signSessionToken(payload);
    const res = NextResponse.json({ ok: true, user: payload });
    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: Math.floor(ttlMs / 1000),
      secure: process.env.NODE_ENV === 'production',
    });
    return res;
  } catch (err) {
    console.error('Firebase session exchange failed:', err);
    return NextResponse.json({ error: 'Session verification failed' }, { status: 500 });
  }
}
