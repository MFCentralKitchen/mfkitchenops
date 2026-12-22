'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { History, Plus, Search, Eye, RefreshCw } from 'lucide-react';
import AppLayout from '@/components/AppLayout';
import StatusBadge from '@/components/ui/StatusBadge';
import { matchesScope, useAuth } from '@/contexts/AuthContext';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import { PurchaseOrder, SUPPLIERS, formatDate, usePurchaseStore } from '../components/purchaseStore';
import OrderDetailPanel from '../components/OrderDetailPanel';

export default function PurchaseHistoryPage() {
  const { lockedRestaurant, selectedRestaurantId } = useAuth();
  const { data, loading, refresh } = useHounslowTracking();
  const effectiveRestaurant =
    lockedRestaurant ||
    (selectedRestaurantId && selectedRestaurantId !== 'all' ? data?.restaurant?.name ?? null : null);
  const { orders: vendorOrders } = usePurchaseStore();

  const [activeTab, setActiveTab] = useState<'app' | 'vendor'>('app');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('All');
  const [vendor, setVendor] = useState('All');
  const [viewingVendor, setViewingVendor] = useState<PurchaseOrder | null>(null);

  const appOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.orders ?? []).filter((o) => {
      const matchSearch =
        !q ||
        o.id.toLowerCase().includes(q) ||
        o.restaurantName.toLowerCase().includes(q) ||
        o.batchCodes.some((c) => c.toLowerCase().includes(q)) ||
        o.items.some((i) => i.title.toLowerCase().includes(q));
      const matchStatus = status === 'All' || o.orderStatus.toLowerCase() === status.toLowerCase();
      return matchSearch && matchStatus;
    });
  }, [data?.orders, search, status]);

  const scopedVendor = useMemo(
    () => vendorOrders.filter((o) => matchesScope(effectiveRestaurant, o.restaurant)),
    [vendorOrders, effectiveRestaurant]
  );

  const filteredVendor = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedVendor.filter((o) => {
      const matchSearch =
        !q ||
        o.poNumber.toLowerCase().includes(q) ||
        o.vendor.toLowerCase().includes(q) ||
        (o.grnNumber ?? '').toLowerCase().includes(q) ||
        o.lines.some((l) => l.name.toLowerCase().includes(q));
      const matchStatus = status === 'All' || o.status === status;
      const matchVendor = vendor === 'All' || o.vendor === vendor;
      return matchSearch && matchStatus && matchVendor;
    });
  }, [scopedVendor, search, status, vendor]);

  const acceptedAppOrders = appOrders.filter((o) =>
    ['accepted', 'shipped', 'delivered', 'received', 'completed'].includes(o.orderStatus.toLowerCase())
  );
  const pendingAppCount = appOrders.filter((o) => o.orderStatus.toLowerCase() === 'pending').length;
  const totalAppValue = acceptedAppOrders.reduce((s, o) => s + o.totalPrice, 0);

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <History size={22} style={{ color: 'var(--primary)' }} /> Order &amp; Purchase History
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Accepted &amp; historical App Orders with batch codes, plus external supplier purchase orders
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn-secondary" style={{ padding: '8px 12px' }} onClick={() => void refresh()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync
          </button>
          <Link href="/purchase/create" className="btn-primary" style={{ padding: '8px 14px' }}>
            <Plus size={14} /> New Supplier PO
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="metric-card">
          <p className="label-text">App Orders (Total)</p>
          <p className="metric-value">{appOrders.length}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Accepted Orders</p>
          <p className="metric-value" style={{ color: '#166534' }}>{acceptedAppOrders.length}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Pending Orders</p>
          <p className="metric-value" style={{ color: '#92400E' }}>{pendingAppCount}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Accepted Order Value</p>
          <p className="metric-value">£{totalAppValue.toFixed(2)}</p>
        </div>
      </div>

      <div className="flex gap-1 mb-5 p-1 rounded-lg" style={{ background: 'var(--card)', width: 'fit-content', border: '1px solid var(--border)' }}>
        <button
          type="button"
          onClick={() => setActiveTab('app')}
          style={{
            padding: '7px 16px',
            borderRadius: 6,
            fontSize: 13,
            fontWeight: 600,
            border: 'none',
            cursor: 'pointer',
            background: activeTab === 'app' ? 'var(--primary)' : 'transparent',
            color: activeTab === 'app' ? 'white' : 'var(--muted-foreground)',
          }}
        >
          App Orders ({appOrders.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('vendor')}
          style={{
            padding: '7px 16px',
            borderRadius: 6,
            fontSize: 13,
            fontWeight: 600,
            border: 'none',
            cursor: 'pointer',
            background: activeTab === 'vendor' ? 'var(--primary)' : 'transparent',
            color: activeTab === 'vendor' ? 'white' : 'var(--muted-foreground)',
          }}
        >
          Supplier POs ({filteredVendor.length})
        </button>
      </div>

      <div className="card mb-5 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
          <input
            className="input-field pl-9"
            placeholder="Search order ID, restaurant, batch code, or item..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="input-field" style={{ width: 160 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="All">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="accepted">Accepted</option>
          <option value="delivered">Delivered</option>
          <option value="received">Received</option>
        </select>
        {activeTab === 'vendor' && (
          <select className="input-field" style={{ width: 180 }} value={vendor} onChange={(e) => setVendor(e.target.value)}>
            <option value="All">All Vendors</option>
            {SUPPLIERS.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        )}
      </div>

      {activeTab === 'app' ? (
        <div className="card p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Order / Invoice ID</th>
                  <th>Restaurant</th>
                  <th>Items</th>
                  <th>Batch Codes</th>
                  <th className="text-right">Total</th>
                  <th>Status</th>
                  <th>Date</th>
                  <th>Trace</th>
                </tr>
              </thead>
              <tbody>
                {appOrders.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                      No app orders found.
                    </td>
                  </tr>
                ) : (
                  appOrders.map((o) => {
                    const isDone = ['accepted', 'shipped', 'delivered', 'received', 'completed'].includes(o.orderStatus.toLowerCase());
                    return (
                      <tr key={o.id}>
                        <td className="font-mono font-semibold" style={{ fontSize: 12.5 }}>{o.id}</td>
                        <td style={{ fontSize: 13 }}>{o.restaurantName}</td>
                        <td style={{ fontSize: 12 }}>
                          {o.items.length} item{o.items.length === 1 ? '' : 's'}
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1 max-w-[210px]">
                            {o.batchCodes.length > 0 ? (
                              o.batchCodes.slice(0, 3).map((code) => (
                                <Link
                                  key={code}
                                  href={`/batch-genealogy?batch=${encodeURIComponent(code)}`}
                                  className="rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold"
                                  style={{ background: '#DCFCE7', color: '#166534', textDecoration: 'none' }}
                                >
                                  {code}
                                </Link>
                              ))
                            ) : (
                              <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>—</span>
                            )}
                          </div>
                        </td>
                        <td className="text-right font-semibold tabular-nums">£{o.totalPrice.toFixed(2)}</td>
                        <td>
                          <StatusBadge variant={isDone ? 'completed' : 'pending'} label={o.orderStatus} dot />
                        </td>
                        <td style={{ fontSize: 12 }}>{formatDate(o.createdAt)}</td>
                        <td>
                          <Link
                            href={`/product-journey?order=${encodeURIComponent(o.id)}`}
                            className="text-xs font-semibold"
                            style={{ color: 'var(--primary)', textDecoration: 'none' }}
                          >
                            Journey
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="card p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>PO Number</th>
                  <th>Vendor</th>
                  <th>Items</th>
                  <th>Order Total</th>
                  <th>Status</th>
                  <th>GRN No</th>
                  <th>Created</th>
                  <th>Received</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredVendor.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                      No supplier purchase orders found.
                    </td>
                  </tr>
                ) : (
                  filteredVendor.map((o) => (
                    <tr key={o.id}>
                      <td><span className="font-mono font-semibold" style={{ fontSize: 12.5 }}>{o.poNumber}</span></td>
                      <td style={{ fontSize: 13 }}>{o.vendor}</td>
                      <td style={{ fontSize: 12 }}>{o.lines.length}</td>
                      <td style={{ fontSize: 13, fontWeight: 600 }}>£{o.total.toFixed(2)}</td>
                      <td>
                        <StatusBadge
                          variant={o.status === 'received' ? 'completed' : 'pending'}
                          label={o.status === 'received' ? 'Received' : 'Pending'}
                          dot
                        />
                      </td>
                      <td style={{ fontSize: 12 }} className="font-mono">{o.grnNumber ?? '—'}</td>
                      <td style={{ fontSize: 12 }}>{formatDate(o.createdAt)}</td>
                      <td style={{ fontSize: 12 }}>{o.receivedAt ? formatDate(o.receivedAt) : '—'}</td>
                      <td>
                        <button type="button" className="btn-secondary" style={{ padding: '4px 10px', fontSize: 11 }} onClick={() => setViewingVendor(o)}>
                          <Eye size={12} /> View
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {viewingVendor && <OrderDetailPanel order={viewingVendor} onClose={() => setViewingVendor(null)} />}
    </AppLayout>
  );
}
