'use client';

import React, { useMemo, useState } from 'react';
import {
  TrendingUp,
  Download,
  RefreshCw,
  DollarSign,
  Percent,
  Trash2,
  Building2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
} from 'recharts';
import AppLayout from '@/components/AppLayout';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import { matchesScope, useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';

export default function ProfitabilityPage() {
  const { lockedRestaurant } = useAuth();
  const { data, loading, refresh } = useHounslowTracking();
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'sales' | 'margin' | 'qty'>('sales');

  const comparisons = useMemo(() => {
    const rows = data?.restaurantComparison ?? [];
    return rows.filter((r) => matchesScope(lockedRestaurant, r.name));
  }, [data?.restaurantComparison, lockedRestaurant]);

  const totalSales = data?.summary.totalOrderValue ?? 0;
  const estFoodCostPct = data?.summary.estimatedFoodCostPct ?? 0;
  const estCogs = Number(((totalSales * estFoodCostPct) / 100).toFixed(2));
  const wastageCost = data?.summary.totalWastageValue ?? 0;
  const grossProfit = Number((totalSales - estCogs).toFixed(2));
  const netMarginAfterWaste = Number((grossProfit - wastageCost).toFixed(2));
  const grossMarginPct = totalSales > 0 ? Number(((grossProfit / totalSales) * 100).toFixed(1)) : 0;

  const recipeRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (data?.recipes ?? []).filter((r) => {
      if (!q) return true;
      return (
        r.menuItem.toLowerCase().includes(q) ||
        r.recipeCode.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'margin') return b.grossMarginPct - a.grossMarginPct;
      if (sortBy === 'qty') return b.hounslowSoldQty - a.hounslowSoldQty;
      return b.hounslowTotalSales - a.hounslowTotalSales;
    });
  }, [data?.recipes, search, sortBy]);

  const exportCsv = () => {
    const headers = ['Menu Item', 'Code', 'Category', 'Sold Qty', 'Sales (£)', 'Est Cost (£)', 'Unit Cost (£)', 'Selling (£)', 'Margin %'];
    const lines = recipeRows.map((r) =>
      [
        `"${r.menuItem.replace(/"/g, '""')}"`,
        r.recipeCode,
        `"${r.category.replace(/"/g, '""')}"`,
        r.hounslowSoldQty,
        r.hounslowTotalSales.toFixed(2),
        r.hounslowTotalCost.toFixed(2),
        r.costPerUnit.toFixed(2),
        r.sellingPrice.toFixed(2),
        `${r.grossMarginPct.toFixed(1)}%`,
      ].join(',')
    );
    const csv = [headers.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `profitability-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Profitability CSV downloaded');
  };

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <TrendingUp size={22} style={{ color: 'var(--primary)' }} /> Profitability & Margin P&amp;L
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Live revenue, recipe COGS, wastage impact, and location margins for{' '}
            <strong>{data?.summary.restaurantName || 'All Restaurants'}</strong>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn-secondary" onClick={() => void refresh()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync Live Data
          </button>
          <button type="button" className="btn-primary" onClick={exportCsv}>
            <Download size={14} /> Export P&amp;L CSV
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="metric-card">
          <div className="flex items-center justify-between">
            <p className="label-text">Total Revenue</p>
            <DollarSign size={16} style={{ color: 'var(--primary)' }} />
          </div>
          <p className="metric-value">£{totalSales.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
          <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
            {data?.summary.totalOrders ?? 0} live orders · £{(data?.summary.paidOrderValue ?? 0).toFixed(2)} paid
          </p>
        </div>

        <div className="metric-card">
          <div className="flex items-center justify-between">
            <p className="label-text">Gross Profit (Est. COGS)</p>
            <Percent size={16} style={{ color: '#16A34A' }} />
          </div>
          <p className="metric-value" style={{ color: '#166534' }}>
            £{grossProfit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
            {grossMarginPct}% gross margin · {estFoodCostPct}% food cost
          </p>
        </div>

        <div className="metric-card">
          <div className="flex items-center justify-between">
            <p className="label-text">Wastage Erosion</p>
            <Trash2 size={16} style={{ color: '#DC2626' }} />
          </div>
          <p className="metric-value" style={{ color: '#991B1B' }}>
            £{wastageCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
            {data?.summary.totalWastageCount ?? 0} recorded wastage events
          </p>
        </div>

        <div className="metric-card">
          <div className="flex items-center justify-between">
            <p className="label-text">Net Contribution</p>
            <Building2 size={16} style={{ color: 'var(--primary)' }} />
          </div>
          <p className="metric-value">
            £{netMarginAfterWaste.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
          <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
            After COGS &amp; wastage deduction
          </p>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <div className="card">
          <h2 className="section-title mb-1">Daily Sales vs Estimated Cost</h2>
          <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)', marginBottom: 14 }}>
            Calculated from live order totals &amp; recipe food cost ratios
          </p>
          <div style={{ height: 270 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.orderTrend ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `£${v}`} />
                <Tooltip formatter={(val: unknown) => `£${Number(val ?? 0).toFixed(2)}`} />
                <Area type="monotone" dataKey="sales" name="Sales" stroke="#991B22" fill="#FEE2E2" strokeWidth={2} />
                <Area type="monotone" dataKey="estimatedCost" name="Est. Cost" stroke="#2563EB" fill="#DBEAFE" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h2 className="section-title mb-1">Location Revenue Comparison</h2>
          <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)', marginBottom: 14 }}>
            Sales vs unpaid balance &amp; wastage across outlets
          </p>
          <div style={{ height: 270 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisons}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `£${v}`} />
                <Tooltip formatter={(val: unknown) => `£${Number(val ?? 0).toFixed(2)}`} />
                <Bar dataKey="paidAmount" name="Paid (£)" fill="#16A34A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="pendingAmount" name="Pending (£)" fill="#D97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Store P&L Table */}
      <div className="card p-0 overflow-hidden mb-6">
        <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: 'var(--border)' }}>
          <div>
            <h2 className="section-title">Outlet P&amp;L Breakdown</h2>
            <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)' }}>
              Real-time invoicing &amp; wastage totals per restaurant
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Restaurant</th>
                <th className="text-right">Orders</th>
                <th className="text-right">Total Sales</th>
                <th className="text-right">Paid</th>
                <th className="text-right">Pending</th>
                <th className="text-right">Wastage Loss</th>
                <th className="text-right">Tracked Lines</th>
              </tr>
            </thead>
            <tbody>
              {comparisons.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    {loading ? 'Loading live restaurant data...' : 'No outlet records available.'}
                  </td>
                </tr>
              ) : (
                comparisons.map((loc) => (
                  <tr key={loc.id}>
                    <td className="font-semibold">{loc.name}</td>
                    <td className="text-right tabular-nums">{loc.ordersCount}</td>
                    <td className="text-right font-semibold tabular-nums">£{loc.totalSales.toFixed(2)}</td>
                    <td className="text-right tabular-nums" style={{ color: '#166534' }}>£{loc.paidAmount.toFixed(2)}</td>
                    <td className="text-right tabular-nums" style={{ color: '#B45309' }}>£{loc.pendingAmount.toFixed(2)}</td>
                    <td className="text-right tabular-nums" style={{ color: '#991B1B' }}>
                      £{loc.wastageValue.toFixed(2)} ({loc.wastageCount})
                    </td>
                    <td className="text-right tabular-nums">
                      {loc.trackedLines}
                      {loc.deficitLines > 0 && (
                        <span className="ml-1 text-xs" style={{ color: '#DC2626' }}>
                          ({loc.deficitLines} deficit)
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Menu Recipe Margin Table */}
      <div className="card p-0 overflow-hidden">
        <div className="px-5 py-4 border-b flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--border)' }}>
          <div>
            <h2 className="section-title">Recipe Cost &amp; Contribution Ranking</h2>
            <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)' }}>
              {recipeRows.length} recipes synced from Central Kitchen
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              className="input-field"
              style={{ width: 220 }}
              placeholder="Filter recipe or category..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="input-field"
              style={{ width: 170 }}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'sales' | 'margin' | 'qty')}
            >
              <option value="sales">Sort by Sales</option>
              <option value="margin">Sort by Margin %</option>
              <option value="qty">Sort by Qty Sold</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Recipe / Menu Item</th>
                <th>Category</th>
                <th className="text-right">Unit Cost</th>
                <th className="text-right">Selling Price</th>
                <th className="text-right">Gross Profit</th>
                <th className="text-right">Margin %</th>
                <th className="text-right">Ordered Qty</th>
                <th className="text-right">Total Sales</th>
              </tr>
            </thead>
            <tbody>
              {recipeRows.slice(0, 40).map((r) => (
                <tr key={r.id}>
                  <td>
                    <p className="font-semibold">{r.menuItem}</p>
                    <p style={{ fontSize: 11, color: 'var(--muted-foreground)', fontFamily: 'monospace' }}>{r.recipeCode}</p>
                  </td>
                  <td><span className="badge badge-neutral">{r.category}</span></td>
                  <td className="text-right tabular-nums">£{r.costPerUnit.toFixed(2)}</td>
                  <td className="text-right tabular-nums font-medium">£{r.sellingPrice.toFixed(2)}</td>
                  <td className="text-right tabular-nums" style={{ color: '#166534' }}>£{r.grossProfitPerUnit.toFixed(2)}</td>
                  <td className="text-right">
                    <span className={`badge ${r.grossMarginPct >= 50 ? 'badge-success' : r.grossMarginPct >= 30 ? 'badge-warning' : 'badge-danger'}`}>
                      {r.grossMarginPct.toFixed(1)}%
                    </span>
                  </td>
                  <td className="text-right tabular-nums">{r.hounslowSoldQty}</td>
                  <td className="text-right tabular-nums font-semibold">£{r.hounslowTotalSales.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </AppLayout>
  );
}
