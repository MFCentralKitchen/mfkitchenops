'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import AppLayout from '@/components/AppLayout';
import {
  GitBranch,
  Search,
  ChevronRight,
  Package,
  Truck,
  PackageCheck,
  ShoppingCart,
  AlertTriangle,
  RefreshCw,
  Layers,
  ExternalLink,
  Flame,
  UtensilsCrossed,
  Activity,
} from 'lucide-react';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import { UnifiedBatchRecord } from '@/lib/tracking/types';

const typeIcons: Record<string, React.ReactNode> = {
  ingredient: <Package size={14} />,
  production: <GitBranch size={14} />,
  packing: <Layers size={14} />,
  dispatch: <Truck size={14} />,
  receipt: <PackageCheck size={14} />,
  order: <ShoppingCart size={14} />,
  usage: <Activity size={14} />,
  bulk_prep: <Flame size={14} />,
  recipe: <UtensilsCrossed size={14} />,
  wastage: <AlertTriangle size={14} />,
};

const typeColors: Record<string, string> = {
  ingredient: '#6366F1',
  production: '#168447',
  packing: '#0EA5E9',
  dispatch: '#F9B233',
  receipt: '#0EA5E9',
  order: '#ED1C24',
  usage: '#0D9488',
  bulk_prep: '#7C3AED',
  recipe: '#EA580C',
  wastage: '#EF4444',
};

const statusColors: Record<string, { bg: string; text: string }> = {
  completed: { bg: '#DCFCE7', text: '#166534' },
  received: { bg: '#DBEAFE', text: '#1E40AF' },
  in_progress: { bg: '#FEF9C3', text: '#854D0E' },
  pending: { bg: '#FEF9C3', text: '#854D0E' },
  cancelled: { bg: '#FEE2E2', text: '#991B1B' },
};

