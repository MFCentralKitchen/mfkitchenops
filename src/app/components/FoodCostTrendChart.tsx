'use client';

import React from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';

const CustomTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null;
  return (
    <div
      className="card-elevated"
      style={{ padding: '10px 14px', minWidth: 180, boxShadow: '0 4px 16px rgba(0,0,0,0.12)' }}
    >
      <p className="font-semibold mb-2" style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
        {label}
      </p>
      {payload.map((entry: any) => (
        <div key={`tt-${entry.dataKey}`} className="flex items-center justify-between gap-4 mb-1">
          <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{entry.name}</span>
          <span className="font-semibold tabular-nums" style={{ fontSize: 12, color: 'var(--foreground)' }}>
            £{Number(entry.value).toFixed(2)}
          </span>
        </div>
      ))}
    </div>
  );
};

export default function FoodCostTrendChart() {
  const { data } = useHounslowTracking();
  const trend = data?.orderTrend ?? [];

  if (trend.length === 0) {
    return (
      <div className="flex items-center justify-center h-[240px]" style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>
        Loading {data?.restaurant?.name ?? 'restaurant'} order trend…
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={trend} margin={{ top: 4, right: 4, bottom: 0, left: -10 }}>
        <defs>
          <linearGradient id="gradHounslowSales" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.18} />
            <stop offset="95%" stopColor="var(--primary)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} tickLine={false} axisLine={false} />
        <YAxis tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} tickLine={false} axisLine={false} tickFormatter={(v) => `£${v}`} />
        <Tooltip content={<CustomTooltip />} />
        <Area
          type="monotone"
          dataKey="sales"
          name="Order Value"
          stroke="var(--primary)"
          strokeWidth={2}
          fill="url(#gradHounslowSales)"
          dot={false}
        />
        <Area
          type="monotone"
          dataKey="estimatedCost"
          name="Est. CK Cost"
          stroke="#168447"
          strokeWidth={2}
          fill="none"
          dot={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
