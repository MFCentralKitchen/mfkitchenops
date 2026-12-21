'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Search, RefreshCw } from 'lucide-react';
import StatusBadge from '@/components/ui/StatusBadge';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';

function mapStatusVariant(status: string): 'delivered' | 'in-transit' | 'draft' | 'cancelled' {
  const s = status.toLowerCase();
  if (s === 'delivered') return 'delivered';
  if (s === 'dispatched' || s === 'in-transit') return 'in-transit';
  if (s === 'cancelled') return 'cancelled';
  return 'draft';
}

export default function DispatchManagementContent() {
  const { data, loading, error, refresh } = useHounslowTracking();
  const [search, setSearch] = useState('');

  const dispatches = data?.dispatches ?? [];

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

  return (
    <>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title">Dispatch Management</h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 3 }}>
            Live Central Kitchen dispatch records with batch codes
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
              </tr>
            </thead>
            <tbody>
              {loading && dispatches.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    Loading dispatches…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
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
