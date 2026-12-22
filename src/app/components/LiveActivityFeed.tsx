'use client';

import React from 'react';
import Link from 'next/link';
import { ShoppingCart, FlaskConical, AlertTriangle, Package } from 'lucide-react';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import { HounslowActivityEvent } from '@/lib/tracking/types';

const styleByType: Record<HounslowActivityEvent['type'], { icon: React.ReactNode; color: string; bg: string }> = {
  order: { icon: <ShoppingCart size={13} />, color: 'var(--primary)', bg: '#FEE2E2' },
  production: { icon: <FlaskConical size={13} />, color: '#166534', bg: '#DCFCE7' },
  raw_grn: { icon: <Package size={13} />, color: '#1E40AF', bg: '#DBEAFE' },
  wastage: { icon: <AlertTriangle size={13} />, color: '#92400E', bg: '#FEF3C7' },
  deficit: { icon: <AlertTriangle size={13} />, color: '#991B1B', bg: '#FEE2E2' },
};

export default function LiveActivityFeed() {
  const { data, loading } = useHounslowTracking();
  const events = data?.activityFeed ?? [];

  return (
    <div className="card-elevated h-full" style={{ padding: 20 }}>
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <h2 className="section-header">Live Batch Activity</h2>
          <span className="live-pulse" />
        </div>
        <Link href="/batch-genealogy" style={{ fontSize: 12, color: 'var(--primary)', fontWeight: 500, textDecoration: 'none' }}>
          Batch trace →
        </Link>
      </div>

      <div className="space-y-2.5 overflow-y-auto" style={{ maxHeight: 330 }}>
        {loading && events.length === 0 ? (
          <p className="text-sm py-8 text-center" style={{ color: 'var(--muted-foreground)' }}>
            Loading {data?.restaurant?.name ?? 'restaurant'} activity…
          </p>
        ) : events.length === 0 ? (
          <p className="text-sm py-8 text-center" style={{ color: 'var(--muted-foreground)' }}>
            No recent activity.
          </p>
        ) : (
          events.map((evt) => {
            const st = styleByType[evt.type] ?? styleByType.order;
            return (
              <div
                key={evt.id}
                className="flex items-start gap-2.5 rounded-lg p-2.5 transition-colors hover:bg-muted"
              >
                <div
                  className="shrink-0 rounded-md flex items-center justify-center mt-0.5"
                  style={{ width: 26, height: 26, background: st.bg, color: st.color }}
                >
                  {st.icon}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold truncate" style={{ fontSize: 12.5, color: 'var(--foreground)' }}>
                      {evt.title}
                    </span>
                    <span className="shrink-0" style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                      {evt.time}
                    </span>
                  </div>
                  <p style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>{evt.detail}</p>
                  <p style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{evt.sub}</p>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
