'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Search, RefreshCw, ExternalLink, Plus, CheckCircle2, X, Save } from 'lucide-react';
import { toast } from 'sonner';
import StatusBadge from '@/components/ui/StatusBadge';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';

function statusVariant(status: string): 'completed' | 'in-progress' | 'draft' | 'cancelled' {
  const s = status.toLowerCase();
  if (s === 'completed') return 'completed';
  if (s === 'in_progress' || s === 'in-progress') return 'in-progress';
  if (s === 'cancelled') return 'cancelled';
  return 'draft';
}

export default function ProductionBatchesContent() {
  const { data, loading, error, refresh } = useHounslowTracking();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [onlyHounslow, setOnlyHounslow] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [completingUid, setCompletingUid] = useState<string | null>(null);
  const [form, setForm] = useState({
    recipeId: '',
    plannedYield: 10,
    plannedYieldUnit: 'kg',
    expiryDate: new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10),
    status: 'completed' as 'in_progress' | 'completed',
  });

  const recipes = data?.recipes ?? [];
  const prodBatches = useMemo(
    () => (data?.batches ?? []).filter((b) => b.batchType === 'production'),
    [data]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return prodBatches.filter((b) => {
      if (onlyHounslow && b.hounslowOrders.length === 0) return false;
      if (statusFilter !== 'All' && b.status !== statusFilter) return false;
      if (!q) return true;
      return (
        b.batchCode.toLowerCase().includes(q) ||
        b.batchId.toLowerCase().includes(q) ||
        b.itemName.toLowerCase().includes(q)
      );
    });
  }, [prodBatches, search, statusFilter, onlyHounslow]);

  const handleSelectRecipe = (recipeId: string) => {
    const rec = recipes.find((r) => r.id === recipeId);
    setForm((f) => ({
      ...f,
      recipeId,
      plannedYield: rec?.yieldQty ?? f.plannedYield,
      plannedYieldUnit: rec?.yieldUnit ?? 'kg',
    }));
  };

  const handleCreateBatch = async () => {
    const rec = recipes.find((r) => r.id === form.recipeId) ?? recipes[0];
    if (!rec) {
      toast.error('Select a recipe first');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/batches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipeId: rec.id,
          recipeName: rec.menuItem,
          recipeCode: rec.recipeCode,
          category: rec.category,
          plannedYield: form.plannedYield,
          plannedYieldUnit: form.plannedYieldUnit,
          expiryDate: form.expiryDate,
          status: form.status,
        }),
      });
      if (!res.ok) throw new Error('Failed to create batch');
      const json = (await res.json()) as { batchCode?: string };
      toast.success(`Batch ${json.batchCode || ''} created`, {
        description:
          form.status === 'completed'
            ? 'Ingredients deducted & output stock added to CK inventory.'
            : 'Batch queued as In Progress.',
      });
      setCreateOpen(false);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to create batch');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteBatch = async (uid: string, plannedQty: number) => {
    setCompletingUid(uid);
    try {
      const res = await fetch(`/api/batches/${encodeURIComponent(uid)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'completed', actualYield: plannedQty }),
      });
      if (!res.ok) throw new Error('Failed to complete batch');
      toast.success('Batch completed & Central Kitchen inventory updated');
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to complete batch');
    } finally {
      setCompletingUid(null);
    }
  };

  return (
    <>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title">CK Production Batches (Type 1)</h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 3 }}>
            Live Central Kitchen production batches with Julian batch codes linked to restaurant orders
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
              if (!form.recipeId && recipes[0]) {
                setForm((f) => ({
                  ...f,
                  recipeId: recipes[0].id,
                  plannedYield: recipes[0].yieldQty,
                  plannedYieldUnit: recipes[0].yieldUnit,
                }));
              }
              setCreateOpen(true);
            }}
          >
            <Plus size={14} /> Create Batch
          </button>
        </div>
      </div>

      {error && (
        <div className="card mb-5" style={{ borderColor: '#FECACA', background: '#FEF2F2', color: '#991B1B', fontSize: 13 }}>
          {error}
        </div>
      )}

      <div className="card mb-5 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
          <input
            className="input-field pl-9"
            placeholder="Search Julian batchCode, batchId, or recipe..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="input-field" style={{ width: 160 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="All">All Statuses</option>
          <option value="completed">Completed</option>
          <option value="in_progress">In Progress</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
          <input
            type="checkbox"
            checked={onlyHounslow}
            onChange={(e) => setOnlyHounslow(e.target.checked)}
          />
          Order-Linked Only
        </label>
      </div>

      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Batch Code / ID</th>
                <th>Recipe</th>
                <th>Date</th>
                <th>Yield</th>
                <th>Remaining</th>
                <th>Orders</th>
                <th>Status</th>
                <th>Action / Trace</th>
              </tr>
            </thead>
            <tbody>
              {loading && prodBatches.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    Loading Central Kitchen production batches…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    No production batches matched your filters.
                  </td>
                </tr>
              ) : (
                filtered.slice(0, 100).map((b) => (
                  <tr key={b.uid}>
                    <td>
                      <div className="font-mono font-bold" style={{ fontSize: 13 }}>{b.batchCode}</div>
                      <div className="font-mono" style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{b.batchId}</div>
                    </td>
                    <td>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{b.itemName}</div>
                      <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                        {b.ingredientsUsed.length} ingredients
                      </div>
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{b.date}</td>
                    <td style={{ fontSize: 12.5 }}>{b.qtyInitial} {b.unit}</td>
                    <td style={{ fontSize: 12.5, fontWeight: 600 }}>{b.qtyRemaining} {b.unit}</td>
                    <td>
                      {b.hounslowOrders.length > 0 ? (
                        <span className="rounded px-2 py-0.5 text-xs font-semibold" style={{ background: '#FEE2E2', color: '#991B1B' }}>
                          {b.hounslowOrders.length} orders ({b.qtyAllocatedToHounslow} units)
                        </span>
                      ) : (
                        <span style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>—</span>
                      )}
                    </td>
                    <td>
                      <StatusBadge variant={statusVariant(b.status)} label={b.status.replace('_', ' ')} dot />
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        {b.status === 'in_progress' && (
                          <button
                            type="button"
                            className="btn-primary"
                            style={{ padding: '4px 8px', fontSize: 11 }}
                            disabled={completingUid === b.uid}
                            onClick={() => void handleCompleteBatch(b.uid, b.qtyInitial)}
                          >
                            <CheckCircle2 size={11} /> {completingUid === b.uid ? '...' : 'Complete'}
                          </button>
                        )}
                        <Link
                          href={`/batch-genealogy?batch=${encodeURIComponent(b.batchCode)}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold"
                          style={{ color: 'var(--primary)', textDecoration: 'none' }}
                        >
                          Genealogy <ExternalLink size={11} />
                        </Link>
                      </div>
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
          <div className="card w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="section-title">Create Production Batch (Type 1)</h2>
              <button type="button" className="btn-ghost" onClick={() => setCreateOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="label-text block mb-1">Recipe *</label>
                <select
                  className="input-field"
                  value={form.recipeId}
                  onChange={(e) => handleSelectRecipe(e.target.value)}
                >
                  {recipes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.menuItem} ({r.recipeCode}) · Base yield {r.yieldQty} {r.yieldUnit}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text block mb-1">Planned Yield *</label>
                  <input
                    type="number"
                    min={0.5}
                    step={0.5}
                    className="input-field"
                    value={form.plannedYield}
                    onChange={(e) => setForm({ ...form, plannedYield: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <label className="label-text block mb-1">Unit</label>
                  <input
                    type="text"
                    className="input-field"
                    value={form.plannedYieldUnit}
                    onChange={(e) => setForm({ ...form, plannedYieldUnit: e.target.value })}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text block mb-1">Expiry Date</label>
                  <input
                    type="date"
                    className="input-field"
                    value={form.expiryDate}
                    onChange={(e) => setForm({ ...form, expiryDate: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label-text block mb-1">Initial Status</label>
                  <select
                    className="input-field"
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as 'in_progress' | 'completed' })}
                  >
                    <option value="completed">Complete Immediately (Update CK Stock)</option>
                    <option value="in_progress">In Progress (Pending Completion)</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={submitting} onClick={() => void handleCreateBatch()}>
                <Save size={14} /> {submitting ? 'Creating...' : 'Create Batch'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
