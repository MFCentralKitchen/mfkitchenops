'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import AppLayout from '@/components/AppLayout';
import {
  Layers,
  Search,
  ChevronRight,
  Package,
  Truck,
  PackageCheck,
  ShoppingCart,
  FlaskConical,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import { HounslowProductJourney } from '@/lib/tracking/types';

const typeIcons: Record<string, React.ReactNode> = {
  ingredient: <Package size={14} />,
  production: <FlaskConical size={14} />,
  packing: <PackageCheck size={14} />,
  dispatch: <Truck size={14} />,
  order: <ShoppingCart size={14} />,
  wastage: <AlertTriangle size={14} />,
};

const typeColors: Record<string, string> = {
  ingredient: '#6366F1',
  production: '#168447',
  packing: '#0EA5E9',
  order: '#ED1C24',
  wastage: '#EF4444',
};

function ProductJourneyInner() {
  const searchParams = useSearchParams();
  const initialOrder = searchParams.get('order') ?? '';
  const initialBatch = searchParams.get('batch') ?? '';
  const { data, loading, error, refresh } = useHounslowTracking();

  const [search, setSearch] = useState(initialOrder || initialBatch);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (initialOrder) setSearch(initialOrder);
    else if (initialBatch) setSearch(initialBatch);
  }, [initialOrder, initialBatch]);

  const journeys = data?.journeys ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return journeys;
    return journeys.filter(
      (j) =>
        j.orderId.toLowerCase().includes(q) ||
        j.menuItem.toLowerCase().includes(q) ||
        j.batchCodes.some((c) => c.toLowerCase().includes(q))
    );
  }, [journeys, search]);

  const selectedJourney: HounslowProductJourney | null = useMemo(() => {
    if (filtered.length === 0) return null;
    if (selectedId) {
      const found = filtered.find((j) => j.journeyId === selectedId);
      if (found) return found;
    }
    return filtered[0];
  }, [filtered, selectedId]);

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title">Product Journey · {data?.restaurant.name ?? 'All Restaurants'}</h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Trace every order line for {data?.restaurant.name ?? 'All Restaurants'} from Raw/GRN Batch → Central Kitchen Production Batch → Packing → Delivery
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Order Item Journey List */}
        <div className="lg:col-span-1">
          <div className="card p-0 overflow-hidden">
            <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
              <h3 style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                Tracked Order Items ({filtered.length})
              </h3>
              <div className="relative">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
                <input
                  className="input-field pl-9 w-full"
                  placeholder="Search order, item, or batch code..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>
            <div className="overflow-y-auto" style={{ maxHeight: 620 }}>
              {loading && journeys.length === 0 ? (
                <div className="p-6 text-center" style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>
                  Loading {data?.restaurant?.name ?? 'restaurant'} product journeys…
                </div>
              ) : filtered.length === 0 ? (
                <div className="p-6 text-center" style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>
                  No tracked order items matched your search.
                </div>
              ) : (
                filtered.map((journey) => (
                  <div
                    key={journey.journeyId}
                    className="px-4 py-3 border-b cursor-pointer transition-colors"
                    style={{
                      borderColor: 'var(--border)',
                      background: selectedJourney?.journeyId === journey.journeyId ? 'var(--accent)' : 'transparent',
                    }}
                    onClick={() => setSelectedId(journey.journeyId)}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate" style={{ fontSize: 13, fontWeight: 600 }}>{journey.menuItem}</div>
                        <div className="truncate" style={{ fontSize: 11, color: 'var(--muted-foreground)', fontFamily: 'monospace' }}>
                          {journey.orderId}
                        </div>
                      </div>
                      <ChevronRight size={14} className="shrink-0" style={{ color: 'var(--muted-foreground)' }} />
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap mt-1.5">
                      {journey.batchCodes.map((code) => (
                        <span
                          key={code}
                          style={{
                            fontSize: 10.5,
                            fontFamily: 'monospace',
                            fontWeight: 600,
                            padding: '1px 6px',
                            borderRadius: 4,
                            background: code.startsWith('DEFICIT-') ? '#FEF3C7' : '#DCFCE7',
                            color: code.startsWith('DEFICIT-') ? '#92400E' : '#166534',
                          }}
                        >
                          {code}
                        </span>
                      ))}
                    </div>
                    <div style={{ fontSize: 11, marginTop: 4 }}>
                      <span style={{ color: '#166534', fontWeight: 600 }}>£{journey.lineTotal.toFixed(2)}</span>
                      <span style={{ color: 'var(--muted-foreground)' }}> · {journey.quantity} {journey.units} · {journey.orderDate.slice(0, 10)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Journey Detail */}
        {selectedJourney ? (
          <div className="lg:col-span-2 space-y-4">
            <div className="card">
              <div className="flex items-start justify-between mb-4 flex-wrap gap-3">
                <div>
                  <h2 style={{ fontSize: 17, fontWeight: 700 }}>{selectedJourney.menuItem}</h2>
                  <div style={{ fontSize: 12, color: 'var(--muted-foreground)', fontFamily: 'monospace', marginTop: 2 }}>
                    {selectedJourney.orderId} · {selectedJourney.restaurant}
                  </div>
                </div>
                <div className="text-right">
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Order Line Total</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: '#166534' }}>£{selectedJourney.lineTotal.toFixed(2)}</div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 mb-4">
                <div className="p-3 rounded" style={{ background: 'var(--background)' }}>
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Quantity</div>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>
                    {selectedJourney.quantity} {selectedJourney.units}
                  </div>
                </div>
                <div className="p-3 rounded" style={{ background: 'var(--background)' }}>
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Est. CK Cost</div>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>
                    {selectedJourney.ingredientCost > 0 ? `£${selectedJourney.ingredientCost.toFixed(2)}` : '—'}
                  </div>
                </div>
                <div className="p-3 rounded" style={{ background: 'var(--background)' }}>
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Allocated Batches</div>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {selectedJourney.batchCodes.map((code) => (
                      <Link
                        key={code}
                        href={`/batch-genealogy?batch=${encodeURIComponent(code)}`}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-mono font-semibold"
                        style={{ background: '#DBEAFE', color: '#1E40AF', textDecoration: 'none' }}
                      >
                        {code} <ExternalLink size={10} />
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="card">
              <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 14 }}>Step-by-Step Traceability</h3>
              <div className="space-y-3">
                {selectedJourney.steps.map((step, idx) => (
                  <div key={`${selectedJourney.journeyId}-step-${step.step}`} className="flex items-start gap-3">
                    <div className="flex flex-col items-center">
                      <div
                        className="rounded-full flex items-center justify-center text-white shrink-0"
                        style={{ width: 28, height: 28, background: typeColors[step.type] ?? '#6B7280' }}
                      >
                        {typeIcons[step.type] ?? <Layers size={14} />}
                      </div>
                      {idx < selectedJourney.steps.length - 1 && (
                        <div style={{ width: 2, height: 24, background: 'var(--border)', marginTop: 4 }} />
                      )}
                    </div>
                    <div className="flex-1 pb-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span style={{ fontSize: 13, fontWeight: 600 }}>
                          Step {step.step}: {step.title}
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{step.date}</span>
                      </div>
                      <p style={{ fontSize: 12, color: 'var(--muted-foreground)', marginTop: 2 }}>{step.description}</p>
                      <div className="flex items-center gap-3 mt-1 flex-wrap" style={{ fontSize: 11 }}>
                        <span style={{ fontWeight: 600 }}>{step.quantity}</span>
                        {step.cost && <span style={{ color: '#166534', fontWeight: 600 }}>{step.cost}</span>}
                        <span style={{ color: 'var(--muted-foreground)' }}>{step.location}</span>
                        <span style={{ fontFamily: 'monospace', color: 'var(--primary)' }}>Ref: {step.reference}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="lg:col-span-2 card flex items-center justify-center p-12" style={{ color: 'var(--muted-foreground)', fontSize: 13 }}>
            Select an order item on the left to trace its complete product journey.
          </div>
        )}
      </div>
    </AppLayout>
  );
}

export default function ProductJourneyPage() {
  return (
    <Suspense fallback={<AppLayout><div className="p-8 text-sm">Loading product journeys…</div></AppLayout>}>
      <ProductJourneyInner />
    </Suspense>
  );
}
