'use client';

import React from 'react';
import Link from 'next/link';
import { ShoppingCart, FlaskConical, AlertTriangle, Package } from 'lucide-react';
import { HounslowActivityEvent } from '@/lib/tracking/types';

interface EPOSLiveStreamProps {
  events: HounslowActivityEvent[];
  restaurantName?: string;
}

const styleByType: Record<HounslowActivityEvent['type'], { icon: React.ReactNode; color: string; bg: string }> = {
  order: { icon: <ShoppingCart size={12} />, color: 'var(--primary)', bg: '#FEE2E2' },
  production: { icon: <FlaskConical size={12} />, color: '#166534', bg: '#DCFCE7' },
  raw_grn: { icon: <Package size={12} />, color: '#1E40AF', bg: '#DBEAFE' },
  wastage: { icon: <AlertTriangle size={12} />, color: '#92400E', bg: '#FEF3C7' },
  deficit: { icon: <AlertTriangle size={12} />, color: '#991B1B', bg: '#FEE2E2' },
};

export default function EPOSLiveStream({ events, restaurantName }: EPOSLiveStreamProps) {
  return (
    <div className="card-elevated flex flex-col" style={{ height: 'fit-content', maxHeight: 680 }}>
      <div
        className="flex items-center justify-between px-4 py-3 border-b shrink-0"
        style={{ borderColor: 'var(--border)' }}
      >
        <div className="flex items-center gap-2">
          <span className="font-semibold" style={{ fontSize: 13.5, color: 'var(--foreground)' }}>
            {restaurantName ? `${restaurantName} Batch Activity` : 'Live Batch Activity'}
          </span>
          <span className="live-pulse" />
        </div>
        <span style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>
          {events.length} events
        </span>
      </div>

      <div className="overflow-y-auto flex-1 p-3 space-y-2">
        {events.length === 0 ? (
          <p className="text-center py-6" style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
            No recent batch events.
          </p>
        ) : (
          events.map((evt) => {
            const st = styleByType[evt.type] ?? styleByType.order;
            return (
              <div key={evt.id} className="rounded-lg p-2.5 animate-fade-in" style={{ background: st.bg }}>
                <div className="flex items-start gap-2">
                  <div
                    className="shrink-0 rounded flex items-center justify-center mt-0.5"
                    style={{ width: 20, height: 20, background: st.color, color: '#fff' }}
                  >
                    {st.icon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold" style={{ fontSize: 11.5, color: 'var(--foreground)', lineHeight: 1.3 }}>
                      {evt.title}
                    </p>
                    <p style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 1 }}>
                      {evt.detail}
                    </p>
                    <p style={{ fontSize: 10.5, color: 'var(--muted-foreground)', marginTop: 1 }}>
                      {evt.sub}
                    </p>
                    {evt.batchCodes.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {evt.batchCodes.slice(0, 3).map((code) => (
                          <Link
                            key={code}
                            href={`/batch-genealogy?batch=${encodeURIComponent(code)}`}
                            className="rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold"
                            style={{ background: 'rgba(255,255,255,0.8)', color: '#111827', textDecoration: 'none' }}
                          >
                            {code}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className="shrink-0" style={{ fontSize: 10, color: 'var(--muted-foreground)' }}>
                    {evt.time}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
