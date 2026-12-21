'use client';

import React from 'react';
import Link from 'next/link';
import { AlertTriangle, Clock, Package } from 'lucide-react';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';

export default function AlertsPanel() {
  const { data, loading } = useHounslowTracking();
  const alerts = data?.alerts ?? [];

  return (
    <div className="card-elevated h-full" style={{ padding: 20 }}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <h2 className="section-header">Active Alerts</h2>
          <span
            className="rounded-full font-bold px-2 py-0.5"
            style={{ background: '#FEE2E2', color: '#991B1B', fontSize: 11 }}
          >
            {alerts.length}
          </span>
        </div>
        <Link href="/inventory" style={{ fontSize: 12, color: 'var(--primary)', fontWeight: 500, textDecoration: 'none' }}>
          View inventory →
        </Link>
      </div>

      <div className="space-y-2.5 overflow-y-auto" style={{ maxHeight: 310 }}>
        {loading && alerts.length === 0 ? (
          <p className="text-sm py-8 text-center" style={{ color: 'var(--muted-foreground)' }}>
            Checking stock &amp; wastage alerts…
          </p>
        ) : alerts.length === 0 ? (
          <p className="text-sm py-8 text-center" style={{ color: 'var(--muted-foreground)' }}>
            No active deficits or wastage alerts.
          </p>
        ) : (
          alerts.map((a) => {
            const isCritical = a.severity === 'critical';
            return (
              <div
                key={a.id}
                className="flex items-start gap-2.5 rounded-lg p-3"
                style={{
                  background: isCritical ? '#FEF2F2' : '#FFFBEB',
                  border: `1px solid ${isCritical ? '#FECACA' : '#FDE68A'}`,
                }}
              >
                <div
                  className="shrink-0 rounded-md flex items-center justify-center mt-0.5"
                  style={{
                    width: 26,
                    height: 26,
                    background: isCritical ? '#FEE2E2' : '#FEF3C7',
                    color: isCritical ? '#991B1B' : '#92400E',
                  }}
                >
                  {a.type === 'deficit' ? <Package size={14} /> : a.type === 'expiry' ? <Clock size={14} /> : <AlertTriangle size={14} />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold" style={{ fontSize: 12.5, color: 'var(--foreground)' }}>
                    {a.title}
                  </div>
                  <p style={{ fontSize: 11.5, color: 'var(--muted-foreground)', marginTop: 2 }}>
                    {a.detail}
                  </p>
                  {a.refCode && (
                    <Link
                      href={`/batch-genealogy?batch=${encodeURIComponent(a.refCode)}`}
                      className="inline-block mt-1 font-mono text-[11px] font-semibold"
                      style={{ color: isCritical ? '#991B1B' : '#92400E', textDecoration: 'none' }}
                    >
                      Trace {a.refCode} →
                    </Link>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
