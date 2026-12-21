'use client';

import React from 'react';
import { RefreshCw, Calendar } from 'lucide-react';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';

export default function DashboardHeader() {
  const { data, loading, refresh } = useHounslowTracking();
  const scopeName = data?.restaurant.name ?? 'All Restaurants';
  const fetchedLabel = data?.fetchedAt
    ? new Date(data.fetchedAt).toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Syncing…';

  return (
    <div className="flex items-center justify-between mb-6 flex-wrap gap-4">
      <div>
        <h1 className="page-title">{scopeName} · Operations Overview</h1>
        <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 3 }}>
          Live Central Kitchen &amp; Restaurant Batch Tracking · Updated {fetchedLabel}
        </p>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <div
          className="flex items-center gap-1.5 rounded-lg border px-3 py-2"
          style={{ borderColor: 'var(--border)', background: 'var(--card)', fontSize: 13 }}
        >
          <Calendar size={14} style={{ color: 'var(--muted-foreground)' }} />
          <span style={{ color: 'var(--foreground)', fontWeight: 500 }}>
            {data?.orders.length ?? 0} Orders Loaded
          </span>
        </div>
        <button className="btn-primary" style={{ padding: '8px 12px' }} onClick={() => void refresh()}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>
    </div>
  );
}
