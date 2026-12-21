'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import AppLayout from '@/components/AppLayout';
import {
  FileText,
  Search,
  RefreshCw,
  Edit3,
  Printer,
  Download,
  X,
  CheckCircle,
  Clock,
  Trash2,
  Plus,
  Save,
  ArrowUpDown,
  Eye,
} from 'lucide-react';
import { toast } from 'sonner';
import StatusBadge from '@/components/ui/StatusBadge';
import { useAuth } from '@/contexts/AuthContext';
import { useHounslowTracking, clearTrackingClientCache } from '@/lib/tracking/useHounslowTracking';
import { HounslowOrder, HounslowOrderLine } from '@/lib/tracking/types';
import { calculateUnitPricing, inferPackMultiplierBase } from '@/lib/units/unitConversion';

function mapStatusVariant(status: string): 'completed' | 'processing' | 'pending' | 'delivered' | 'cancelled' {
  const s = status.toLowerCase();
  if (s === 'delivered' || s === 'received' || s === 'completed') return 'delivered';
  if (s === 'accepted' || s === 'processing' || s === 'shipped') return 'processing';
  if (s === 'cancelled') return 'cancelled';
  return 'pending';
}

const ORDER_STATUSES = ['pending', 'accepted', 'shipped', 'delivered', 'received', 'cancelled'];
const UNIT_CHOICES = ['Packets', 'Boxes', 'kg', 'g', 'L', 'ml', 'Bucket', 'Each', 'pcs'];

function calcDiscounted(total: number, type: 'none' | 'percent' | 'fixed', value: number): number {
  if (type === 'none' || !(value > 0)) return total;
  if (type === 'percent') return Math.max(0, Number((total * (1 - value / 100)).toFixed(2)));
  return Math.max(0, Number((total - value).toFixed(2)));
}

