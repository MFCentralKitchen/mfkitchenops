import { NextRequest, NextResponse } from 'next/server';
import { getHounslowTrackingSnapshot } from '@/lib/tracking/centralKitchenClient';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: NextRequest) {
  try {
    const forceRefresh = request.nextUrl.searchParams.get('refresh') === '1';
    const snapshot = await getHounslowTrackingSnapshot(forceRefresh);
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
