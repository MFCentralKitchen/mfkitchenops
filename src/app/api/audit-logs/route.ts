import { NextRequest, NextResponse } from 'next/server';
import { fetchCollection, getTrackingSnapshot, getTwoDayCutoffDate } from '@/lib/tracking/centralKitchenClient';
import { SESSION_COOKIE_NAME, verifySessionToken } from '@/lib/auth/sessionCookie';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export interface LiveAuditRow {
  id: string;
  timestamp: string;
  user: string;
  userRole: string;
  action: string;
  module: string;
  entity: string;
  entityId: string;
  details: string;
  severity: 'info' | 'warning' | 'critical';
  restaurant: string;
}

export async function GET(request: NextRequest) {
  try {
    const session = verifySessionToken(request.cookies.get(SESSION_COOKIE_NAME)?.value);
    const reqRestId = request.nextUrl.searchParams.get('restaurantId') || 'all';
    const restaurantId =
      session && session.roleKey !== 'superadmin' && session.restaurantId
        ? session.restaurantId
        : reqRestId;
    const [snapshot, explicitLogs] = await Promise.all([
      getTrackingSnapshot(restaurantId, false),
      fetchCollection('ck_audit_logs', 150).catch(() => []),
    ]);

    const targetName = snapshot.restaurant.name.toLowerCase();
    const isAllScope = !restaurantId || restaurantId === 'all';
    const explicit: LiveAuditRow[] = explicitLogs
      .map((l) => ({
        id: String(l.id),
        timestamp: String(l.timestamp ?? ''),
        user: String(l.user ?? 'User'),
        userRole: String(l.userRole ?? 'Admin'),
        action: String(l.action ?? 'UPDATE'),
        module: String(l.module ?? 'System'),
        entity: String(l.entity ?? 'Record'),
        entityId: String(l.entityId ?? ''),
        details: String(l.details ?? ''),
        severity: (['info', 'warning', 'critical'].includes(String(l.severity))
          ? String(l.severity)
          : 'info') as LiveAuditRow['severity'],
        restaurant: String(l.restaurant ?? 'All'),
      }))
      .filter((row) => {
        if (isAllScope) return true;
        const r = row.restaurant.trim().toLowerCase();
        if (!r || r === 'all' || r === 'all restaurants' || r === 'central kitchen') return false;
        if (r === targetName || r === restaurantId.toLowerCase()) return true;
        if (targetName.startsWith('madras flavours ') && r === targetName.slice('madras flavours '.length)) {
          return true;
        }
        return false;
      });

    const orderLogs: LiveAuditRow[] = snapshot.orders.slice(0, 60).map((o) => ({
      id: `ord-${o.id}`,
      timestamp: o.updatedAt || o.createdAt,
      user: o.name || o.restaurantName,
      userRole: 'Restaurant',
      action: o.hasDeficit ? 'STOCK_DEFICIT_ALLOCATION' : `ORDER_${o.orderStatus.toUpperCase()}`,
      module: 'Orders & Invoices',
      entity: 'Invoice',
      entityId: o.id,
      details: `${o.items.length} items · £${o.totalPrice.toFixed(2)} · Batches: ${o.batchCodes.slice(0, 4).join(', ') || 'None'}`,
      severity: o.hasDeficit ? 'critical' : 'info',
      restaurant: o.restaurantName,
    }));

    const batchLogs: LiveAuditRow[] = snapshot.batches
      .filter((b) => b.batchType === 'production')
      .slice(0, 40)
      .map((b) => ({
        id: `bat-${b.uid}`,
        timestamp: b.completedAt || b.date,
        user: 'Central Kitchen',
        userRole: 'Kitchen',
        action: `BATCH_${b.status.toUpperCase()}`,
        module: 'Production Batches',
        entity: 'Batch',
        entityId: b.batchCode,
        details: `${b.itemName} (${b.batchId}) · Yield ${b.qtyInitial} ${b.unit}`,
        severity: b.status === 'cancelled' ? 'warning' : 'info',
        restaurant: 'Central Kitchen',
      }));

    const wasteLogs: LiveAuditRow[] = snapshot.wastage.slice(0, 40).map((w) => ({
      id: `wst-${w.id}`,
      timestamp: w.date,
      user: w.userName,
      userRole: 'Restaurant Staff',
      action: 'WASTAGE_LOGGED',
      module: 'Wastage',
      entity: 'WastageRecord',
      entityId: w.id,
      details: `${w.itemName} · ${w.quantity} ${w.unit} (£${w.estimatedValue.toFixed(2)}) · ${w.reason}`,
      severity: 'warning',
      restaurant: w.restaurantName,
    }));

    const cutoff = getTwoDayCutoffDate();
    const combined = [...explicit, ...orderLogs, ...batchLogs, ...wasteLogs]
      .filter((row) => (row.timestamp || '').slice(0, 10) >= cutoff)
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

    return NextResponse.json({ logs: combined });
  } catch (err) {
    console.error('Error fetching audit logs:', err);
    return NextResponse.json({ error: 'Failed to load audit logs' }, { status: 500 });
  }
}