export default function InvoicesPage() {
  const { user } = useAuth();
  const { data, loading, error, refresh } = useHounslowTracking();
  const canEdit = user?.roleKey === 'superadmin';
  const canDelete = canEdit;

  const [search, setSearch] = useState('');
  const [vendorFilter, setVendorFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortKey, setSortKey] = useState<'createdAt' | 'restaurantName' | 'totalPrice'>('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ ids: string[]; label: string } | null>(null);

  // Editable modal state
  const [modalInvoice, setModalInvoice] = useState<HounslowOrder | null>(null);
  const [editItems, setEditItems] = useState<HounslowOrderLine[]>([]);
  const [editOrderStatus, setEditOrderStatus] = useState('pending');
  const [editPaid, setEditPaid] = useState(false);
  const [editDiscountType, setEditDiscountType] = useState<'none' | 'percent' | 'fixed'>('none');
  const [editDiscountValue, setEditDiscountValue] = useState('');
  const [editDiscountReason, setEditDiscountReason] = useState('');
  const [savingModal, setSavingModal] = useState(false);

  const orders = data?.vendorInvoices ?? data?.orders ?? [];

  const vendors = useMemo(
    () => [
      'All',
      ...Array.from(new Set(orders.map((inv) => inv.vendorName || 'Madras Flavours CK'))).sort(),
    ],
    [orders]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = orders.filter((inv) => {
      const vName = inv.vendorName || 'Madras Flavours CK';
      const matchSearch =
        !q ||
        inv.id.toLowerCase().includes(q) ||
        (inv.invoiceNo ?? '').toLowerCase().includes(q) ||
        vName.toLowerCase().includes(q) ||
        inv.restaurantName.toLowerCase().includes(q) ||
        inv.batchCodes.some((c) => c.toLowerCase().includes(q)) ||
        inv.items.some((i) => i.title.toLowerCase().includes(q));
      const matchVendor = vendorFilter === 'All' || vName === vendorFilter;
      const matchStatus = statusFilter === 'All' || inv.orderStatus.toLowerCase() === statusFilter;
      const matchPay =
        paymentFilter === 'all' ||
        (paymentFilter === 'paid' && inv.isBillPaid) ||
        (paymentFilter === 'unpaid' && !inv.isBillPaid);
      const day = inv.createdAt.slice(0, 10);
      const matchFrom = !dateFrom || day >= dateFrom;
      const matchTo = !dateTo || day <= dateTo;
      return matchSearch && matchVendor && matchStatus && matchPay && matchFrom && matchTo;
    });

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'totalPrice') {
        cmp = (a.discountedTotal ?? a.totalPrice) - (b.discountedTotal ?? b.totalPrice);
      } else if (sortKey === 'restaurantName') {
        cmp = a.restaurantName.localeCompare(b.restaurantName);
      } else {
        cmp = a.createdAt.localeCompare(b.createdAt);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [orders, search, vendorFilter, statusFilter, paymentFilter, dateFrom, dateTo, sortKey, sortDir]);

  const toggleSort = (key: typeof sortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const openModal = (inv: HounslowOrder) => {
    setModalInvoice(inv);
    setEditItems(inv.items.map((it) => ({ ...it })));
    setEditOrderStatus(inv.orderStatus);
    setEditPaid(inv.isBillPaid);
    setEditDiscountType(inv.discountType ?? 'none');
    setEditDiscountValue(inv.discountValue != null ? String(inv.discountValue) : '');
    setEditDiscountReason(inv.discountReason ?? '');
  };

  const modalSubtotal = useMemo(
    () =>
      Number(
        editItems.reduce((s, it) => s + (Number(it.price) || 0) * (Number(it.quantity) || 0), 0).toFixed(2)
      ),
    [editItems]
  );

  const modalDiscountedTotal = useMemo(
    () => calcDiscounted(modalSubtotal, editDiscountType, Number(editDiscountValue) || 0),
    [modalSubtotal, editDiscountType, editDiscountValue]
  );

  const getPatchTarget = (inv: HounslowOrder) => {
    if (inv.sourceType === 'purchase_order' || inv.sourceType === 'quick_purchase') {
      return `/api/purchase/${encodeURIComponent(inv.sourceDocId || inv.id)}`;
    }
    return `/api/invoices/${encodeURIComponent(inv.id)}`;
  };

  const patchInvoice = async (inv: HounslowOrder, payload: Record<string, unknown>, successMsg: string) => {
    setSavingId(inv.id);
    try {
      const res = await fetch(getPatchTarget(inv), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          ...(inv.sourceType && inv.sourceType !== 'app_order'
            ? { billingOnly: true, sourceType: inv.sourceType }
            : {}),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to update invoice');
      }
      toast.success(successMsg);
      clearTrackingClientCache();
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Update failed');
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveModal = async () => {
    if (!modalInvoice) return;
    setSavingModal(true);
    try {
      const cleanItems = editItems.map((it) => ({
        title: it.title,
        brand: it.brand || 'Madras Flavours',
        units: it.units || 'Each',
        price: Number(it.price) || 0,
        quantity: Number(it.quantity) || 0,
        ...(it.ckMappedItemId ? { ckMappedItemId: it.ckMappedItemId } : {}),
        ...(it.ckMappedPackingTypeId ? { ckMappedPackingTypeId: it.ckMappedPackingTypeId } : {}),
        ...(it.stockProcessed ? { _stockProcessed: true } : {}),
        ...(it.batchCodes.length > 0 ? { batchCodes: it.batchCodes } : {}),
        ...(it.batchAllocations.length > 0 ? { batchAllocations: it.batchAllocations } : {}),
      }));

      const discVal = editDiscountType !== 'none' ? Number(editDiscountValue) || 0 : 0;

      const res = await fetch(getPatchTarget(modalInvoice), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cleanItems,
          totalPrice: modalSubtotal,
          orderStatus: editOrderStatus,
          isBillPaid: editPaid,
          paymentStatus: editPaid ? 'Paid' : 'Pending',
          discountType: editDiscountType,
          discountValue: editDiscountType !== 'none' ? discVal : null,
          discountReason: editDiscountType !== 'none' ? editDiscountReason : null,
          discountedTotal: modalDiscountedTotal,
          ...(modalInvoice.sourceType && modalInvoice.sourceType !== 'app_order'
            ? { billingOnly: true, sourceType: modalInvoice.sourceType }
            : {}),
        }),
      });

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to save invoice');
      }

      toast.success(`Invoice ${modalInvoice.id} updated`);
      setModalInvoice(null);
      clearTrackingClientCache();
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to update invoice');
    } finally {
      setSavingModal(false);
    }
  };

  const executeDelete = async () => {
    if (!confirmDelete) return;
    try {
      for (const id of confirmDelete.ids) {
        const targetInv = orders.find((o) => o.id === id);
        const delUrl =
          targetInv?.sourceType === 'purchase_order' || targetInv?.sourceType === 'quick_purchase'
            ? `/api/purchase/${encodeURIComponent(targetInv.sourceDocId || targetInv.id)}?sourceType=${targetInv.sourceType}`
            : `/api/invoices/${encodeURIComponent(id)}`;
        const res = await fetch(delUrl, { method: 'DELETE' });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || `Failed to delete ${id}`);
        }
      }
      toast.success(`Deleted ${confirmDelete.ids.length} invoice(s)`);
      setSelectedIds(new Set());
      setConfirmDelete(null);
      clearTrackingClientCache();
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Delete failed');
    }
  };

  const totalValue = filtered.reduce((s, i) => s + (i.discountedTotal ?? i.totalPrice), 0);
  const paidValue = filtered
    .filter((i) => i.isBillPaid)
    .reduce((s, i) => s + (i.discountedTotal ?? i.totalPrice), 0);
  const unpaidValue = totalValue - paidValue;

  const allSelected = filtered.length > 0 && filtered.every((inv) => selectedIds.has(inv.id));

  const exportCsv = () => {
    const headers = ['Invoice ID', 'Restaurant', 'Date', 'Items', 'Status', 'Payment', 'Total (£)', 'Batch Codes'];
    const rows = filtered.map((inv) => [
      inv.id,
      inv.restaurantName,
      inv.createdAt.slice(0, 10),
      String(inv.items.length),
      inv.orderStatus,
      inv.isBillPaid ? 'Paid' : 'Pending',
      (inv.discountedTotal ?? inv.totalPrice).toFixed(2),
      inv.batchCodes.join(' | '),
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `invoices-${data?.restaurant.name.toLowerCase().replace(/\s+/g, '-') ?? 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <FileText size={22} style={{ color: 'var(--primary)' }} />
            Invoices · {data?.restaurant.name ?? 'All Restaurants'}
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Inline order &amp; payment editing, line-item price/qty adjustments, discounts, and batch code traceability
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {canDelete && selectedIds.size > 0 && (
            <button
              className="btn-secondary"
              style={{ padding: '8px 12px', color: '#991B1B', borderColor: '#FECACA', background: '#FEF2F2' }}
              onClick={() =>
                setConfirmDelete({
                  ids: Array.from(selectedIds),
                  label: `${selectedIds.size} selected invoice(s)`,
                })
              }
            >
              <Trash2 size={14} /> Delete Selected ({selectedIds.size})
            </button>
          )}
          <button className="btn-secondary" style={{ padding: '8px 12px' }} onClick={exportCsv}>
            <Download size={14} /> Export CSV
          </button>
          <button className="btn-primary" style={{ padding: '8px 12px' }} onClick={() => void refresh()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync Live Data
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="metric-card">
          <p className="label-text">Invoices Shown</p>
          <p className="metric-value">{filtered.length}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Total Billed</p>
          <p className="metric-value">£{totalValue.toFixed(2)}</p>
        </div>
        <div className="metric-card-success">
          <p className="label-text">Paid Revenue</p>
          <p className="metric-value" style={{ color: '#166534' }}>£{paidValue.toFixed(2)}</p>
        </div>
        <div className={unpaidValue > 0 ? 'metric-card-warning' : 'metric-card'}>
          <p className="label-text">Pending Payment</p>
          <p className="metric-value" style={{ color: unpaidValue > 0 ? '#92400E' : 'var(--foreground)' }}>
            £{unpaidValue.toFixed(2)}
          </p>
        </div>
      </div>

      {error && (
        <div className="card mb-5" style={{ borderColor: '#FECACA', background: '#FEF2F2', color: '#991B1B', fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* Filters */}
      <div className="card mb-5 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
          <input
            className="input-field pl-9"
            placeholder="Search invoice ID, restaurant, item, or batch code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="input-field"
          style={{ width: 165 }}
          value={vendorFilter}
          onChange={(e) => setVendorFilter(e.target.value)}
        >
          {vendors.map((v) => (
            <option key={v} value={v}>{v === 'All' ? 'All Vendors' : v}</option>
          ))}
        </select>
        <select
          className="input-field"
          style={{ width: 150 }}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="All">All Statuses</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>
          ))}
        </select>
        <select
          className="input-field"
          style={{ width: 145 }}
          value={paymentFilter}
          onChange={(e) => setPaymentFilter(e.target.value as typeof paymentFilter)}
        >
          <option value="all">All Payments</option>
          <option value="paid">Paid</option>
          <option value="unpaid">Pending Payment</option>
        </select>
        <input type="date" className="input-field" style={{ width: 150 }} value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        <input type="date" className="input-field" style={{ width: 150 }} value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
      </div>

      {/* Table */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                {canDelete && (
                  <th style={{ width: 38 }}>
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={() => {
                        if (allSelected) setSelectedIds(new Set());
                        else setSelectedIds(new Set(filtered.map((i) => i.id)));
                      }}
                    />
                  </th>
                )}
                <th>Invoice ID</th>
                <th>Vendor</th>
                <th className="cursor-pointer" onClick={() => toggleSort('restaurantName')}>
                  <span className="inline-flex items-center gap-1">Restaurant <ArrowUpDown size={11} /></span>
                </th>
                <th className="cursor-pointer" onClick={() => toggleSort('createdAt')}>
                  <span className="inline-flex items-center gap-1">Date <ArrowUpDown size={11} /></span>
                </th>
                <th>Items</th>
                <th>Batch Codes</th>
                <th className="cursor-pointer" onClick={() => toggleSort('totalPrice')}>
                  <span className="inline-flex items-center gap-1">Amount <ArrowUpDown size={11} /></span>
                </th>
                <th>Order Status</th>
                <th>Payment</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && orders.length === 0 ? (
                <tr>
                  <td colSpan={canDelete ? 11 : 10} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    Loading invoices…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={canDelete ? 11 : 10} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    No invoices matched your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((inv) => {
                  const net = inv.discountedTotal ?? inv.totalPrice;
                  const busy = savingId === inv.id;
                  return (
                    <tr key={inv.id}>
                      {canDelete && (
                        <td>
                          <input
                            type="checkbox"
                            checked={selectedIds.has(inv.id)}
                            onChange={() => {
                              const next = new Set(selectedIds);
                              if (next.has(inv.id)) next.delete(inv.id);
                              else next.add(inv.id);
                              setSelectedIds(next);
                            }}
                          />
                        </td>
                      )}
                      <td className="font-mono font-semibold" style={{ fontSize: 12 }}>
                        <div>{inv.id}</div>
                        {inv.invoiceNo && inv.invoiceNo !== inv.id && (
                          <div style={{ fontSize: 10.5, color: 'var(--muted-foreground)' }}>
                            Inv: {inv.invoiceNo}
                          </div>
                        )}
                      </td>
                      <td style={{ fontSize: 12, fontWeight: 600 }}>
                        {inv.vendorName || 'Madras Flavours CK'}
                      </td>
                      <td style={{ fontSize: 12.5, fontWeight: 500 }}>{inv.restaurantName}</td>
                      <td style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                        {inv.createdAt.slice(0, 10)}
                      </td>
                      <td style={{ fontSize: 12.5 }}>{inv.items.length}</td>
                      <td>
                        <div className="flex flex-wrap gap-1 max-w-[190px]">
                          {inv.batchCodes.slice(0, 3).map((code) => (
                            <Link
                              key={code}
                              href={`/batch-genealogy?batch=${encodeURIComponent(code)}`}
                              className="rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold"
                              style={{
                                background: code.startsWith('DEFICIT-') ? '#FEE2E2' : '#DCFCE7',
                                color: code.startsWith('DEFICIT-') ? '#991B1B' : '#166534',
                                textDecoration: 'none',
                              }}
                            >
                              {code}
                            </Link>
                          ))}
                          {inv.batchCodes.length === 0 && (
                            <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>—</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontSize: 13, fontWeight: 700 }}>£{net.toFixed(2)}</div>
                        {inv.discountedTotal != null && inv.discountedTotal !== inv.totalPrice && (
                          <div style={{ fontSize: 11, color: 'var(--muted-foreground)', textDecoration: 'line-through' }}>
                            £{inv.totalPrice.toFixed(2)}
                          </div>
                        )}
                      </td>
                      <td>
                        {canEdit ? (
                          <select
                            className="input-field"
                            style={{ width: 120, padding: '4px 8px', fontSize: 12 }}
                            value={inv.orderStatus.toLowerCase()}
                            disabled={busy}
                            onChange={(e) =>
                              void patchInvoice(
                                inv,
                                { orderStatus: e.target.value },
                                `Order ${inv.id} marked ${e.target.value}`
                              )
                            }
                          >
                            {ORDER_STATUSES.map((s) => (
                              <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>
                            ))}
                          </select>
                        ) : (
                          <StatusBadge variant={mapStatusVariant(inv.orderStatus)} label={inv.orderStatus} dot />
                        )}
                      </td>
                      <td>
                        {canEdit ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void patchInvoice(
                                inv,
                                { isBillPaid: !inv.isBillPaid, paymentStatus: !inv.isBillPaid ? 'Paid' : 'Pending' },
                                `Invoice ${inv.id} marked ${!inv.isBillPaid ? 'Paid' : 'Pending'}`
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold cursor-pointer border-0"
                            style={{
                              background: inv.isBillPaid ? '#DCFCE7' : '#FEF3C7',
                              color: inv.isBillPaid ? '#166534' : '#92400E',
                            }}
                            title="Click to toggle Paid / Pending"
                          >
                            {inv.isBillPaid ? <CheckCircle size={11} /> : <Clock size={11} />}
                            {inv.isBillPaid ? 'Paid' : 'Pending'}
                          </button>
                        ) : (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
                            style={{
                              background: inv.isBillPaid ? '#DCFCE7' : '#FEF3C7',
                              color: inv.isBillPaid ? '#166534' : '#92400E',
                            }}
                          >
                            {inv.isBillPaid ? <CheckCircle size={11} /> : <Clock size={11} />}
                            {inv.isBillPaid ? 'Paid' : 'Pending'}
                          </span>
                        )}
                      </td>
                      <td>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ padding: '4px 8px', fontSize: 12 }}
                            onClick={() => openModal(inv)}
                          >
                            {canEdit ? <><Edit3 size={12} /> Edit</> : <><Eye size={12} /> View</>}
                          </button>
                          {canDelete && (
                            <button
                              type="button"
                              className="btn-ghost"
                              style={{ padding: 5, color: '#991B1B' }}
                              onClick={() => setConfirmDelete({ ids: [inv.id], label: inv.id })}
                              title="Delete invoice"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Editable Invoice Modal (MF-kitchen-web parity) */}
      {modalInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.5)' }}
          onClick={() => setModalInvoice(null)}
        >
          <div
            className="card w-full max-w-4xl max-h-[92vh] overflow-y-auto"
            style={{ background: 'var(--card)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between mb-4 pb-4 border-b" style={{ borderColor: 'var(--border)' }}>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold" style={{ fontSize: 17 }}>
                    Invoice {modalInvoice.id}
                  </span>
                  <StatusBadge variant={mapStatusVariant(editOrderStatus)} label={editOrderStatus} dot />
                </div>
                <p style={{ fontSize: 13, color: 'var(--muted-foreground)', marginTop: 2 }}>
                  {modalInvoice.restaurantName} · {modalInvoice.createdAt.slice(0, 16).replace('T', ' ')}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '6px 12px', fontSize: 12 }}
                  onClick={() => window.print()}
                >
                  <Printer size={13} /> Print
                </button>
                <button type="button" className="btn-ghost p-1.5" onClick={() => setModalInvoice(null)}>
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Order Status, Payment Status & Discount Controls */}
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3 mb-5 p-4 rounded-xl" style={{ background: 'var(--muted)' }}>
              <div>
                <label className="label-text block mb-1">Order Status</label>
                <select
                  className="input-field"
                  disabled={!canEdit}
                  value={editOrderStatus}
                  onChange={(e) => setEditOrderStatus(e.target.value)}
                >
                  {ORDER_STATUSES.map((s) => (
                    <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text block mb-1">Payment Status</label>
                <select
                  className="input-field"
                  disabled={!canEdit}
                  value={editPaid ? 'paid' : 'pending'}
                  onChange={(e) => setEditPaid(e.target.value === 'paid')}
                >
                  <option value="pending">Pending</option>
                  <option value="paid">Paid</option>
                </select>
              </div>
              <div>
                <label className="label-text block mb-1">Discount Type</label>
                <select
                  className="input-field"
                  disabled={!canEdit}
                  value={editDiscountType}
                  onChange={(e) => setEditDiscountType(e.target.value as 'none' | 'percent' | 'fixed')}
                >
                  <option value="none">No Discount</option>
                  <option value="percent">Percentage (%)</option>
                  <option value="fixed">Fixed Amount (£)</option>
                </select>
              </div>
              <div>
                <label className="label-text block mb-1">
                  {editDiscountType === 'percent' ? 'Discount %' : 'Discount (£)'}
                </label>
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  disabled={!canEdit || editDiscountType === 'none'}
                  className="input-field"
                  value={editDiscountValue}
                  onChange={(e) => setEditDiscountValue(e.target.value)}
                />
              </div>
              <div>
                <label className="label-text block mb-1">Discount Reason</label>
                <input
                  className="input-field"
                  disabled={!canEdit || editDiscountType === 'none'}
                  placeholder="Optional reason..."
                  value={editDiscountReason}
                  onChange={(e) => setEditDiscountReason(e.target.value)}
                />
              </div>
            </div>

            {/* Line Items */}
            <div className="flex items-center justify-between mb-2">
              <h3 style={{ fontSize: 13.5, fontWeight: 700 }}>
                Invoice Items ({editItems.length})
              </h3>
              {canEdit && (
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '5px 10px', fontSize: 12 }}
                  onClick={() =>
                    setEditItems((prev) => [
                      ...prev,
                      {
                        title: 'New Item',
                        brand: 'Madras Flavours',
                        units: 'kg',
                        price: 0,
                        quantity: 1,
                        lineTotal: 0,
                        stockProcessed: false,
                        batchCodes: [],
                        batchAllocations: [],
                      },
                    ])
                  }
                >
                  <Plus size={13} /> Add Line Item
                </button>
              )}
            </div>

            <div className="overflow-x-auto mb-5 border rounded-lg" style={{ borderColor: 'var(--border)' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Item Title</th>
                    <th>Qty</th>
                    <th>Unit</th>
                    <th>Unit Price (£)</th>
                    <th>Batch Codes</th>
                    <th>Line Total</th>
                    {canEdit && <th></th>}
                  </tr>
                </thead>
                <tbody>
                  {editItems.map((line, idx) => {
                    const lineTotal = (Number(line.price) || 0) * (Number(line.quantity) || 0);
                    return (
                      <tr key={`${modalInvoice.id}-edit-${idx}`}>
                        <td>
                          {canEdit ? (
                            <input
                              className="input-field"
                              style={{ minWidth: 165, padding: '6px 8px', fontSize: 12.5 }}
                              value={line.title}
                              onChange={(e) => {
                                const next = [...editItems];
                                next[idx] = { ...line, title: e.target.value };
                                setEditItems(next);
                              }}
                            />
                          ) : (
                            <span style={{ fontSize: 12.5, fontWeight: 600 }}>{line.title}</span>
                          )}
                        </td>
                        <td>
                          {canEdit ? (
                            <input
                              type="number"
                              min={0}
                              step={0.1}
                              className="input-field"
                              style={{ width: 80, padding: '6px 8px', fontSize: 12.5 }}
                              value={line.quantity}
                              onChange={(e) => {
                                const next = [...editItems];
                                next[idx] = { ...line, quantity: Number(e.target.value) };
                                setEditItems(next);
                              }}
                            />
                          ) : (
                            <span style={{ fontSize: 12.5 }}>{line.quantity}</span>
                          )}
                        </td>
                        <td>
                          {canEdit ? (
                            <select
                              className="input-field"
                              style={{ width: 105, padding: '6px 8px', fontSize: 12.5 }}
                              value={UNIT_CHOICES.includes(line.units) ? line.units : 'Other'}
                              onChange={(e) => {
                                const nextUnit = e.target.value;
                                const mult = inferPackMultiplierBase(line.title, line.units, 'kg');
                                const pricing = calculateUnitPricing({
                                  primaryPrice: Number(line.price) || 0,
                                  primaryUnit: line.units || 'kg',
                                  selectedQty: 1,
                                  selectedUnit: nextUnit,
                                  packMultiplierBase: mult,
                                  baseUnitType: nextUnit.toLowerCase() === 'l' || nextUnit.toLowerCase() === 'ml' ? 'l' : 'kg',
                                });
                                const next = [...editItems];
                                next[idx] = { ...line, units: nextUnit, price: Number(pricing.unitPriceInSelected.toFixed(4)) };
                                setEditItems(next);
                              }}
                            >
                              {!UNIT_CHOICES.includes(line.units) && (
                                <option value="Other">{line.units}</option>
                              )}
                              {UNIT_CHOICES.map((u) => (
                                <option key={u} value={u}>{u}</option>
                              ))}
                            </select>
                          ) : (
                            <span style={{ fontSize: 12.5 }}>{line.units}</span>
                          )}
                        </td>
                        <td>
                          {canEdit ? (
                            <input
                              type="number"
                              min={0}
                              step={0.01}
                              className="input-field"
                              style={{ width: 90, padding: '6px 8px', fontSize: 12.5 }}
                              value={line.price}
                              onChange={(e) => {
                                const next = [...editItems];
                                next[idx] = { ...line, price: Number(e.target.value) };
                                setEditItems(next);
                              }}
                            />
                          ) : (
                            <span style={{ fontSize: 12.5 }}>£{Number(line.price).toFixed(2)}</span>
                          )}
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1">
                            {line.batchCodes.length > 0 ? (
                              line.batchCodes.map((c) => (
                                <Link
                                  key={c}
                                  href={`/batch-genealogy?batch=${encodeURIComponent(c)}`}
                                  className="rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold"
                                  style={{ background: '#DCFCE7', color: '#166534', textDecoration: 'none' }}
                                >
                                  {c}
                                </Link>
                              ))
                            ) : (
                              <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>—</span>
                            )}
                          </div>
                        </td>
                        <td style={{ fontWeight: 700 }}>£{lineTotal.toFixed(2)}</td>
                        {canEdit && (
                          <td>
                            <button
                              type="button"
                              className="btn-ghost"
                              style={{ padding: 5, color: '#991B1B' }}
                              onClick={() => setEditItems((prev) => prev.filter((_, i) => i !== idx))}
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1 text-sm">
                <div>
                  <span style={{ color: 'var(--muted-foreground)' }}>Original Total: </span>
                  <span className="font-semibold">£{modalSubtotal.toFixed(2)}</span>
                </div>
                {editDiscountType !== 'none' && (
                  <div style={{ color: '#166534' }}>
                    <span>Discounted Total: </span>
                    <span className="font-bold text-base">£{modalDiscountedTotal.toFixed(2)}</span>
                  </div>
                )}
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary" onClick={() => setModalInvoice(null)}>
                  {canEdit ? 'Cancel' : 'Close'}
                </button>
                {canEdit && (
                  <button type="button" className="btn-primary" disabled={savingModal} onClick={() => void handleSaveModal()}>
                    <Save size={14} /> {savingModal ? 'Saving…' : 'Save Changes'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Dialog */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.45)' }}
          onClick={() => setConfirmDelete(null)}
        >
          <div className="card max-w-md w-full" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: 16, fontWeight: 700, color: '#991B1B' }}>Delete Invoice(s)?</h3>
            <p style={{ fontSize: 13, color: 'var(--muted-foreground)', marginTop: 8 }}>
              Are you sure you want to permanently delete <strong>{confirmDelete.label}</strong>?
            </p>
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn-secondary" onClick={() => setConfirmDelete(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ background: '#991B1B' }}
                onClick={() => void executeDelete()}
              >
                <Trash2 size={14} /> Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
