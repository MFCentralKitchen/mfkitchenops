'use client';

import React from 'react';
import Link from 'next/link';
import { useAuth } from '@/contexts/AuthContext';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';

export default function RestaurantComparisonTable() {
  const { selectedRestaurantId, setSelectedRestaurantId, lockedRestaurant } = useAuth();
  const { data, loading } = useHounslowTracking();
  const showComparison = selectedRestaurantId === 'all' && !lockedRestaurant;
  const comparisons = data?.restaurantComparison ?? [];
  const recentOrders = (data?.orders ?? []).slice(0, 8);

  if (showComparison) {
    return (
      <div className="card-elevated" style={{ padding: 20 }}>
        <div className="flex items-center justify-between mb-4">
          <h2 className="section-header">All Restaurants Live Summary ({comparisons.length})</h2>
          <Link href="/consolidated-invoices" style={{ fontSize: 12, color: 'var(--primary)', fontWeight: 500, textDecoration: 'none' }}>
            Consolidated statements →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Restaurant</th>
                <th>Orders</th>
                <th>Total Sales</th>
                <th>Wastage</th>
                <th>Tracked Lines</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading && comparisons.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-6" style={{ color: 'var(--muted-foreground)' }}>
                    Loading restaurants…
                  </td>
                </tr>
              ) : (
                comparisons.map((r) => (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 600 }}>{r.name}</td>
                    <td>{r.ordersCount}</td>
                    <td style={{ fontWeight: 700 }}>£{r.totalSales.toFixed(2)}</td>
                    <td style={{ color: r.wastageValue > 0 ? '#991B1B' : 'var(--muted-foreground)' }}>
                      £{r.wastageValue.toFixed(2)} ({r.wastageCount})
                    </td>
                    <td>
                      <span style={{ color: '#166534', fontWeight: 600 }}>{r.trackedLines}</span>
                      {r.deficitLines > 0 && (
                        <span style={{ color: '#991B1B', fontSize: 11, marginLeft: 6 }}>
                          ({r.deficitLines} deficit)
                        </span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '4px 10px', fontSize: 11.5 }}
                        onClick={() => setSelectedRestaurantId(r.id)}
                      >
                        Focus
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="card-elevated" style={{ padding: 20 }}>
      <div className="flex items-center justify-between mb-4">
        <h2 className="section-header">Recent Orders &amp; Batch Codes · {data?.restaurant.name ?? ''}</h2>
        <Link href="/invoices" style={{ fontSize: 12, color: 'var(--primary)', fontWeight: 500, textDecoration: 'none' }}>
          All invoices →
        </Link>
      </div>
      <div className="overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>Order ID</th>
              <th>Date</th>
              <th>Items</th>
              <th>Total</th>
              <th>Batch Codes</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {loading && recentOrders.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-center py-6" style={{ color: 'var(--muted-foreground)' }}>
                  Loading orders…
                </td>
              </tr>
            ) : recentOrders.length === 0 ? (
              <tr>
                <td colSpan={6} className="text-center py-6" style={{ color: 'var(--muted-foreground)' }}>
                  No orders found.
                </td>
              </tr>
            ) : (
              recentOrders.map((ord) => (
                <tr key={ord.id}>
                  <td className="font-mono font-semibold" style={{ fontSize: 12 }}>
                    <Link href={`/product-journey?order=${encodeURIComponent(ord.id)}`} style={{ color: 'var(--primary)', textDecoration: 'none' }}>
                      {ord.id}
                    </Link>
                  </td>
                  <td style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{ord.createdAt.slice(0, 10)}</td>
                  <td style={{ fontSize: 12 }}>{ord.items.length}</td>
                  <td style={{ fontSize: 12.5, fontWeight: 700 }}>£{ord.totalPrice.toFixed(2)}</td>
                  <td>
                    <div className="flex flex-wrap gap-1">
                      {ord.batchCodes.slice(0, 3).map((code) => (
                        <Link
                          key={code}
                          href={`/batch-genealogy?batch=${encodeURIComponent(code)}`}
                          className="rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold"
                          style={{
                            background: code.startsWith('DEFICIT-') ? '#FEE2E2' : '#DCFCE7',
                            color: code.startsWith('DEFICIT-') ? '#991B1B' : '#166534',
                            textDecoration: 'none',
                          }}
                        >
                          {code}
                        </Link>
                      ))}
                      {ord.batchCodes.length === 0 && (
                        <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>—</span>
                      )}
                    </div>
                  </td>
                  <td style={{ fontSize: 12, textTransform: 'capitalize' }}>{ord.orderStatus}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
