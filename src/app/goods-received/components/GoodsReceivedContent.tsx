'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Search, RefreshCw, ExternalLink } from 'lucide-react';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import PaginationBar from '@/components/ui/PaginationBar';

export default function GoodsReceivedContent() {
  const { data, loading, error, refresh } = useHounslowTracking();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const rawGrns = useMemo(
    () => (data?.batches ?? []).filter((b) => b.batchType === 'raw_grn'),
    [data]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rawGrns;
    return rawGrns.filter(
      (g) =>
        g.batchCode.toLowerCase().includes(q) ||
        g.batchId.toLowerCase().includes(q) ||
        g.itemName.toLowerCase().includes(q) ||
        g.supplierOrStation.toLowerCase().includes(q)
    );
  }, [rawGrns, search]);

  useEffect(() => {
    setPage(1);
  }, [search, data?.restaurant?.id]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = useMemo(
    () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filtered, safePage, pageSize]
  );

  return (
    <>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title">Goods Received &amp; Raw Batches (Type 2)</h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 3 }}>
            Live raw-material &amp; supplier GRN intake batches feeding Central Kitchen production &amp; {data?.restaurant?.name ?? 'restaurant'} orders
          </p>
        </div>
        <button className="btn-secondary" style={{ padding: '8px 12px' }} onClick={() => void refresh()}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync Live Data
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-6">
        <div className="metric-card">
          <p className="label-text">Total GRN Intake Batches</p>
          <p className="metric-value">{rawGrns.length}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Total Intake Value</p>
          <p className="metric-value" style={{ color: '#166534' }}>
            £{rawGrns.reduce((s, g) => s + g.unitCost, 0).toFixed(2)}
          </p>
        </div>
        <div className="metric-card">
          <p className="label-text">Direct {data?.restaurant?.name ?? 'Restaurant'} Orders Linked</p>
          <p className="metric-value" style={{ color: 'var(--primary)' }}>
            {rawGrns.filter((g) => g.hounslowOrders.length > 0).length}
          </p>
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
            placeholder="Search batchCode, GRN/invoice, item, or supplier..."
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
                <th>Raw Batch Code</th>
                <th>GRN / Invoice</th>
                <th>Item</th>
                <th>Supplier</th>
                <th>Qty Received</th>
                <th>Price Paid</th>
                <th>Date / Expiry</th>
                <th>Trace</th>
              </tr>
            </thead>
            <tbody>
              {loading && rawGrns.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    Loading raw / GRN batches…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    No GRN intake batches matched your search.
                  </td>
                </tr>
              ) : (
                paginated.map((g) => (
                  <tr key={g.uid}>
                    <td className="font-mono font-bold" style={{ fontSize: 12.5 }}>{g.batchCode}</td>
                    <td className="font-mono" style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{g.batchId}</td>
                    <td style={{ fontSize: 13, fontWeight: 600 }}>{g.itemName}</td>
                    <td style={{ fontSize: 12 }}>{g.supplierOrStation}</td>
                    <td style={{ fontSize: 12.5 }}>{g.qtyInitial} {g.unit}</td>
                    <td style={{ fontSize: 12.5 }}>£{g.unitCost.toFixed(2)}</td>
                    <td style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                      {g.date}{g.expiryDate ? ` · Exp ${g.expiryDate}` : ''}
                    </td>
                    <td>
                      <Link
                        href={`/batch-genealogy?batch=${encodeURIComponent(g.batchCode)}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold"
                        style={{ color: 'var(--primary)', textDecoration: 'none' }}
                      >
                        Trace <ExternalLink size={11} />
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <PaginationBar
          totalItems={filtered.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>
    </>
  );
}
