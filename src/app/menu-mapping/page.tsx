'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Link2,
  Search,
  RefreshCw,
  Plus,
  AlertTriangle,
  X,
  Trash2,
  CheckCircle2,
  Webhook,
  Copy,
  Edit3,
} from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '@/components/AppLayout';
import { useHounslowTracking, clearTrackingClientCache } from '@/lib/tracking/useHounslowTracking';
import { EposMenuMappingRow, EposUnmappedItem } from '@/lib/tracking/types';

const PORTION_UNITS = ['g', 'kg', 'ml', 'L', 'pcs', 'Each', 'Box', 'Pack', 'Packet'];

interface PendingDraftSelection {
  recipeId: string;
  qtyPerOrder: number;
  unit: string;
}

export default function MenuMappingPage() {
  const { data, loading, error, refresh } = useHounslowTracking();
  const [search, setSearch] = useState('');
  const [savingKey, setSavingKey] = useState<string | null>(null);

  // Per-row selection state for unmapped EPOS items -> Recipe Costing menu
  const [rowDrafts, setRowDrafts] = useState<Record<string, PendingDraftSelection>>({});

  // Add / Import EPOS Item modal
  const [eposModalOpen, setEposModalOpen] = useState(false);
  const [eposInput, setEposInput] = useState({
    eposItemId: '',
    eposItemName: '',
    portion: 'UNIT',
    quantity: 1,
  });
  const [submittingEpos, setSubmittingEpos] = useState(false);

  // Edit existing mapping modal
  const [editingMap, setEditingMap] = useState<EposMenuMappingRow | null>(null);
  const [editMapDraft, setEditMapDraft] = useState<PendingDraftSelection>({
    recipeId: '',
    qtyPerOrder: 1,
    unit: 'kg',
  });

  const unmappedItems = data?.eposUnmappedItems ?? [];
  const mappings = data?.eposMappings ?? [];
  const recipes = data?.recipes ?? [];
  const eposStats = data?.eposStats ?? { totalEvents: 0, processedEvents: 0 };

  const filteredUnmapped = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return unmappedItems;
    return unmappedItems.filter(
      (u) =>
        u.eposItemName.toLowerCase().includes(q) ||
        u.eposItemId.toLowerCase().includes(q) ||
        u.portion.toLowerCase().includes(q)
    );
  }, [unmappedItems, search]);

  const filteredMappings = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return mappings;
    return mappings.filter(
      (m) =>
        m.eposItemName.toLowerCase().includes(q) ||
        m.eposItemId.toLowerCase().includes(q) ||
        m.recipeName.toLowerCase().includes(q) ||
        m.recipeCode.toLowerCase().includes(q)
    );
  }, [mappings, search]);

  const updateRowDraft = (eposItemId: string, patch: Partial<PendingDraftSelection>) => {
    setRowDrafts((prev) => {
      const current = prev[eposItemId] ?? { recipeId: '', qtyPerOrder: 1, unit: 'kg' };
      return { ...prev, [eposItemId]: { ...current, ...patch } };
    });
  };

  const handleSelectRecipeForRow = (eposItemId: string, recipeId: string) => {
    const rec = recipes.find((r) => r.id === recipeId);
    updateRowDraft(eposItemId, {
      recipeId,
      qtyPerOrder: rec ? rec.yieldQty || 1 : 1,
      unit: rec ? rec.yieldUnit || 'kg' : 'kg',
    });
  };

  const handleMapUnmappedItem = async (item: EposUnmappedItem) => {
    const draft = rowDrafts[item.eposItemId];
    if (!draft?.recipeId) {
      toast.error('Select a Recipe Costing menu item first');
      return;
    }
    const selectedRecipe = recipes.find((r) => r.id === draft.recipeId);
    if (!selectedRecipe) {
      toast.error('Selected recipe not found');
      return;
    }

    setSavingKey(item.eposItemId);
    try {
      const res = await fetch('/api/epos/mappings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: item.restaurantId || data?.restaurant?.id,
          restaurantName: item.restaurantName || data?.restaurant?.name,
          eposItemId: item.eposItemId,
          eposItemName: item.eposItemName,
          portion: item.portion,
          recipeId: selectedRecipe.id,
          recipeName: selectedRecipe.menuItem,
          recipeCode: selectedRecipe.recipeCode,
          qtyPerOrder: Number(draft.qtyPerOrder) > 0 ? Number(draft.qtyPerOrder) : 1,
          unit: draft.unit || selectedRecipe.yieldUnit || 'kg',
          unmappedDocId: item.id,
          unmappedCollection: item.sourceCollection,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Failed to save mapping');

      toast.success(
        `Mapped "${item.eposItemName}" -> "${selectedRecipe.menuItem}" (${draft.qtyPerOrder} ${draft.unit})`
      );
      clearTrackingClientCache();
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Mapping failed');
    } finally {
      setSavingKey(null);
    }
  };

  const handleSaveEditedMapping = async () => {
    if (!editingMap || !editMapDraft.recipeId) return;
    const selectedRecipe = recipes.find((r) => r.id === editMapDraft.recipeId);
    if (!selectedRecipe) {
      toast.error('Select a valid recipe');
      return;
    }
    setSavingKey(editingMap.id);
    try {
      const res = await fetch('/api/epos/mappings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingMap.id,
          restaurantId: editingMap.restaurantId,
          restaurantName: editingMap.restaurantName,
          eposItemId: editingMap.eposItemId,
          eposItemName: editingMap.eposItemName,
          portion: editingMap.portion,
          recipeId: selectedRecipe.id,
          recipeName: selectedRecipe.menuItem,
          recipeCode: selectedRecipe.recipeCode,
          qtyPerOrder: Number(editMapDraft.qtyPerOrder) > 0 ? Number(editMapDraft.qtyPerOrder) : 1,
          unit: editMapDraft.unit || 'kg',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Failed to update mapping');
      toast.success(`Updated mapping for "${editingMap.eposItemName}"`);
      setEditingMap(null);
      clearTrackingClientCache();
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Update failed');
    } finally {
      setSavingKey(null);
    }
  };

  const handleDeleteMapping = async (row: EposMenuMappingRow) => {
    setSavingKey(row.id);
    try {
      const res = await fetch(`/api/epos/mappings?id=${encodeURIComponent(row.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to remove mapping');
      toast.success(`Removed mapping "${row.eposItemName}"`);
      clearTrackingClientCache();
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Delete failed');
    } finally {
      setSavingKey(null);
    }
  };

  const handleSubmitEposItem = async () => {
    if (!eposInput.eposItemId.trim() && !eposInput.eposItemName.trim()) {
      toast.error('Enter EPOS Item ID or EPOS Item Name');
      return;
    }
    setSubmittingEpos(true);
    try {
      const res = await fetch('/api/epos/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          restaurantId: data?.restaurant?.id,
          restaurantName: data?.restaurant?.name,
          eposItemId: eposInput.eposItemId.trim(),
          eposItemName: eposInput.eposItemName.trim(),
          portion: eposInput.portion.trim() || 'UNIT',
          quantity: Number(eposInput.quantity) || 1,
        }),
      });
      const json = (await res.json()) as { mappedHits?: number; unmappedHits?: number; error?: string };
      if (!res.ok) throw new Error(json.error || 'Failed to add EPOS item');

      if ((json.mappedHits ?? 0) > 0) {
        toast.success('EPOS item already mapped — deducted inventory in FIFO order');
      } else {
        toast.success('Added unmapped EPOS item for Recipe Mapping');
      }
      setEposInput({ eposItemId: '', eposItemName: '', portion: 'UNIT', quantity: 1 });
      setEposModalOpen(false);
      clearTrackingClientCache();
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to send EPOS item');
    } finally {
      setSubmittingEpos(false);
    }
  };

  const webhookEndpoint =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/epos/webhook`
      : '/api/epos/webhook';

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <Link2 size={22} style={{ color: 'var(--primary)' }} /> EPOS Item &amp; Menu Mapping
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Map unconnected EPOS items to your{' '}
            <Link href="/recipe-costing" style={{ color: 'var(--primary)', fontWeight: 600, textDecoration: 'none' }}>
              Recipe Costing Menu
            </Link>{' '}
            with quantity per sale for automatic FIFO inventory deduction · {eposStats.totalEvents} events received · {eposStats.processedEvents} processed
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn-secondary" onClick={() => void refresh()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync Live Data
          </button>
          <button type="button" className="btn-primary" onClick={() => setEposModalOpen(true)}>
            <Plus size={14} /> Add / Push EPOS Item
          </button>
        </div>
      </div>

      {/* Warning Banner when Unmapped EPOS items exist */}
      {unmappedItems.length > 0 && (
        <div
          className="card mb-5 flex items-center gap-3"
          style={{ background: '#FFFBEB', borderColor: '#FDE68A' }}
        >
          <AlertTriangle size={20} style={{ color: '#D97706', flexShrink: 0 }} />
          <div style={{ fontSize: 13 }}>
            <strong style={{ color: '#92400E' }}>{unmappedItems.length} unmapped EPOS item(s)</strong>
            <span style={{ color: '#78350F', marginLeft: 8 }}>
              These EPOS items are not yet connected to a Recipe Costing menu item. Select a recipe and deduction quantity below, then click Map.
            </span>
          </div>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className={unmappedItems.length > 0 ? 'metric-card-alert' : 'metric-card'}>
          <p className="label-text">Unmapped EPOS Items</p>
          <p className="metric-value" style={{ color: unmappedItems.length > 0 ? '#B45309' : '#166534' }}>
            {unmappedItems.length}
          </p>
          <p style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>Awaiting recipe connection</p>
        </div>
        <div className="metric-card-success">
          <p className="label-text">Active Mappings</p>
          <p className="metric-value" style={{ color: '#166534' }}>{mappings.length}</p>
          <p style={{ fontSize: 11.5, color: '#166534' }}>Connected to Recipe Costing</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Recipe Costing Menu</p>
          <p className="metric-value">{recipes.length}</p>
          <p style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>
            {recipes.length === 0 ? (
              <Link href="/recipe-costing" style={{ color: 'var(--primary)', fontWeight: 600, textDecoration: 'none' }}>
                Add recipes first &rarr;
              </Link>
            ) : (
              'Ready to map'
            )}
          </p>
        </div>
        <div className="metric-card">
          <p className="label-text">EPOS Events</p>
          <p className="metric-value">{eposStats.totalEvents}</p>
          <p style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>
            {eposStats.processedEvents} processed
          </p>
        </div>
      </div>

      {error && (
        <div className="card mb-5" style={{ borderColor: '#FECACA', background: '#FEF2F2', color: '#991B1B', fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* Search + Webhook Box */}
      <div className="card mb-5 flex flex-wrap gap-3 items-center justify-between">
        <div className="relative flex-1 min-w-[240px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
          <input
            type="text"
            className="input-field pl-9"
            placeholder="Search EPOS ID, EPOS item name, or Recipe Costing item..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg border" style={{ borderColor: 'var(--border)', background: '#F9FAFB' }}>
          <Webhook size={13} style={{ color: 'var(--primary)' }} />
          <span style={{ color: 'var(--muted-foreground)' }}>Webhook:</span>
          <code className="font-mono text-[11px]">{webhookEndpoint}</code>
          <button
            type="button"
            className="btn-ghost p-1"
            title="Copy webhook URL"
            onClick={() => {
              void navigator.clipboard?.writeText(webhookEndpoint);
              toast.success('EPOS webhook URL copied');
            }}
          >
            <Copy size={12} />
          </button>
        </div>
      </div>

      {/* SECTION 1: UNMAPPED EPOS ITEMS */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-3">
          <h2 className="section-title flex items-center gap-2" style={{ color: '#B45309' }}>
            <AlertTriangle size={16} /> Unmapped EPOS Items ({filteredUnmapped.length})
          </h2>
          {recipes.length === 0 && (
            <Link href="/recipe-costing" className="text-xs font-semibold" style={{ color: 'var(--primary)', textDecoration: 'none' }}>
              + Add Recipes in Recipe Costing &rarr;
            </Link>
          )}
        </div>
        <div className="card p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>EPOS Item ID</th>
                  <th>EPOS Item Name</th>
                  <th>Portion</th>
                  <th>Seen</th>
                  <th>Map to Recipe Costing Menu</th>
                  <th>Qty &amp; Unit per Sale</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredUnmapped.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                      No unmapped EPOS items right now. Incoming EPOS webhook sales or items pushed via &ldquo;+ Add / Push EPOS Item&rdquo; appear here.
                    </td>
                  </tr>
                ) : (
                  filteredUnmapped.map((u) => {
                    const draft = rowDrafts[u.eposItemId] ?? { recipeId: '', qtyPerOrder: 1, unit: 'kg' };
                    return (
                      <tr key={u.id}>
                        <td className="font-mono text-xs" style={{ color: 'var(--muted-foreground)' }}>
                          {u.eposItemId}
                        </td>
                        <td style={{ fontSize: 13, fontWeight: 600 }}>{u.eposItemName}</td>
                        <td style={{ fontSize: 12 }}>{u.portion || 'UNIT'}</td>
                        <td>
                          <span
                            className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold"
                            style={{ background: '#F3F4F6', color: '#374151' }}
                          >
                            {u.occurrenceCount}&times;
                          </span>
                        </td>
                        <td>
                          <select
                            className="input-field"
                            style={{ minWidth: 230, fontSize: 12.5, padding: '6px 8px' }}
                            value={draft.recipeId}
                            onChange={(e) => handleSelectRecipeForRow(u.eposItemId, e.target.value)}
                          >
                            <option value="">-- Select Recipe Menu Item --</option>
                            {recipes.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.menuItem} ({r.recipeCode}) · Yield {r.yieldQty} {r.yieldUnit} · £{r.sellingPrice.toFixed(2)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={0.01}
                              step="any"
                              className="input-field"
                              style={{ width: 75, fontSize: 12.5, padding: '6px 8px' }}
                              value={draft.qtyPerOrder}
                              onChange={(e) =>
                                updateRowDraft(u.eposItemId, { qtyPerOrder: Number(e.target.value) })
                              }
                            />
                            <select
                              className="input-field"
                              style={{ width: 75, fontSize: 12, padding: '6px 6px' }}
                              value={draft.unit}
                              onChange={(e) => updateRowDraft(u.eposItemId, { unit: e.target.value })}
                            >
                              {Array.from(new Set([draft.unit, ...PORTION_UNITS].filter(Boolean))).map((unitOpt) => (
                                <option key={unitOpt} value={unitOpt}>
                                  {unitOpt}
                                </option>
                              ))}
                            </select>
                          </div>
                        </td>
                        <td className="text-right">
                          <button
                            type="button"
                            className="btn-primary"
                            style={{ padding: '5px 12px', fontSize: 12 }}
                            disabled={!draft.recipeId || savingKey === u.eposItemId}
                            onClick={() => void handleMapUnmappedItem(u)}
                          >
                            <Link2 size={12} /> {savingKey === u.eposItemId ? 'Mapping...' : 'Map'}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* SECTION 2: ACTIVE EPOS -> RECIPE COSTING MAPPINGS */}
      <div>
        <h2 className="section-title flex items-center gap-2 mb-3">
          <CheckCircle2 size={16} style={{ color: '#166534' }} /> Active Recipe Mappings ({filteredMappings.length})
        </h2>
        <div className="card p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>EPOS Item ID</th>
                  <th>EPOS Item Name</th>
                  <th>Mapped Recipe Costing Menu</th>
                  <th>Qty / Sale</th>
                  <th>Status</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredMappings.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                      No connected EPOS mappings yet. Select a Recipe Costing item for any unmapped EPOS item above and click Map.
                    </td>
                  </tr>
                ) : (
                  filteredMappings.map((m) => {
                    const liveRecipe = recipes.find((r) => r.id === m.recipeId);
                    return (
                      <tr key={m.id}>
                        <td className="font-mono text-xs" style={{ color: 'var(--muted-foreground)' }}>
                          {m.eposItemId}
                        </td>
                        <td style={{ fontSize: 13, fontWeight: 600 }}>{m.eposItemName}</td>
                        <td>
                          <div style={{ fontSize: 13, fontWeight: 600, color: '#166534' }}>
                            {m.recipeName}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--muted-foreground)', fontFamily: 'monospace' }}>
                            {m.recipeCode}
                            {liveRecipe
                              ? ` · Cost £${liveRecipe.costPerUnit.toFixed(2)}/${liveRecipe.yieldUnit} · Sell £${liveRecipe.sellingPrice.toFixed(2)}`
                              : ''}
                          </div>
                        </td>
                        <td style={{ fontSize: 13, fontWeight: 700 }}>
                          {m.qtyPerOrder} {m.unit}
                        </td>
                        <td>
                          <span
                            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold"
                            style={{ background: '#DCFCE7', color: '#166534' }}
                          >
                            <CheckCircle2 size={10} /> Connected
                          </span>
                        </td>
                        <td className="text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: '4px 8px', fontSize: 11.5 }}
                              onClick={() => {
                                setEditingMap(m);
                                setEditMapDraft({
                                  recipeId: m.recipeId,
                                  qtyPerOrder: m.qtyPerOrder,
                                  unit: m.unit,
                                });
                              }}
                            >
                              <Edit3 size={12} /> Edit
                            </button>
                            <button
                              type="button"
                              className="btn-ghost"
                              style={{ padding: 5, color: '#991B1B' }}
                              disabled={savingKey === m.id}
                              onClick={() => void handleDeleteMapping(m)}
                              title="Remove mapping"
                            >
                              <Trash2 size={13} />
                            </button>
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
      </div>

      {/* Add / Push EPOS Item Modal */}
      {eposModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15, 23, 42, 0.55)' }}
          onClick={() => !submittingEpos && setEposModalOpen(false)}
        >
          <div className="card w-full max-w-md p-6 rounded-xl shadow-2xl" style={{ background: '#FFFFFF' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-4">
              <div>
                <h2 style={{ fontSize: 17, fontWeight: 700 }}>Push / Add EPOS Item</h2>
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)', marginTop: 2 }}>
                  Send an EPOS item through the live webhook to connect it to your Recipe Costing menu.
                </p>
              </div>
              <button
                type="button"
                className="btn-ghost p-1"
                onClick={() => !submittingEpos && setEposModalOpen(false)}
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3 mb-5">
              <div>
                <label className="label-text block mb-1">EPOS Item ID *</label>
                <input
                  type="text"
                  className="input-field w-full"
                  placeholder="e.g. F2153"
                  value={eposInput.eposItemId}
                  onChange={(e) => setEposInput({ ...eposInput, eposItemId: e.target.value })}
                />
              </div>
              <div>
                <label className="label-text block mb-1">EPOS Item Name *</label>
                <input
                  type="text"
                  className="input-field w-full"
                  placeholder="e.g. Special Dosa Plate"
                  value={eposInput.eposItemName}
                  onChange={(e) => setEposInput({ ...eposInput, eposItemName: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text block mb-1">Portion</label>
                  <input
                    type="text"
                    className="input-field w-full"
                    placeholder="UNIT"
                    value={eposInput.portion}
                    onChange={(e) => setEposInput({ ...eposInput, portion: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label-text block mb-1">Sold Qty</label>
                  <input
                    type="number"
                    min={1}
                    className="input-field w-full"
                    value={eposInput.quantity}
                    onChange={(e) => setEposInput({ ...eposInput, quantity: Number(e.target.value) })}
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                className="btn-secondary"
                disabled={submittingEpos}
                onClick={() => setEposModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={submittingEpos}
                onClick={() => void handleSubmitEposItem()}
              >
                {submittingEpos ? 'Sending...' : 'Push EPOS Item'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Existing Mapping Modal */}
      {editingMap && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15, 23, 42, 0.55)' }}
          onClick={() => setEditingMap(null)}
        >
          <div className="card w-full max-w-md p-6 rounded-xl shadow-2xl" style={{ background: '#FFFFFF' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-4">
              <div>
                <h2 style={{ fontSize: 17, fontWeight: 700 }}>Edit EPOS Mapping</h2>
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)', marginTop: 2 }}>
                  {editingMap.eposItemName} ({editingMap.eposItemId})
                </p>
              </div>
              <button type="button" className="btn-ghost p-1" onClick={() => setEditingMap(null)}>
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3 mb-5">
              <div>
                <label className="label-text block mb-1">Recipe Costing Menu Item *</label>
                <select
                  className="input-field w-full"
                  value={editMapDraft.recipeId}
                  onChange={(e) => {
                    const rec = recipes.find((r) => r.id === e.target.value);
                    setEditMapDraft({
                      recipeId: e.target.value,
                      qtyPerOrder: rec?.yieldQty || editMapDraft.qtyPerOrder,
                      unit: rec?.yieldUnit || editMapDraft.unit,
                    });
                  }}
                >
                  <option value="">-- Select Recipe Menu Item --</option>
                  {recipes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.menuItem} ({r.recipeCode}) · Yield {r.yieldQty} {r.yieldUnit}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text block mb-1">Deduction Qty per Sale</label>
                  <input
                    type="number"
                    min={0.01}
                    step="any"
                    className="input-field w-full"
                    value={editMapDraft.qtyPerOrder}
                    onChange={(e) =>
                      setEditMapDraft({ ...editMapDraft, qtyPerOrder: Number(e.target.value) })
                    }
                  />
                </div>
                <div>
                  <label className="label-text block mb-1">Unit</label>
                  <select
                    className="input-field w-full"
                    value={editMapDraft.unit}
                    onChange={(e) => setEditMapDraft({ ...editMapDraft, unit: e.target.value })}
                  >
                    {Array.from(new Set([editMapDraft.unit, ...PORTION_UNITS].filter(Boolean))).map((uOpt) => (
                      <option key={uOpt} value={uOpt}>
                        {uOpt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setEditingMap(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!editMapDraft.recipeId || savingKey === editingMap.id}
                onClick={() => void handleSaveEditedMapping()}
              >
                {savingKey === editingMap.id ? 'Saving...' : 'Save Mapping'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
