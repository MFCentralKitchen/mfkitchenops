'use client';

import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Plus, Trash2, Save, CheckCircle2, Copy, Power, AlertTriangle, Search } from 'lucide-react';
import { HounslowInventoryRow } from '@/lib/tracking/types';
import {
  ALLERGENS,
  PREP_CATEGORIES,
  PREP_RECIPE_UNITS,
  PREP_STOCK_UNITS,
  PrepIngredient,
  PrepProductionBatch,
  PrepVersion,
  PreparationMaster,
  activePrepVersion,
  emptyPrepVersion,
  estimatePrepVersionCost,
  latestPrepUnitCost,
} from '@/lib/tracking/bulkPrepTypes';

interface Props {
  preps: PreparationMaster[];
  batches: PrepProductionBatch[];
  inventory: HounslowInventoryRow[];
  restaurantId: string;
  restaurantName: string;
  byName: string;
  onSavePrep: (prep: PreparationMaster, detail: string) => Promise<void>;
}

const gbp = (n: number) => `£${n.toFixed(2)}`;

export default function PrepMasterPanel({
  preps,
  batches,
  inventory,
  restaurantId,
  restaurantName,
  byName,
  onSavePrep,
}: Props) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    category: PREP_CATEGORIES[0],
    unit: 'kg',
  });
  const [draft, setDraft] = useState<PrepVersion | null>(null);
  const [ingSearch, setIngSearch] = useState('');

  const selected = preps.find((p) => p.id === selectedId) ?? preps[0] ?? null;
  const current = activePrepVersion(selected);
  const working: PrepVersion | null = selected
    ? draft ?? current ?? emptyPrepVersion(1, byName)
    : null;

  const est = useMemo(
    () => estimatePrepVersionCost(working ?? undefined, inventory, preps, batches),
    [working, inventory, preps, batches]
  );

  const ingredientMatches = useMemo(() => {
    const q = ingSearch.trim().toLowerCase();
    if (!q) return [];
    const rawMatches = inventory
      .filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.sku.toLowerCase().includes(q) ||
          m.batchCodes.some((c) => c.toLowerCase().includes(q))
      )
      .slice(0, 8)
      .map((m) => {
        const rate = m.costPerUnit > 0 ? m.costPerUnit : m.sellingPrice;
        return {
          key: m.id,
          name: m.name,
          sub: `${m.sku} · ${m.availableQuantity} ${m.unit} avail · £${rate.toFixed(2)}/${m.unit}`,
          isPrep: false,
          unit: m.unit || 'kg',
        };
      });
    const prepMatches = preps
      .filter(
        (p) =>
          p.active &&
          p.id !== selected?.id &&
          p.name.toLowerCase().includes(q)
      )
      .slice(0, 4)
      .map((p) => ({
        key: p.id,
        name: p.name,
        sub: `${p.id} · Bulk preparation (${p.unit})`,
        isPrep: true,
        unit: p.unit || 'kg',
      }));
    return [...rawMatches, ...prepMatches];
  }, [ingSearch, inventory, preps, selected?.id]);

  const editWorking = (patch: Partial<PrepVersion>) => {
    if (!working) return;
    setDraft({ ...working, ...patch });
  };

  const editIng = (id: string, patch: Partial<PrepIngredient>) => {
    if (!working) return;
    editWorking({
      ingredients: working.ingredients.map((i) => (i.id === id ? { ...i, ...patch } : i)),
    });
  };

  const addIng = (key: string, name: string, isPrep: boolean, stockUnit: string) => {
    if (!working) return;
    const defaultUnit =
      stockUnit.toLowerCase() === 'kg'
        ? 'kg'
        : stockUnit.toLowerCase() === 'l'
          ? 'L'
          : stockUnit || 'kg';
    editWorking({
      ingredients: [
        ...working.ingredients,
        {
          id: `ing-${Date.now().toString(36)}-${working.ingredients.length}`,
          sku: key,
          name,
          isPrep,
          quantity: 1,
          unit: defaultUnit,
        },
      ],
    });
    setIngSearch('');
  };

  const nextPrepId = () => {
    const code = (restaurantName || 'MF')
      .replace(/Madras Flavours/i, '')
      .trim()
      .slice(0, 3)
      .toUpperCase() || 'MF';
    const max = preps.reduce((m, p) => {
      const n = parseInt(p.id.split('-').pop() ?? '0', 10) || 0;
      return Math.max(m, n);
    }, 0);
    return `PREP-${code}-${String(max + 1).padStart(4, '0')}`;
  };

  const createPrep = async () => {
    const cleanName = form.name.trim();
    if (!cleanName) {
      toast.error('Enter a preparation name');
      return;
    }
    if (preps.some((p) => p.name.toLowerCase() === cleanName.toLowerCase())) {
      toast.error('A preparation with this name already exists');
      return;
    }
    const newId = nextPrepId();
    const prep: PreparationMaster = {
      id: newId,
      restaurantId,
      restaurantName,
      name: cleanName,
      category: form.category,
      description: '',
      unit: form.unit,
      storageLocation: 'Walk-in chiller 1',
      shelfLifeDays: 5,
      allergens: [],
      active: true,
      versions: [emptyPrepVersion(1, byName)],
      createdAt: new Date().toISOString(),
      createdBy: byName,
    };
    setSaving(true);
    try {
      await onSavePrep(prep, `Created preparation ${prep.name} (${newId})`);
      setSelectedId(newId);
      setCreating(false);
      setDraft(null);
      setForm({ ...form, name: '' });
      toast.success(`${newId} created`);
    } finally {
      setSaving(false);
    }
  };

  const patchPrep = async (patch: Partial<PreparationMaster>, detail: string) => {
    if (!selected) return;
    setSaving(true);
    try {
      await onSavePrep({ ...selected, ...patch }, detail);
    } finally {
      setSaving(false);
    }
  };

  const saveVersion = async (status: 'draft' | 'approved') => {
    if (!selected || !working) return;
    if (status === 'approved' && working.ingredients.length === 0) {
      toast.error('Add at least one ingredient before approving');
      return;
    }
    if (
      status === 'approved' &&
      (working.expectedYield <= 0 || working.ingredients.some((i) => i.quantity <= 0))
    ) {
      toast.error('Enter positive expected yield and ingredient quantities');
      return;
    }
    const v: PrepVersion = {
      ...working,
      status,
      updatedAt: new Date().toISOString(),
      updatedBy: byName,
    };
    const versions = [...selected.versions.filter((x) => x.version !== v.version), v];
    setSaving(true);
    try {
      await onSavePrep(
        { ...selected, versions },
        `Saved ${selected.name} recipe v${v.version} (${status}) – ${v.ingredients.length} ingredient(s)`
      );
      setDraft(null);
      toast.success(status === 'approved' ? `v${v.version} approved — ready for Production` : 'Draft saved');
    } finally {
      setSaving(false);
    }
  };

  const newVersion = () => {
    if (!selected || !current) return;
    const next = selected.versions.reduce((m, v) => Math.max(m, v.version), 0) + 1;
    setDraft({
      ...current,
      version: next,
      status: 'draft',
      updatedAt: new Date().toISOString(),
      updatedBy: byName,
    });
  };

  const nameOfIng = (i: PrepIngredient) => {
    if (i.isPrep) return preps.find((p) => p.id === i.sku)?.name ?? i.name ?? i.sku;
    const inv = inventory.find((x) => x.id === i.sku || x.sku === i.sku);
    return inv?.name ?? i.name ?? i.sku;
  };

  const latestBatchCost = selected ? latestPrepUnitCost(batches, selected.id) : 0;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Left Sidebar List */}
      <div className="lg:col-span-1 space-y-3">
        <div className="card">
          {!creating ? (
            <button
              type="button"
              className="btn-primary w-full justify-center"
              onClick={() => setCreating(true)}
            >
              <Plus size={14} /> New Bulk Preparation
            </button>
          ) : (
            <div className="space-y-2.5">
              <input
                className="input-field"
                placeholder="e.g. BBQ Marinade / Sambar Base"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  className="input-field"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                >
                  {PREP_CATEGORIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
                <select
                  className="input-field"
                  value={form.unit}
                  onChange={(e) => setForm({ ...form, unit: e.target.value })}
                >
                  {PREP_STOCK_UNITS.map((u) => (
                    <option key={u}>{u}</option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={saving}
                  className="btn-primary flex-1 justify-center"
                  onClick={() => void createPrep()}
                >
                  {saving ? 'Creating...' : 'Create'}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setCreating(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="card p-0 overflow-hidden">
          {preps.length === 0 ? (
            <div className="px-4 py-10 text-center" style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>
              No bulk preparations yet. Click <strong>New Bulk Preparation</strong> above to build a recipe using your Current Inventory.
            </div>
          ) : (
            preps.map((p) => {
              const v = activePrepVersion(p);
              const isSelected = selected?.id === p.id;
              return (
                <div
                  key={p.id}
                  className="px-4 py-3 border-b cursor-pointer transition-colors"
                  style={{
                    borderColor: 'var(--border)',
                    background: isSelected ? '#DCFCE7' : 'transparent',
                    opacity: p.active ? 1 : 0.55,
                  }}
                  onClick={() => {
                    setSelectedId(p.id);
                    setDraft(null);
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: isSelected ? '#166534' : 'var(--foreground)' }}>
                      {p.name}
                    </div>
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        padding: '2px 6px',
                        borderRadius: 4,
                        background: v?.status === 'approved' ? '#166534' : '#FEF9C3',
                        color: v?.status === 'approved' ? '#FFFFFF' : '#854D0E',
                        textTransform: 'uppercase',
                      }}
                    >
                      {v?.status ?? 'draft'}
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 2 }}>
                    {p.id} · {p.category} · {p.storageLocation}
                    {!p.active ? ' · inactive' : ''}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Right Editor Panel */}
      <div className="lg:col-span-2">
        {!selected || !working ? (
          <div className="card text-center py-12" style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>
            Select or create a bulk preparation to configure its ingredients, yield, and shelf life.
          </div>
        ) : (
          <div className="card space-y-4">
            <div className="flex items-start justify-between flex-wrap gap-2">
              <div>
                <h2 style={{ fontSize: 17, fontWeight: 700 }}>{selected.name}</h2>
                <div style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                  {selected.id} · {selected.restaurantName} · Recipe v{working.version} ·{' '}
                  {working.status === 'approved'
                    ? 'Approved (used for new batches)'
                    : 'Draft (approve to run production)'}
                </div>
              </div>
              <div className="flex gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={saving}
                  className="btn-secondary"
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  onClick={() =>
                    void patchPrep(
                      { active: !selected.active },
                      `${selected.name} ${selected.active ? 'Deactivated' : 'Reactivated'}`
                    )
                  }
                >
                  <Power size={12} /> {selected.active ? 'Deactivate' : 'Reactivate'}
                </button>
                {current && !draft && (
                  <button
                    type="button"
                    disabled={saving}
                    className="btn-secondary"
                    style={{ padding: '6px 10px', fontSize: 12 }}
                    onClick={newVersion}
                  >
                    <Copy size={12} /> New version
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  className="btn-secondary"
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  onClick={() => void saveVersion('draft')}
                >
                  <Save size={12} /> Save draft
                </button>
                <button
                  type="button"
                  disabled={saving}
                  className="btn-primary"
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  onClick={() => void saveVersion('approved')}
                >
                  <CheckCircle2 size={12} /> Approve
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <label style={{ fontSize: 11 }}>
                Category
                <select
                  className="input-field"
                  value={selected.category}
                  onChange={(e) =>
                    void patchPrep({ category: e.target.value }, `${selected.name} category updated`)
                  }
                >
                  {PREP_CATEGORIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label style={{ fontSize: 11 }}>
                Prepared stock unit
                <select
                  className="input-field"
                  disabled={batches.some((b) => b.prepId === selected.id)}
                  value={selected.unit}
                  onChange={(e) =>
                    void patchPrep({ unit: e.target.value }, `${selected.name} stock unit changed`)
                  }
                >
                  {PREP_STOCK_UNITS.map((u) => (
                    <option key={u}>{u}</option>
                  ))}
                </select>
              </label>
              <label style={{ fontSize: 11 }}>
                Shelf life (days)
                <input
                  type="number"
                  min={0}
                  className="input-field"
                  value={selected.shelfLifeDays}
                  onChange={(e) =>
                    void patchPrep(
                      { shelfLifeDays: Number(e.target.value) || 0 },
                      `${selected.name} shelf life updated`
                    )
                  }
                />
              </label>
              <label style={{ fontSize: 11 }}>
                Storage location
                <input
                  className="input-field"
                  value={selected.storageLocation}
                  onChange={(e) =>
                    void patchPrep(
                      { storageLocation: e.target.value },
                      `${selected.name} storage location updated`
                    )
                  }
                />
              </label>
            </div>

            <label style={{ fontSize: 11, display: 'block' }}>
              Description
              <input
                className="input-field"
                placeholder="e.g. Smoked BBQ marinade for chicken wings"
                value={selected.description}
                onChange={(e) =>
                  void patchPrep({ description: e.target.value }, `${selected.name} description updated`)
                }
              />
            </label>

            <div>
              <div style={{ fontSize: 11, marginBottom: 4 }}>Allergens</div>
              <div className="flex flex-wrap gap-1.5">
                {ALLERGENS.map((a) => {
                  const on = selected.allergens.includes(a);
                  return (
                    <button
                      key={a}
                      type="button"
                      onClick={() =>
                        void patchPrep(
                          {
                            allergens: on
                              ? selected.allergens.filter((x) => x !== a)
                              : [...selected.allergens, a],
                          },
                          `Allergen ${a} ${on ? 'removed' : 'added'} on ${selected.name}`
                        )
                      }
                      style={{
                        fontSize: 11,
                        padding: '2px 9px',
                        borderRadius: 999,
                        border: '1px solid var(--border)',
                        background: on ? '#FEE2E2' : 'transparent',
                        color: on ? '#991B1B' : 'var(--muted-foreground)',
                        cursor: 'pointer',
                      }}
                    >
                      {a}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              <label style={{ fontSize: 11 }}>
                Expected yield ({selected.unit}) per recipe
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  className="input-field"
                  value={working.expectedYield || ''}
                  onChange={(e) => editWorking({ expectedYield: Number(e.target.value) || 0 })}
                />
              </label>
              <label style={{ fontSize: 11 }}>
                Expected preparation loss %
                <input
                  type="number"
                  min={0}
                  max={99}
                  className="input-field"
                  value={working.prepLossPct}
                  onChange={(e) => editWorking({ prepLossPct: Number(e.target.value) || 0 })}
                />
              </label>
              <div style={{ fontSize: 11, color: 'var(--muted-foreground)', alignSelf: 'end' }}>
                Quantities below are for one full recipe producing the expected yield.
              </div>
            </div>

            {/* Live Current Inventory & Prepared Ingredient Search */}
            <div className="relative">
              <Search
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2"
                style={{ color: 'var(--muted-foreground)' }}
              />
              <input
                className="input-field pl-9"
                placeholder={`Add ingredient — search Current Inventory (${inventory.length} items) or other preparations...`}
                value={ingSearch}
                onChange={(e) => setIngSearch(e.target.value)}
              />
              {ingredientMatches.length > 0 && (
                <div
                  className="absolute z-20 w-full mt-1 rounded-lg overflow-hidden shadow-lg"
                  style={{ background: '#FFFFFF', border: '1px solid var(--border)' }}
                >
                  {ingredientMatches.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      className="w-full text-left px-3 py-2 hover:bg-gray-50 flex items-center justify-between gap-2"
                      style={{ fontSize: 12.5 }}
                      onClick={() => addIng(m.key, m.name, m.isPrep, m.unit)}
                    >
                      <span className="font-semibold">{m.name}</span>
                      <span style={{ color: 'var(--muted-foreground)', fontSize: 11.5 }}>{m.sub}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Ingredient</th>
                    <th>Quantity</th>
                    <th>Unit</th>
                    <th className="text-right" />
                  </tr>
                </thead>
                <tbody>
                  {working.ingredients.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="text-center py-5" style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                        No ingredients yet. Search Current Inventory above to add ingredients.
                      </td>
                    </tr>
                  ) : (
                    working.ingredients.map((i) => (
                      <tr key={i.id}>
                        <td style={{ fontSize: 13, fontWeight: 500 }}>
                          {nameOfIng(i)}
                          {i.isPrep && (
                            <span
                              style={{
                                fontSize: 10,
                                marginLeft: 6,
                                background: '#EDE9FE',
                                color: '#5B21B6',
                                padding: '1px 5px',
                                borderRadius: 3,
                              }}
                            >
                              PREP
                            </span>
                          )}
                        </td>
                        <td>
                          <input
                            type="number"
                            min={0}
                            step="any"
                            className="input-field"
                            style={{ width: 105 }}
                            value={i.quantity || ''}
                            onChange={(e) => editIng(i.id, { quantity: Number(e.target.value) || 0 })}
                          />
                        </td>
                        <td>
                          <select
                            className="input-field"
                            style={{ width: 95 }}
                            value={i.unit}
                            onChange={(e) => editIng(i.id, { unit: e.target.value })}
                          >
                            {Array.from(new Set([i.unit, ...PREP_RECIPE_UNITS].filter(Boolean))).map((u) => (
                              <option key={u}>{u}</option>
                            ))}
                          </select>
                        </td>
                        <td className="text-right">
                          <button
                            type="button"
                            className="btn-ghost"
                            aria-label="Remove ingredient"
                            onClick={() =>
                              editWorking({
                                ingredients: working.ingredients.filter((x) => x.id !== i.id),
                              })
                            }
                          >
                            <Trash2 size={14} style={{ color: '#991B1B' }} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-3 gap-3">
              {[
                { l: 'Estimated recipe cost', v: gbp(est.total) },
                { l: `Cost per ${selected.unit} (usable)`, v: `£${est.unitCost.toFixed(4)}` },
                {
                  l: 'Latest actual batch cost',
                  v: latestBatchCost > 0 ? `£${latestBatchCost.toFixed(4)}/${selected.unit}` : '—',
                },
              ].map((x) => (
                <div key={x.l} className="p-3 rounded-lg border" style={{ background: 'var(--background)', borderColor: 'var(--border)' }}>
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{x.l}</div>
                  <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>{x.v}</div>
                </div>
              ))}
            </div>

            {est.missing && (
              <p style={{ fontSize: 11.5, color: '#92400E' }}>
                <AlertTriangle size={12} style={{ display: 'inline', marginRight: 4 }} />
                Some ingredients were not found in Current Inventory or have no unit price yet.
              </p>
            )}

            <label style={{ fontSize: 11, display: 'block' }}>
              Preparation instructions
              <textarea
                className="input-field"
                rows={3}
                placeholder="e.g. Whisk ingredients smoothly and chill below 5°C..."
                value={working.instructions}
                onChange={(e) => editWorking({ instructions: e.target.value })}
              />
            </label>

            <div>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Recipe versions</div>
              {[...selected.versions]
                .sort((a, b) => b.version - a.version)
                .map((v) => (
                  <div key={v.version} style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>
                    v{v.version} · {v.status} · {v.ingredients.length} ingredient(s) ·{' '}
                    {v.updatedAt.slice(0, 10)} by {v.updatedBy} · used by{' '}
                    {batches.filter((b) => b.prepId === selected.id && b.recipeVersion === v.version).length}{' '}
                    batch(es)
                  </div>
                ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
