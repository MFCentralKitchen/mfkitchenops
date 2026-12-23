'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import AppLayout from '@/components/AppLayout';
import {
  Search,
  RefreshCw,
  Plus,
  X,
  Save,
  Calendar,
  Image as ImageIcon,
  LayoutGrid,
  TrendingUp,
  GitCompare,
  List,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import { HounslowWastageRow } from '@/lib/tracking/types';
import PaginationBar from '@/components/ui/PaginationBar';
import {
  DashboardOverviewView,
  AnalyticsInsightsView,
  RestaurantCompareView,
} from './components/WastageAnalyticsViews';

const WASTE_REASONS = ['Expired / Past Use-By', 'Spoilage / Temperature', 'Prep Trim / Cooking Loss', 'Damaged Packaging', 'Overproduction', 'Other'];

export default function WastagePage() {
  const { user, selectedRestaurantId } = useAuth();
  const { data, loading: trackingLoading, error: trackingError, refresh } = useHounslowTracking();
  const [liveWastage, setLiveWastage] = useState<HounslowWastageRow[]>([]);
  const [wasteLoading, setWasteLoading] = useState(true);
  const [wasteError, setWasteError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [timePeriod, setTimePeriod] = useState<'today' | '2d' | '7d' | '30d' | '90d' | 'all' | 'custom'>('30d');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [itemFilter, setItemFilter] = useState('All');
  const [reasonFilter, setReasonFilter] = useState('All');
  const [restaurantFilter, setRestaurantFilter] = useState('All');
  const [onlyWithImage, setOnlyWithImage] = useState(false);
  const [hideNoWaste, setHideNoWaste] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'insights' | 'compare' | 'detailed'>('overview');
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string; subtitle: string } | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [recordOpen, setRecordOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const isSuperAdmin = user?.roleKey === 'superadmin';
  const scopeId = selectedRestaurantId || data?.restaurant?.id || 'all';

  const loadWastage = useCallback(async () => {
    setWasteLoading(true);
    setWasteError(null);
    try {
      const res = await fetch(
        `/api/wastage?restaurantId=${encodeURIComponent(scopeId || 'all')}`,
        { cache: 'no-store' }
      );
      if (!res.ok) throw new Error('Failed to load wastage from Central Kitchen');
      const json = (await res.json()) as { records?: HounslowWastageRow[] };
      setLiveWastage(json.records ?? []);
    } catch (e) {
      setWasteError(e instanceof Error ? e.message : 'Unable to load wastage');
    } finally {
      setWasteLoading(false);
    }
  }, [scopeId]);

  useEffect(() => {
    void loadWastage();
  }, [loadWastage]);

  useEffect(() => {
    setRestaurantFilter('All');
  }, [scopeId]);
  const [form, setForm] = useState({
    sourceItemId: '',
    itemName: '',
    wastedQuantity: 1,
    unit: 'kg',
    estimatedValue: 0,
    reason: WASTE_REASONS[0],
    description: '',
    date: new Date().toISOString().slice(0, 10),
  });

  const handleSelectItem = (itemId: string) => {
    const inv = (data?.inventory ?? []).find((i) => i.id === itemId);
    if (!inv) {
      setForm((f) => ({ ...f, sourceItemId: '', itemName: '' }));
      return;
    }
    const unitCost = inv.costPerUnit > 0 ? inv.costPerUnit : inv.sellingPrice;
    setForm((f) => ({
      ...f,
      sourceItemId: inv.ckItemId || inv.id,
      itemName: inv.name,
      unit: inv.unit || 'kg',
      estimatedValue: Number((f.wastedQuantity * unitCost).toFixed(2)),
    }));
  };

  const handleRecordWastage = async () => {
    if (!form.itemName.trim()) {
      toast.error('Enter or select an item name');
      return;
    }
    if (!(form.wastedQuantity > 0)) {
      toast.error('Enter wasted quantity > 0');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/wastage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          userId: data?.restaurant?.id && data.restaurant.id !== 'all' ? data.restaurant.id : undefined,
        }),
      });
      if (!res.ok) throw new Error('Failed to record wastage');
      await Promise.all([refresh(), loadWastage()]);
      toast.success(`Wastage logged for ${form.itemName}`);
      setRecordOpen(false);
      setForm({
        sourceItemId: '',
        itemName: '',
        wastedQuantity: 1,
        unit: 'kg',
        estimatedValue: 0,
        reason: WASTE_REASONS[0],
        description: '',
        date: new Date().toISOString().slice(0, 10),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to log wastage');
    } finally {
      setSaving(false);
    }
  };

  const loading = wasteLoading || trackingLoading;
  const error = wasteError || trackingError;

  const wastageData = useMemo(() => {
    const inv = data?.inventory ?? [];
    return liveWastage.map((w) => {
      const invMatch = inv.find(
        (i) =>
          (w.sourceItemId && (i.id === w.sourceItemId || i.ckItemId === w.sourceItemId || i.storefrontItemId === w.sourceItemId)) ||
          i.name.trim().toLowerCase() === w.itemName.trim().toLowerCase()
      );
      const mergedCodes = Array.from(
        new Set([...(w.linkedBatchCodes ?? []), ...(invMatch?.batchCodes ?? [])])
      ).filter((c) => c && !c.startsWith('DEFICIT-'));
      return { ...w, linkedBatchCodes: mergedCodes };
    });
  }, [liveWastage, data?.inventory]);

  const restaurantOptions = useMemo(
    () => ['All', ...Array.from(new Set(wastageData.map((w) => w.restaurantName))).sort()],
    [wastageData]
  );

  const periodCutoff = useMemo(() => {
    const d = new Date();
    if (timePeriod === 'today') return d.toISOString().slice(0, 10);
    if (timePeriod === '2d') {
      d.setUTCDate(d.getUTCDate() - 2);
      return d.toISOString().slice(0, 10);
    }
    if (timePeriod === '7d') {
      d.setUTCDate(d.getUTCDate() - 7);
      return d.toISOString().slice(0, 10);
    }
    if (timePeriod === '30d') {
      d.setUTCDate(d.getUTCDate() - 30);
      return d.toISOString().slice(0, 10);
    }
    if (timePeriod === '90d') {
      d.setUTCDate(d.getUTCDate() - 90);
      return d.toISOString().slice(0, 10);
    }
    return '';
  }, [timePeriod]);

  const itemOptions = useMemo(
    () => ['All', ...Array.from(new Set(wastageData.map((w) => w.itemName).filter(Boolean))).sort()],
    [wastageData]
  );

  const reasons = useMemo(
    () => ['All', ...Array.from(new Set(wastageData.map((w) => w.reason)))],
    [wastageData]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return wastageData.filter((w) => {
      if (hideNoWaste && (w.itemType === 'no_waste' || w.reason.toLowerCase() === 'no waste')) {
        return false;
      }
      if (onlyWithImage && !w.imageUrl) {
        return false;
      }
      if (timePeriod === 'custom') {
        if (dateFrom && w.date < dateFrom) return false;
        if (dateTo && w.date > dateTo) return false;
      } else if (periodCutoff && w.date < periodCutoff) {
        return false;
      }
      const matchRest =
        restaurantFilter === 'All' || w.restaurantName === restaurantFilter;
      const matchItem = itemFilter === 'All' || w.itemName === itemFilter;
      const matchSearch =
        !q ||
        w.itemName.toLowerCase().includes(q) ||
        w.userName.toLowerCase().includes(q) ||
        w.restaurantName.toLowerCase().includes(q) ||
        w.description.toLowerCase().includes(q) ||
        w.linkedBatchCodes.some((c) => c.toLowerCase().includes(q));
      const matchReason = reasonFilter === 'All' || w.reason === reasonFilter;
      return matchRest && matchItem && matchSearch && matchReason;
    });
  }, [wastageData, search, reasonFilter, restaurantFilter, itemFilter, hideNoWaste, onlyWithImage, timePeriod, periodCutoff, dateFrom, dateTo]);

  const totalWastageCost = filtered.reduce((s, w) => s + w.estimatedValue, 0);
  const linkedCount = filtered.filter((w) => w.linkedBatchCodes.length > 0).length;
  const imageCount = filtered.filter((w) => Boolean(w.imageUrl)).length;

  const periodDays = useMemo(() => {
    if (timePeriod === 'today') return 1;
    if (timePeriod === '2d') return 2;
    if (timePeriod === '7d') return 7;
    if (timePeriod === '30d') return 30;
    if (timePeriod === '90d') return 90;
    if (timePeriod === 'custom' && dateFrom && dateTo) {
      const diff = Math.round(
        (new Date(dateTo).getTime() - new Date(dateFrom).getTime()) / (1000 * 60 * 60 * 24)
      ) + 1;
      return Math.max(1, diff);
    }
    const dates = filtered
      .map((r) => (r.date || '').slice(0, 10))
      .filter((d) => d.length === 10)
      .sort();
    if (dates.length >= 2) {
      const diff = Math.round(
        (new Date(dates[dates.length - 1]).getTime() - new Date(dates[0]).getTime()) /
          (1000 * 60 * 60 * 24)
      ) + 1;
      return Math.max(1, diff);
    }
    return 1;
  }, [timePeriod, dateFrom, dateTo, filtered]);

  useEffect(() => {
    if (!isSuperAdmin && activeTab === 'compare') {
      setActiveTab('overview');
    }
  }, [isSuperAdmin, activeTab]);

  useEffect(() => {
    setPage(1);
  }, [search, reasonFilter, restaurantFilter, itemFilter, hideNoWaste, onlyWithImage, timePeriod, dateFrom, dateTo, scopeId]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = useMemo(
    () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filtered, safePage, pageSize]
  );

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title">Wastage · {data?.restaurant.name ?? 'All Restaurants'}</h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Complete waste records from Madras Central Kitchen for {data?.restaurant.name ?? 'all restaurants'} linked to batch codes
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            className="btn-secondary"
            style={{ padding: '8px 12px' }}
            onClick={() => void Promise.all([refresh(), loadWastage()])}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync Live Data
          </button>
          <button className="btn-primary" style={{ padding: '8px 14px' }} onClick={() => setRecordOpen(true)}>
            <Plus size={14} /> Record Wastage
          </button>
        </div>
      </div>

      {error && (
        <div className="card mb-5" style={{ borderColor: '#FECACA', background: '#FEF2F2', color: '#991B1B', fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* Filters */}
      <div className="card mb-5 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-3">
            <label className="label-text block mb-1">Time Period</label>
            <div className="relative">
              <Calendar size={14} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--muted-foreground)' }} />
              <select
                className="input-field pl-9"
                value={timePeriod}
                onChange={(e) => setTimePeriod(e.target.value as typeof timePeriod)}
              >
                <option value="today">Today</option>
                <option value="2d">Last 2 Days</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
                <option value="90d">Last 90 Days</option>
                <option value="all">All Time</option>
                <option value="custom">Custom Date Range</option>
              </select>
            </div>
          </div>

          <div className="md:col-span-3">
            <label className="label-text block mb-1">Restaurant</label>
            {isSuperAdmin ? (
              <select
                className="input-field"
                value={restaurantFilter}
                onChange={(e) => setRestaurantFilter(e.target.value)}
              >
                {restaurantOptions.map((r) => (
                  <option key={r} value={r}>
                    {r === 'All' ? `All (${data?.restaurant.name ?? 'All Restaurants'})` : r}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                readOnly
                className="input-field"
                style={{ background: '#F9FAFB', color: 'var(--muted-foreground)' }}
                value={data?.restaurant.name ?? user?.restaurant ?? 'Restaurant'}
              />
            )}
          </div>

          <div className="md:col-span-3">
            <label className="label-text block mb-1">Item Filter</label>
            <select
              className="input-field"
              value={itemFilter}
              onChange={(e) => setItemFilter(e.target.value)}
            >
              {itemOptions.map((it) => (
                <option key={it} value={it}>
                  {it === 'All' ? `All Items (${itemOptions.length - 1})` : it}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="label-text block mb-1">Reason</label>
            <select
              className="input-field"
              value={reasonFilter}
              onChange={(e) => setReasonFilter(e.target.value)}
            >
              {reasons.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </div>
        </div>

        {timePeriod === 'custom' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="label-text block mb-1">From Date</label>
              <input
                type="date"
                className="input-field"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
            </div>
            <div>
              <label className="label-text block mb-1">To Date</label>
              <input
                type="date"
                className="input-field"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-3 items-center pt-1">
          <div className="relative flex-1 min-w-[220px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
            <input
              className="input-field pl-9"
              placeholder="Search item, staff, restaurant, notes, or batch code..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer" style={{ color: 'var(--muted-foreground)' }}>
            <input
              type="checkbox"
              checked={onlyWithImage}
              onChange={(e) => setOnlyWithImage(e.target.checked)}
            />
            With Photo ({imageCount})
          </label>
          <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer" style={{ color: 'var(--muted-foreground)' }}>
            <input
              type="checkbox"
              checked={hideNoWaste}
              onChange={(e) => setHideNoWaste(e.target.checked)}
            />
            Hide &ldquo;No Waste&rdquo;
          </label>
        </div>
      </div>

      {/* View Mode Tabs */}
      <div className="card p-1.5 mb-5 flex flex-wrap items-center gap-1">
        {(
          [
            { id: 'overview', label: 'DASHBOARD OVERVIEW', icon: LayoutGrid },
            { id: 'insights', label: 'ANALYTICS INSIGHTS', icon: TrendingUp },
            ...(isSuperAdmin
              ? [{ id: 'compare' as const, label: 'RESTAURANT COMPARE', icon: GitCompare }]
              : []),
            { id: 'detailed', label: 'DETAILED VIEW', icon: List },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className="flex items-center gap-2 px-4 py-2.5 text-xs font-bold tracking-wide transition-colors rounded-lg"
              style={{
                color: active ? '#991B1B' : '#4B5563',
                background: active ? '#FEF2F2' : 'transparent',
                borderBottom: active ? '2px solid #991B1B' : '2px solid transparent',
              }}
            >
              <Icon size={15} />
              <span>{tab.label}</span>
              {tab.id === 'detailed' && (
                <span
                  className="ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold"
                  style={{
                    background: active ? '#991B1B' : '#E5E7EB',
                    color: active ? '#FFFFFF' : '#374151',
                  }}
                >
                  {filtered.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {activeTab === 'overview' && (
        <DashboardOverviewView
          records={filtered}
          periodDays={periodDays}
          isSuperAdmin={isSuperAdmin}
        />
      )}

      {activeTab === 'insights' && <AnalyticsInsightsView records={filtered} />}

      {activeTab === 'compare' && isSuperAdmin && (
        <RestaurantCompareView records={filtered} />
      )}

      {activeTab === 'detailed' && (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-5">
            <div className="metric-card">
              <p className="label-text">Filtered Records</p>
              <p className="metric-value">{filtered.length}</p>
            </div>
            <div className="metric-card-alert">
              <p className="label-text">Total Wastage Value</p>
              <p className="metric-value" style={{ color: '#991B1B' }}>
                £{wastageData.reduce((s, w) => s + w.estimatedValue, 0).toFixed(2)}
              </p>
            </div>
            <div className="metric-card">
              <p className="label-text">Filtered Value</p>
              <p className="metric-value">£{totalWastageCost.toFixed(2)}</p>
            </div>
            <div className="metric-card">
              <p className="label-text">Batch-Linked Records</p>
              <p className="metric-value" style={{ color: '#166534' }}>{linkedCount}</p>
            </div>
          </div>

          {/* Table */}
          <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Restaurant</th>
                <th>Item</th>
                <th>Qty</th>
                <th>Est. Value</th>
                <th>Reason</th>
                <th>Logged By</th>
                <th>Image</th>
                <th>Linked Batch Codes</th>
              </tr>
            </thead>
            <tbody>
              {loading && wastageData.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    Loading {data?.restaurant?.name ?? 'restaurant'} wastage records…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    No wastage records matched your filters.
                  </td>
                </tr>
              ) : (
                paginated.map((w) => (
                  <tr key={w.id}>
                    <td style={{ fontSize: 12, color: 'var(--muted-foreground)', whiteSpace: 'nowrap' }}>{w.date}</td>
                    <td style={{ fontSize: 12, fontWeight: 500 }}>{w.restaurantName}</td>
                    <td>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{w.itemName}</div>
                      <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                        {w.itemType}
                        {w.description ? ` · ${w.description}` : ''}
                      </div>
                    </td>
                    <td style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>
                      {w.quantity} {w.unit}
                    </td>
                    <td style={{ fontSize: 13, fontWeight: 700, color: '#991B1B' }}>
                      £{w.estimatedValue.toFixed(2)}
                    </td>
                    <td style={{ fontSize: 12 }}>{w.reason}</td>
                    <td style={{ fontSize: 12 }}>{w.userName}</td>
                    <td>
                      {w.imageUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewImage({
                              url: w.imageUrl!,
                              title: w.itemName,
                              subtitle: `${w.restaurantName} · ${w.date} · ${w.quantity} ${w.unit} (£${w.estimatedValue.toFixed(2)})`,
                            })
                          }
                          title="View waste photo"
                          style={{
                            width: 40,
                            height: 40,
                            padding: 0,
                            borderRadius: 8,
                            overflow: 'hidden',
                            border: '1px solid var(--border)',
                            cursor: 'pointer',
                            background: '#F9FAFB',
                          }}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={w.imageUrl}
                            alt={w.itemName}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        </button>
                      ) : (
                        <div
                          className="flex items-center justify-center rounded-lg border"
                          style={{
                            width: 40,
                            height: 40,
                            background: '#F3F4F6',
                            borderColor: 'var(--border)',
                            color: '#9CA3AF',
                          }}
                          title="No photo attached"
                        >
                          <ImageIcon size={15} />
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {w.linkedBatchCodes.length === 0 ? (
                          <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>—</span>
                        ) : (
                          w.linkedBatchCodes.slice(0, 3).map((code) => (
                            <Link
                              key={code}
                              href={`/batch-genealogy?batch=${encodeURIComponent(code)}`}
                              className="rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold"
                              style={{ background: '#DCFCE7', color: '#166534', textDecoration: 'none' }}
                            >
                              {code}
                            </Link>
                          ))
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <PaginationBar
          totalItems={filtered.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>
        </>
      )}

      {previewImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15, 23, 42, 0.75)' }}
          onClick={() => setPreviewImage(null)}
        >
          <div
            className="card max-w-2xl w-full p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 style={{ fontSize: 15, fontWeight: 700 }}>{previewImage.title}</h3>
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{previewImage.subtitle}</p>
              </div>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setPreviewImage(null)}
                aria-label="Close image preview"
              >
                <X size={18} />
              </button>
            </div>
            <div className="rounded-xl overflow-hidden border bg-black/5 flex items-center justify-center" style={{ borderColor: 'var(--border)', maxHeight: '70vh' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewImage.url}
                alt={previewImage.title}
                style={{ maxWidth: '100%', maxHeight: '68vh', objectFit: 'contain' }}
              />
            </div>
          </div>
        </div>
      )}

      {recordOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15, 23, 42, 0.5)' }}
          onClick={() => setRecordOpen(false)}
        >
          <div className="card w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="section-title">Record Wastage Incident</h2>
              <button type="button" className="btn-ghost" onClick={() => setRecordOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="label-text block mb-1">Link to Live Inventory SKU (optional)</label>
                <select
                  className="input-field"
                  value={(data?.inventory ?? []).find((i) => (i.ckItemId || i.id) === form.sourceItemId)?.id || ''}
                  onChange={(e) => handleSelectItem(e.target.value)}
                >
                  <option value="">-- Custom / Manual Item --</option>
                  {(data?.inventory ?? []).map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.name} ({inv.sku})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text block mb-1">Item Name *</label>
                <input
                  type="text"
                  className="input-field"
                  value={form.itemName}
                  onChange={(e) => setForm({ ...form, itemName: e.target.value })}
                  placeholder="e.g. Dosa Batter"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="label-text block mb-1">Quantity *</label>
                  <input
                    type="number"
                    min={0.1}
                    step={0.1}
                    className="input-field"
                    value={form.wastedQuantity}
                    onChange={(e) => setForm({ ...form, wastedQuantity: Number(e.target.value) })}
                  />
                </div>
                <div>
                  <label className="label-text block mb-1">Unit</label>
                  <input
                    type="text"
                    className="input-field"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label-text block mb-1">Est. Value (£)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    className="input-field"
                    value={form.estimatedValue}
                    onChange={(e) => setForm({ ...form, estimatedValue: Number(e.target.value) })}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text block mb-1">Reason</label>
                  <select
                    className="input-field"
                    value={form.reason}
                    onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  >
                    {WASTE_REASONS.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-text block mb-1">Date</label>
                  <input
                    type="date"
                    className="input-field"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                  />
                </div>
              </div>
              <div>
                <label className="label-text block mb-1">Notes</label>
                <input
                  type="text"
                  className="input-field"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Optional batch note or reason detail"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn-secondary" onClick={() => setRecordOpen(false)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={saving} onClick={() => void handleRecordWastage()}>
                <Save size={14} /> {saving ? 'Saving...' : 'Submit Wastage'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
