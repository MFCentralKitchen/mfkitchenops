'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import AppLayout from '@/components/AppLayout';
import { Search, RefreshCw, Plus, X, Save } from 'lucide-react';
import { toast } from 'sonner';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';

const WASTE_REASONS = ['Expired / Past Use-By', 'Spoilage / Temperature', 'Prep Trim / Cooking Loss', 'Damaged Packaging', 'Overproduction', 'Other'];

export default function WastagePage() {
  const { data, loading, error, refresh } = useHounslowTracking();
  const [search, setSearch] = useState('');
  const [reasonFilter, setReasonFilter] = useState('All');
  const [recordOpen, setRecordOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    sourceItemId: '',
    itemName: '',
    wastedQuantity: 1,
    unit: 'kg',
    estimatedValue: 0,
    reason: WASTE_REASONS[0],
    description: '',
    date: new Date().toISOString().slice(0, 10),
  });

  const handleSelectItem = (itemId: string) => {
    const inv = (data?.inventory ?? []).find((i) => i.id === itemId);
    if (!inv) {
      setForm((f) => ({ ...f, sourceItemId: '', itemName: '' }));
      return;
    }
    const unitCost = inv.costPerUnit > 0 ? inv.costPerUnit : inv.sellingPrice;
    setForm((f) => ({
      ...f,
      sourceItemId: inv.ckItemId || inv.id,
      itemName: inv.name,
      unit: inv.unit || 'kg',
      estimatedValue: Number((f.wastedQuantity * unitCost).toFixed(2)),
    }));
  };

  const handleRecordWastage = async () => {
    if (!form.itemName.trim()) {
      toast.error('Enter or select an item name');
      return;
    }
    if (!(form.wastedQuantity > 0)) {
      toast.error('Enter wasted quantity > 0');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/wastage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          userId: data?.restaurant?.id && data.restaurant.id !== 'all' ? data.restaurant.id : undefined,
        }),
      });
      if (!res.ok) throw new Error('Failed to record wastage');
      await refresh();
      toast.success(`Wastage logged for ${form.itemName}`);
      setRecordOpen(false);
      setForm({
        sourceItemId: '',
        itemName: '',
        wastedQuantity: 1,
        unit: 'kg',
        estimatedValue: 0,
        reason: WASTE_REASONS[0],
        description: '',
        date: new Date().toISOString().slice(0, 10),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to log wastage');
    } finally {
      setSaving(false);
    }
  };

  const wastageData = data?.wastage ?? [];

  const reasons = useMemo(
    () => ['All', ...Array.from(new Set(wastageData.map((w) => w.reason)))],
    [wastageData]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return wastageData.filter((w) => {
      const matchSearch =
        !q ||
        w.itemName.toLowerCase().includes(q) ||
        w.userName.toLowerCase().includes(q) ||
        w.linkedBatchCodes.some((c) => c.toLowerCase().includes(q));
      const matchReason = reasonFilter === 'All' || w.reason === reasonFilter;
      return matchSearch && matchReason;
    });
  }, [wastageData, search, reasonFilter]);

  const totalWastageCost = filtered.reduce((s, w) => s + w.estimatedValue, 0);
  const linkedCount = wastageData.filter((w) => w.linkedBatchCodes.length > 0).length;

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title">Wastage · {data?.restaurant.name ?? 'All Restaurants'}</h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Live wastage records for {data?.restaurant.name ?? 'All Restaurants'} linked to Central Kitchen batch codes
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-secondary" style={{ padding: '8px 12px' }} onClick={() => void refresh()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync Live Data
          </button>
          <button className="btn-primary" style={{ padding: '8px 14px' }} onClick={() => setRecordOpen(true)}>
            <Plus size={14} /> Record Wastage
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="metric-card">
          <p className="label-text">Total Records</p>
          <p className="metric-value">{wastageData.length}</p>
        </div>
        <div className="metric-card-alert">
          <p className="label-text">Total Wastage Value</p>
          <p className="metric-value" style={{ color: '#991B1B' }}>
            £{wastageData.reduce((s, w) => s + w.estimatedValue, 0).toFixed(2)}
          </p>
        </div>
        <div className="metric-card">
          <p className="label-text">Filtered Value</p>
          <p className="metric-value">£{totalWastageCost.toFixed(2)}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Batch-Linked Records</p>
          <p className="metric-value" style={{ color: '#166534' }}>{linkedCount}</p>
        </div>
      </div>

      {error && (
        <div className="card mb-5" style={{ borderColor: '#FECACA', background: '#FEF2F2', color: '#991B1B', fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* Filters */}
      <div className="card mb-5 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
          <input
            className="input-field pl-9"
            placeholder="Search item, staff, or batch code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="input-field" style={{ width: 200 }} value={reasonFilter} onChange={(e) => setReasonFilter(e.target.value)}>
          {reasons.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Restaurant</th>
                <th>Item</th>
                <th>Qty</th>
                <th>Est. Value</th>
                <th>Reason</th>
                <th>Logged By</th>
                <th>Linked Batch Codes</th>
              </tr>
            </thead>
            <tbody>
              {loading && wastageData.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    Loading {data?.restaurant?.name ?? 'restaurant'} wastage records…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    No wastage records matched your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((w) => (
                  <tr key={w.id}>
                    <td style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{w.date}</td>
                    <td style={{ fontSize: 12, fontWeight: 500 }}>{w.restaurantName}</td>
                    <td>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{w.itemName}</div>
                      <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{w.itemType}</div>
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      {w.quantity} {w.unit}
                    </td>
                    <td style={{ fontSize: 13, fontWeight: 700, color: '#991B1B' }}>
                      £{w.estimatedValue.toFixed(2)}
                    </td>
                    <td style={{ fontSize: 12 }}>{w.reason}</td>
                    <td style={{ fontSize: 12 }}>{w.userName}</td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {w.linkedBatchCodes.length === 0 ? (
                          <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>—</span>
                        ) : (
                          w.linkedBatchCodes.slice(0, 3).map((code) => (
                            <Link
                              key={code}
                              href={`/batch-genealogy?batch=${encodeURIComponent(code)}`}
                              className="rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold"
                              style={{ background: '#DCFCE7', color: '#166534', textDecoration: 'none' }}
                            >
                              {code}
                            </Link>
                          ))
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {recordOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15, 23, 42, 0.5)' }}
          onClick={() => setRecordOpen(false)}
        >
          <div className="card w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="section-title">Record Wastage Incident</h2>
              <button type="button" className="btn-ghost" onClick={() => setRecordOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="label-text block mb-1">Link to Live Inventory SKU (optional)</label>
                <select
                  className="input-field"
                  value={(data?.inventory ?? []).find((i) => (i.ckItemId || i.id) === form.sourceItemId)?.id || ''}
                  onChange={(e) => handleSelectItem(e.target.value)}
                >
                  <option value="">-- Custom / Manual Item --</option>
                  {(data?.inventory ?? []).map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.name} ({inv.sku})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text block mb-1">Item Name *</label>
                <input
                  type="text"
                  className="input-field"
                  value={form.itemName}
                  onChange={(e) => setForm({ ...form, itemName: e.target.value })}
                  placeholder="e.g. Dosa Batter"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="label-text block mb-1">Quantity *</label>
                  <input
                    type="number"
                    min={0.1}
                    step={0.1}
                    className="input-field"
                    value={form.wastedQuantity}
                    onChange={(e) => setForm({ ...form, wastedQuantity: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <label className="label-text block mb-1">Unit</label>
                  <input
                    type="text"
                    className="input-field"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label-text block mb-1">Est. Value (£)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    className="input-field"
                    value={form.estimatedValue}
                    onChange={(e) => setForm({ ...form, estimatedValue: Number(e.target.value) })}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text block mb-1">Reason</label>
                  <select
                    className="input-field"
                    value={form.reason}
                    onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  >
                    {WASTE_REASONS.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-text block mb-1">Date</label>
                  <input
                    type="date"
                    className="input-field"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                  />
                </div>
              </div>
              <div>
                <label className="label-text block mb-1">Notes</label>
                <input
                  type="text"
                  className="input-field"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Optional batch note or reason detail"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn-secondary" onClick={() => setRecordOpen(false)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={saving} onClick={() => void handleRecordWastage()}>
                <Save size={14} /> {saving ? 'Saving...' : 'Submit Wastage'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
