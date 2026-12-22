'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Clock, Plus, Search, PackageCheck, Eye, CheckCircle, X, RefreshCw, Thermometer } from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '@/components/AppLayout';
import StatusBadge from '@/components/ui/StatusBadge';
import { matchesScope, useAuth } from '@/contexts/AuthContext';
import { clearTrackingClientCache, useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import { HounslowOrder } from '@/lib/tracking/types';
import { PurchaseOrder, formatDate, usePurchaseStore } from '../components/purchaseStore';
import ReceiveOrderPanel from '../components/ReceiveOrderPanel';
import OrderDetailPanel from '../components/OrderDetailPanel';

const CONDITION_OPTIONS = [
  'Good — Accept in full',
  'Short Delivery — Partial Accept',
  'Damaged / Compromised',
  'Rejected — Out of Temp',
];

function nowHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function PendingOrdersPage() {
  const { user, lockedRestaurant, selectedRestaurantId } = useAuth();
  const { data, loading, refresh } = useHounslowTracking();
  const effectiveRestaurant =
    lockedRestaurant ||
    (selectedRestaurantId && selectedRestaurantId !== 'all' ? data?.restaurant?.name ?? null : null);
  const { orders: vendorOrders } = usePurchaseStore();

  const [search, setSearch] = useState('');
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [viewingAppOrder, setViewingAppOrder] = useState<HounslowOrder | null>(null);
  const [appReceiver, setAppReceiver] = useState('');
  const [appReceivedTime, setAppReceivedTime] = useState(nowHHMM);
  const [appVerifyLines, setAppVerifyLines] = useState<
    { receivedQty: number; acceptedQty: number; temperature: string; condition: string; notes: string }[]
  >([]);
  const [receiving, setReceiving] = useState<PurchaseOrder | null>(null);
  const [viewingVendorOrder, setViewingVendorOrder] = useState<PurchaseOrder | null>(null);

  const openVerifyAppOrder = (o: HounslowOrder) => {
    setViewingAppOrder(o);
    setAppReceiver(user?.name || o.restaurantName);
    setAppReceivedTime(nowHHMM());
    setAppVerifyLines(
      o.items.map((it) => ({
        receivedQty: it.quantity,
        acceptedQty: it.quantity,
        temperature: '',
        condition: CONDITION_OPTIONS[0],
        notes: '',
      }))
    );
  };

  const getOrderVendor = (o: HounslowOrder): string => {
    const vendors = new Set<string>();
    for (const line of o.items) {
      const menuMatch = (data?.menuCatalog ?? []).find(
        (m) =>
          (line.ckMappedItemId && m.ckMappedItemId === line.ckMappedItemId) ||
          m.title.trim().toLowerCase() === line.title.trim().toLowerCase()
      );
      const v = (menuMatch?.vendor || line.brand || '').trim();
      if (v) vendors.add(v);
    }
    if (vendors.size > 0) return Array.from(vendors).join(', ');
    return o.id.startsWith('MFCPU-') ? 'Madras Flavours Central Kitchen' : 'Madras Flavours';
  };

  const pendingAppOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.orders ?? [])
      .filter((o) => o.orderStatus.toLowerCase() === 'pending')
      .filter((o) => {
        if (!q) return true;
        return (
          o.id.toLowerCase().includes(q) ||
          o.restaurantName.toLowerCase().includes(q) ||
          getOrderVendor(o).toLowerCase().includes(q) ||
          o.batchCodes.some((c) => c.toLowerCase().includes(q)) ||
          o.items.some((it) => it.title.toLowerCase().includes(q))
        );
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.orders, data?.menuCatalog, search]);

  const pendingVendorPos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vendorOrders
      .filter((o) => o.status === 'pending' && matchesScope(effectiveRestaurant, o.restaurant))
      .filter((o) => {
        if (!q) return true;
        return (
          o.poNumber.toLowerCase().includes(q) ||
          o.vendor.toLowerCase().includes(q) ||
          o.invoiceNo.toLowerCase().includes(q)
        );
      });
  }, [vendorOrders, effectiveRestaurant, search]);

  const handleAcceptAppOrder = async (order: HounslowOrder, verified?: typeof appVerifyLines) => {
    if (verified) {
      if (!appReceiver.trim() || !appReceivedTime) {
        toast.error('Enter Received By and Time of Receipt');
        return;
      }
      const badNoteIdx = verified.findIndex(
        (v) => v.condition !== CONDITION_OPTIONS[0] && !v.notes.trim()
      );
      if (badNoteIdx !== -1) {
        toast.error(`Enter notes/reason for "${order.items[badNoteIdx]?.title}"`);
        return;
      }
    }

    setAcceptingId(order.id);
    try {
      const payload: Record<string, unknown> = { orderStatus: 'accepted' };
      if (verified && verified.length === order.items.length) {
        const updatedItems = order.items.map((it, idx) => {
          const v = verified[idx];
          return {
            title: it.title,
            brand: it.brand || 'Madras Flavours',
            units: it.units || 'Each',
            price: Number(it.price) || 0,
            quantity: Number(v.acceptedQty) || 0,
            receivedQty: Number(v.receivedQty) || 0,
            acceptedQty: Number(v.acceptedQty) || 0,
            temperature: v.temperature || '',
            condition: v.condition,
            notes: v.notes || '',
            ...(it.ckMappedItemId ? { ckMappedItemId: it.ckMappedItemId } : {}),
            ...(it.ckMappedPackingTypeId ? { ckMappedPackingTypeId: it.ckMappedPackingTypeId } : {}),
            ...(it.batchCodes.length > 0 ? { batchCodes: it.batchCodes } : {}),
            ...(it.batchAllocations.length > 0 ? { batchAllocations: it.batchAllocations } : {}),
          };
        });
        payload.items = updatedItems;
        payload.totalPrice = Number(
          updatedItems.reduce((s, it) => s + it.price * it.quantity, 0).toFixed(2)
        );
        payload.receiptDetails = {
          receivedBy: appReceiver.trim(),
          receivedTime: appReceivedTime,
          verifiedAt: new Date().toISOString(),
        };
      }

      const res = await fetch(`/api/invoices/${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to accept order');
      }
      toast.success(`Order ${order.id} accepted`, {
        description: `${order.items.length} items & Julian batch codes moved into Restaurant Inventory.`,
      });
      setViewingAppOrder(null);
      clearTrackingClientCache();
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to accept order');
    } finally {
      setAcceptingId(null);
    }
  };

  const totalAppValue = pendingAppOrders.reduce((s, o) => s + o.totalPrice, 0);
  const totalVendorValue = pendingVendorPos.reduce((s, o) => s + o.total, 0);

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <Clock size={22} style={{ color: 'var(--primary)' }} /> Pending Orders
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Incoming app orders &amp; supplier POs awaiting acceptance into Inventory (tracked by batch code)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn-secondary" style={{ padding: '8px 12px' }} onClick={() => void refresh()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync App Orders
          </button>
          <Link href="/purchase/create" className="btn-primary" style={{ padding: '8px 14px' }}>
            <Plus size={14} /> New Supplier PO
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="metric-card">
          <p className="label-text">Pending App Orders</p>
          <p className="metric-value" style={{ color: '#92400E' }}>{pendingAppOrders.length}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">App Orders Value</p>
          <p className="metric-value">£{totalAppValue.toFixed(2)}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Pending Supplier POs</p>
          <p className="metric-value">{pendingVendorPos.length}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Supplier PO Value</p>
          <p className="metric-value">£{totalVendorValue.toFixed(2)}</p>
        </div>
      </div>

      <div className="card mb-5">
        <div className="relative max-w-md">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
          <input
            className="input-field pl-9"
            placeholder="Search order ID, restaurant, vendor, item, or batch code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Incoming App Orders */}
      <div className="card p-0 overflow-hidden mb-6">
        <div className="px-5 py-3.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--border)' }}>
          <div>
            <h2 className="section-title">Incoming App Orders ({pendingAppOrders.length})</h2>
            <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
              Orders placed from the restaurant app — click Accept to assign Julian FIFO batch codes &amp; add to Inventory
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Order / Invoice ID</th>
                <th>Restaurant</th>
                <th>Vendor</th>
                <th>Date</th>
                <th>Items</th>
                <th>Batch Codes</th>
                <th className="text-right">Total</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && pendingAppOrders.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    Loading incoming app orders…
                  </td>
                </tr>
              ) : pendingAppOrders.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    No pending app orders right now.
                  </td>
                </tr>
              ) : (
                pendingAppOrders.map((o) => (
                  <tr key={o.id}>
                    <td className="font-mono font-semibold" style={{ fontSize: 12.5 }}>{o.id}</td>
                    <td style={{ fontSize: 13, fontWeight: 500 }}>{o.restaurantName}</td>
                    <td style={{ fontSize: 12.5 }}>{getOrderVendor(o)}</td>
                    <td style={{ fontSize: 12 }}>{o.createdAt.slice(0, 10)}</td>
                    <td style={{ fontSize: 12 }}>
                      <span className="font-semibold">{o.items.length}</span>{' '}
                      <span style={{ color: 'var(--muted-foreground)' }}>
                        ({o.items.slice(0, 2).map((i) => i.title).join(', ')}
                        {o.items.length > 2 ? ` +${o.items.length - 2}` : ''})
                      </span>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1 max-w-[200px]">
                        {o.batchCodes.length > 0 ? (
                          o.batchCodes.slice(0, 3).map((code) => (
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
                        ) : (
                          <span className="badge badge-neutral">On Accept (Julian FIFO)</span>
                        )}
                      </div>
                    </td>
                    <td className="text-right font-semibold tabular-nums">£{o.totalPrice.toFixed(2)}</td>
                    <td><StatusBadge variant="pending" label="Pending" dot /></td>
                    <td className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '4px 10px', fontSize: 11.5 }}
                          onClick={() => openVerifyAppOrder(o)}
                        >
                          <Eye size={12} /> View / Verify
                        </button>
                        <button
                          type="button"
                          disabled={acceptingId === o.id}
                          className="btn-primary"
                          style={{ padding: '4px 10px', fontSize: 11.5 }}
                          onClick={() => openVerifyAppOrder(o)}
                        >
                          <CheckCircle size={12} /> Accept &amp; Add Stock
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Supplier Purchase Orders awaiting GRN */}
      {pendingVendorPos.length > 0 && (
        <div className="card p-0 overflow-hidden">
          <div className="px-5 py-3.5 border-b" style={{ borderColor: 'var(--border)' }}>
            <h2 className="section-title">External Supplier POs Awaiting GRN ({pendingVendorPos.length})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>PO Number</th>
                  <th>Vendor</th>
                  <th>Invoice</th>
                  <th>Items</th>
                  <th>Order Total</th>
                  <th>Expected</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pendingVendorPos.map((o) => (
                  <tr key={o.id}>
                    <td><span className="font-mono font-semibold" style={{ fontSize: 12.5 }}>{o.poNumber}</span></td>
                    <td style={{ fontSize: 13 }}>{o.vendor}</td>
                    <td style={{ fontSize: 12 }}>{o.invoiceNo}</td>
                    <td style={{ fontSize: 12 }}>{o.lines.length}</td>
                    <td style={{ fontSize: 13, fontWeight: 600 }}>£{o.total.toFixed(2)}</td>
                    <td style={{ fontSize: 12 }}>{formatDate(o.expectedDate)}</td>
                    <td><StatusBadge variant="pending" label="Awaiting Delivery" dot /></td>
                    <td>
                      <div className="flex items-center gap-2">
                        <button type="button" className="btn-secondary" style={{ padding: '4px 10px', fontSize: 11 }} onClick={() => setViewingVendorOrder(o)}>
                          <Eye size={12} /> View
                        </button>
                        <button type="button" className="btn-primary" style={{ padding: '4px 10px', fontSize: 11 }} onClick={() => setReceiving(o)}>
                          <PackageCheck size={12} /> Received
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* App Order Verify Delivery & Accept Modal */}
      {viewingAppOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15,23,42,0.5)' }}
          onClick={() => setViewingAppOrder(null)}
        >
          <div className="card w-full max-w-3xl max-h-[88vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-4 pb-3 border-b" style={{ borderColor: 'var(--border)' }}>
              <div>
                <h2 className="section-title">Verify Delivery — {viewingAppOrder.id}</h2>
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                  {viewingAppOrder.restaurantName} · Placed {viewingAppOrder.createdAt.slice(0, 10)} · Total £{viewingAppOrder.totalPrice.toFixed(2)}
                </p>
              </div>
              <button type="button" className="btn-ghost" onClick={() => setViewingAppOrder(null)}><X size={16} /></button>
            </div>

            {/* Receipt Details */}
            <div className="mb-5 pb-4 border-b" style={{ borderColor: 'var(--border)' }}>
              <h3 style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>Receipt Details</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="label-text block mb-1">Received By *</label>
                  <input
                    className="input-field"
                    placeholder="Your name"
                    value={appReceiver}
                    onChange={(e) => setAppReceiver(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label-text block mb-1">Time of Receipt *</label>
                  <input
                    type="time"
                    className="input-field"
                    value={appReceivedTime}
                    onChange={(e) => setAppReceivedTime(e.target.value)}
                  />
                </div>
              </div>
            </div>

            {/* Verify Each Item */}
            <div className="flex items-center justify-between mb-3">
              <h3 style={{ fontSize: 13.5, fontWeight: 700 }}>Verify Each Item ({viewingAppOrder.items.length})</h3>
              <span className="badge badge-warning">Julian FIFO Verification</span>
            </div>

            <div className="space-y-3 mb-5">
              {viewingAppOrder.items.map((it, idx) => {
                const v = appVerifyLines[idx] ?? {
                  receivedQty: it.quantity,
                  acceptedQty: it.quantity,
                  temperature: '',
                  condition: CONDITION_OPTIONS[0],
                  notes: '',
                };
                const needsNotes = v.condition !== CONDITION_OPTIONS[0];
                const updateLine = (patch: Partial<typeof v>) =>
                  setAppVerifyLines((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, ...patch } : row))
                  );

                return (
                  <div key={idx} className="rounded-lg border p-3.5" style={{ borderColor: 'var(--border)', background: '#FAFAFA' }}>
                    <div className="flex items-start justify-between gap-2 mb-2.5">
                      <div>
                        <div className="font-semibold" style={{ fontSize: 13.5 }}>{it.title}</div>
                        <div className="flex flex-wrap items-center gap-2 mt-1">
                          {it.batchCodes.length > 0 ? (
                            it.batchCodes.map((c) => (
                              <span key={c} className="rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold" style={{ background: '#FEE2E2', color: '#991B1B' }}>
                                {c}
                              </span>
                            ))
                          ) : (
                            <span className="rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold" style={{ background: '#FEF3C7', color: '#92400E' }}>
                              Julian FIFO on accept
                            </span>
                          )}
                          <span style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>
                            Expected: <strong>{it.quantity} {it.units}</strong> · £{it.price.toFixed(2)}/{it.units}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="label-text block mb-1">Received Qty ({it.units}) *</label>
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          className="input-field"
                          value={v.receivedQty}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            updateLine({ receivedQty: val, acceptedQty: val });
                          }}
                        />
                      </div>
                      <div>
                        <label className="label-text block mb-1">Accepted Qty ({it.units}) *</label>
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          className="input-field"
                          value={v.acceptedQty}
                          onChange={(e) => updateLine({ acceptedQty: Number(e.target.value) })}
                        />
                      </div>
                      <div>
                        <label className="label-text flex items-center gap-1 mb-1">
                          <Thermometer size={12} /> Temperature (°C)
                        </label>
                        <input
                          type="text"
                          className="input-field"
                          placeholder="e.g. 4°C"
                          value={v.temperature}
                          onChange={(e) => updateLine({ temperature: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="label-text block mb-1">Condition *</label>
                        <select
                          className="input-field"
                          value={v.condition}
                          onChange={(e) => updateLine({ condition: e.target.value })}
                        >
                          {CONDITION_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label className="label-text block mb-1">
                          Notes / Reason {needsNotes ? '*' : '(required if condition ≠ Good)'}
                        </label>
                        <input
                          type="text"
                          className="input-field"
                          placeholder="e.g. 2 kg short — vehicle capacity issue"
                          value={v.notes}
                          onChange={(e) => updateLine({ notes: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setViewingAppOrder(null)}>Cancel</button>
              <button
                type="button"
                disabled={acceptingId === viewingAppOrder.id}
                className="btn-primary"
                onClick={() => void handleAcceptAppOrder(viewingAppOrder, appVerifyLines)}
              >
                <CheckCircle size={14} /> {acceptingId === viewingAppOrder.id ? 'Posting…' : 'Verify & Accept — Add Stock'}
              </button>
            </div>
          </div>
        </div>
      )}

      {receiving && (
        <ReceiveOrderPanel order={receiving} receivedBy={user?.name ?? 'Restaurant Manager'} onClose={() => setReceiving(null)} />
      )}
      {viewingVendorOrder && <OrderDetailPanel order={viewingVendorOrder} onClose={() => setViewingVendorOrder(null)} />}
    </AppLayout>
  );
}
