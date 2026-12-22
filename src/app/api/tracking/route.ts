import { NextRequest, NextResponse } from 'next/server';
import { getTrackingSnapshot } from '@/lib/tracking/centralKitchenClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  try {
    const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
    const requestedId = request.nextUrl.searchParams.get('restaurantId') || 'all';
    // Enforce server-side restaurant isolation for restaurant-scoped users
    const restaurantId =
      session?.restaurantId && session.roleKey !== 'superadmin'
        ? session.restaurantId
        : requestedId;
    const forceRefresh = request.nextUrl.searchParams.get('refresh') === '1';
    const snapshot = await getTrackingSnapshot(restaurantId, forceRefresh);
    return NextResponse.json(snapshot);
  } catch (err) {
    console.error('Error building tracking snapshot:', err);
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : 'Failed to fetch tracking data',
      },
      { status: 500 }
    );
  }
}
