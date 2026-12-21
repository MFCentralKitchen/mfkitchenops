'use client';

import React, { useMemo } from 'react';
import { BarChart3, Download, FileSpreadsheet, RefreshCw } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import AppLayout from '@/components/AppLayout';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import { matchesScope, useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';

const PIE_COLORS = ['#991B22', '#2563EB', '#16A34A', '#D97706', '#7C3AED', '#0891B2'];

function triggerCsvDownload(filename: string, headers: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ReportsAnalyticsPage() {
  const { lockedRestaurant } = useAuth();
  const { data, loading, refresh } = useHounslowTracking();

  const comparison = useMemo(
    () => (data?.restaurantComparison ?? []).filter((r) => matchesScope(lockedRestaurant, r.name)),
    [data?.restaurantComparison, lockedRestaurant]
  );

  const wastageByReason = useMemo(() => {
    const map = new Map<string, { reason: string; value: number; count: number }>();
    for (const w of data?.wastage ?? []) {
      const reason = w.reason || 'Other';
      const cur = map.get(reason) ?? { reason, value: 0, count: 0 };
      cur.value = Number((cur.value + w.estimatedValue).toFixed(2));
      cur.count += 1;
      map.set(reason, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.value - a.value);
  }, [data?.wastage]);

  const topItems = useMemo(() => {
    return [...(data?.recipes ?? [])]
      .sort((a, b) => b.hounslowTotalSales - a.hounslowTotalSales)
      .slice(0, 8)
      .map((r) => ({
        name: r.menuItem,
        sales: r.hounslowTotalSales,
        margin: r.grossMarginPct,
        qty: r.hounslowSoldQty,
      }));
  }, [data?.recipes]);

  const dateTag = new Date().toISOString().slice(0, 10);

  const exportReports = [
    {
      id: 'orders',
      title: 'Orders & Invoices Ledger',
      desc: `${data?.orders.length ?? 0} live orders with batch codes, payment state & totals.`,
      onDownload: () => {
        triggerCsvDownload(
          `orders-ledger-${dateTag}.csv`,
          ['Order ID', 'Restaurant', 'Date', 'Status', 'Payment', 'Total (£)', 'Batch Codes'],
          (data?.orders ?? []).map((o) => [
            o.id,
            o.restaurantName,
            o.createdAt,
            o.orderStatus,
            o.isBillPaid ? 'Paid' : 'Pending',
            o.totalPrice.toFixed(2),
            o.batchCodes.join(' | '),
          ])
        );
        toast.success('Exported Orders & Invoices Ledger');
      },
    },
    {
      id: 'inventory',
      title: 'Inventory Valuation & Batch Trace',
      desc: `${data?.inventory.length ?? 0} SKUs with CK stock, available units, pricing & batch codes.`,
      onDownload: () => {
        triggerCsvDownload(
          `inventory-valuation-${dateTag}.csv`,
          ['SKU', 'Item', 'Category', 'Available', 'Unit', 'Cost (£)', 'Selling (£)', 'Batch Codes', 'Status'],
          (data?.inventory ?? []).map((i) => [
            i.sku,
            i.name,
            i.category,
            i.availableQuantity,
            i.unit,
            i.costPerUnit.toFixed(2),
            i.sellingPrice.toFixed(2),
            i.batchCodes.join(' | '),
            i.status,
          ])
        );
        toast.success('Exported Inventory Valuation');
      },
    },
    {
      id: 'batches',
      title: 'Production & Raw GRN Batches',
      desc: `${data?.batches.length ?? 0} unified Julian Type 1 & GRN Type 2 batches.`,
      onDownload: () => {
        triggerCsvDownload(
          `batches-register-${dateTag}.csv`,
          ['Batch Code', 'Type', 'Item', 'Date', 'Initial Qty', 'Remaining', 'Unit', 'Status', 'Linked Orders'],
          (data?.batches ?? []).map((b) => [
            b.batchCode,
            b.batchType,
            b.itemName,
            b.date,
            b.qtyInitial,
            b.qtyRemaining,
            b.unit,
            b.status,
            b.hounslowOrders.length,
          ])
        );
        toast.success('Exported Production & GRN Batches');
      },
    },
    {
      id: 'wastage',
      title: 'Wastage & Loss Breakdown',
      desc: `${data?.wastage.length ?? 0} recorded spoilage/prep wastage incidents.`,
      onDownload: () => {
        triggerCsvDownload(
          `wastage-report-${dateTag}.csv`,
          ['Date', 'Restaurant', 'Item', 'Qty', 'Unit', 'Est. Value (£)', 'Reason', 'Staff'],
          (data?.wastage ?? []).map((w) => [
            w.date,
            w.restaurantName,
            w.itemName,
            w.quantity,
            w.unit,
            w.estimatedValue.toFixed(2),
            w.reason,
            w.userName,
          ])
        );
        toast.success('Exported Wastage Breakdown');
      },
    },
  ];

  const handleExportAll = () => {
    exportReports.forEach((r) => r.onDownload());
  };

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <BarChart3 size={22} style={{ color: 'var(--primary)' }} /> Reports &amp; Live Analytics
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Real-time operational analytics and downloadable CSV exports for{' '}
            <strong>{data?.summary.restaurantName || 'All Restaurants'}</strong>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn-secondary" onClick={() => void refresh()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync Live Data
          </button>
          <button type="button" className="btn-primary" onClick={handleExportAll}>
            <Download size={14} /> Export All CSVs
          </button>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <div className="card">
          <h2 className="section-title mb-1">Sales by Outlet (£)</h2>
          <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)', marginBottom: 14 }}>
            Live order totals across connected Madras Flavours locations
          </p>
          <div style={{ height: 270 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparison}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `£${v}`} />
                <Tooltip formatter={(val: unknown) => `£${Number(val ?? 0).toFixed(2)}`} />
                <Bar dataKey="totalSales" name="Total Sales (£)" fill="#991B22" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h2 className="section-title mb-1">Wastage Value by Reason</h2>
          <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)', marginBottom: 14 }}>
            Distribution of live wastage losses (£)
          </p>
          <div style={{ height: 270 }}>
            {wastageByReason.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm" style={{ color: 'var(--muted-foreground)' }}>
                No wastage records in current scope
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={wastageByReason}
                    dataKey="value"
                    nameKey="reason"
                    cx="50%"
                    cy="50%"
                    outerRadius={95}
                    label={({ name, value }) => `${name}: £${Number(value).toFixed(0)}`}
                  >
                    {wastageByReason.map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val: unknown) => `£${Number(val ?? 0).toFixed(2)}`} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Top Selling Recipes */}
      <div className="card mb-6 p-0 overflow-hidden">
        <div className="px-5 py-4 border-b" style={{ borderColor: 'var(--border)' }}>
          <h2 className="section-title">Top Performing Recipes</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Recipe</th>
                <th className="text-right">Units Sold</th>
                <th className="text-right">Sales (£)</th>
                <th className="text-right">Gross Margin %</th>
              </tr>
            </thead>
            <tbody>
              {topItems.map((it) => (
                <tr key={it.name}>
                  <td className="font-semibold">{it.name}</td>
                  <td className="text-right tabular-nums">{it.qty}</td>
                  <td className="text-right tabular-nums font-semibold">£{it.sales.toFixed(2)}</td>
                  <td className="text-right tabular-nums">{it.margin.toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Export Cards */}
      <h2 className="section-title mb-3">Downloadable Live Reports</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {exportReports.map((rep) => (
          <div key={rep.id} className="card flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg" style={{ backgroundColor: '#FEF2F2', color: 'var(--primary)' }}>
                <FileSpreadsheet size={18} />
              </div>
              <div>
                <p className="font-semibold" style={{ fontSize: 14 }}>{rep.title}</p>
                <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)', marginTop: 2 }}>{rep.desc}</p>
              </div>
            </div>
            <button type="button" className="btn-secondary shrink-0" onClick={rep.onDownload}>
              <Download size={14} /> CSV
            </button>
          </div>
        ))}
      </div>
    </AppLayout>
  );
}
