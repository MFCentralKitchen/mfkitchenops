'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import AppLayout from '@/components/AppLayout';
import {
  FileSpreadsheet,
  Download,
  Printer,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  ArrowLeft,
  Save,
  CheckCircle,
  Clock,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useHounslowTracking, clearTrackingClientCache } from '@/lib/tracking/useHounslowTracking';

type PeriodMode = 'all' | 'fortnight1' | 'fortnight2' | 'month' | 'custom';

interface RowDiscountEdit {
  discountType: 'none' | 'percent' | 'fixed';
  discountValue: string;
  discountReason: string;
}

function calcDiscounted(total: number, type: 'none' | 'percent' | 'fixed', value: number): number {
  if (type === 'none' || !(value > 0)) return total;
  if (type === 'percent') return Math.max(0, Number((total * (1 - value / 100)).toFixed(2)));
  return Math.max(0, Number((total - value).toFixed(2)));
}

export default function ConsolidatedInvoicesPage() {
  const { user, selectedRestaurantId, setSelectedRestaurantId, lockedRestaurant } = useAuth();
  const { data, loading, error, refresh } = useHounslowTracking();
  const canEdit = user?.roleKey === 'superadmin';

  const now = new Date();
  const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const [periodMode, setPeriodMode] = useState<PeriodMode>('all');
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [vendorFilter, setVendorFilter] = useState('All');
  const [expandedInvoiceId, setExpandedInvoiceId] = useState<string | null>(null);
  const [showDiscountCols, setShowDiscountCols] = useState(true);
  const [rowEdits, setRowEdits] = useState<Record<string, RowDiscountEdit>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [bulkUpdating, setBulkUpdating] = useState(false);

  const orders = data?.vendorInvoices ?? data?.orders ?? [];

  const vendors = useMemo(
    () => [
      'All',
      ...Array.from(new Set(orders.map((inv) => inv.vendorName || 'Madras Flavours CK'))).sort(),
    ],
    [orders]
  );

  const dateRange = useMemo(() => {
    if (periodMode === 'all') return { from: '', to: '', label: 'All Loaded Invoices' };
    if (periodMode === 'custom') {
      return {
        from: customFrom,
        to: customTo,
        label: customFrom || customTo ? `${customFrom || 'Start'} to ${customTo || 'Now'}` : 'Custom Range',
      };
    }
    const [yStr, mStr] = selectedMonth.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    const lastDay = new Date(year, month, 0).getDate();
    if (periodMode === 'fortnight1') {
      return {
        from: `${selectedMonth}-01`,
        to: `${selectedMonth}-15`,
        label: `${selectedMonth} · Fortnight 1 (1st – 15th)`,
      };
    }
    if (periodMode === 'fortnight2') {
      return {
        from: `${selectedMonth}-16`,
        to: `${selectedMonth}-${String(lastDay).padStart(2, '0')}`,
        label: `${selectedMonth} · Fortnight 2 (16th – ${lastDay}th)`,
      };
    }
    return {
      from: `${selectedMonth}-01`,
      to: `${selectedMonth}-${String(lastDay).padStart(2, '0')}`,
      label: `${selectedMonth} · Full Month`,
    };
  }, [periodMode, selectedMonth, customFrom, customTo]);

  const filteredOrders = useMemo(() => {
    return orders.filter((inv) => {
      const day = inv.createdAt.slice(0, 10);
      const vName = inv.vendorName || 'Madras Flavours CK';
      if (vendorFilter !== 'All' && vName !== vendorFilter) return false;
      if (dateRange.from && day < dateRange.from) return false;
      if (dateRange.to && day > dateRange.to) return false;
      if (paymentFilter === 'paid' && !inv.isBillPaid) return false;
      if (paymentFilter === 'unpaid' && inv.isBillPaid) return false;
      return true;
    });
  }, [orders, dateRange, vendorFilter, paymentFilter]);

  const byVendor = useMemo(() => {
    const map = new Map<
      string,
      { vendor: string; count: number; grossTotal: number; netTotal: number; paidTotal: number; pendingTotal: number }
    >();
    for (const inv of filteredOrders) {
      const vName = inv.vendorName || 'Madras Flavours CK';
      const cur = map.get(vName) ?? {
        vendor: vName,
        count: 0,
        grossTotal: 0,
        netTotal: 0,
        paidTotal: 0,
        pendingTotal: 0,
      };
      const net = inv.discountedTotal ?? inv.totalPrice;
      cur.count += 1;
      cur.grossTotal += inv.totalPrice;
      cur.netTotal += net;
      if (inv.isBillPaid) cur.paidTotal += net;
      else cur.pendingTotal += net;
      map.set(vName, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.netTotal - a.netTotal);
  }, [filteredOrders]);

  const byRestaurant = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        name: string;
        count: number;
        grossTotal: number;
        netTotal: number;
        paidTotal: number;
        pendingTotal: number;
      }
    >();
    for (const inv of filteredOrders) {
      const cur = map.get(inv.userId) ?? {
        id: inv.userId,
        name: inv.restaurantName,
        count: 0,
        grossTotal: 0,
        netTotal: 0,
        paidTotal: 0,
        pendingTotal: 0,
      };
      const net = inv.discountedTotal ?? inv.totalPrice;
      cur.count += 1;
      cur.grossTotal += inv.totalPrice;
      cur.netTotal += net;
      if (inv.isBillPaid) cur.paidTotal += net;
      else cur.pendingTotal += net;
      map.set(inv.userId, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.netTotal - a.netTotal);
  }, [filteredOrders]);

  const totals = useMemo(() => {
    const gross = filteredOrders.reduce((s, i) => s + i.totalPrice, 0);
    const net = filteredOrders.reduce((s, i) => s + (i.discountedTotal ?? i.totalPrice), 0);
    const discount = gross - net;
    const paid = filteredOrders
      .filter((i) => i.isBillPaid)
      .reduce((s, i) => s + (i.discountedTotal ?? i.totalPrice), 0);
    return { gross, net, discount, paid, pending: net - paid };
  }, [filteredOrders]);

  const getRowEdit = (inv: (typeof filteredOrders)[0]): RowDiscountEdit =>
    rowEdits[inv.id] ?? {
      discountType: inv.discountType ?? 'none',
      discountValue: inv.discountValue != null ? String(inv.discountValue) : '',
      discountReason: inv.discountReason ?? '',
    };

  const getPatchUrl = (inv: (typeof filteredOrders)[0]) =>
    inv.sourceType === 'purchase_order' || inv.sourceType === 'quick_purchase'
      ? `/api/purchase/${encodeURIComponent(inv.sourceDocId || inv.id)}`
      : `/api/invoices/${encodeURIComponent(inv.id)}`;

  const saveRowDiscount = async (inv: (typeof filteredOrders)[0]) => {
    const ed = getRowEdit(inv);
    const discVal = ed.discountType !== 'none' ? Number(ed.discountValue) || 0 : 0;
    const discountedTotal = calcDiscounted(inv.totalPrice, ed.discountType, discVal);
    setSavingId(inv.id);
    try {
      const res = await fetch(getPatchUrl(inv), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          discountType: ed.discountType,
          discountValue: ed.discountType !== 'none' ? discVal : null,
          discountReason: ed.discountType !== 'none' ? ed.discountReason : null,
          discountedTotal,
          ...(inv.sourceType && inv.sourceType !== 'app_order'
            ? { billingOnly: true, sourceType: inv.sourceType }
            : {}),
        }),
      });
      if (!res.ok) throw new Error('Failed to save discount');
      toast.success(`Discount saved for ${inv.id}`);
      clearTrackingClientCache();
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSavingId(null);
    }
  };

  const bulkMarkPayment = async (paid: boolean) => {
    if (filteredOrders.length === 0) return;
    setBulkUpdating(true);
    try {
      for (const inv of filteredOrders) {
        if (inv.isBillPaid === paid) continue;
        await fetch(getPatchUrl(inv), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            isBillPaid: paid,
            paymentStatus: paid ? 'Paid' : 'Pending',
            ...(inv.sourceType && inv.sourceType !== 'app_order'
              ? { billingOnly: true, sourceType: inv.sourceType }
              : {}),
          }),
        });
      }
      toast.success(`Marked statement invoices as ${paid ? 'Paid' : 'Pending'}`);
      clearTrackingClientCache();
      await refresh();
    } catch {
      toast.error('Bulk payment update failed');
    } finally {
      setBulkUpdating(false);
    }
  };

  const exportStatementCsv = () => {
    const headers = ['Restaurant', 'Invoice ID', 'Date', 'Items', 'Gross (£)', 'Net (£)', 'Order Status', 'Payment'];
    const rows = filteredOrders.map((inv) => [
      inv.restaurantName,
      inv.id,
      inv.createdAt.slice(0, 10),
      String(inv.items.length),
      inv.totalPrice.toFixed(2),
      (inv.discountedTotal ?? inv.totalPrice).toFixed(2),
      inv.orderStatus,
      inv.isBillPaid ? 'Paid' : 'Pending',
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `consolidated-statement-${data?.restaurant.name.toLowerCase().replace(/\s+/g, '-') ?? 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isAllRestaurants = selectedRestaurantId === 'all' && !lockedRestaurant;

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <FileSpreadsheet size={22} style={{ color: 'var(--primary)' }} />
            Consolidated Invoices · {data?.restaurant.name ?? 'All Restaurants'}
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Fortnightly, monthly, and custom period billing statements with per-invoice discount editing · {dateRange.label}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {!isAllRestaurants && !lockedRestaurant && (
            <button
              className="btn-secondary"
              style={{ padding: '8px 12px' }}
              onClick={() => setSelectedRestaurantId('all')}
            >
              <ArrowLeft size={14} /> All Restaurants
            </button>
          )}
          <button className="btn-secondary" style={{ padding: '8px 12px' }} onClick={() => window.print()}>
            <Printer size={14} /> Print Statement
          </button>
          <button className="btn-secondary" style={{ padding: '8px 12px' }} onClick={exportStatementCsv}>
            <Download size={14} /> Export CSV
          </button>
          <button className="btn-primary" style={{ padding: '8px 12px' }} onClick={() => void refresh()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync
          </button>
        </div>
      </div>

      {/* Period, Payment & Discount Controls */}
      <div className="card mb-6 flex flex-wrap gap-3 items-center justify-between">
        <div className="flex flex-wrap gap-3 items-center">
          <select
            className="input-field"
            style={{ width: 200 }}
            value={periodMode}
            onChange={(e) => setPeriodMode(e.target.value as PeriodMode)}
          >
            <option value="all">All Loaded Periods</option>
            <option value="fortnight1">Fortnight 1 (1st – 15th)</option>
            <option value="fortnight2">Fortnight 2 (16th – End)</option>
            <option value="month">Full Month</option>
            <option value="custom">Custom Date Range</option>
          </select>

          {(periodMode === 'fortnight1' || periodMode === 'fortnight2' || periodMode === 'month') && (
            <input
              type="month"
              className="input-field"
              style={{ width: 170 }}
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
            />
          )}

          {periodMode === 'custom' && (
            <>
              <input type="date" className="input-field" style={{ width: 155 }} value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
              <input type="date" className="input-field" style={{ width: 155 }} value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
            </>
          )}

          <select
            className="input-field"
            style={{ width: 170 }}
            value={vendorFilter}
            onChange={(e) => setVendorFilter(e.target.value)}
          >
            {vendors.map((v) => (
              <option key={v} value={v}>{v === 'All' ? 'All Vendors' : v}</option>
            ))}
          </select>

          <select
            className="input-field"
            style={{ width: 165 }}
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value as typeof paymentFilter)}
          >
            <option value="all">All Payment Status</option>
            <option value="paid">Paid Only</option>
            <option value="unpaid">Pending Payment Only</option>
          </select>

          {canEdit && (
            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={showDiscountCols}
                onChange={(e) => setShowDiscountCols(e.target.checked)}
              />
              Show Discount Editor
            </label>
          )}
        </div>

        {canEdit && !isAllRestaurants && filteredOrders.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={bulkUpdating}
              className="btn-secondary"
              style={{ padding: '6px 12px', fontSize: 12, color: '#166534' }}
              onClick={() => void bulkMarkPayment(true)}
            >
              <CheckCircle size={13} /> Mark All Paid
            </button>
            <button
              type="button"
              disabled={bulkUpdating}
              className="btn-secondary"
              style={{ padding: '6px 12px', fontSize: 12, color: '#92400E' }}
              onClick={() => void bulkMarkPayment(false)}
            >
              <Clock size={13} /> Mark All Pending
            </button>
          </div>
        )}
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-6">
        <div className="metric-card">
          <p className="label-text">Invoices in Statement</p>
          <p className="metric-value">{filteredOrders.length}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Gross Total</p>
          <p className="metric-value">£{totals.gross.toFixed(2)}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Net Payable</p>
          <p className="metric-value">£{totals.net.toFixed(2)}</p>
          {totals.discount > 0 && (
            <p style={{ fontSize: 11, color: '#166534' }}>Discounts: −£{totals.discount.toFixed(2)}</p>
          )}
        </div>
        <div className="metric-card-success">
          <p className="label-text">Paid</p>
          <p className="metric-value" style={{ color: '#166534' }}>£{totals.paid.toFixed(2)}</p>
        </div>
        <div className={totals.pending > 0 ? 'metric-card-warning' : 'metric-card'}>
          <p className="label-text">Outstanding</p>
          <p className="metric-value" style={{ color: totals.pending > 0 ? '#92400E' : 'var(--foreground)' }}>
            £{totals.pending.toFixed(2)}
          </p>
        </div>
      </div>

      {error && (
        <div className="card mb-5" style={{ borderColor: '#FECACA', background: '#FEF2F2', color: '#991B1B', fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* Restaurant Breakdown (when viewing All Restaurants) */}
      {isAllRestaurants && (
        <div className="card p-0 overflow-hidden mb-6">
          <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
            <h3 style={{ fontSize: 14, fontWeight: 700 }}>
              Restaurant Consolidated Summary ({byRestaurant.length} restaurants)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Restaurant</th>
                  <th>Invoices</th>
                  <th>Gross Total</th>
                  <th>Net Total</th>
                  <th>Paid</th>
                  <th>Outstanding</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {byRestaurant.map((r) => (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 600 }}>{r.name}</td>
                    <td>{r.count}</td>
                    <td>£{r.grossTotal.toFixed(2)}</td>
                    <td style={{ fontWeight: 700 }}>£{r.netTotal.toFixed(2)}</td>
                    <td style={{ color: '#166534', fontWeight: 600 }}>£{r.paidTotal.toFixed(2)}</td>
                    <td style={{ color: r.pendingTotal > 0 ? '#92400E' : 'var(--muted-foreground)', fontWeight: 600 }}>
                      £{r.pendingTotal.toFixed(2)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '5px 10px', fontSize: 12 }}
                        onClick={() => setSelectedRestaurantId(r.id)}
                      >
                        Open Statement
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Vendor Consolidated Summary */}
      {byVendor.length > 0 && (
        <div className="card p-0 overflow-hidden mb-6">
          <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
            <h3 style={{ fontSize: 14, fontWeight: 700 }}>
              Vendor Consolidated Summary ({byVendor.length} vendors)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Vendor / Supplier</th>
                  <th>Invoices</th>
                  <th>Gross Total</th>
                  <th>Net Total</th>
                  <th>Paid</th>
                  <th>Outstanding</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {byVendor.map((v) => (
                  <tr key={v.vendor}>
                    <td style={{ fontWeight: 600 }}>{v.vendor}</td>
                    <td>{v.count}</td>
                    <td>£{v.grossTotal.toFixed(2)}</td>
                    <td style={{ fontWeight: 700 }}>£{v.netTotal.toFixed(2)}</td>
                    <td style={{ color: '#166534', fontWeight: 600 }}>£{v.paidTotal.toFixed(2)}</td>
                    <td style={{ color: v.pendingTotal > 0 ? '#92400E' : 'var(--muted-foreground)', fontWeight: 600 }}>
                      £{v.pendingTotal.toFixed(2)}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '5px 10px', fontSize: 12 }}
                        onClick={() => setVendorFilter(vendorFilter === v.vendor ? 'All' : v.vendor)}
                      >
                        {vendorFilter === v.vendor ? 'Show All' : 'Filter Vendor'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Statement Invoices with Per-Row Discount Editor */}
      <div className="card p-0 overflow-hidden">
        <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
          <h3 style={{ fontSize: 14, fontWeight: 700 }}>
            Statement Invoices ({filteredOrders.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Invoice ID</th>
                <th>Vendor</th>
                <th>Restaurant</th>
                <th>Date</th>
                <th>Gross</th>
                {canEdit && showDiscountCols && (
                  <>
                    <th>Disc. Type</th>
                    <th>Value</th>
                    <th>Reason</th>
                  </>
                )}
                <th>Net</th>
                <th>Payment</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && orders.length === 0 ? (
                <tr>
                  <td colSpan={canEdit && showDiscountCols ? 11 : 8} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    Loading statement invoices…
                  </td>
                </tr>
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={canEdit && showDiscountCols ? 11 : 8} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    No invoices in this period.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((inv) => {
                  const expanded = expandedInvoiceId === inv.id;
                  const ed = getRowEdit(inv);
                  const previewNet = calcDiscounted(
                    inv.totalPrice,
                    ed.discountType,
                    Number(ed.discountValue) || 0
                  );
                  return (
                    <React.Fragment key={inv.id}>
                      <tr>
                        <td className="font-mono font-semibold" style={{ fontSize: 12 }}>
                          <div>{inv.id}</div>
                          {inv.invoiceNo && inv.invoiceNo !== inv.id && (
                            <div style={{ fontSize: 10.5, color: 'var(--muted-foreground)' }}>
                              Inv: {inv.invoiceNo}
                            </div>
                          )}
                        </td>
                        <td style={{ fontSize: 12, fontWeight: 600 }}>{inv.vendorName || 'Madras Flavours CK'}</td>
                        <td style={{ fontWeight: 500 }}>{inv.restaurantName}</td>
                        <td style={{ color: 'var(--muted-foreground)' }}>{inv.createdAt.slice(0, 10)}</td>
                        <td>£{inv.totalPrice.toFixed(2)}</td>
                        {canEdit && showDiscountCols && (
                          <>
                            <td>
                              <select
                                className="input-field"
                                style={{ width: 95, padding: '4px 6px', fontSize: 12 }}
                                value={ed.discountType}
                                onChange={(e) =>
                                  setRowEdits((p) => ({
                                    ...p,
                                    [inv.id]: { ...ed, discountType: e.target.value as RowDiscountEdit['discountType'] },
                                  }))
                                }
                              >
                                <option value="none">None</option>
                                <option value="percent">% Off</option>
                                <option value="fixed">£ Off</option>
                              </select>
                            </td>
                            <td>
                              <input
                                type="number"
                                min={0}
                                step={0.1}
                                disabled={ed.discountType === 'none'}
                                className="input-field"
                                style={{ width: 70, padding: '4px 6px', fontSize: 12 }}
                                value={ed.discountValue}
                                onChange={(e) =>
                                  setRowEdits((p) => ({
                                    ...p,
                                    [inv.id]: { ...ed, discountValue: e.target.value },
                                  }))
                                }
                              />
                            </td>
                            <td>
                              <input
                                className="input-field"
                                disabled={ed.discountType === 'none'}
                                placeholder="Reason"
                                style={{ width: 120, padding: '4px 6px', fontSize: 12 }}
                                value={ed.discountReason}
                                onChange={(e) =>
                                  setRowEdits((p) => ({
                                    ...p,
                                    [inv.id]: { ...ed, discountReason: e.target.value },
                                  }))
                                }
                              />
                            </td>
                          </>
                        )}
                        <td style={{ fontWeight: 700 }}>£{previewNet.toFixed(2)}</td>
                        <td>
                          <span
                            className="rounded-full px-2 py-0.5 text-xs font-semibold"
                            style={{
                              background: inv.isBillPaid ? '#DCFCE7' : '#FEF3C7',
                              color: inv.isBillPaid ? '#166534' : '#92400E',
                            }}
                          >
                            {inv.isBillPaid ? 'Paid' : 'Pending'}
                          </span>
                        </td>
                        <td>
                          <div className="flex items-center gap-1">
                            {canEdit && showDiscountCols && (
                              <button
                                type="button"
                                disabled={savingId === inv.id}
                                className="btn-secondary"
                                style={{ padding: '4px 8px', fontSize: 11.5 }}
                                onClick={() => void saveRowDiscount(inv)}
                              >
                                <Save size={11} /> Save
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn-ghost"
                              style={{ padding: '4px 6px' }}
                              onClick={() => setExpandedInvoiceId(expanded ? null : inv.id)}
                            >
                              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {expanded && (
                        <tr>
                          <td colSpan={canEdit && showDiscountCols ? 11 : 8} style={{ background: 'var(--background)', padding: 16 }}>
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th>Item</th>
                                  <th>Qty</th>
                                  <th>Unit Price</th>
                                  <th>Batch Codes</th>
                                  <th>Line Total</th>
                                </tr>
                              </thead>
                              <tbody>
                                {inv.items.map((line, i) => (
                                  <tr key={`${inv.id}-it-${i}`}>
                                    <td style={{ fontWeight: 600 }}>{line.title}</td>
                                    <td>{line.quantity} {line.units}</td>
                                    <td>£{line.price.toFixed(2)}</td>
                                    <td>
                                      <div className="flex flex-wrap gap-1">
                                        {line.batchCodes.map((c) => (
                                          <Link
                                            key={c}
                                            href={`/batch-genealogy?batch=${encodeURIComponent(c)}`}
                                            className="rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold"
                                            style={{ background: '#DCFCE7', color: '#166534', textDecoration: 'none' }}
                                          >
                                            {c}
                                          </Link>
                                        ))}
                                      </div>
                                    </td>
                                    <td style={{ fontWeight: 700 }}>£{line.lineTotal.toFixed(2)}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppLayout>
  );
}
