'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Search, RefreshCw, Plus, CheckCircle2, X, Save, Truck } from 'lucide-react';
import { toast } from 'sonner';
import StatusBadge from '@/components/ui/StatusBadge';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';

function mapStatusVariant(status: string): 'delivered' | 'in-transit' | 'draft' | 'cancelled' {
  const s = status.toLowerCase();
  if (s === 'delivered') return 'delivered';
  if (s === 'dispatched' || s === 'in-transit' || s === 'in_transit') return 'in-transit';
  if (s === 'cancelled') return 'cancelled';
  return 'draft';
}

interface DispatchLineDraft {
  batchId: string;
  batchCode: string;
  productName: string;
  quantityDispatched: number;
  unit: string;
  expiryDate: string;
}

export default function DispatchManagementContent() {
  const { data, loading, error, refresh } = useHounslowTracking();
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const [destination, setDestination] = useState('');
  const [driverName, setDriverName] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [temperatureAtDispatch, setTemperatureAtDispatch] = useState('4°C');
  const [selectedBatchUid, setSelectedBatchUid] = useState('');
  const [dispatchQty, setDispatchQty] = useState(5);
  const [lines, setLines] = useState<DispatchLineDraft[]>([]);

  const dispatches = data?.dispatches ?? [];
  const restaurants = (data?.restaurants ?? []).filter((r) => !r.isCentralKitchen);
  const availableBatches = useMemo(
    () => (data?.batches ?? []).filter((b) => b.qtyRemaining > 0 && b.status !== 'cancelled'),
    [data?.batches]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return dispatches;
    return dispatches.filter(
      (d) =>
        d.dispatchCode.toLowerCase().includes(q) ||
        d.destination.toLowerCase().includes(q) ||
        d.items.some((i) => i.batchCode.toLowerCase().includes(q) || i.productName.toLowerCase().includes(q))
    );
  }, [dispatches, search]);

  const addBatchLine = () => {
    const batch = availableBatches.find((b) => b.uid === selectedBatchUid) ?? availableBatches[0];
    if (!batch) {
      toast.error('Select an available batch');
      return;
    }
    setLines((prev) => [
      ...prev,
      {
        batchId: batch.batchId,
        batchCode: batch.batchCode,
        productName: batch.itemName,
        quantityDispatched: dispatchQty > 0 ? dispatchQty : 1,
        unit: batch.unit,
        expiryDate: batch.expiryDate || '',
      },
    ]);
  };

  const handleCreateDispatch = async () => {
    const dest = destination || restaurants[0]?.name || '';
    if (!dest) {
      toast.error('Select a destination restaurant');
      return;
    }
    if (lines.length === 0) {
      toast.error('Add at least one batch item to dispatch');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/dispatches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          destination: dest,
          driverName,
          vehicleNumber,
          temperatureAtDispatch,
          status: 'Dispatched',
          items: lines,
        }),
      });
      if (!res.ok) throw new Error('Failed to create dispatch');
      const json = (await res.json()) as { dispatchCode?: string };
      toast.success(`Dispatch ${json.dispatchCode || ''} created for ${dest}`);
      setCreateOpen(false);
      setLines([]);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to create dispatch');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkDelivered = async (id: string) => {
    setUpdatingId(id);
    try {
      const res = await fetch(`/api/dispatches/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Delivered' }),
      });
      if (!res.ok) throw new Error('Failed to update dispatch');
      toast.success('Dispatch marked Delivered');
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to update dispatch');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title">Dispatch Management</h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 3 }}>
            Live Central Kitchen dispatch manifests with batch codes &amp; delivery tracking
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-secondary" style={{ padding: '8px 12px' }} onClick={() => void refresh()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync Live Data
          </button>
          <button
            className="btn-primary"
            style={{ padding: '8px 14px' }}
            onClick={() => {
              if (!destination && restaurants[0]) setDestination(restaurants[0].name);
              if (!selectedBatchUid && availableBatches[0]) setSelectedBatchUid(availableBatches[0].uid);
              setCreateOpen(true);
            }}
          >
            <Plus size={14} /> Create Dispatch
          </button>
        </div>
      </div>

      {error && (
        <div className="card mb-5" style={{ borderColor: '#FECACA', background: '#FEF2F2', color: '#991B1B', fontSize: 13 }}>
          {error}
        </div>
      )}

      <div className="card mb-5">
        <div className="relative max-w-md">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
          <input
            className="input-field pl-9"
            placeholder="Search dispatch code, destination, or batch code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Dispatch Code</th>
                <th>Destination</th>
                <th>Date</th>
                <th>Items &amp; Batch Codes</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {loading && dispatches.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    Loading dispatches…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    No dispatch records found.
                  </td>
                </tr>
              ) : (
                filtered.map((d) => (
                  <tr key={d.id}>
                    <td className="font-mono font-semibold" style={{ fontSize: 12.5 }}>{d.dispatchCode}</td>
                    <td style={{ fontSize: 13 }}>{d.destination}</td>
                    <td style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{d.createdAt.slice(0, 10)}</td>
                    <td>
                      <div className="flex flex-wrap gap-1.5">
                        {d.items.map((it, idx) => (
                          <Link
                            key={`${d.id}-${idx}`}
                            href={`/batch-genealogy?batch=${encodeURIComponent(it.batchCode)}`}
                            className="rounded px-2 py-0.5 text-[11px] font-mono"
                            style={{ background: '#DCFCE7', color: '#166534', textDecoration: 'none' }}
                          >
                            {it.productName} · {it.batchCode} ({it.quantityDispatched} {it.unit})
                          </Link>
                        ))}
                      </div>
                    </td>
                    <td>
                      <StatusBadge variant={mapStatusVariant(d.status)} label={d.status} dot />
                    </td>
                    <td>
                      {d.status.toLowerCase() !== 'delivered' && (
                        <button
                          type="button"
                          className="btn-secondary"
                          style={{ padding: '4px 10px', fontSize: 11.5 }}
                          disabled={updatingId === d.id}
                          onClick={() => void handleMarkDelivered(d.id)}
                        >
                          <CheckCircle2 size={12} /> {updatingId === d.id ? '...' : 'Mark Delivered'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15, 23, 42, 0.5)' }}
          onClick={() => setCreateOpen(false)}
        >
          <div className="card w-full max-w-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="section-title flex items-center gap-2">
                <Truck size={18} style={{ color: 'var(--primary)' }} /> Create Dispatch Manifest
              </h2>
              <button type="button" className="btn-ghost" onClick={() => setCreateOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="label-text block mb-1">Destination Restaurant *</label>
                <select className="input-field" value={destination} onChange={(e) => setDestination(e.target.value)}>
                  {restaurants.map((r) => (
                    <option key={r.id} value={r.name}>{r.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="label-text block mb-1">Driver</label>
                  <input className="input-field" value={driverName} onChange={(e) => setDriverName(e.target.value)} placeholder="Driver name" />
                </div>
                <div>
                  <label className="label-text block mb-1">Vehicle Reg</label>
                  <input className="input-field" value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} placeholder="Van #" />
                </div>
                <div>
                  <label className="label-text block mb-1">Dispatch Temp</label>
                  <input className="input-field" value={temperatureAtDispatch} onChange={(e) => setTemperatureAtDispatch(e.target.value)} />
                </div>
              </div>

              <div className="p-3 rounded-lg" style={{ backgroundColor: '#F9FAFB', border: '1px solid var(--border)' }}>
                <label className="label-text block mb-1.5">Add Batch to Manifest</label>
                <div className="flex gap-2">
                  <select className="input-field flex-1" value={selectedBatchUid} onChange={(e) => setSelectedBatchUid(e.target.value)}>
                    {availableBatches.map((b) => (
                      <option key={b.uid} value={b.uid}>
                        {b.batchCode} · {b.itemName} ({b.qtyRemaining} {b.unit} left)
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0.5}
                    step={0.5}
                    className="input-field"
                    style={{ width: 85 }}
                    value={dispatchQty}
                    onChange={(e) => setDispatchQty(Number(e.target.value))}
                  />
                  <button type="button" className="btn-secondary shrink-0" onClick={addBatchLine}>
                    <Plus size={14} /> Add
                  </button>
                </div>
                {lines.length > 0 && (
                  <div className="mt-3 space-y-1.5">
                    {lines.map((l, i) => (
                      <div key={i} className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded bg-white border" style={{ borderColor: 'var(--border)' }}>
                        <span><strong>{l.productName}</strong> · <span className="font-mono">{l.batchCode}</span> · {l.quantityDispatched} {l.unit}</span>
                        <button type="button" className="btn-ghost p-1" onClick={() => setLines((prev) => prev.filter((_, idx) => idx !== i))}>
                          <X size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={submitting} onClick={() => void handleCreateDispatch()}>
                <Save size={14} /> {submitting ? 'Dispatching...' : 'Confirm Dispatch'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
