'use client';

import React from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';

export default function EPOSConsumptionChart() {
  const { data } = useHounslowTracking();
  const topItems = (data?.inventory ?? [])
    .filter((i) => i.orderedByHounslowQty > 0)
    .slice(0, 8)
    .map((i) => ({
      item: i.name.length > 16 ? `${i.name.slice(0, 14)}…` : i.name,
      qty: i.orderedByHounslowQty,
    }));

  if (topItems.length === 0) {
    return (
      <div className="flex items-center justify-center h-[240px]" style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>
        Loading top {data?.restaurant?.name ?? 'restaurant'} items…
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={topItems} margin={{ top: 4, right: 4, bottom: 0, left: -16 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis dataKey="item" tick={{ fontSize: 10.5, fill: 'var(--muted-foreground)' }} tickLine={false} axisLine={false} />
        <YAxis tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} tickLine={false} axisLine={false} />
        <Tooltip />
        <Bar dataKey="qty" name="Units Ordered" fill="var(--primary)" radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  );
}
