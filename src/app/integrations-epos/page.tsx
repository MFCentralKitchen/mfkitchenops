'use client';

import React, { useMemo } from 'react';
import { Plug, RefreshCw, CheckCircle2, AlertTriangle, Activity, Store } from 'lucide-react';
import AppLayout from '@/components/AppLayout';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import { matchesScope, useAuth } from '@/contexts/AuthContext';

export default function IntegrationsEposPage() {
  const { lockedRestaurant } = useAuth();
  const { data, loading, refresh } = useHounslowTracking();

  const restaurants = useMemo(
    () => (data?.restaurantComparison ?? []).filter((r) => matchesScope(lockedRestaurant, r.name)),
    [data?.restaurantComparison, lockedRestaurant]
  );

  const recentOrders = useMemo(() => (data?.orders ?? []).slice(0, 15), [data?.orders]);

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <Plug size={22} style={{ color: 'var(--primary)' }} /> Integrations &amp; EPOS Feed
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Live connection status with Central Kitchen Firestore REST pipeline &amp; store order webhooks.
          </p>
        </div>
        <button type="button" className="btn-secondary" onClick={() => void refresh()}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync Live Data
        </button>
      </div>

      {/* Core Pipeline Status */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="card">
          <div className="flex items-center justify-between mb-2">
            <span className="font-semibold">Central Kitchen Cloud Feed</span>
            <span className="badge badge-success inline-flex items-center gap-1">
              <CheckCircle2 size={11} /> Connected
            </span>
          </div>
          <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)' }}>
            Synced {data?.batches.length ?? 0} batches, {data?.inventory.length ?? 0} SKUs, {data?.recipes.length ?? 0} recipes.
          </p>
          <p style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 8, fontFamily: 'monospace' }}>
            Last sync: {data?.fetchedAt ? data.fetchedAt.replace('T', ' ').slice(0, 19) : '—'}
          </p>
        </div>

        <div className="card">
          <div className="flex items-center justify-between mb-2">
            <span className="font-semibold">Connected Storefronts</span>
            <span className="badge badge-info inline-flex items-center gap-1">
              <Store size={11} /> {restaurants.length} Active
            </span>
          </div>
          <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)' }}>
            Live restaurant ordering &amp; batch allocation streams across Madras Flavours outlets.
          </p>
          <p style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 8 }}>
            {data?.summary.trackedLineItemsCount ?? 0} batch-tracked order lines
          </p>
        </div>

        <div className="card">
          <div className="flex items-center justify-between mb-2">
            <span className="font-semibold">Allocation Health</span>
            {(data?.summary.deficitLineItemsCount ?? 0) > 0 ? (
              <span className="badge badge-warning inline-flex items-center gap-1">
                <AlertTriangle size={11} /> {data?.summary.deficitLineItemsCount} Deficits
              </span>
            ) : (
              <span className="badge badge-success">100% Matched</span>
            )}
          </div>
          <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)' }}>
            Monitors order lines lacking matching production or GRN batches in real time.
          </p>
        </div>
      </div>

      {/* Store Feeds */}
      <div className="card p-0 overflow-hidden mb-6">
        <div className="px-5 py-4 border-b" style={{ borderColor: 'var(--border)' }}>
          <h2 className="section-title">Outlet Order Streams</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Restaurant</th>
                <th>Status</th>
                <th className="text-right">Synced Orders</th>
                <th className="text-right">Sales Volume</th>
                <th className="text-right">Tracked Lines</th>
                <th className="text-right">Deficits</th>
              </tr>
            </thead>
            <tbody>
              {restaurants.map((r) => (
                <tr key={r.id}>
                  <td className="font-semibold">{r.name}</td>
                  <td><span className="badge badge-success">Live Feed</span></td>
                  <td className="text-right tabular-nums">{r.ordersCount}</td>
                  <td className="text-right tabular-nums font-semibold">£{r.totalSales.toFixed(2)}</td>
                  <td className="text-right tabular-nums">{r.trackedLines}</td>
                  <td className="text-right">
                    {r.deficitLines > 0 ? (
                      <span className="badge badge-danger">{r.deficitLines}</span>
                    ) : (
                      <span className="badge badge-success">0</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Webhook / Sync Activity */}
      <div className="card p-0 overflow-hidden">
        <div className="px-5 py-4 border-b flex items-center gap-2" style={{ borderColor: 'var(--border)' }}>
          <Activity size={16} style={{ color: 'var(--primary)' }} />
          <h2 className="section-title">Recent Store Order Sync Events</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Restaurant</th>
                <th>Invoice / Order ID</th>
                <th>Status</th>
                <th className="text-right">Items</th>
                <th className="text-right">Total</th>
                <th>Batches</th>
              </tr>
            </thead>
            <tbody>
              {recentOrders.map((o) => (
                <tr key={o.id}>
                  <td style={{ fontSize: 12, fontFamily: 'monospace' }}>{o.createdAt.replace('T', ' ').slice(0, 16)}</td>
                  <td className="font-medium">{o.restaurantName}</td>
                  <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{o.id}</td>
                  <td>
                    <span className={`badge ${o.hasDeficit ? 'badge-danger' : 'badge-success'}`}>
                      {o.orderStatus}
                    </span>
                  </td>
                  <td className="text-right">{o.items.length}</td>
                  <td className="text-right font-semibold tabular-nums">£{o.totalPrice.toFixed(2)}</td>
                  <td style={{ fontSize: 11.5 }}>{o.batchCodes.slice(0, 3).join(', ') || 'Pending'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppLayout>
  );
}
