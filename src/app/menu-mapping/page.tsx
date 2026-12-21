'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Link2,
  Search,
  RefreshCw,
  Edit3,
  Plus,
  CheckCircle2,
  AlertTriangle,
  X,
  Save,
  ArrowRight,
  Package,
} from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '@/components/AppLayout';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import { MenuMappingRow } from '@/lib/tracking/types';

function formatCkStock(stockBase: number, baseUnitType: string): string {
  const u = (baseUnitType || 'kg').toLowerCase();
  if (u === 'kg' || u === 'g') return `${(stockBase / 1000).toFixed(2)} kg`;
  if (u === 'l' || u === 'ml') return `${(stockBase / 1000).toFixed(2)} L`;
  return `${stockBase} pcs`;
}

export default function MenuMappingPage() {
  const { data, loading, error, refresh } = useHounslowTracking();
  const [search, setSearch] = useState('');
  const [mapFilter, setMapFilter] = useState<'all' | 'mapped' | 'unmapped' | 'ordered'>('all');
  const [categoryFilter, setCategoryFilter] = useState('All');

  // Mapping / Edit modal
  const [editing, setEditing] = useState<MenuMappingRow | null>(null);
  const [form, setForm] = useState({
    title: '',
    categoryId: '',
    units: 'kg',
    price: 0,
    availableQuantity: 0,
    isActive: true,
    ckMappedItemId: '',
    ckMappedPackingTypeId: '',
  });
  const [saving, setSaving] = useState(false);

  // Add New Menu Item modal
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
  });

  const menuRows = data?.menuCatalog ?? [];
  const ckCatalog = data?.ckInventoryCatalog ?? [];
  const storeCategories = data?.storeCategories ?? [];

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(menuRows.map((m) => m.category))).sort()],
    [menuRows]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuRows.filter((row) => {
      if (mapFilter === 'mapped' && !row.isMapped) return false;
      if (mapFilter === 'unmapped' && row.isMapped) return false;
      if (mapFilter === 'ordered' && row.orderedQty <= 0) return false;
      if (categoryFilter !== 'All' && row.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        row.title.toLowerCase().includes(q) ||
        row.sku.toLowerCase().includes(q) ||
        (row.ckMappedItemName ?? '').toLowerCase().includes(q) ||
        (row.ckMappedItemCode ?? '').toLowerCase().includes(q) ||
        row.linkedBatchCodes.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [menuRows, mapFilter, categoryFilter, search]);

  const mappedCount = menuRows.filter((m) => m.isMapped).length;
  const unmappedCount = menuRows.filter((m) => !m.isMapped).length;
  const unmappedOrderedCount = menuRows.filter((m) => !m.isMapped && m.orderedQty > 0).length;
  const activeCount = menuRows.filter((m) => m.isActive).length;

  const selectedCkForEdit = useMemo(
    () => ckCatalog.find((c) => c.id === form.ckMappedItemId),
    [ckCatalog, form.ckMappedItemId]
  );
  const selectedCkForAdd = useMemo(
    () => ckCatalog.find((c) => c.id === addForm.ckMappedItemId),
    [ckCatalog, addForm.ckMappedItemId]
  );

  const openMapModal = (row: MenuMappingRow) => {
    setEditing(row);
    setForm({
      title: row.title,
      categoryId: row.categoryId || storeCategories[0]?.id || '',
      units: row.units,
      price: row.price,
      availableQuantity: row.availableQuantity,
      isActive: row.isActive,
      ckMappedItemId: row.ckMappedItemId || '',
      ckMappedPackingTypeId: row.ckMappedPackingTypeId || '',
    });
  };

  const handleSaveMapping = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/inventory/${encodeURIComponent(editing.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: form.title,
          categoryId: form.categoryId,
          units: form.units,
          price: Number(form.price) || 0,
          availableQuantity: Number(form.availableQuantity) || 0,
          isActive: form.isActive,
          ckMappedItemId: form.ckMappedItemId || null,
          ckMappedPackingTypeId: form.ckMappedPackingTypeId || null,
        }),
      });
      if (!res.ok) throw new Error('Failed to save mapping');
      toast.success(
        form.ckMappedItemId
          ? `Mapped "${form.title}" to Central Kitchen inventory`
          : `Updated "${form.title}" (unmapped)`
      );
      setEditing(null);
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateMenuItem = async () => {
    if (!addForm.title.trim()) {
      toast.error('Menu item title is required');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/inventory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...addForm,
          categoryId: addForm.categoryId || storeCategories[0]?.id || '',
          ckMappedItemId: addForm.ckMappedItemId || null,
          ckMappedPackingTypeId: addForm.ckMappedPackingTypeId || null,
          isActive: true,
        }),
      });
      if (!res.ok) throw new Error('Failed to add menu item');
      toast.success(`Menu item "${addForm.title}" created & synced`);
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
      });
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Create failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <Link2 size={22} style={{ color: 'var(--primary)' }} /> Menu Mapping &amp; Inventory Flow
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Link Storefront Menu Items (`inventoryItems`) to Central Kitchen Stock (`ck_inventory`) &amp; Recipe Packing Types for full order-to-batch traceability.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn-secondary" onClick={() => void refresh()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync Live Data
          </button>
          <button type="button" className="btn-primary" onClick={() => setAddOpen(true)}>
            <Plus size={14} /> Add Menu Item
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="metric-card">
          <p className="label-text">Total Menu Items</p>
          <p className="metric-value">{menuRows.length}</p>
          <p style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>{activeCount} active on storefront</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Mapped to CK Stock</p>
          <p className="metric-value" style={{ color: '#166534' }}>{mappedCount}</p>
          <p style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>
            {menuRows.length > 0 ? `${Math.round((mappedCount / menuRows.length) * 100)}% coverage` : '—'}
          </p>
        </div>
        <div className="metric-card">
          <p className="label-text">Unmapped Menu Items</p>
          <p className="metric-value" style={{ color: unmappedCount > 0 ? '#B45309' : '#166534' }}>
            {unmappedCount}
          </p>
          <p style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>Need CK SKU link</p>
        </div>
        <div className={unmappedOrderedCount > 0 ? 'metric-card-alert' : 'metric-card'}>
          <p className="label-text">Ordered While Unmapped</p>
          <p className="metric-value" style={{ color: unmappedOrderedCount > 0 ? '#991B1B' : 'var(--foreground)' }}>
            {unmappedOrderedCount}
          </p>
          <p style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>Orders missing CK batch link</p>
        </div>
      </div>

      {error && (
        <div className="card mb-5" style={{ borderColor: '#FECACA', background: '#FEF2F2', color: '#991B1B', fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* Filters */}
      <div className="card mb-5">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="relative md:col-span-2">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
            <input
              type="text"
              className="input-field pl-9"
              placeholder="Search menu title, CK item name, code, or batch..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select className="input-field" value={mapFilter} onChange={(e) => setMapFilter(e.target.value as typeof mapFilter)}>
            <option value="all">All Menu Items ({menuRows.length})</option>
            <option value="mapped">Mapped to CK ({mappedCount})</option>
            <option value="unmapped">Unmapped ({unmappedCount})</option>
            <option value="ordered">Ordered Items Only</option>
          </select>
          <select className="input-field" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            {categories.map((c) => (
              <option key={c} value={c}>{c === 'All' ? 'All Categories' : c}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Mapping Flow Table */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Storefront Menu Item</th>
                <th>Category &amp; Unit</th>
                <th className="text-right">Price / Stock</th>
                <th>Central Kitchen Mapping</th>
                <th>CK Stock &amp; Packing</th>
                <th>Live Batch Flow</th>
                <th className="text-right">Ordered</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {loading && menuRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    Loading live menus &amp; CK catalogue...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    No menu items matched your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <p className="font-semibold">{row.title}</p>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span style={{ fontSize: 11, fontFamily: 'monospace', color: 'var(--muted-foreground)' }}>
                          {row.sku}
                        </span>
                        {!row.isActive && <span className="badge badge-neutral">Inactive</span>}
                      </div>
                    </td>
                    <td>
                      <span className="badge badge-neutral">{row.category}</span>
                      <p style={{ fontSize: 11.5, color: 'var(--muted-foreground)', marginTop: 2 }}>{row.units}</p>
                    </td>
                    <td className="text-right tabular-nums">
                      <p className="font-semibold">£{row.price.toFixed(2)}</p>
                      <p style={{ fontSize: 11.5, color: row.availableQuantity <= 0 ? '#991B1B' : 'var(--muted-foreground)' }}>
                        Avail: {row.availableQuantity}
                      </p>
                    </td>
                    <td>
                      {row.isMapped ? (
                        <div>
                          <span className="badge badge-success inline-flex items-center gap-1">
                            <CheckCircle2 size={11} /> Mapped
                          </span>
                          <p className="font-medium mt-1" style={{ fontSize: 12.5 }}>
                            {row.ckMappedItemName || row.ckMappedItemId}
                          </p>
                          <p style={{ fontSize: 11, fontFamily: 'monospace', color: 'var(--muted-foreground)' }}>
                            {row.ckMappedItemCode}
                          </p>
                        </div>
                      ) : (
                        <span className="badge badge-warning inline-flex items-center gap-1">
                          <AlertTriangle size={11} /> Unmapped
                        </span>
                      )}
                    </td>
                    <td>
                      {row.isMapped ? (
                        <div>
                          <p className="font-medium" style={{ fontSize: 12.5 }}>
                            {formatCkStock(row.ckStockBase, row.baseUnitType)}
                          </p>
                          <p style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>
                            {row.ckMappedPackingTypeName ? `Pack: ${row.ckMappedPackingTypeName}` : `Bulk (${row.baseUnitType})`}
                          </p>
                        </div>
                      ) : (
                        <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>—</span>
                      )}
                    </td>
                    <td>
                      {row.linkedBatchCodes.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {row.linkedBatchCodes.slice(0, 3).map((code) => (
                            <Link
                              key={code}
                              href={`/batch-genealogy?batch=${encodeURIComponent(code)}`}
                              className="rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold"
                              style={{ background: '#DCFCE7', color: '#166534', textDecoration: 'none' }}
                            >
                              {code}
                            </Link>
                          ))}
                        </div>
                      ) : (
                        <span style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>No batch yet</span>
                      )}
                    </td>
                    <td className="text-right tabular-nums">
                      <p className="font-medium">{row.orderedQty}</p>
                      <p style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>£{row.orderedValue.toFixed(2)}</p>
                    </td>
                    <td className="text-right">
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '5px 10px', fontSize: 12 }}
                        onClick={() => openMapModal(row)}
                      >
                        <Edit3 size={12} /> {row.isMapped ? 'Remap / Edit' : 'Map CK'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit / Map Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(15,23,42,0.5)' }} onClick={() => setEditing(null)}>
          <div className="card w-full max-w-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-4 pb-3 border-b" style={{ borderColor: 'var(--border)' }}>
              <div>
                <h2 className="section-title">Map Menu Item to Central Kitchen</h2>
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{editing.title} ({editing.sku})</p>
              </div>
              <button type="button" className="btn-ghost" onClick={() => setEditing(null)}><X size={16} /></button>
            </div>

            <div className="space-y-4">
              <div className="p-3 rounded-lg" style={{ background: '#FEF2F2', border: '1px solid #FECACA' }}>
                <div className="flex items-center gap-2 text-xs font-semibold mb-2" style={{ color: '#991B1B' }}>
                  <Package size={14} /> Menu <ArrowRight size={12} /> Central Kitchen Stock &amp; Recipe Link
                </div>
                <div className="space-y-3">
                  <div>
                    <label className="label-text block mb-1">Central Kitchen Item (`ck_inventory`)</label>
                    <select
                      className="input-field"
                      value={form.ckMappedItemId}
                      onChange={(e) => setForm({ ...form, ckMappedItemId: e.target.value, ckMappedPackingTypeId: '' })}
                    >
                      <option value="">-- Unmapped --</option>
                      {ckCatalog.map((ck) => (
                        <option key={ck.id} value={ck.id}>
                          {ck.name} ({ck.itemCode}) · Stock {formatCkStock(ck.stockBase, ck.baseUnitType)}
                        </option>
                      ))}
                    </select>
                  </div>
                  {selectedCkForEdit && selectedCkForEdit.packingTypes.length > 0 && (
                    <div>
                      <label className="label-text block mb-1">Recipe Packing Type (optional)</label>
                      <select
                        className="input-field"
                        value={form.ckMappedPackingTypeId}
                        onChange={(e) => setForm({ ...form, ckMappedPackingTypeId: e.target.value })}
                      >
                        <option value="">-- Bulk / Default Unit --</option>
                        {selectedCkForEdit.packingTypes.map((pt) => (
                          <option key={pt.id} value={pt.id}>
                            {pt.name} ({pt.totalBaseMultiplier / 1000} {selectedCkForEdit.baseUnitType}/pack)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="label-text block mb-1">Menu Title</label>
                  <input className="input-field" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                </div>
                <div>
                  <label className="label-text block mb-1">Category</label>
                  <select className="input-field" value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                    {storeCategories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-text block mb-1">Ordering Unit</label>
                  <input className="input-field" value={form.units} onChange={(e) => setForm({ ...form, units: e.target.value })} />
                </div>
                <div>
                  <label className="label-text block mb-1">Selling Price (£)</label>
                  <input type="number" step={0.01} className="input-field" value={form.price} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="label-text block mb-1">Storefront Available Qty</label>
                  <input type="number" step={0.1} className="input-field" value={form.availableQuantity} onChange={(e) => setForm({ ...form, availableQuantity: Number(e.target.value) })} />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                    <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
                    Active on Restaurant Ordering Menu
                  </label>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={saving} onClick={() => void handleSaveMapping()}>
                <Save size={14} /> {saving ? 'Saving...' : 'Save Mapping'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Menu Item Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: 'rgba(15,23,42,0.5)' }} onClick={() => setAddOpen(false)}>
          <div className="card w-full max-w-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-4 pb-3 border-b" style={{ borderColor: 'var(--border)' }}>
              <h2 className="section-title">Add Storefront Menu Item</h2>
              <button type="button" className="btn-ghost" onClick={() => setAddOpen(false)}><X size={16} /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="label-text block mb-1">Menu Item Name *</label>
                <input className="input-field" value={addForm.title} onChange={(e) => setAddForm({ ...addForm, title: e.target.value })} placeholder="e.g. Dosa Batter 5kg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text block mb-1">Category</label>
                  <select className="input-field" value={addForm.categoryId || storeCategories[0]?.id || ''} onChange={(e) => setAddForm({ ...addForm, categoryId: e.target.value })}>
                    {storeCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label-text block mb-1">Unit</label>
                  <input className="input-field" value={addForm.units} onChange={(e) => setAddForm({ ...addForm, units: e.target.value })} />
                </div>
                <div>
                  <label className="label-text block mb-1">Selling Price (£)</label>
                  <input type="number" step={0.01} className="input-field" value={addForm.price} onChange={(e) => setAddForm({ ...addForm, price: Number(e.target.value) })} />
                </div>
                <div>
                  <label className="label-text block mb-1">Initial Qty</label>
                  <input type="number" step={0.1} className="input-field" value={addForm.availableQuantity} onChange={(e) => setAddForm({ ...addForm, availableQuantity: Number(e.target.value) })} />
                </div>
              </div>
              <div>
                <label className="label-text block mb-1">Map to Central Kitchen Item</label>
                <select
                  className="input-field"
                  value={addForm.ckMappedItemId}
                  onChange={(e) => setAddForm({ ...addForm, ckMappedItemId: e.target.value, ckMappedPackingTypeId: '' })}
                >
                  <option value="">-- Leave Unmapped --</option>
                  {ckCatalog.map((ck) => (
                    <option key={ck.id} value={ck.id}>{ck.name} ({ck.itemCode})</option>
                  ))}
                </select>
              </div>
              {selectedCkForAdd && selectedCkForAdd.packingTypes.length > 0 && (
                <div>
                  <label className="label-text block mb-1">Packing Type</label>
                  <select
                    className="input-field"
                    value={addForm.ckMappedPackingTypeId}
                    onChange={(e) => setAddForm({ ...addForm, ckMappedPackingTypeId: e.target.value })}
                  >
                    <option value="">-- Bulk / Default Unit --</option>
                    {selectedCkForAdd.packingTypes.map((pt) => (
                      <option key={pt.id} value={pt.id}>{pt.name}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn-secondary" onClick={() => setAddOpen(false)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={saving} onClick={() => void handleCreateMenuItem()}>
                <Plus size={14} /> {saving ? 'Creating...' : 'Create Menu Item'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