function BatchGenealogyInner() {
  const searchParams = useSearchParams();
  const initialBatchParam = searchParams.get('batch') ?? '';
  const { data, loading, error, refresh } = useHounslowTracking();

  const [search, setSearch] = useState(initialBatchParam);
  const [typeFilter, setTypeFilter] = useState<'all' | 'production' | 'raw_grn' | 'bulk_prep' | 'hounslow'>('all');
  const [selectedUid, setSelectedUid] = useState<string | null>(null);

  useEffect(() => {
    if (initialBatchParam) {
      setSearch(initialBatchParam);
    }
  }, [initialBatchParam]);

  const batches = data?.batches ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return batches.filter((b) => {
      if (typeFilter === 'production' && b.batchType !== 'production') return false;
      if (typeFilter === 'raw_grn' && b.batchType !== 'raw_grn') return false;
      if (typeFilter === 'bulk_prep' && b.batchType !== 'bulk_prep') return false;
      if (typeFilter === 'hounslow' && b.hounslowOrders.length === 0) return false;
      if (!q) return true;
      return (
        b.batchCode.toLowerCase().includes(q) ||
        b.batchId.toLowerCase().includes(q) ||
        b.itemName.toLowerCase().includes(q) ||
        b.hounslowOrders.some((o) => o.orderId.toLowerCase().includes(q)) ||
        b.ingredientsUsed.some((i) => i.grnBatchNumbers.some((g) => g.toLowerCase().includes(q))) ||
        b.nodes.some((n) => (n.refCode ?? '').toLowerCase().includes(q) || n.detail.toLowerCase().includes(q))
      );
    });
  }, [batches, search, typeFilter]);

  const selectedBatch: UnifiedBatchRecord | null = useMemo(() => {
    if (filtered.length === 0) return null;
    if (selectedUid) {
      const found = filtered.find((b) => b.uid === selectedUid);
      if (found) return found;
    }
    if (initialBatchParam) {
      const exact = filtered.find(
        (b) =>
          b.batchCode.toLowerCase() === initialBatchParam.toLowerCase() ||
          b.batchId.toLowerCase() === initialBatchParam.toLowerCase()
      );
      if (exact) return exact;
    }
    return filtered[0];
  }, [filtered, selectedUid, initialBatchParam]);

  const prodCount = batches.filter((b) => b.batchType === 'production').length;
  const rawCount = batches.filter((b) => b.batchType === 'raw_grn').length;
  const bulkPrepCount = batches.filter((b) => b.batchType === 'bulk_prep').length;
  const hounslowLinkedCount = batches.filter((b) => b.hounslowOrders.length > 0).length;

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title">Batch Genealogy · {data?.restaurant.name ?? 'All Restaurants'}</h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Two-tier batch traceability: Central Kitchen Production Batches (Julian batch codes) &amp; Raw / GRN Intake Batches linked to {data?.restaurant.name ?? 'All Restaurants'}
          </p>
        </div>
        <button className="btn-secondary" style={{ padding: '8px 12px' }} onClick={() => void refresh()}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync Live Data
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6">
        <div className="metric-card">
          <p className="label-text">Total Tracked Batches</p>
          <p className="metric-value">{batches.length}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">CK Production Batches</p>
          <p className="metric-value" style={{ color: '#166534' }}>{prodCount}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Raw / GRN &amp; PO Batches</p>
          <p className="metric-value" style={{ color: '#1E40AF' }}>{rawCount}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Bulk Prep Batches</p>
          <p className="metric-value" style={{ color: '#6D28D9' }}>{bulkPrepCount}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Linked to Orders</p>
          <p className="metric-value" style={{ color: 'var(--primary)' }}>{hounslowLinkedCount}</p>
        </div>
      </div>

      {error && (
        <div className="card mb-5" style={{ borderColor: '#FECACA', background: '#FEF2F2', color: '#991B1B', fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-2 mb-5">
        {[
          { id: 'all', label: `All Batches (${batches.length})` },
          { id: 'bulk_prep', label: `Bulk Prep (${bulkPrepCount})` },
          { id: 'hounslow', label: `Order Linked (${hounslowLinkedCount})` },
          { id: 'production', label: `Production Batches (${prodCount})` },
          { id: 'raw_grn', label: `Raw / GRN (${rawCount})` },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setTypeFilter(tab.id as typeof typeFilter)}
            className="rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors"
            style={{
              background: typeFilter === tab.id ? 'var(--primary)' : 'var(--card)',
              color: typeFilter === tab.id ? '#fff' : 'var(--muted-foreground)',
              border: '1px solid var(--border)',
              cursor: 'pointer',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Batch List */}
        <div className="lg:col-span-1">
          <div className="card p-0 overflow-hidden">
            <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
              <h3 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                Batch Numbers ({filtered.length})
              </h3>
              <div className="relative">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
                <input
                  className="input-field pl-9 w-full"
                  placeholder="Search batchCode, batchId, item, order..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
            <div className="overflow-y-auto" style={{ maxHeight: 620 }}>
              {loading && batches.length === 0 ? (
                <div className="p-6 text-center" style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>
                  Loading Central Kitchen &amp; {data?.restaurant?.name ?? 'restaurant'} batches…
                </div>
              ) : filtered.length === 0 ? (
                <div className="p-6 text-center" style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>
                  No batches matched your filter.
                </div>
              ) : (
                filtered.slice(0, 120).map((b) => {
                  const sc = statusColors[b.status] ?? { bg: '#F3F4F6', text: '#4B5563' };
                  const isSelected = selectedBatch?.uid === b.uid;
                  return (
                    <div
                      key={b.uid}
                      className="px-4 py-3 border-b cursor-pointer transition-colors"
                      style={{
                        borderColor: 'var(--border)',
                        background: isSelected ? 'var(--accent)' : 'transparent',
                      }}
                      onClick={() => setSelectedUid(b.uid)}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              style={{
                                fontSize: 10,
                                fontWeight: 700,
                                padding: '1px 6px',
                                borderRadius: 4,
                                background:
                                  b.batchType === 'production'
                                    ? '#DCFCE7'
                                    : b.batchType === 'bulk_prep'
                                      ? '#EDE9FE'
                                      : '#DBEAFE',
                                color:
                                  b.batchType === 'production'
                                    ? '#166534'
                                    : b.batchType === 'bulk_prep'
                                      ? '#5B21B6'
                                      : '#1E40AF',
                              }}
                            >
                              {b.batchType === 'production'
                                ? 'CK PROD'
                                : b.batchType === 'bulk_prep'
                                  ? 'BULK PREP'
                                  : 'RAW/GRN'}
                            </span>
                            <span style={{ fontSize: 12.5, fontWeight: 700, fontFamily: 'monospace' }}>
                              {b.batchCode}
                            </span>
                          </div>
                          <div className="truncate" style={{ fontSize: 13, fontWeight: 600, marginTop: 2 }}>
                            {b.itemName}
                          </div>
                        </div>
                        <ChevronRight size={14} className="shrink-0" style={{ color: 'var(--muted-foreground)' }} />
                      </div>
                      <div className="flex items-center justify-between mt-1.5 gap-2">
                        <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                          {b.date} · {b.hounslowOrders.length} orders
                        </span>
                        <span
                          style={{
                            padding: '1px 7px',
                            borderRadius: 4,
                            fontSize: 10.5,
                            fontWeight: 600,
                            background: sc.bg,
                            color: sc.text,
                            textTransform: 'capitalize',
                          }}
                        >
                          {b.status.replace('_', ' ')}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Batch Trace Detail */}
        {selectedBatch ? (
          <div className="lg:col-span-2 space-y-4">
            <div className="card">
              <div className="flex items-start justify-between mb-4 flex-wrap gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: 4,
                        background:
                          selectedBatch.batchType === 'production'
                            ? '#DCFCE7'
                            : selectedBatch.batchType === 'bulk_prep'
                              ? '#EDE9FE'
                              : '#DBEAFE',
                        color:
                          selectedBatch.batchType === 'production'
                            ? '#166534'
                            : selectedBatch.batchType === 'bulk_prep'
                              ? '#5B21B6'
                              : '#1E40AF',
                      }}
                    >
                      {selectedBatch.batchType === 'production'
                        ? 'CK Production Batch'
                        : selectedBatch.batchType === 'bulk_prep'
                          ? 'Bulk Preparation Julian Batch'
                          : 'Raw / GRN / PO Batch'}
                    </span>
                    <span style={{ fontSize: 12, fontFamily: 'monospace', color: 'var(--muted-foreground)' }}>
                      {selectedBatch.batchId}
                    </span>
                  </div>
                  <h2 style={{ fontSize: 18, fontWeight: 700, marginTop: 6 }}>
                    {selectedBatch.itemName} · Code {selectedBatch.batchCode}
                  </h2>
                  <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)', marginTop: 2 }}>
                    {selectedBatch.supplierOrStation} · Date: {selectedBatch.date}
                    {selectedBatch.expiryDate ? ` · Expiry: ${selectedBatch.expiryDate}` : ''}
                  </p>
                </div>
                <span
                  style={{
                    padding: '4px 10px',
                    borderRadius: 5,
                    fontSize: 11.5,
                    fontWeight: 600,
                    background: (statusColors[selectedBatch.status] ?? { bg: '#F3F4F6' }).bg,
                    color: (statusColors[selectedBatch.status] ?? { text: '#4B5563' }).text,
                    textTransform: 'capitalize',
                  }}
                >
                  {selectedBatch.status.replace('_', ' ')}
                </span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                <div className="p-3 rounded" style={{ background: 'var(--background)' }}>
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Initial Qty</div>
                  <div style={{ fontSize: 16, fontWeight: 700 }}>
                    {selectedBatch.qtyInitial} {selectedBatch.unit}
                  </div>
                </div>
                <div className="p-3 rounded" style={{ background: 'var(--background)' }}>
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Remaining</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: '#166534' }}>
                    {selectedBatch.qtyRemaining} {selectedBatch.unit}
                  </div>
                </div>
                <div className="p-3 rounded" style={{ background: 'var(--background)' }}>
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                    Allocated to {data?.restaurant?.name ?? 'Restaurant'}
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--primary)' }}>
                    {selectedBatch.qtyAllocatedToHounslow} units
                  </div>
                </div>
                <div className="p-3 rounded" style={{ background: 'var(--background)' }}>
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                    {data?.restaurant?.name ?? 'Restaurant'} Waste Events
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: selectedBatch.hounslowWaste.length > 0 ? '#991B1B' : 'var(--foreground)' }}>
                    {selectedBatch.hounslowWaste.length}
                  </div>
                </div>
              </div>

              {selectedBatch.hounslowOrders.length > 0 && (
                <div className="mb-2">
                  <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted-foreground)', marginBottom: 6 }}>
                    {data?.restaurant?.name ?? 'Restaurant'} Orders Using Batch {selectedBatch.batchCode}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedBatch.hounslowOrders.map((ord, idx) => (
                      <Link
                        key={`${ord.orderId}-${idx}`}
                        href={`/product-journey?order=${encodeURIComponent(ord.orderId)}`}
                        className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-mono"
                        style={{ background: '#FEE2E2', color: '#991B1B', textDecoration: 'none' }}
                      >
                        {ord.orderId} ({ord.quantity}) <ExternalLink size={10} />
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Traceability Timeline */}
            <div className="card">
              <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>
                End-to-End Traceability Chain
              </h3>
              <div className="space-y-3">
                {selectedBatch.nodes.map((node, idx) => (
                  <div key={node.id} className="flex items-start gap-3">
                    <div className="flex flex-col items-center">
                      <div
                        className="rounded-full flex items-center justify-center text-white shrink-0"
                        style={{ width: 28, height: 28, background: typeColors[node.type] ?? '#6B7280' }}
                      >
                        {typeIcons[node.type]}
                      </div>
                      {idx < selectedBatch.nodes.length - 1 && (
                        <div style={{ width: 2, height: 24, background: 'var(--border)', marginTop: 4 }} />
                      )}
                    </div>
                    <div className="flex-1 pb-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span style={{ fontSize: 13, fontWeight: 600 }}>{node.label}</span>
                        <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{node.date}</span>
                      </div>
                      <p style={{ fontSize: 12, color: 'var(--muted-foreground)', marginTop: 2 }}>{node.detail}</p>
                      <div className="flex items-center gap-3 mt-1 flex-wrap" style={{ fontSize: 11 }}>
                        <span style={{ fontWeight: 600 }}>{node.quantity}</span>
                        <span style={{ color: 'var(--muted-foreground)' }}>{node.location}</span>
                        {node.refCode && (
                          <span className="flex flex-wrap items-center gap-1" style={{ fontFamily: 'monospace', color: 'var(--primary)' }}>
                            Ref:{' '}
                            {node.refCode.split(',').map((part) => {
                              const code = part.trim();
                              const linkedMatch = batches.find(
                                (b) => b.batchCode === code || b.batchId === code
                              );
                              return linkedMatch && linkedMatch.uid !== selectedBatch.uid ? (
                                <button
                                  key={code}
                                  type="button"
                                  onClick={() => setSelectedUid(linkedMatch.uid)}
                                  className="underline font-semibold hover:opacity-80"
                                  style={{ background: 'transparent', border: 'none', color: 'var(--primary)', cursor: 'pointer', padding: 0 }}
                                >
                                  {code}
                                </button>
                              ) : (
                                <span key={code}>{code}</span>
                              );
                            })}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Ingredients / Packing Breakdown for Production Batches */}
            {selectedBatch.ingredientsUsed.length > 0 && (
              <div className="card p-0 overflow-hidden">
                <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
                  <h3 style={{ fontSize: 13.5, fontWeight: 700 }}>
                    Raw Ingredients &amp; GRN Lots Consumed ({selectedBatch.ingredientsUsed.length})
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Ingredient</th>
                        <th>Required</th>
                        <th>Issued</th>
                        <th>GRN / Raw Batch Lots</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedBatch.ingredientsUsed.map((ing, i) => (
                        <tr key={`${ing.itemId}-${i}`}>
                          <td style={{ fontSize: 12.5, fontWeight: 600 }}>{ing.itemName}</td>
                          <td style={{ fontSize: 12 }}>{ing.requiredQty} {ing.unitType}</td>
                          <td style={{ fontSize: 12 }}>{ing.issuedQty} {ing.unitType}</td>
                          <td style={{ fontSize: 11.5, fontFamily: 'monospace' }}>
                            {ing.grnBatchNumbers.length > 0 ? ing.grnBatchNumbers.join(', ') : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="lg:col-span-2 card flex items-center justify-center p-12" style={{ color: 'var(--muted-foreground)', fontSize: 13 }}>
            Select a batch on the left to inspect its full genealogy.
          </div>
        )}
      </div>
    </AppLayout>
  );
}

export default function BatchGenealogyPage() {
  return (
    <Suspense fallback={<AppLayout><div className="p-8 text-sm">Loading batch genealogy…</div></AppLayout>}>
      <BatchGenealogyInner />
    </Suspense>
  );
}
