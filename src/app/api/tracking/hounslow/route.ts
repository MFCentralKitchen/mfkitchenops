import { NextRequest, NextResponse } from 'next/server';
import { getHounslowTrackingSnapshot, getTrackingSnapshot } from '@/lib/tracking/centralKitchenClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  try {
    const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
    const forceRefresh = request.nextUrl.searchParams.get('refresh') === '1';
    const snapshot =
      session && session.roleKey !== 'superadmin' && session.restaurantId
        ? await getTrackingSnapshot(session.restaurantId, forceRefresh)
        : await getHounslowTrackingSnapshot(forceRefresh);
    return NextResponse.json(snapshot);
  } catch (err) {
    console.error('Error building Hounslow tracking snapshot:', err);
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : 'Failed to fetch Hounslow tracking data',
      },
      { status: 500 }
    );
  }
}
