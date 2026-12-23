'use client';

import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { DollarSign, BarChart3, TrendingUp, AlertTriangle } from 'lucide-react';
import { HounslowWastageRow } from '@/lib/tracking/types';

interface DashboardOverviewProps {
  records: HounslowWastageRow[];
  periodDays: number;
  isSuperAdmin: boolean;
}

const REASON_COLORS = [
  '#DC2626',
  '#F59E0B',
  '#10B981',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
  '#06B6D4',
  '#64748B',
];

function isNoWasteRecord(r: HounslowWastageRow): boolean {
  const reason = (r.reason || '').trim().toLowerCase();
  const item = (r.itemName || '').trim().toLowerCase();
  return reason === 'no waste' || reason === 'no_waste' || item === 'no waste';
}

function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function DashboardOverviewView({ records, periodDays, isSuperAdmin }: DashboardOverviewProps) {
  const [chartType, setChartType] = useState<'area' | 'line' | 'bar'>('area');

  const wasteRecords = useMemo(() => records.filter((r) => !isNoWasteRecord(r)), [records]);

  const stats = useMemo(() => {
    const todayIso = getTodayIso();
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    const weekCutoff = `${weekAgo.getFullYear()}-${String(weekAgo.getMonth() + 1).padStart(2, '0')}-${String(weekAgo.getDate()).padStart(2, '0')}`;

    let totalValue = 0;
    let thisWeekValue = 0;
    let todayCount = 0;

    const restTotals = new Map<string, number>();
    const itemTotals = new Map<string, number>();

    for (const r of wasteRecords) {
      totalValue += r.estimatedValue;
      const d = (r.date || '').slice(0, 10);
      if (d >= weekCutoff) thisWeekValue += r.estimatedValue;
      if (d === todayIso) todayCount += 1;

      const restKey = r.restaurantName || 'Central Kitchen';
      restTotals.set(restKey, (restTotals.get(restKey) ?? 0) + r.estimatedValue);

      const itemKey = r.itemName || 'Unknown Item';
      itemTotals.set(itemKey, (itemTotals.get(itemKey) ?? 0) + r.estimatedValue);
    }

    const effectiveDays = Math.max(1, periodDays);
    const dailyAverage = totalValue / effectiveDays;

    const sortedRests = Array.from(restTotals.entries()).sort((a, b) => b[1] - a[1]);
    const sortedItems = Array.from(itemTotals.entries()).sort((a, b) => b[1] - a[1]);

    const topRest = sortedRests[0] ?? ['-', 0];
    const topItem = sortedItems[0] ?? ['-', 0];

    return {
      totalValue,
      thisWeekValue,
      eventsCount: wasteRecords.length,
      todayCount,
      dailyAverage,
      topLabel: isSuperAdmin ? topRest[0] : topItem[0],
      topValue: isSuperAdmin ? topRest[1] : topItem[1],
    };
  }, [wasteRecords, periodDays, isSuperAdmin]);

  const trendData = useMemo(() => {
    const byDate = new Map<string, { date: string; value: number; events: number }>();
    for (const r of wasteRecords) {
      const date = (r.date || '').slice(0, 10);
      if (!date) continue;
      const prev = byDate.get(date) ?? { date, value: 0, events: 0 };
      prev.value += r.estimatedValue;
      prev.events += 1;
      byDate.set(date, prev);
    }
    return Array.from(byDate.values())
      .map((row) => ({ ...row, value: Number(row.value.toFixed(2)) }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [wasteRecords]);

  const reasonData = useMemo(() => {
    const byReason = new Map<string, number>();
    let total = 0;
    for (const r of wasteRecords) {
      const key = r.reason || 'Other';
      byReason.set(key, (byReason.get(key) ?? 0) + r.estimatedValue);
      total += r.estimatedValue;
    }
    return Array.from(byReason.entries())
      .map(([name, value], idx) => ({
        name,
        value: Number(value.toFixed(2)),
        pct: total > 0 ? (value / total) * 100 : 0,
        color: REASON_COLORS[idx % REASON_COLORS.length],
      }))
      .sort((a, b) => b.value - a.value);
  }, [wasteRecords]);

  return (
    <div className="space-y-6">
      {/* Vibrant 4-Card KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div
          className="rounded-xl p-5 text-white shadow-sm relative overflow-hidden"
          style={{ background: 'linear-gradient(135deg, #DC2626 0%, #B91C1C 100%)' }}
        >
          <div className="flex items-start justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider opacity-90">
              TOTAL WASTE VALUE
            </span>
            <span className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center">
              <DollarSign size={16} />
            </span>
          </div>
          <p className="text-3xl font-extrabold mt-2 tracking-tight">£{stats.totalValue.toFixed(2)}</p>
          <p className="text-xs mt-2 opacity-90 flex items-center gap-1">
            <TrendingUp size={13} /> £{stats.thisWeekValue.toFixed(2)} this week
          </p>
        </div>

        <div
          className="rounded-xl p-5 text-white shadow-sm relative overflow-hidden"
          style={{ background: 'linear-gradient(135deg, #E11D48 0%, #DC2626 100%)' }}
        >
          <div className="flex items-start justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider opacity-90">
              WASTE EVENTS
            </span>
            <span className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center">
              <BarChart3 size={16} />
            </span>
          </div>
          <p className="text-3xl font-extrabold mt-2 tracking-tight">{stats.eventsCount}</p>
          <p className="text-xs mt-2 opacity-90">{stats.todayCount} today</p>
        </div>

        <div
          className="rounded-xl p-5 text-white shadow-sm relative overflow-hidden"
          style={{ background: 'linear-gradient(135deg, #F59E0B 0%, #D97706 100%)' }}
        >
          <div className="flex items-start justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider opacity-90">
              DAILY AVERAGE
            </span>
            <span className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center">
              <TrendingUp size={16} />
            </span>
          </div>
          <p className="text-3xl font-extrabold mt-2 tracking-tight">£{stats.dailyAverage.toFixed(2)}</p>
          <p className="text-xs mt-2 opacity-90">per day</p>
        </div>

        <div
          className="rounded-xl p-5 text-white shadow-sm relative overflow-hidden"
          style={{ background: 'linear-gradient(135deg, #2563EB 0%, #1D4ED8 100%)' }}
        >
          <div className="flex items-start justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider opacity-90">
              {isSuperAdmin ? 'TOP WASTER' : 'TOP WASTED ITEM'}
            </span>
            <span className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center">
              <AlertTriangle size={16} />
            </span>
          </div>
          <p className="text-xl font-extrabold mt-2 truncate" title={stats.topLabel}>
            {stats.topLabel}
          </p>
          <p className="text-xs mt-2 opacity-90 flex items-center gap-1">
            <AlertTriangle size={13} /> £{stats.topValue.toFixed(2)}
          </p>
        </div>
      </div>

      {/* Charts Row: Trend Over Time + Waste by Reason */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="card p-5 lg:col-span-8">
          <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
            <h3 className="text-base font-bold text-[#111827]">Waste Trend Over Time</h3>
            <div className="inline-flex rounded-lg border border-[#E5E7EB] overflow-hidden bg-white">
              {(['area', 'line', 'bar'] as const).map((mode) => {
                const active = chartType === mode;
                const label = mode === 'area' ? 'Area' : mode === 'line' ? 'Line' : 'Bar';
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setChartType(mode)}
                    className={`px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active ? 'bg-[#991B1B] text-white' : 'text-[#4B5563] hover:bg-[#F9FAFB]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {trendData.length === 0 ? (
            <div className="h-[300px] flex items-center justify-center text-sm text-[#6B7280]">
              No waste trend data for the selected filters.
            </div>
          ) : (
            <div style={{ width: '100%', height: 300 }}>
              <ResponsiveContainer width="100%" height="100%">
                {chartType === 'area' ? (
                  <AreaChart data={trendData} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                    <defs>
                      <linearGradient id="wasteAreaFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#B91C1C" stopOpacity={0.75} />
                        <stop offset="95%" stopColor="#B91C1C" stopOpacity={0.05} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#6B7280' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} tickFormatter={(v) => `£${v}`} />
                    <Tooltip
                      formatter={(val: unknown) => [`£${Number(val ?? 0).toFixed(2)}`, 'Waste Value']}
                    />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke="#991B1B"
                      strokeWidth={2}
                      fill="url(#wasteAreaFill)"
                    />
                  </AreaChart>
                ) : chartType === 'line' ? (
                  <LineChart data={trendData} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#6B7280' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} tickFormatter={(v) => `£${v}`} />
                    <Tooltip
                      formatter={(val: unknown) => [`£${Number(val ?? 0).toFixed(2)}`, 'Waste Value']}
                    />
                    <Line
                      type="monotone"
                      dataKey="value"
                      stroke="#991B1B"
                      strokeWidth={2.5}
                      dot={{ r: 3.5, fill: '#991B1B' }}
                    />
                  </LineChart>
                ) : (
                  <BarChart data={trendData} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#6B7280' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} tickFormatter={(v) => `£${v}`} />
                    <Tooltip
                      formatter={(val: unknown) => [`£${Number(val ?? 0).toFixed(2)}`, 'Waste Value']}
                    />
                    <Bar dataKey="value" fill="#B91C1C" radius={[4, 4, 0, 0]} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="card p-5 lg:col-span-4 flex flex-col">
          <h3 className="text-base font-bold text-[#111827] mb-3">Waste by Reason</h3>
          {reasonData.length === 0 ? (
            <div className="flex-1 min-h-[260px] flex items-center justify-center text-sm text-[#6B7280]">
              No reason breakdown available.
            </div>
          ) : (
            <>
              <div style={{ width: '100%', height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={reasonData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={82}
                      paddingAngle={2}
                    >
                      {reasonData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: unknown) => [`£${Number(val ?? 0).toFixed(2)}`, 'Waste Value']}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 space-y-1.5 max-h-[120px] overflow-y-auto pr-1">
                {reasonData.map((entry) => (
                  <div key={entry.name} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-[#374151] truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ background: entry.color }}
                      />
                      <span className="truncate">{entry.name}</span>
                    </span>
                    <span className="font-semibold text-[#111827] shrink-0 ml-2">
                      £{entry.value.toFixed(2)} ({entry.pct.toFixed(1)}%)
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function AnalyticsInsightsView({ records }: { records: HounslowWastageRow[] }) {
  const wasteRecords = useMemo(() => records.filter((r) => !isNoWasteRecord(r)), [records]);

  const itemBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { itemName: string; events: number; totalQty: number; unit: string; totalValue: number }
    >();
    let grandTotal = 0;

    for (const r of wasteRecords) {
      grandTotal += r.estimatedValue;
      const key = r.itemName || 'Unknown Item';
      const prev = map.get(key) ?? {
        itemName: key,
        events: 0,
        totalQty: 0,
        unit: r.unit || 'qty',
        totalValue: 0,
      };
      prev.events += 1;
      prev.totalQty += r.quantity;
      prev.totalValue += r.estimatedValue;
      map.set(key, prev);
    }

    return Array.from(map.values())
      .map((row) => ({
        ...row,
        totalValue: Number(row.totalValue.toFixed(2)),
        sharePct: grandTotal > 0 ? (row.totalValue / grandTotal) * 100 : 0,
      }))
      .sort((a, b) => b.totalValue - a.totalValue);
  }, [wasteRecords]);

  const top10Chart = useMemo(() => itemBreakdown.slice(0, 10), [itemBreakdown]);

  return (
    <div className="space-y-6">
      <div className="card p-5">
        <h3 className="text-base font-bold text-[#111827] mb-4">Top Wasted Items</h3>
        {top10Chart.length === 0 ? (
          <div className="h-[280px] flex items-center justify-center text-sm text-[#6B7280]">
            No wasted items match the selected filters.
          </div>
        ) : (
          <div style={{ width: '100%', height: Math.max(320, top10Chart.length * 40) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={top10Chart}
                layout="vertical"
                margin={{ top: 8, right: 24, left: 24, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis
                  type="number"
                  tick={{ fontSize: 11, fill: '#6B7280' }}
                  tickFormatter={(v) => `£${v}`}
                />
                <YAxis
                  type="category"
                  dataKey="itemName"
                  width={160}
                  tick={{ fontSize: 11, fill: '#374151' }}
                />
                <Tooltip
                  formatter={(val: unknown) => [`£${Number(val ?? 0).toFixed(2)}`, 'Waste Value']}
                />
                <Bar dataKey="totalValue" fill="#D97706" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="card p-0 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#111827]">Item Breakdown ({itemBreakdown.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Item</th>
                <th className="text-right">Events</th>
                <th className="text-right">Total Qty</th>
                <th className="text-right">Total Value</th>
                <th className="text-right">% of Waste</th>
              </tr>
            </thead>
            <tbody>
              {itemBreakdown.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center py-8 text-sm text-[#6B7280]">
                    No item breakdown rows found.
                  </td>
                </tr>
              ) : (
                itemBreakdown.slice(0, 50).map((row) => (
                  <tr key={row.itemName}>
                    <td className="font-semibold text-[#111827]">{row.itemName}</td>
                    <td className="text-right text-xs">{row.events}</td>
                    <td className="text-right text-xs">
                      {row.totalQty.toFixed(2)} {row.unit}
                    </td>
                    <td className="text-right font-semibold text-[#991B1B]">
                      £{row.totalValue.toFixed(2)}
                    </td>
                    <td className="text-right text-xs font-medium text-[#4B5563]">
                      {row.sharePct.toFixed(1)}%
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function RestaurantCompareView({ records }: { records: HounslowWastageRow[] }) {
  const wasteRecords = useMemo(() => records.filter((r) => !isNoWasteRecord(r)), [records]);

  const compareRows = useMemo(() => {
    const map = new Map<
      string,
      {
        restaurant: string;
        events: number;
        withPhoto: number;
        totalValue: number;
        items: Map<string, number>;
        reasons: Map<string, number>;
      }
    >();
    let grandTotal = 0;

    for (const r of wasteRecords) {
      grandTotal += r.estimatedValue;
      const key = r.restaurantName || 'Central Kitchen';
      const prev = map.get(key) ?? {
        restaurant: key,
        events: 0,
        withPhoto: 0,
        totalValue: 0,
        items: new Map(),
        reasons: new Map(),
      };
      prev.events += 1;
      if (r.imageUrl) prev.withPhoto += 1;
      prev.totalValue += r.estimatedValue;
      prev.items.set(r.itemName, (prev.items.get(r.itemName) ?? 0) + r.estimatedValue);
      prev.reasons.set(r.reason, (prev.reasons.get(r.reason) ?? 0) + r.estimatedValue);
      map.set(key, prev);
    }

    return Array.from(map.values())
      .map((entry) => {
        const topItem = Array.from(entry.items.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '-';
        const topReason =
          Array.from(entry.reasons.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '-';
        return {
          restaurant: entry.restaurant,
          events: entry.events,
          withPhoto: entry.withPhoto,
          totalValue: Number(entry.totalValue.toFixed(2)),
          sharePct: grandTotal > 0 ? (entry.totalValue / grandTotal) * 100 : 0,
          topItem,
          topReason,
        };
      })
      .sort((a, b) => b.totalValue - a.totalValue);
  }, [wasteRecords]);

  return (
    <div className="space-y-6">
      <div className="card p-5">
        <h3 className="text-base font-bold text-[#111827] mb-4">Restaurant Waste Comparison</h3>
        {compareRows.length === 0 ? (
          <div className="h-[280px] flex items-center justify-center text-sm text-[#6B7280]">
            No restaurant comparison data available.
          </div>
        ) : (
          <div style={{ width: '100%', height: 320 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={compareRows} margin={{ top: 10, right: 20, left: 8, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="restaurant" tick={{ fontSize: 11, fill: '#374151' }} />
                <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} tickFormatter={(v) => `£${v}`} />
                <Tooltip
                  formatter={(val: unknown) => [`£${Number(val ?? 0).toFixed(2)}`, 'Total Waste']}
                />
                <Bar dataKey="totalValue" fill="#991B1B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Restaurant</th>
                <th className="text-right">Waste Events</th>
                <th className="text-right">With Photo</th>
                <th className="text-right">Total Value</th>
                <th className="text-right">Share %</th>
                <th>Top Wasted Item</th>
                <th>Top Reason</th>
              </tr>
            </thead>
            <tbody>
              {compareRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-sm text-[#6B7280]">
                    No restaurant comparison rows found.
                  </td>
                </tr>
              ) : (
                compareRows.map((row) => (
                  <tr key={row.restaurant}>
                    <td className="font-semibold text-[#111827]">{row.restaurant}</td>
                    <td className="text-right text-xs">{row.events}</td>
                    <td className="text-right text-xs">{row.withPhoto}</td>
                    <td className="text-right font-semibold text-[#991B1B]">
                      £{row.totalValue.toFixed(2)}
                    </td>
                    <td className="text-right text-xs font-medium">{row.sharePct.toFixed(1)}%</td>
                    <td className="text-xs text-[#374151]">{row.topItem}</td>
                    <td className="text-xs text-[#6B7280]">{row.topReason}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
