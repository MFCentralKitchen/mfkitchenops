'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Search, RefreshCw, Zap, AlertTriangle, CheckCircle } from 'lucide-react';
import { toast } from 'sonner';
import StatusBadge from '@/components/ui/StatusBadge';
import EPOSOrderDetailPanel from './EPOSOrderDetailPanel';
import EPOSLiveStream from './EPOSLiveStream';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import { HounslowOrder } from '@/lib/tracking/types';

function mapStatusVariant(status: string): 'completed' | 'processing' | 'pending' | 'delivered' | 'cancelled' {
  const s = status.toLowerCase();
  if (s === 'delivered' || s === 'received' || s === 'completed') return 'delivered';
  if (s === 'accepted' || s === 'processing' || s === 'shipped') return 'processing';
  if (s === 'cancelled') return 'cancelled';
  return 'pending';
}

const statusOptions = ['All', 'pending', 'accepted', 'shipped', 'delivered', 'received', 'cancelled'];

export default function EPOSOrdersContent() {
  const { data, loading, error, refresh } = useHounslowTracking();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [batchFilter, setBatchFilter] = useState<'all' | 'with_batches' | 'deficit'>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [showStream, setShowStream] = useState(true);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);

  const orders = data?.orders ?? [];
  const selectedOrder: HounslowOrder | null = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? null,
    [orders, selectedOrderId]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      const matchSearch =
        !q ||
        o.id.toLowerCase().includes(q) ||
        o.restaurantName.toLowerCase().includes(q) ||
        o.batchCodes.some((c) => c.toLowerCase().includes(q)) ||
        o.items.some((l) => l.title.toLowerCase().includes(q));
      const matchStatus = statusFilter === 'All' || o.orderStatus.toLowerCase() === statusFilter;
      const matchBatch =
        batchFilter === 'all' ||
        (batchFilter === 'with_batches' && o.batchCodes.length > 0) ||
        (batchFilter === 'deficit' && o.hasDeficit);
      return matchSearch && matchStatus && matchBatch;
    });
  }, [orders, search, statusFilter, batchFilter]);

  const handleAcceptOrder = async (ord: HounslowOrder) => {
    setAcceptingId(ord.id);
    try {
      const res = await fetch(`/api/invoices/${encodeURIComponent(ord.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderStatus: 'accepted' }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to accept order');
      }
      toast.success(`Order ${ord.id} accepted`, {
        description: `${ord.items.length} items & batch codes synced into Restaurant Inventory.`,
      });
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to accept order');
    } finally {
      setAcceptingId(null);
    }
  };

  const totalSales = orders.reduce((s, o) => s + o.totalPrice, 0);
  const pendingCount = orders.filter((o) => o.orderStatus.toLowerCase() === 'pending').length;
  const acceptedCount = orders.filter((o) =>
    ['accepted', 'shipped', 'delivered', 'received'].includes(o.orderStatus.toLowerCase())
  ).length;
  const deficitCount = orders.filter((o) => o.hasDeficit).length;

  const summaryStats = [
    { id: 'ord-sum-1', label: 'Total Orders', value: String(orders.length), color: 'var(--foreground)' },
    { id: 'ord-sum-2', label: 'Pending Acceptance', value: String(pendingCount), color: '#92400E' },
    { id: 'ord-sum-3', label: 'Accepted -> Inventory', value: String(acceptedCount), color: '#166534' },
    { id: 'ord-sum-4', label: 'Total Order Value', value: `£${totalSales.toFixed(2)}`, color: '#166534' },
    { id: 'ord-sum-5', label: 'Orders with Deficit', value: String(deficitCount), color: deficitCount > 0 ? '#991B1B' : 'var(--foreground)' },
  ];

  return (
    <>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title">Orders &amp; Batch Tracking · {data?.restaurant.name ?? 'All Restaurants'}</h1>
          <div className="flex items-center gap-2 mt-1">
            <span className="live-pulse" />
            <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)' }}>
              Accept pending orders to post items &amp; batch codes into Inventory · Edit items, units &amp; prices live
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="btn-secondary"
            style={{ padding: '8px 12px' }}
            onClick={() => setShowStream(!showStream)}
          >
            <Zap size={14} />
            {showStream ? 'Hide' : 'Show'} Feed
          </button>
          <button className="btn-primary" style={{ padding: '8px 12px' }} onClick={() => void refresh()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Sync Orders
          </button>
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 mb-6">
        {summaryStats.map((s) => (
          <div key={s.id} className={s.id === 'ord-sum-5' && deficitCount > 0 ? 'metric-card-alert' : 'metric-card'}>
            <p className="label-text" style={{ fontSize: 11 }}>{s.label}</p>
            <p className="metric-value mt-1" style={{ fontSize: 20, color: s.color }}>{s.value}</p>
          </div>
        ))}
      </div>

      {error && (
        <div className="card mb-5" style={{ borderColor: '#FECACA', background: '#FEF2F2', color: '#991B1B', fontSize: 13 }}>
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Main Table */}
        <div className={showStream ? 'xl:col-span-2 space-y-4' : 'xl:col-span-3 space-y-4'}>
          <div className="card-elevated" style={{ padding: '14px 16px' }}>
            <div className="flex items-center gap-3 flex-wrap">
              <div className="relative flex-1" style={{ minWidth: 220 }}>
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
                <input
                  type="text"
                  placeholder="Search order ID, restaurant, item, or batch code…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="input-field pl-9"
                  style={{ padding: '7px 12px 7px 36px', fontSize: 13 }}
                />
              </div>
              <select
                className="input-field"
                style={{ width: 150, padding: '7px 10px', fontSize: 12.5 }}
                value={batchFilter}
                onChange={(e) => setBatchFilter(e.target.value as typeof batchFilter)}
              >
                <option value="all">All Batches</option>
                <option value="with_batches">Has Batch Codes</option>
                <option value="deficit">Has Deficit</option>
              </select>
              <div className="flex gap-1.5 flex-wrap">
                {statusOptions.map((s) => (
                  <button
                    key={`eposf-${s}`}
                    onClick={() => setStatusFilter(s)}
                    className="rounded-full px-3 py-1 transition-colors"
                    style={{
                      fontSize: 11.5,
                      fontWeight: 500,
                      background: statusFilter === s ? 'var(--primary)' : 'var(--muted)',
                      color: statusFilter === s ? '#fff' : 'var(--muted-foreground)',
                      border: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    {s === 'All' ? 'All' : s.charAt(0).toUpperCase() + s.slice(1)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="card-elevated overflow-hidden">
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Order ID</th>
                    <th>Restaurant / Date</th>
                    <th>Items</th>
                    <th>Total</th>
                    <th>Batch Codes</th>
                    <th>Status / Action</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && orders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                        Loading orders…
                      </td>
                    </tr>
                  ) : filtered.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                        No orders matched your filters.
                      </td>
                    </tr>
                  ) : (
                    filtered.map((ord) => {
                      const isPending = ord.orderStatus.toLowerCase() === 'pending';
                      return (
                        <tr
                          key={ord.id}
                          className="cursor-pointer"
                          onClick={() => {
                            setSelectedOrderId(ord.id);
                            setDetailOpen(true);
                          }}
                        >
                          <td>
                            <div className="font-mono font-semibold" style={{ fontSize: 12 }}>
                              {ord.id}
                            </div>
                            <div style={{ fontSize: 11, color: ord.isBillPaid ? '#166534' : '#92400E' }}>
                              {ord.isBillPaid ? 'Paid' : 'Payment Pending'}
                            </div>
                          </td>
                          <td>
                            <div style={{ fontSize: 12.5, fontWeight: 500 }}>{ord.restaurantName}</div>
                            <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{ord.createdAt.slice(0, 10)}</div>
                          </td>
                          <td style={{ fontSize: 12.5 }}>{ord.items.length} items</td>
                          <td style={{ fontSize: 13, fontWeight: 700 }}>£{ord.totalPrice.toFixed(2)}</td>
                          <td onClick={(e) => e.stopPropagation()}>
                            <div className="flex flex-wrap gap-1 max-w-[200px]">
                              {ord.batchCodes.length === 0 ? (
                                <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>—</span>
                              ) : (
                                ord.batchCodes.slice(0, 3).map((code) => (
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
                                ))
                              )}
                              {ord.batchCodes.length > 3 && (
                                <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                                  +{ord.batchCodes.length - 3}
                                </span>
                              )}
                            </div>
                          </td>
                          <td onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center gap-2 flex-wrap">
                              <StatusBadge
                                variant={mapStatusVariant(ord.orderStatus)}
                                label={ord.orderStatus}
                                dot
                              />
                              {isPending && (
                                <button
                                  type="button"
                                  disabled={acceptingId === ord.id}
                                  onClick={() => void handleAcceptOrder(ord)}
                                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold border-0 cursor-pointer"
                                  style={{ background: '#DCFCE7', color: '#166534' }}
                                >
                                  <CheckCircle size={11} />
                                  {acceptingId === ord.id ? 'Accepting…' : 'Accept'}
                                </button>
                              )}
                              {ord.hasDeficit && (
                                <span title="Contains stock deficit batch allocation">
                                  <AlertTriangle size={13} style={{ color: '#991B1B' }} />
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Live Feed */}
        {showStream && (
          <div className="xl:col-span-1">
            <EPOSLiveStream
              events={data?.activityFeed ?? []}
              restaurantName={data?.restaurant?.name}
            />
          </div>
        )}
      </div>

      {selectedOrder && (
        <EPOSOrderDetailPanel
          order={selectedOrder}
          open={detailOpen}
          onClose={() => setDetailOpen(false)}
          onUpdated={refresh}
        />
      )}
    </>
  );
}
