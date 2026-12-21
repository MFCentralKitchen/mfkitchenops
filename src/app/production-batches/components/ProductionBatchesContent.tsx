'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Search, RefreshCw, ExternalLink } from 'lucide-react';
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

  return (
    <>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title">CK Production Batches (Type 1)</h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 3 }}>
            Live Central Kitchen production batches with Julian batch codes linked to Hounslow orders
          </p>
        </div>
        <button className="btn-secondary" style={{ padding: '8px 12px' }} onClick={() => void refresh()}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync Live Data
        </button>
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
          Hounslow Linked Only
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
                <th>Hounslow Orders</th>
                <th>Status</th>
                <th>Trace</th>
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
                      <Link
                        href={`/batch-genealogy?batch=${encodeURIComponent(b.batchCode)}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold"
                        style={{ color: 'var(--primary)', textDecoration: 'none' }}
                      >
                        Genealogy <ExternalLink size={11} />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
