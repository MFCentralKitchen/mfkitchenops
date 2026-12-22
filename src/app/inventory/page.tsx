'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import AppLayout from '@/components/AppLayout';
import {
  Search,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  X,
  Plus,
  Edit3,
  Trash2,
  Calculator,
  CheckCircle,
  Save,
  Tags,
  MinusCircle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { useHounslowTracking, clearTrackingClientCache } from '@/lib/tracking/useHounslowTracking';
import { HounslowInventoryRow } from '@/lib/tracking/types';
import {
  calculateUnitPricing,
  getAvailableUnitsForItem,
  toBaseUnits,
} from '@/lib/units/unitConversion';

const statusColors: Record<string, { bg: string; text: string; label: string }> = {
  healthy: { bg: '#DCFCE7', text: '#166534', label: 'Healthy' },
  low: { bg: '#FEF3C7', text: '#92400E', label: 'Low Stock' },
  deficit: { bg: '#FEE2E2', text: '#991B1B', label: 'Deficit' },
  expiring: { bg: '#FEF9C3', text: '#854D0E', label: 'Expiring' },
};

const UNIT_OPTIONS = ['kg', 'g', 'L', 'ml', 'Box', 'Packets', 'Pack', 'Bucket', 'Tray', 'Each', 'pcs'];

export default function InventoryPage() {
  const { data, loading, error, refresh } = useHounslowTracking();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [vendorFilter, setVendorFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [displayUnitMode, setDisplayUnitMode] = useState<'default' | 'kg' | 'g'>('default');
  const [acceptingOrderId, setAcceptingOrderId] = useState<string | null>(null);

  // Unit & Quantity Price Calculator Modal
  const [calcItem, setCalcItem] = useState<HounslowInventoryRow | null>(null);
  const [calcUnit, setCalcUnit] = useState('kg');
  const [calcQty, setCalcQty] = useState(1);
  const [calcBoxSizeKg, setCalcBoxSizeKg] = useState(2);

  // Edit Item Modal (MF-kitchen-web parity)
  const [editItem, setEditItem] = useState<HounslowInventoryRow | null>(null);
  const [useStockItem, setUseStockItem] = useState<HounslowInventoryRow | null>(null);
  const [useStockQty, setUseStockQty] = useState('0.5');
  const [useStockReason, setUseStockReason] = useState('Kitchen Prep');
  const [useStockNotes, setUseStockNotes] = useState('');
  const [savingUseStock, setSavingUseStock] = useState(false);
  const [expandedBatchItemId, setExpandedBatchItemId] = useState<string | null>(null);

  const openUseStockModal = (item: HounslowInventoryRow) => {
    setUseStockItem(item);
    const defaultQty = item.availableQuantity > 0 && item.availableQuantity < 1 ? String(item.availableQuantity) : '0.5';
    setUseStockQty(defaultQty);
    setUseStockReason('Kitchen Prep');
    setUseStockNotes('');
  };

  const fifoUsePreview = useMemo(() => {
    if (!useStockItem) return [];
    let rem = Math.max(0, Number(useStockQty) || 0);
    const lots = (useStockItem.batchLots && useStockItem.batchLots.length > 0
      ? useStockItem.batchLots
      : useStockItem.batchCodes.map((c, idx) => ({
          lotId: `${useStockItem.id}-${c}-${idx}`,
          batchCode: c,
          initialQty: idx === 0 ? useStockItem.availableQuantity : 0,
          usedQty: 0,
          remainingQty: idx === 0 ? useStockItem.availableQuantity : 0,
          unit: useStockItem.unit,
          receivedAt: '',
          sourceType: 'app_order' as const,
          sourceRef: c,
        }))
    ).filter((l) => l.remainingQty > 0);
    return lots.map((l) => {
      const deductedQty = Number(Math.min(l.remainingQty, rem).toFixed(2));
      rem = Number(Math.max(0, rem - deductedQty).toFixed(4));
      return {
        lotId: l.lotId,
        batchCode: l.batchCode,
        initialQty: l.initialQty,
        beforeQty: l.remainingQty,
        deductedQty,
        afterQty: Number(Math.max(0, l.remainingQty - deductedQty).toFixed(2)),
        unit: l.unit || useStockItem.unit,
      };
    });
  }, [useStockItem, useStockQty]);

  const handleConfirmUseStock = async () => {
    if (!useStockItem) return;
    const qty = Number(useStockQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error('Enter a positive quantity to use');
      return;
    }
    if (qty > useStockItem.availableQuantity + 0.001) {
      toast.error(`Cannot use more than available stock (${useStockItem.availableQuantity} ${useStockItem.unit})`);
      return;
    }
    setSavingUseStock(true);
    try {
      const fifoBreakdown = fifoUsePreview
        .filter((p) => p.deductedQty > 0)
        .map((p) => ({ batchCode: p.batchCode, deductedQty: p.deductedQty }));
      const res = await fetch('/api/inventory/consume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemName: useStockItem.name,
          itemId: useStockItem.ckItemId || useStockItem.storefrontItemId || useStockItem.id,
          restaurantId: data?.restaurant?.id,
          restaurantName: data?.restaurant?.name,
          quantity: qty,
          unit: useStockItem.unit,
          reason: useStockReason,
          notes: useStockNotes.trim(),
          fifoBreakdown,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Failed to record stock usage');
      toast.success(
        fifoBreakdown.length > 0
          ? `FIFO deducted ${qty} ${useStockItem.unit} (${fifoBreakdown.map((b) => `${b.batchCode}: -${b.deductedQty}`).join(', ')})`
          : `Deducted ${qty} ${useStockItem.unit}`
      );
      clearTrackingClientCache();
      await refresh();
      setUseStockItem(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to deduct FIFO stock');
    } finally {
      setSavingUseStock(false);
    }
  };
  const [editForm, setEditForm] = useState({
    title: '',
    brand: '',
    vendor: '',
    categoryId: '',
    units: 'kg',
    availableQuantity: 0,
    price: 0,
    soldQuantity: 0,
    ckMappedItemId: '',
    ckMappedPackingTypeId: '',
    syncCkStock: true,
    isActive: true,
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // Add Product Modal (MF-kitchen-web parity)
  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({
    title: '',
    brand: 'Madras Flavours',
    vendor: 'Madras Flavours',
    categoryId: '',
    units: 'kg',
    availableQuantity: 0,
    price: 0,
    ckMappedItemId: '',
    ckMappedPackingTypeId: '',
    isActive: true,
  });
  const [savingAdd, setSavingAdd] = useState(false);

  // Category Manager Modal
  const [catOpen, setCatOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [savingCat, setSavingCat] = useState(false);

  const ckCatalog = data?.ckInventoryCatalog ?? [];
  const inventoryData = data?.inventory ?? [];
  const storeCategories = data?.storeCategories ?? [];
  const opsCategories = data?.opsCategories ?? [];
  const pendingOrders = useMemo(
    () => (data?.orders ?? []).filter((o) => o.orderStatus.toLowerCase() === 'pending'),
    [data?.orders]
  );

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(inventoryData.map((i) => i.category)))],
    [inventoryData]
  );

  const vendors = useMemo(
    () => ['All', ...Array.from(new Set(inventoryData.map((i) => i.vendor || 'Madras Flavours').filter(Boolean)))],
    [inventoryData]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inventoryData.filter((item) => {
      const itemVendor = item.vendor || 'Madras Flavours';
      const matchSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        itemVendor.toLowerCase().includes(q) ||
        item.batchCodes.some((c) => c.toLowerCase().includes(q));
      const matchCat = categoryFilter === 'All' || item.category === categoryFilter;
      const matchVendor = vendorFilter === 'All' || itemVendor === vendorFilter;
      const matchStatus = statusFilter === 'All' || item.status === statusFilter;
      return matchSearch && matchCat && matchVendor && matchStatus;
    });
  }, [inventoryData, search, categoryFilter, vendorFilter, statusFilter]);

  const openCalculator = (item: HounslowInventoryRow) => {
    setCalcItem(item);
    setCalcUnit(item.unit || 'kg');
    setCalcQty(1);
    setCalcBoxSizeKg(Number((item.packMultiplierBase / 1000).toFixed(2)) || 1);
  };

  const openEditModal = (item: HounslowInventoryRow) => {
    setEditItem(item);
    setEditForm({
      title: item.name,
      brand: item.brand || 'Madras Flavours',
      vendor: item.vendor || 'Madras Flavours',
      categoryId: item.categoryId || storeCategories[0]?.id || '',
      units: item.unit || 'kg',
      availableQuantity: item.availableQuantity,
      price: item.sellingPrice,
      soldQuantity: item.soldQuantity,
      ckMappedItemId: item.ckItemId || '',
      ckMappedPackingTypeId: item.ckMappedPackingTypeId || '',
      syncCkStock: true,
      isActive: item.isActive,
    });
  };

  const handleSaveEdit = async () => {
    if (!editItem) return;
    setSavingEdit(true);
    try {
      const syncCkStockDelta =
        editForm.syncCkStock && editForm.ckMappedItemId
          ? Number(editForm.availableQuantity) - editItem.availableQuantity
          : 0;
      const res = await fetch(`/api/inventory/${encodeURIComponent(editItem.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editForm.title,
          brand: editForm.brand,
          vendor: editForm.vendor,
          categoryId: editForm.categoryId,
          units: editForm.units,
          availableQuantity: editForm.availableQuantity,
          price: editForm.price,
          soldQuantity: editForm.soldQuantity,
          ckMappedItemId: editForm.ckMappedItemId || null,
          ckMappedPackingTypeId: editForm.ckMappedPackingTypeId || null,
          syncCkStockDelta,
          restaurantId: data?.restaurant?.id || undefined,
          restaurantName: data?.restaurant?.name || undefined,
          isActive: editForm.isActive,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Update failed');
      }
      toast.success(`Updated "${editForm.title}"`);
      setEditItem(null);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save item');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteItem = async (item: HounslowInventoryRow) => {
    if (!item.storefrontItemId) {
      toast.error('Only storefront inventory items can be deleted here.');
      return;
    }
    try {
      const res = await fetch(`/api/inventory/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Delete failed');
      }
      toast.success(`Deleted "${item.name}"`);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Delete failed');
    }
  };

  const handleAddProduct = async () => {
    if (!addForm.title.trim()) {
      toast.error('Product title is required');
      return;
    }
    setSavingAdd(true);
    try {
      const res = await fetch('/api/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...addForm,
          categoryId: addForm.categoryId || storeCategories[0]?.id || '',
          restaurantId: data?.restaurant?.id || undefined,
          restaurantName: data?.restaurant?.name || undefined,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Create failed');
      }
      toast.success(`Added "${addForm.title}" to inventory`);
      setAddOpen(false);
      setAddForm({
        title: '',
        brand: 'Madras Flavours',
        vendor: 'Madras Flavours',
        categoryId: '',
        units: 'kg',
        availableQuantity: 0,
        price: 0,
        ckMappedItemId: '',
        ckMappedPackingTypeId: '',
        isActive: true,
      });
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to add product');
    } finally {
      setSavingAdd(false);
    }
  };

  const handleAcceptPendingOrder = async (orderId: string) => {
    setAcceptingOrderId(orderId);
    try {
      const res = await fetch(`/api/invoices/${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderStatus: 'accepted' }),
      });
      if (!res.ok) throw new Error('Failed to accept order');
      toast.success(`Order ${orderId} accepted — items & batch codes added to inventory`);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Accept failed');
    } finally {
      setAcceptingOrderId(null);
    }
  };

  const totalValue = filtered.reduce((s, i) => s + i.totalValue, 0);
  const totalAcceptedUnits = inventoryData.reduce((s, i) => s + i.acceptedOrderQty, 0);
  const deficitCount = inventoryData.filter((i) => i.status === 'deficit').length;
  const lowStockCount = inventoryData.filter((i) => i.status === 'low').length;

  const calcResult = useMemo(() => {
    if (!calcItem) return null;
    const effectivePackBase =
      calcUnit.toLowerCase() === 'box' || calcUnit.toLowerCase() === 'boxes'
        ? (calcBoxSizeKg > 0 ? calcBoxSizeKg * 1000 : calcItem.packMultiplierBase)
        : calcItem.packMultiplierBase;
    const pricing = calculateUnitPricing({
      primaryPrice: calcItem.sellingPrice,
      primaryUnit: calcItem.unit,
      selectedQty: calcQty,
      selectedUnit: calcUnit,
      packMultiplierBase: effectivePackBase,
      baseUnitType: calcItem.baseUnitType,
    });
    const baseQty = toBaseUnits(calcQty, calcUnit, effectivePackBase, calcItem.baseUnitType);
    return { ...pricing, baseQty };
  }, [calcItem, calcUnit, calcQty, calcBoxSizeKg]);

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title">Inventory · {data?.restaurant.name ?? 'All Restaurants'}</h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Accepted order stock, multi-unit pricing (grams / kgs / boxes), batch codes, and editable storefront inventory
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-secondary" style={{ padding: '8px 12px' }} onClick={() => void refresh()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync Live Data
          </button>
          <button className="btn-secondary" style={{ padding: '8px 12px' }} onClick={() => setCatOpen(true)}>
            <Tags size={14} /> Categories
          </button>
          <button className="btn-primary" style={{ padding: '8px 14px' }} onClick={() => setAddOpen(true)}>
            <Plus size={14} /> Add Product
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="metric-card">
          <p className="label-text">Tracked SKUs</p>
          <p className="metric-value">{inventoryData.length}</p>
          <p style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 2 }}>
            {lowStockCount} low stock
          </p>
        </div>
        <div className="metric-card-success">
          <p className="label-text">Accepted Orders -&gt; Inv</p>
          <p className="metric-value" style={{ color: '#166534' }}>{totalAcceptedUnits}</p>
          <p style={{ fontSize: 11, color: '#166534', marginTop: 2 }}>
            {pendingOrders.length} orders pending acceptance
          </p>
        </div>
        <div className="metric-card">
          <p className="label-text">Positive Stock Value</p>
          <p className="metric-value">£{totalValue.toFixed(2)}</p>
        </div>
        <div className={deficitCount > 0 ? 'metric-card-alert' : 'metric-card'}>
          <p className="label-text">Stock Deficit</p>
          <p className="metric-value" style={{ color: deficitCount > 0 ? '#991B1B' : 'var(--foreground)' }}>
            {deficitCount}
          </p>
        </div>
      </div>

      {/* Pending Orders Waiting to Enter Inventory */}
      {pendingOrders.length > 0 && (
        <div className="card mb-5" style={{ background: '#FFFBEB', borderColor: '#FDE68A' }}>
          <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
            <div>
              <h3 style={{ fontSize: 14, fontWeight: 700, color: '#92400E' }}>
                Pending Orders Awaiting Acceptance ({pendingOrders.length})
              </h3>
              <p style={{ fontSize: 12, color: '#78350F' }}>
                Accept an order to move its quantities and batch codes into active Restaurant Inventory
              </p>
            </div>
            <Link href="/epos-orders" className="text-xs font-semibold" style={{ color: 'var(--primary)', textDecoration: 'none' }}>
              View all in Orders →
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {pendingOrders.slice(0, 6).map((po) => (
              <div
                key={po.id}
                className="flex items-center gap-2 rounded-lg bg-white border px-3 py-2"
                style={{ borderColor: '#FDE68A', fontSize: 12 }}
              >
                <div>
                  <span className="font-mono font-semibold">{po.id}</span>
                  <span style={{ color: 'var(--muted-foreground)', marginLeft: 6 }}>
                    {po.restaurantName} · {po.items.length} items (£{po.totalPrice.toFixed(2)})
                  </span>
                </div>
                <button
                  type="button"
                  disabled={acceptingOrderId === po.id}
                  onClick={() => void handleAcceptPendingOrder(po.id)}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold border-0 cursor-pointer"
                  style={{ background: '#DCFCE7', color: '#166534' }}
                >
                  <CheckCircle size={11} />
                  {acceptingOrderId === po.id ? 'Accepting…' : 'Accept'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="card mb-5" style={{ borderColor: '#FECACA', background: '#FEF2F2', color: '#991B1B', fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* Filters + Unit Display Switch */}
      <div className="card mb-5 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
          <input
            className="input-field pl-9"
            placeholder="Search item name, SKU, or batch code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="input-field" style={{ width: 160 }} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select className="input-field" style={{ width: 160 }} value={vendorFilter} onChange={(e) => setVendorFilter(e.target.value)}>
          {vendors.map((v) => (
            <option key={v} value={v}>{v === 'All' ? 'All Vendors' : v}</option>
          ))}
        </select>
        <select className="input-field" style={{ width: 140 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="All">All Statuses</option>
          <option value="healthy">Healthy</option>
          <option value="low">Low Stock</option>
          <option value="deficit">Deficit</option>
        </select>
        <select
          className="input-field"
          style={{ width: 175 }}
          value={displayUnitMode}
          onChange={(e) => setDisplayUnitMode(e.target.value as typeof displayUnitMode)}
          title="Display unit pricing conversion"
        >
          <option value="default">Show Default Units</option>
          <option value="kg">Show in kg / L</option>
          <option value="g">Show in grams / ml</option>
        </select>
      </div>

      {/* Table */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Item / Pack Size</th>
                <th>Vendor</th>
                <th>Category</th>
                <th>Stock (Left / Acc)</th>
                <th>Unit Pricing</th>
                <th>Batches (Leftover)</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && inventoryData.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    Loading inventory…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    No inventory items matched your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const st = statusColors[item.status] ?? statusColors.healthy;
                  const pricing = calculateUnitPricing({
                    primaryPrice: item.sellingPrice,
                    primaryUnit: item.unit,
                    selectedQty: 1,
                    selectedUnit: item.unit,
                    packMultiplierBase: item.packMultiplierBase,
                    baseUnitType: item.baseUnitType,
                  });

                  const convertedStockDisplay =
                    displayUnitMode === 'kg'
                      ? `${((item.availableQuantity * item.packMultiplierBase) / 1000).toFixed(2)} ${pricing.majorUnitLabel}`
                      : displayUnitMode === 'g'
                        ? `${Math.round(item.availableQuantity * item.packMultiplierBase).toLocaleString()} ${pricing.baseUnitLabel}`
                        : `${item.availableQuantity} ${item.unit}`;

                  const lots = item.batchLots ?? [];
                  const activeLot = lots.find((l) => l.remainingQty > 0) ?? lots[0];
                  const isExpanded = expandedBatchItemId === item.id;

                  return (
                    <React.Fragment key={item.id}>
                      <tr>
                        <td style={{ maxWidth: 195 }}>
                          <div style={{ fontSize: 13, fontWeight: 600 }}>{item.name}</div>
                          <div style={{ fontSize: 11, color: 'var(--muted-foreground)', fontFamily: 'monospace' }}>
                            {item.sku} · 1 {item.unit} = {item.packMultiplierBase} {pricing.baseUnitLabel}
                          </div>
                        </td>
                        <td style={{ fontSize: 12, fontWeight: 500, whiteSpace: 'nowrap' }}>
                          {item.vendor || 'Madras Flavours'}
                        </td>
                        <td style={{ fontSize: 12 }}>{item.category}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <div
                            style={{
                              fontSize: 13,
                              fontWeight: 700,
                              color: item.availableQuantity < 0 ? '#991B1B' : 'var(--foreground)',
                            }}
                          >
                            {convertedStockDisplay}
                          </div>
                          <div style={{ fontSize: 11, color: '#166534' }}>
                            Acc: {item.acceptedOrderQty} {item.unit}
                            {item.pendingOrderQty > 0 && (
                              <span style={{ color: '#92400E', marginLeft: 4 }}>+{item.pendingOrderQty} pend</span>
                            )}
                          </div>
                        </td>
                        <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                          <div style={{ fontWeight: 700 }}>
                            £{item.sellingPrice.toFixed(2)} / {item.unit}
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--muted-foreground)' }}>
                            £{pricing.pricePerKgOrL.toFixed(2)}/{pricing.majorUnitLabel} · £{pricing.pricePerSmallUnit.toFixed(4)}/{pricing.baseUnitLabel}
                          </div>
                        </td>
                        <td>
                          {lots.length > 0 && activeLot ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setExpandedBatchItemId(isExpanded ? null : item.id)}
                                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-mono font-semibold whitespace-nowrap border cursor-pointer"
                                style={{
                                  background: activeLot.batchCode.startsWith('DEFICIT-')
                                    ? '#FEE2E2'
                                    : activeLot.remainingQty > 0
                                      ? '#DCFCE7'
                                      : '#F3F4F6',
                                  borderColor: activeLot.batchCode.startsWith('DEFICIT-')
                                    ? '#FECACA'
                                    : activeLot.remainingQty > 0
                                      ? '#86EFAC'
                                      : '#E5E7EB',
                                  color: activeLot.batchCode.startsWith('DEFICIT-')
                                    ? '#991B1B'
                                    : activeLot.remainingQty > 0
                                      ? '#166534'
                                      : '#6B7280',
                                }}
                                title="Click to inspect leftover quantity per batch"
                              >
                                <span>{activeLot.batchCode}</span>
                                <span>· {activeLot.remainingQty} left</span>
                                {lots.length > 1 && (
                                  <span
                                    className="rounded px-1 text-[10px]"
                                    style={{ background: 'rgba(0,0,0,0.08)' }}
                                  >
                                    +{lots.length - 1}
                                  </span>
                                )}
                                {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                              </button>
                            </div>
                          ) : item.batchCodes.length === 0 ? (
                            <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Unmapped</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {item.batchCodes.slice(0, 2).map((code) => (
                                <Link
                                  key={code}
                                  href={`/batch-genealogy?batch=${encodeURIComponent(code)}`}
                                  className="inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold whitespace-nowrap"
                                  style={{
                                    background: code.startsWith('DEFICIT-') ? '#FEE2E2' : '#DCFCE7',
                                    color: code.startsWith('DEFICIT-') ? '#991B1B' : '#166534',
                                    textDecoration: 'none',
                                  }}
                                >
                                  {code}
                                </Link>
                              ))}
                            </div>
                          )}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '2px 8px',
                              borderRadius: 4,
                              fontSize: 11,
                              fontWeight: 600,
                              background: st.bg,
                              color: st.text,
                            }}
                          >
                            {item.status === 'deficit' && <AlertTriangle size={10} />}
                            {st.label}
                          </span>
                        </td>
                        <td className="text-right" style={{ whiteSpace: 'nowrap' }}>
                          <div className="inline-flex items-center gap-1">
                            {item.availableQuantity > 0 && (
                              <button
                                type="button"
                                className="btn-secondary"
                                style={{
                                  padding: '4px 7px',
                                  fontSize: 11.5,
                                  background: '#FEF2F2',
                                  borderColor: '#FECACA',
                                  color: '#991B1B',
                                }}
                                onClick={() => openUseStockModal(item)}
                                title="Use Stock (FIFO batch deduction)"
                              >
                                <MinusCircle size={12} /> Use
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: '4px 6px' }}
                              onClick={() => openCalculator(item)}
                              title="Quantity & Unit Price Calculator (g/kg/Box)"
                            >
                              <Calculator size={13} />
                            </button>
                            {item.storefrontItemId && (
                              <>
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ padding: '4px 6px' }}
                                  onClick={() => openEditModal(item)}
                                  title="Edit item"
                                >
                                  <Edit3 size={13} />
                                </button>
                                <button
                                  type="button"
                                  className="btn-ghost"
                                  style={{ padding: '4px 5px', color: '#991B1B' }}
                                  onClick={() => void handleDeleteItem(item)}
                                  title="Delete item"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && lots.length > 0 && (
                        <tr style={{ background: '#F8FAFC' }}>
                          <td colSpan={8} style={{ padding: '10px 16px' }}>
                            <div
                              className="rounded-lg overflow-hidden border"
                              style={{ borderColor: 'var(--border)', background: '#FFFFFF' }}
                            >
                              <div
                                className="flex items-center justify-between px-3 py-2 border-b text-xs font-semibold"
                                style={{ borderColor: 'var(--border)', background: '#F1F5F9' }}
                              >
                                <span>Batch-wise Leftover Quantities (FIFO Order) · {item.name}</span>
                                <span style={{ color: '#166534' }}>
                                  Total Leftover: {item.availableQuantity} {item.unit}
                                </span>
                              </div>
                              <table className="w-full text-xs">
                                <thead>
                                  <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--muted-foreground)' }}>
                                    <th className="text-left px-3 py-1.5 font-semibold">Batch Code</th>
                                    <th className="text-left px-3 py-1.5 font-semibold">Source &amp; Received</th>
                                    <th className="text-right px-3 py-1.5 font-semibold">Initial Qty</th>
                                    <th className="text-right px-3 py-1.5 font-semibold">Used Qty</th>
                                    <th className="text-right px-3 py-1.5 font-semibold">Leftover Qty</th>
                                    <th className="text-right px-3 py-1.5 font-semibold">FIFO Status</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {lots.map((lot, idx) => {
                                    const firstActiveIdx = lots.findIndex((l) => l.remainingQty > 0);
                                    const isDepleted = lot.remainingQty <= 0;
                                    const isFifoNext = idx === firstActiveIdx && !isDepleted;
                                    return (
                                      <tr
                                        key={lot.lotId}
                                        style={{
                                          borderBottom: idx < lots.length - 1 ? '1px solid var(--border)' : 'none',
                                          opacity: isDepleted ? 0.65 : 1,
                                        }}
                                      >
                                        <td className="px-3 py-2 font-mono font-bold">
                                          <Link
                                            href={`/batch-genealogy?batch=${encodeURIComponent(lot.batchCode)}`}
                                            style={{ color: 'var(--primary)', textDecoration: 'none' }}
                                          >
                                            {lot.batchCode}
                                          </Link>
                                        </td>
                                        <td className="px-3 py-2" style={{ color: 'var(--muted-foreground)' }}>
                                          {lot.sourceRef || lot.sourceType} · {(lot.receivedAt || '').slice(0, 10) || '—'}
                                        </td>
                                        <td className="px-3 py-2 text-right font-medium">
                                          {lot.initialQty} {lot.unit}
                                        </td>
                                        <td className="px-3 py-2 text-right" style={{ color: lot.usedQty > 0 ? '#991B1B' : 'var(--muted-foreground)' }}>
                                          {lot.usedQty > 0 ? `-${lot.usedQty} ${lot.unit}` : '0'}
                                        </td>
                                        <td
                                          className="px-3 py-2 text-right font-bold"
                                          style={{ color: isDepleted ? '#6B7280' : '#166534' }}
                                        >
                                          {lot.remainingQty} {lot.unit}
                                        </td>
                                        <td className="px-3 py-2 text-right">
                                          <span
                                            className="inline-block rounded px-1.5 py-0.5 text-[10.5px] font-semibold"
                                            style={{
                                              background: isDepleted
                                                ? '#F3F4F6'
                                                : isFifoNext
                                                  ? '#DCFCE7'
                                                  : '#DBEAFE',
                                              color: isDepleted
                                                ? '#6B7280'
                                                : isFifoNext
                                                  ? '#166534'
                                                  : '#1E40AF',
                                            }}
                                          >
                                            {isDepleted ? 'Depleted' : isFifoNext ? 'FIFO #1 (Next)' : 'Queued'}
                                          </span>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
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

      {/* Multi-Unit Quantity & Price Calculator Modal */}
      {calcItem && calcResult && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.45)' }}
          onClick={() => setCalcItem(null)}
        >
          <div className="card w-full max-w-xl" style={{ background: 'var(--card)' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-4">
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 700 }} className="flex items-center gap-2">
                  <Calculator size={17} style={{ color: 'var(--primary)' }} />
                  Unit &amp; Quantity Price Calculator · {calcItem.name}
                </h3>
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                  Base Rate: £{calcItem.sellingPrice.toFixed(2)} per {calcItem.unit} ({calcItem.packMultiplierBase} {calcResult.baseUnitLabel})
                </p>
              </div>
              <button type="button" className="btn-ghost p-1.5" onClick={() => setCalcItem(null)}>
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
              <div>
                <label className="label-text block mb-1">Select Unit</label>
                <select className="input-field" value={calcUnit} onChange={(e) => setCalcUnit(e.target.value)}>
                  {getAvailableUnitsForItem(calcItem.unit, calcItem.baseUnitType).map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text block mb-1">Quantity ({calcUnit})</label>
                <input
                  type="number"
                  min={0}
                  step={calcUnit === 'g' || calcUnit === 'ml' ? 50 : 0.5}
                  className="input-field"
                  value={calcQty}
                  onChange={(e) => setCalcQty(Number(e.target.value) || 0)}
                />
              </div>
              {(calcUnit.toLowerCase() === 'box' || calcUnit.toLowerCase() === 'boxes') && (
                <div>
                  <label className="label-text block mb-1">Box Size ({calcResult.majorUnitLabel})</label>
                  <input
                    type="number"
                    min={0.1}
                    step={0.5}
                    className="input-field"
                    value={calcBoxSizeKg}
                    onChange={(e) => setCalcBoxSizeKg(Number(e.target.value) || 1)}
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
              <div className="p-3 rounded" style={{ background: '#F0FDF4', border: '1px solid #BBF7D0' }}>
                <div style={{ fontSize: 11, color: '#166534' }}>Calculated Price</div>
                <div style={{ fontSize: 18, fontWeight: 700, color: '#166534' }}>£{calcResult.totalPrice.toFixed(2)}</div>
              </div>
              <div className="p-3 rounded" style={{ background: 'var(--background)' }}>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Rate per {calcUnit}</div>
                <div style={{ fontSize: 15, fontWeight: 700 }}>£{calcResult.unitPriceInSelected.toFixed(4)}</div>
              </div>
              <div className="p-3 rounded" style={{ background: 'var(--background)' }}>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Rate per {calcResult.majorUnitLabel}</div>
                <div style={{ fontSize: 15, fontWeight: 700 }}>£{calcResult.pricePerKgOrL.toFixed(2)}</div>
              </div>
              <div className="p-3 rounded" style={{ background: 'var(--background)' }}>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Converted Base Qty</div>
                <div style={{ fontSize: 15, fontWeight: 700 }}>
                  {calcResult.baseQty.toLocaleString()} {calcResult.baseUnitLabel}
                </div>
              </div>
            </div>

            <div>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Linked Batch Codes</div>
              {calcItem.batchCodes.length === 0 ? (
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>No batch codes linked yet.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {calcItem.batchCodes.map((code) => (
                    <Link
                      key={code}
                      href={`/batch-genealogy?batch=${encodeURIComponent(code)}`}
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-mono font-semibold"
                      style={{ background: '#DBEAFE', color: '#1E40AF', textDecoration: 'none' }}
                    >
                      {code} <ExternalLink size={10} />
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Item Modal (MF-kitchen-web parity) */}
      {editItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.45)' }}
          onClick={() => setEditItem(null)}
        >
          <div className="card w-full max-w-2xl" style={{ background: 'var(--card)' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-4 pb-3 border-b" style={{ borderColor: 'var(--border)' }}>
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 700 }}>Edit Inventory Item · {editItem.name}</h3>
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{editItem.sku}</p>
              </div>
              <button type="button" className="btn-ghost p-1.5" onClick={() => setEditItem(null)}>
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-5">
              <div>
                <label className="label-text block mb-1">Title</label>
                <input className="input-field" value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} />
              </div>
              <div>
                <label className="label-text block mb-1">Brand</label>
                <input className="input-field" value={editForm.brand} onChange={(e) => setEditForm({ ...editForm, brand: e.target.value })} />
              </div>
              <div>
                <label className="label-text block mb-1">Vendor</label>
                <input className="input-field" value={editForm.vendor} onChange={(e) => setEditForm({ ...editForm, vendor: e.target.value })} />
              </div>
              <div>
                <label className="label-text block mb-1">Category</label>
                <select className="input-field" value={editForm.categoryId} onChange={(e) => setEditForm({ ...editForm, categoryId: e.target.value })}>
                  {storeCategories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text block mb-1">Units (kg, g, Box, Packets…)</label>
                <select className="input-field" value={UNIT_OPTIONS.includes(editForm.units) ? editForm.units : 'Other'} onChange={(e) => setEditForm({ ...editForm, units: e.target.value })}>
                  {!UNIT_OPTIONS.includes(editForm.units) && <option value="Other">{editForm.units}</option>}
                  {UNIT_OPTIONS.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text block mb-1">Available Quantity ({editForm.units})</label>
                <input
                  type="number"
                  step={0.1}
                  className="input-field"
                  value={editForm.availableQuantity}
                  onChange={(e) => setEditForm({ ...editForm, availableQuantity: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="label-text block mb-1">Price per {editForm.units} (£)</label>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  className="input-field"
                  value={editForm.price}
                  onChange={(e) => setEditForm({ ...editForm, price: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="label-text block mb-1">Sold Quantity</label>
                <input
                  type="number"
                  min={0}
                  className="input-field"
                  value={editForm.soldQuantity}
                  onChange={(e) => setEditForm({ ...editForm, soldQuantity: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="label-text block mb-1">Map to CK Inventory (`ck_inventory`)</label>
                <select
                  className="input-field"
                  value={editForm.ckMappedItemId}
                  onChange={(e) => setEditForm({ ...editForm, ckMappedItemId: e.target.value, ckMappedPackingTypeId: '' })}
                >
                  <option value="">-- Unmapped --</option>
                  {ckCatalog.map((ck) => (
                    <option key={ck.id} value={ck.id}>{ck.name} ({ck.itemCode})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text block mb-1">Recipe Packing Type</label>
                <select
                  className="input-field"
                  value={editForm.ckMappedPackingTypeId}
                  onChange={(e) => setEditForm({ ...editForm, ckMappedPackingTypeId: e.target.value })}
                >
                  <option value="">-- Bulk / Default Unit --</option>
                  {(ckCatalog.find((c) => c.id === editForm.ckMappedItemId)?.packingTypes ?? []).map((pt) => (
                    <option key={pt.id} value={pt.id}>{pt.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editForm.isActive}
                    onChange={(e) => setEditForm({ ...editForm, isActive: e.target.checked })}
                  />
                  Active in Storefront
                </label>
                {editForm.ckMappedItemId && (
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editForm.syncCkStock}
                      onChange={(e) => setEditForm({ ...editForm, syncCkStock: e.target.checked })}
                    />
                    Sync qty delta to CK stock
                  </label>
                )}
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary" onClick={() => setEditItem(null)}>Cancel</button>
                <button type="button" className="btn-primary" disabled={savingEdit} onClick={() => void handleSaveEdit()}>
                  <Save size={14} /> {savingEdit ? 'Saving…' : 'Save Item'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Product Modal (MF-kitchen-web parity) */}
      {addOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.45)' }}
          onClick={() => setAddOpen(false)}
        >
          <div className="card w-full max-w-2xl" style={{ background: 'var(--card)' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-4 pb-3 border-b" style={{ borderColor: 'var(--border)' }}>
              <h3 style={{ fontSize: 16, fontWeight: 700 }}>Add New Product</h3>
              <button type="button" className="btn-ghost p-1.5" onClick={() => setAddOpen(false)}>
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-5">
              <div>
                <label className="label-text block mb-1">Title *</label>
                <input className="input-field" value={addForm.title} onChange={(e) => setAddForm({ ...addForm, title: e.target.value })} placeholder="e.g. Dosa Batter 5kg" />
              </div>
              <div>
                <label className="label-text block mb-1">Brand</label>
                <input className="input-field" value={addForm.brand} onChange={(e) => setAddForm({ ...addForm, brand: e.target.value })} />
              </div>
              <div>
                <label className="label-text block mb-1">Vendor</label>
                <input className="input-field" value={addForm.vendor} onChange={(e) => setAddForm({ ...addForm, vendor: e.target.value })} />
              </div>
              <div>
                <label className="label-text block mb-1">Category</label>
                <select className="input-field" value={addForm.categoryId || storeCategories[0]?.id || ''} onChange={(e) => setAddForm({ ...addForm, categoryId: e.target.value })}>
                  {storeCategories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text block mb-1">Unit</label>
                <select className="input-field" value={addForm.units} onChange={(e) => setAddForm({ ...addForm, units: e.target.value })}>
                  {UNIT_OPTIONS.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text block mb-1">Initial Quantity ({addForm.units})</label>
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  className="input-field"
                  value={addForm.availableQuantity}
                  onChange={(e) => setAddForm({ ...addForm, availableQuantity: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="label-text block mb-1">Price per {addForm.units} (£)</label>
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  className="input-field"
                  value={addForm.price}
                  onChange={(e) => setAddForm({ ...addForm, price: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="label-text block mb-1">Map to CK Inventory (`ck_inventory`)</label>
                <select
                  className="input-field"
                  value={addForm.ckMappedItemId}
                  onChange={(e) => setAddForm({ ...addForm, ckMappedItemId: e.target.value, ckMappedPackingTypeId: '' })}
                >
                  <option value="">-- Unmapped --</option>
                  {ckCatalog.map((ck) => (
                    <option key={ck.id} value={ck.id}>{ck.name} ({ck.itemCode})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text block mb-1">Recipe Packing Type</label>
                <select
                  className="input-field"
                  value={addForm.ckMappedPackingTypeId}
                  onChange={(e) => setAddForm({ ...addForm, ckMappedPackingTypeId: e.target.value })}
                >
                  <option value="">-- Bulk / Default Unit --</option>
                  {(ckCatalog.find((c) => c.id === addForm.ckMappedItemId)?.packingTypes ?? []).map((pt) => (
                    <option key={pt.id} value={pt.id}>{pt.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={addForm.isActive}
                  onChange={(e) => setAddForm({ ...addForm, isActive: e.target.checked })}
                />
                Active in Storefront
              </label>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary" onClick={() => setAddOpen(false)}>Cancel</button>
                <button type="button" className="btn-primary" disabled={savingAdd} onClick={() => void handleAddProduct()}>
                  <Plus size={14} /> {savingAdd ? 'Adding…' : 'Add Product'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manage Categories Modal */}
      {catOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15, 23, 42, 0.5)' }}
          onClick={() => setCatOpen(false)}
        >
          <div
            className="card w-full max-w-lg max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="section-title">Manage MadrasOps Categories</h2>
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                  Saved strictly inside MadrasOps (`ops_categories`) — never affects MF-kitchen-web
                </p>
              </div>
              <button type="button" className="btn-ghost" onClick={() => setCatOpen(false)}>
                <X size={16} />
              </button>
            </div>

            <div className="flex gap-2 mb-4">
              <input
                type="text"
                className="input-field flex-1"
                placeholder="New category name (e.g. Chutneys)"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
              />
              <button
                type="button"
                className="btn-primary shrink-0"
                disabled={savingCat || !newCategoryName.trim()}
                onClick={async () => {
                  setSavingCat(true);
                  try {
                    const res = await fetch('/api/categories', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ category: newCategoryName.trim() }),
                    });
                    if (!res.ok) throw new Error('Failed to add category');
                    setNewCategoryName('');
                    await refresh();
                    toast.success('Category created');
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : 'Failed');
                  } finally {
                    setSavingCat(false);
                  }
                }}
              >
                <Plus size={14} /> Add
              </button>
            </div>

            <div className="space-y-2">
              {opsCategories.length === 0 ? (
                <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)' }}>No custom MadrasOps categories added yet.</p>
              ) : (
                opsCategories.map((cat) => (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg"
                    style={{ border: '1px solid var(--border)', backgroundColor: '#F9FAFB' }}
                  >
                    {editingCatId === cat.id ? (
                      <input
                        type="text"
                        className="input-field flex-1"
                        value={editingCatName}
                        onChange={(e) => setEditingCatName(e.target.value)}
                      />
                    ) : (
                      <span className="font-medium text-sm">{cat.name}</span>
                    )}
                    <div className="flex items-center gap-1">
                      {editingCatId === cat.id ? (
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          disabled={savingCat}
                          onClick={async () => {
                            setSavingCat(true);
                            try {
                              const res = await fetch(`/api/categories/${encodeURIComponent(cat.id)}`, {
                                method: 'PATCH',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ category: editingCatName.trim() }),
                              });
                              if (!res.ok) throw new Error('Update failed');
                              setEditingCatId(null);
                              await refresh();
                              toast.success('Category updated');
                            } catch (e) {
                              toast.error(e instanceof Error ? e.message : 'Failed');
                            } finally {
                              setSavingCat(false);
                            }
                          }}
                        >
                          Save
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ padding: 6 }}
                          onClick={() => {
                            setEditingCatId(cat.id);
                            setEditingCatName(cat.name);
                          }}
                        >
                          <Edit3 size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ padding: 6 }}
                        onClick={async () => {
                          setSavingCat(true);
                          try {
                            const res = await fetch(`/api/categories/${encodeURIComponent(cat.id)}`, {
                              method: 'DELETE',
                            });
                            if (!res.ok) throw new Error('Delete failed');
                            await refresh();
                            toast.success(`Category "${cat.name}" removed`);
                          } catch (e) {
                            toast.error(e instanceof Error ? e.message : 'Failed');
                          } finally {
                            setSavingCat(false);
                          }
                        }}
                      >
                        <Trash2 size={14} style={{ color: '#991B1B' }} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Use Stock (FIFO Batch Deduction) Modal */}
      {useStockItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15, 23, 42, 0.55)' }}
          onClick={() => !savingUseStock && setUseStockItem(null)}
        >
          <div
            className="card w-full max-w-lg p-6 rounded-xl shadow-2xl"
            style={{ background: '#FFFFFF' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 style={{ fontSize: 17, fontWeight: 700 }}>
                  Use Stock (FIFO) · {useStockItem.name}
                </h2>
                <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)', marginTop: 2 }}>
                  Available across active batches: <strong>{useStockItem.availableQuantity} {useStockItem.unit}</strong>
                </p>
              </div>
              <button
                type="button"
                className="btn-ghost p-1.5"
                onClick={() => !savingUseStock && setUseStockItem(null)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 mb-4">
              <div>
                <label className="label-text block mb-1">
                  Quantity Used ({useStockItem.unit}) *
                </label>
                <input
                  type="number"
                  min={0.01}
                  max={useStockItem.availableQuantity}
                  step="any"
                  className="input-field w-full"
                  value={useStockQty}
                  onChange={(e) => setUseStockQty(e.target.value)}
                />
              </div>
              <div>
                <label className="label-text block mb-1">Reason</label>
                <select
                  className="input-field w-full"
                  value={useStockReason}
                  onChange={(e) => setUseStockReason(e.target.value)}
                >
                  <option value="Kitchen Prep">Kitchen Prep</option>
                  <option value="Batch Prep">Batch Prep</option>
                  <option value="Sold / Customer Order">Sold / Customer Order</option>
                  <option value="Staff Meal">Staff Meal</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>

            <div className="mb-4">
              <label className="label-text block mb-1">Notes (optional)</label>
              <input
                type="text"
                className="input-field w-full"
                placeholder="e.g. Evening service batch prep"
                value={useStockNotes}
                onChange={(e) => setUseStockNotes(e.target.value)}
              />
            </div>

            <div
              className="rounded-lg p-3 mb-4"
              style={{ border: '1px solid var(--border)', background: '#F9FAFB' }}
            >
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>
                FIFO Drain Preview (Oldest Batch First)
              </div>
              {fifoUsePreview.length === 0 ? (
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                  No active positive batch lots found.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {fifoUsePreview.map((lot, idx) => (
                    <div
                      key={lot.lotId}
                      className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded"
                      style={{
                        background: lot.deductedQty > 0 ? '#DCFCE7' : '#FFFFFF',
                        border: '1px solid var(--border)',
                      }}
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold">{lot.batchCode}</span>
                        {idx === 0 && (
                          <span
                            className="px-1.5 py-0.5 rounded text-[10px] font-bold"
                            style={{ background: '#166534', color: '#FFFFFF' }}
                          >
                            FIFO #1
                          </span>
                        )}
                        <span style={{ color: 'var(--muted-foreground)' }}>
                          ({lot.beforeQty} {lot.unit} avail)
                        </span>
                      </div>
                      <div className="font-semibold">
                        {lot.deductedQty > 0 ? (
                          <span style={{ color: '#991B1B' }}>
                            -{lot.deductedQty} {lot.unit} &rarr;{' '}
                            <span style={{ color: '#166534' }}>{lot.afterQty} {lot.unit} left</span>
                          </span>
                        ) : (
                          <span style={{ color: 'var(--muted-foreground)' }}>Untouched ({lot.beforeQty} {lot.unit})</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className="btn-secondary"
                disabled={savingUseStock}
                onClick={() => setUseStockItem(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={savingUseStock}
                onClick={() => void handleConfirmUseStock()}
              >
                {savingUseStock ? 'Deducting...' : 'Confirm FIFO Deduction'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
