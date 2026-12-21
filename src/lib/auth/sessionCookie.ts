import crypto from 'crypto';
import type { RoleKey } from '@/lib/auth/permissions';

export const SESSION_COOKIE_NAME = 'madrasops_session';

export interface VerifiedSessionPayload {
  id: string;
  role: string;
  roleKey: RoleKey;
  name: string;
  email: string;
  initials: string;
  color: string;
  restaurant: string | null;
  restaurantId: string | null;
  isCentralKitchen?: boolean;
  isSuperAdmin?: boolean;
  exp: number;
}

function getSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID ||
    'madrasops-mf-restaurants-ops-session-key'
  );
}

export function signSessionToken(payload: VerifiedSessionPayload): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifySessionToken(token: string | undefined): VerifiedSessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  if (!data || !sig) return null;
  const expected = crypto.createHmac('sha256', getSecret()).update(data).digest('base64url');
  try {
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as VerifiedSessionPayload;
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}
