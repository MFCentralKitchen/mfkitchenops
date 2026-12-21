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

interface PortalAccountDef {
  id: string;
  role: string;
  roleKey: RoleKey;
  name: string;
  email: string;
  password: string;
  initials: string;
  color: string;
  restaurant: string | null;
  restaurantId: string | null;
  isCentralKitchen?: boolean;
  isSuperAdmin?: boolean;
}

const PORTAL_ACCOUNTS: PortalAccountDef[] = [
  { id: 'cred-owner', role: 'Business Owner', roleKey: 'superadmin', name: 'Rajesh Kumar', email: 'owner@madrasflavours.co.uk', password: 'MF@Owner2026', initials: 'RK', color: '#ED1C24', restaurant: null, restaurantId: null, isSuperAdmin: true },
  { id: 'cred-kitchen', role: 'Kitchen Manager', roleKey: 'kitchen_admin', name: 'Priya Sharma', email: 'kitchen@madrasflavours.co.uk', password: 'MF@Kitchen2026', initials: 'PS', color: '#168447', restaurant: null, restaurantId: null, isCentralKitchen: true },
  { id: 'cred-finance', role: 'Finance / Auditor', roleKey: 'finance', name: 'Vikram Nair', email: 'finance@madrasflavours.co.uk', password: 'MF@Finance2026', initials: 'VN', color: '#7C3AED', restaurant: null, restaurantId: null },
  { id: 'siwJnQooDjEYtCJ7elZT', role: 'Restaurant Manager', roleKey: 'restaurant_manager', name: 'Anita Menon', email: 'hounslow@madrasflavours.co.uk', password: 'MF@Hounslow2026', initials: 'AM', color: '#2563EB', restaurant: 'Madras Flavours Hounslow', restaurantId: 'siwJnQooDjEYtCJ7elZT' },
  { id: 'WdcpzwNetIHilsDux7p6', role: 'Restaurant Manager', roleKey: 'restaurant_manager', name: 'Suresh Pillai', email: 'reading@madrasflavours.co.uk', password: 'MF@Reading2026', initials: 'SP', color: '#0EA5E9', restaurant: 'Madras Flavours Reading', restaurantId: 'WdcpzwNetIHilsDux7p6' },
  { id: 'F0aN8EgpOsNLAW4wD8e2', role: 'Restaurant Manager', roleKey: 'restaurant_manager', name: 'Kumar Rajan', email: 'dartford@madrasflavours.co.uk', password: 'MF@Dartford2026', initials: 'KR', color: '#D97706', restaurant: 'Madras Flavours Dartford', restaurantId: 'F0aN8EgpOsNLAW4wD8e2' },
  { id: '45a5u1GLzhpeSSfGKY0I', role: 'Restaurant Manager', roleKey: 'restaurant_manager', name: 'Meena Lakshmi', email: 'leicester@madrasflavours.co.uk', password: 'MF@Leicester2026', initials: 'ML', color: '#DB2777', restaurant: 'Madras Flavours Leicester', restaurantId: '45a5u1GLzhpeSSfGKY0I' },
  { id: 'ZblfDvGVuho8wQnuiap2', role: 'Restaurant Manager', roleKey: 'restaurant_manager', name: 'Lakshmi Narayanan', email: 'sangeetha.hounslow@madrasflavours.co.uk', password: 'MF@SgHounslow2026', initials: 'LN', color: '#0D9488', restaurant: 'Sangeetha Restaurant Hounslow', restaurantId: 'ZblfDvGVuho8wQnuiap2' },
  { id: 'LGBny3QeRlde4KHhHZuE', role: 'Restaurant Manager', roleKey: 'restaurant_manager', name: 'Ramesh Iyer', email: 'sangeetha.pinner@madrasflavours.co.uk', password: 'MF@SgPinner2026', initials: 'RI', color: '#7C3AED', restaurant: 'Sangeetha Veg Restaurant Pinner', restaurantId: 'LGBny3QeRlde4KHhHZuE' },
  { id: 'PyeUuzJFB1ECZkiTTHop', role: 'Restaurant Manager', roleKey: 'restaurant_manager', name: 'Deepa Krishnan', email: 'sangeetha.langley@madrasflavours.co.uk', password: 'MF@SgLangley2026', initials: 'DK', color: '#EA580C', restaurant: 'Sangeetha Restaurant Langley', restaurantId: 'PyeUuzJFB1ECZkiTTHop' },
  { id: 'iHiVQUt7prHAGSSwTeQb', role: 'Restaurant Manager', roleKey: 'restaurant_manager', name: 'Arun Venkat', email: 'sangeetha.bracknell@madrasflavours.co.uk', password: 'MF@SgBracknell2026', initials: 'AV', color: '#65A30D', restaurant: 'Sangeetha Restaurant Bracknell', restaurantId: 'iHiVQUt7prHAGSSwTeQb' },
  { id: 'lUqRQE83f9HW6unI6gXp', role: 'Restaurant Manager', roleKey: 'restaurant_manager', name: 'Bhavani Shankar', email: 'dosa.tolworth@madrasflavours.co.uk', password: 'MF@DcTolworth2026', initials: 'BS', color: '#BE185D', restaurant: 'Dosa Company Tolworth', restaurantId: 'lUqRQE83f9HW6unI6gXp' },
  { id: '5J7BLa72mUK7tCaEiWMC', role: 'Restaurant Manager', roleKey: 'restaurant_manager', name: 'Gopal Ramachandran', email: 'dosa.miltonkeynes@madrasflavours.co.uk', password: 'MF@DcMK2026', initials: 'GR', color: '#0369A1', restaurant: 'Dosa Company MK Ltd', restaurantId: '5J7BLa72mUK7tCaEiWMC' },
];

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

    let matched: VerifiedSessionPayload | null = null;
    const ttlMs = body.rememberMe === false ? 1000 * 60 * 60 * 12 : 1000 * 60 * 60 * 24 * 30;
    const exp = Date.now() + ttlMs;

    // 0. Check MadrasOps role & outlet accounts (hounslow@madrasflavours.co.uk, owner@, kitchen@, finance@, etc.)
    const portalMatch = PORTAL_ACCOUNTS.find(
      (a) => a.email.toLowerCase() === identifier && a.password === password
    );
    if (portalMatch) {
      matched = {
        id: portalMatch.id,
        role: portalMatch.role,
        roleKey: portalMatch.roleKey,
        name: portalMatch.name,
        email: portalMatch.email,
        initials: portalMatch.initials,
        color: portalMatch.color,
        restaurant: portalMatch.restaurant,
        restaurantId: portalMatch.restaurantId,
        isCentralKitchen: portalMatch.isCentralKitchen,
        isSuperAdmin: portalMatch.isSuperAdmin,
        exp,
      };
    }

    const [users, ckUsers, adminUsers] = matched
      ? [[], [], []]
      : await Promise.all([
          fetchCollection('users', 100),
          fetchCollection('ck_users', 50),
          fetchCollection('adminUsers', 50),
        ]);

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
