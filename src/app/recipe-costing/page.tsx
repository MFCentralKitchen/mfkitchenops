'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import AppLayout from '@/components/AppLayout';
import {
  Search,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ExternalLink,
  Plus,
  Edit3,
  Trash2,
  Calculator,
  X,
  Save,
} from 'lucide-react';
import { toast } from 'sonner';
import { useHounslowTracking, clearTrackingClientCache } from '@/lib/tracking/useHounslowTracking';
import { HounslowRecipeCostRow, RecipeComponentCost } from '@/lib/tracking/types';
import {
  calculateUnitPricing,
  fromBaseUnits,
  toBaseUnits,
} from '@/lib/units/unitConversion';

const RECIPE_UNITS = ['g', 'kg', 'ml', 'L', 'pcs', 'Box', 'Pack', 'Packet', 'Bucket', 'Tray', 'Each'];

function inferUnitBaseType(unit: string, fallback = 'kg'): string {
  const u = unit.trim().toLowerCase();
  if (u === 'ml' || u === 'l' || u === 'liter' || u === 'liters') return 'l';
  if (u === 'pcs' || u === 'pc' || u === 'pieces') return 'pcs';
  if (u === 'g' || u === 'gm' || u === 'gram' || u === 'grams' || u === 'kg' || u === 'kgs') return 'kg';
  return fallback || 'kg';
}

interface EditableIngredientDraft {
  itemId: string;
  ingredient: string;
  qtyDisplay: number;
  unit: string;
  costPerDisplayUnit: number;
  primaryUnit: string;
  primaryCost: number;
  packMultiplierBase: number;
  baseUnitType: string;
  availableStockBase: number;
  grnBatchCodes: string[];
}

interface RecipeEditorDraft {
  id: string;
  isNew: boolean;
  menuItem: string;
  recipeCode: string;
  category: string;
  yieldQty: number;
  yieldUnit: string;
  sellingPrice: number;
  isActive: boolean;
  selectedQty: number;
  components: EditableIngredientDraft[];
}

function buildRecipeRowFromDraft(draft: RecipeEditorDraft, existing?: HounslowRecipeCostRow): HounslowRecipeCostRow {
  const safeYield = draft.yieldQty > 0 ? draft.yieldQty : 1;
  const components: RecipeComponentCost[] = draft.components.map((c) => {
    const portionCost = Number((c.qtyDisplay * c.costPerDisplayUnit).toFixed(2));
    const quantityBase = Math.round(
      toBaseUnits(c.qtyDisplay, c.unit, c.packMultiplierBase || 1000, c.baseUnitType || 'kg')
    );
    return {
      itemId: c.itemId,
      ingredient: c.ingredient,
      quantityBase,
      unit: c.unit,
      costPerDisplayUnit: c.costPerDisplayUnit,
      portionCost,
      availableStockBase: c.availableStockBase,
      grnBatchCodes: c.grnBatchCodes,
    };
  });

  const ingredientCostTotal = Number(
    components.reduce((s, c) => s + c.portionCost, 0).toFixed(2)
  );
  const costPerUnit = Number((ingredientCostTotal / safeYield).toFixed(2));
  const sellingPrice = Number(draft.sellingPrice.toFixed(2));
  const grossProfitPerUnit = Number((sellingPrice - costPerUnit).toFixed(2));
  const grossMarginPct =
    sellingPrice > 0 ? Number(((grossProfitPerUnit / sellingPrice) * 100).toFixed(1)) : 0;
  const foodCostPct =
    sellingPrice > 0 ? Number(((costPerUnit / sellingPrice) * 100).toFixed(1)) : 0;

  const hounslowSoldQty = existing?.hounslowSoldQty ?? 0;
  const hounslowTotalSales = existing?.hounslowTotalSales ?? 0;

  return {
    id: draft.id,
    recipeCode: draft.recipeCode.trim() || 'REC',
    menuItem: draft.menuItem.trim() || 'New Recipe',
    category: draft.category.trim() || 'Central Kitchen',
    yieldQty: safeYield,
    yieldUnit: draft.yieldUnit || 'kg',
    sellingPrice,
    ingredientCostTotal,
    costPerUnit,
    grossProfitPerUnit,
    grossMarginPct,
    foodCostPct,
    hounslowSoldQty,
    hounslowTotalSales,
    hounslowTotalCost: Number((hounslowSoldQty * costPerUnit).toFixed(2)),
    batchCodes: existing?.batchCodes ?? [],
    latestBatchId: existing?.latestBatchId,
    isActive: draft.isActive,
    isCustom: draft.isNew || existing?.isCustom,
    components,
  };
}

export default function RecipeCostingPage() {
  const { data, loading, error, refresh } = useHounslowTracking();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editorDraft, setEditorDraft] = useState<RecipeEditorDraft | null>(null);
  const [pickerItemId, setPickerItemId] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);

  const currentInventory = useMemo(
    () => [...(data?.inventory ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [data?.inventory]
  );
  const recipeData = useMemo(() => data?.recipes ?? [], [data?.recipes]);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(recipeData.map((r) => r.category)))],
    [recipeData]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recipeData.filter((r) => {
      const matchSearch =
        !q ||
        r.menuItem.toLowerCase().includes(q) ||
        r.recipeCode.toLowerCase().includes(q) ||
        r.batchCodes.some((b) => b.toLowerCase().includes(q));
      const matchCat = categoryFilter === 'All' || r.category === categoryFilter;
      const matchStatus =
        statusFilter === 'All' ||
        (statusFilter === 'active' && r.isActive) ||
        (statusFilter === 'inactive' && !r.isActive);
      return matchSearch && matchCat && matchStatus;
    });
  }, [recipeData, search, categoryFilter, statusFilter]);

  const avgFoodCost =
    filtered.length > 0
      ? filtered.reduce((s, r) => s + r.foodCostPct, 0) / filtered.length
      : 0;
  const totalSales = filtered.reduce((s, r) => s + r.hounslowTotalSales, 0);
  const totalIngCost = filtered.reduce((s, r) => s + r.hounslowTotalCost, 0);

  const openAddRecipe = () => {
    const firstInv = currentInventory[0];
    setPickerItemId(firstInv?.id ?? '');
    setEditorDraft({
      id: `custom-${Date.now()}`,
      isNew: true,
      menuItem: '',
      recipeCode: 'MF-NEW',
      category: 'Central Kitchen',
      yieldQty: 1,
      yieldUnit: 'kg',
      sellingPrice: 8.5,
      isActive: true,
      selectedQty: 1,
      components: [],
    });
  };

  const openEditRecipe = (r: HounslowRecipeCostRow) => {
    setPickerItemId(currentInventory[0]?.id ?? '');
    setEditorDraft({
      id: r.id,
      isNew: false,
      menuItem: r.menuItem,
      recipeCode: r.recipeCode,
      category: r.category,
      yieldQty: r.yieldQty || 1,
      yieldUnit: r.yieldUnit || 'kg',
      sellingPrice: r.sellingPrice,
      isActive: r.isActive,
      selectedQty: r.yieldQty || 1,
      components: r.components.map((c) => {
        const inv = currentInventory.find(
          (i) =>
            i.id === c.itemId ||
            i.ckItemId === c.itemId ||
            i.name.trim().toLowerCase() === c.ingredient.trim().toLowerCase()
        );
        const packMult = inv?.packMultiplierBase || 1000;
        const baseType = inferUnitBaseType(c.unit, inv?.baseUnitType || 'kg');
        const primaryUnit = inv?.unit || c.unit || 'kg';
        const primaryCost = inv
          ? inv.costPerUnit > 0
            ? inv.costPerUnit
            : inv.sellingPrice
          : c.costPerDisplayUnit;
        const qtyDisplay = Number(fromBaseUnits(c.quantityBase, c.unit, packMult).toFixed(3));
        return {
          itemId: c.itemId,
          ingredient: c.ingredient,
          qtyDisplay: qtyDisplay > 0 ? qtyDisplay : 1,
          unit: c.unit || primaryUnit,
          costPerDisplayUnit: c.costPerDisplayUnit,
          primaryUnit,
          primaryCost,
          packMultiplierBase: packMult,
          baseUnitType: baseType,
          availableStockBase: c.availableStockBase,
          grnBatchCodes: c.grnBatchCodes,
        };
      }),
    });
  };

  const addIngredientToDraft = () => {
    if (!editorDraft) return;
    const inv = currentInventory.find((i) => i.id === pickerItemId);
    if (!inv) {
      setEditorDraft({
        ...editorDraft,
        components: [
          ...editorDraft.components,
          {
            itemId: `ing-${Date.now()}`,
            ingredient: 'Custom Ingredient',
            qtyDisplay: 1,
            unit: 'kg',
            costPerDisplayUnit: 2.5,
            primaryUnit: 'kg',
            primaryCost: 2.5,
            packMultiplierBase: 1000,
            baseUnitType: 'kg',
            availableStockBase: 0,
            grnBatchCodes: [],
          },
        ],
      });
      return;
    }

    const unitCost = inv.costPerUnit > 0 ? inv.costPerUnit : inv.sellingPrice;
    const unitLabel = inv.unit || 'kg';

    setEditorDraft({
      ...editorDraft,
      components: [
        ...editorDraft.components,
        {
          itemId: inv.ckItemId || inv.id,
          ingredient: inv.name,
          qtyDisplay: 1,
          unit: unitLabel,
          costPerDisplayUnit: unitCost,
          primaryUnit: unitLabel,
          primaryCost: unitCost,
          packMultiplierBase: inv.packMultiplierBase || 1000,
          baseUnitType: inv.baseUnitType || inferUnitBaseType(unitLabel),
          availableStockBase: inv.availableQuantity * inv.packMultiplierBase,
          grnBatchCodes: inv.batchCodes,
        },
      ],
    });
  };

  const saveDraft = async () => {
    if (!editorDraft) return;
    if (!editorDraft.menuItem.trim()) {
      toast.error('Please enter a recipe name');
      return;
    }
    if (editorDraft.components.length === 0) {
      toast.error('Add at least one ingredient');
      return;
    }

    const existing = recipeData.find((r) => r.id === editorDraft.id);
    const updatedRow = buildRecipeRowFromDraft(editorDraft, existing);

    const ingredientsPayload = updatedRow.components.map((c) => ({
      itemId: c.itemId,
      itemName: c.ingredient,
      quantityBase: c.quantityBase,
      baseUnitType: c.unit === 'l' || c.unit === 'ml' ? 'l' : c.unit === 'pcs' ? 'pcs' : 'kg',
      unit: c.unit,
      costPerDisplayUnit: c.costPerDisplayUnit,
      portionCost: c.portionCost,
    }));

    setSavingDraft(true);
    try {
      const endpoint = editorDraft.isNew
        ? '/api/recipes'
        : `/api/recipes/${encodeURIComponent(updatedRow.id)}`;
      const method = editorDraft.isNew ? 'POST' : 'PATCH';
      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: updatedRow.menuItem,
          recipeCode: updatedRow.recipeCode,
          category: updatedRow.category,
          yieldQty: updatedRow.yieldQty,
          yieldUnit: updatedRow.yieldUnit,
          sellingPrice: updatedRow.sellingPrice,
          isActive: updatedRow.isActive,
          restaurantId: data?.restaurant?.id || undefined,
          restaurantName: data?.restaurant?.name || undefined,
          ingredients: ingredientsPayload,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to save recipe');
      }
      clearTrackingClientCache();
      await refresh();
      toast.success(`Recipe "${updatedRow.menuItem}" saved`, {
        description: `Cost/unit: £${updatedRow.costPerUnit.toFixed(2)} · Margin: ${updatedRow.grossMarginPct}%`,
      });
      setEditorDraft(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save recipe');
    } finally {
      setSavingDraft(false);
    }
  };

  // Direct recipe costing calculation (Selling Price vs Actual Price & Profit Margin)
  const draftMetrics = useMemo(() => {
    if (!editorDraft) return null;
    const baseYield = editorDraft.yieldQty > 0 ? editorDraft.yieldQty : 1;
    const baseCost = editorDraft.components.reduce(
      (s, c) => s + c.qtyDisplay * c.costPerDisplayUnit,
      0
    );
    const actualPricePerUnit = baseCost / baseYield;
    const profitPerUnit = editorDraft.sellingPrice - actualPricePerUnit;
    const totalRevenue = baseYield * editorDraft.sellingPrice;
    const totalProfit = totalRevenue - baseCost;
    const foodCostPct =
      editorDraft.sellingPrice > 0 ? (actualPricePerUnit / editorDraft.sellingPrice) * 100 : 0;
    const marginPct = editorDraft.sellingPrice > 0 ? 100 - foodCostPct : 0;

    return {
      baseYield,
      baseCost,
      actualPricePerUnit,
      profitPerUnit,
      totalRevenue,
      totalProfit,
      foodCostPct,
      marginPct,
    };
  }, [editorDraft]);

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title">Recipe Costing · {data?.restaurant.name ?? 'All Restaurants'}</h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Added recipes built from Current Inventory ingredients with unit costing, batch links, and profit margin
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-secondary" style={{ padding: '8px 12px' }} onClick={() => void refresh()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync Live Data
          </button>
          <button className="btn-primary" style={{ padding: '8px 14px' }} onClick={openAddRecipe}>
            <Plus size={14} /> Add Recipe
          </button>
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="metric-card">
          <p className="label-text">Active Recipes</p>
          <p className="metric-value">
            {recipeData.filter((r) => r.isActive).length} / {recipeData.length}
          </p>
        </div>
        <div className="metric-card">
          <p className="label-text">Avg Food Cost %</p>
          <p className="metric-value" style={{ color: avgFoodCost > 75 ? '#991B1B' : '#166534' }}>
            {avgFoodCost.toFixed(1)}%
          </p>
        </div>
        <div className="metric-card">
          <p className="label-text">Restaurant Recipe Sales</p>
          <p className="metric-value" style={{ color: '#166534' }}>£{totalSales.toFixed(2)}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">CK Ingredient Cost</p>
          <p className="metric-value">£{totalIngCost.toFixed(2)}</p>
        </div>
      </div>

      {error && (
        <div className="card mb-5" style={{ borderColor: '#FECACA', background: '#FEF2F2', color: '#991B1B', fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* Filters */}
      <div className="card mb-5 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
          <input
            className="input-field pl-9"
            placeholder="Search recipe, code, or batch number..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="input-field" style={{ width: 180 }} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select className="input-field" style={{ width: 140 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="All">All Status</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
      </div>

      {/* Table */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Recipe / Code</th>
                <th>Category</th>
                <th>Yield</th>
                <th>Selling Price</th>
                <th>Actual Cost / Unit</th>
                <th>Margin %</th>
                <th>Ordered Qty</th>
                <th>Batch Codes</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && recipeData.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    Loading recipes &amp; ingredient costs…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    {recipeData.length === 0
                      ? 'No recipes added yet. Click "+ Add Recipe" to create a recipe using Current Inventory items.'
                      : 'No recipes matched your filters.'}
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
                  const isExpanded = expandedId === r.id;
                  return (
                    <React.Fragment key={r.id}>
                      <tr>
                        <td>
                          <div className="flex items-center gap-1.5">
                            <span style={{ fontSize: 13, fontWeight: 600 }}>{r.menuItem}</span>
                            {r.isCustom && (
                              <span
                                style={{
                                  fontSize: 10,
                                  fontWeight: 700,
                                  padding: '1px 5px',
                                  borderRadius: 4,
                                  background: '#DBEAFE',
                                  color: '#1E40AF',
                                }}
                              >
                                CUSTOM
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--muted-foreground)', fontFamily: 'monospace' }}>
                            {r.recipeCode} · {r.components.length} ingredients
                          </div>
                        </td>
                        <td style={{ fontSize: 12 }}>{r.category}</td>
                        <td style={{ fontSize: 12 }}>
                          {r.yieldQty} {r.yieldUnit}
                        </td>
                        <td style={{ fontSize: 12.5, fontWeight: 600 }}>£{r.sellingPrice.toFixed(2)}</td>
                        <td style={{ fontSize: 12.5 }}>£{r.costPerUnit.toFixed(2)}</td>
                        <td>
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 700,
                              color: r.grossMarginPct >= 25 ? '#166534' : '#92400E',
                            }}
                          >
                            {r.grossMarginPct.toFixed(1)}%
                          </span>
                        </td>
                        <td>
                          <div style={{ fontSize: 12.5, fontWeight: 600 }}>{r.hounslowSoldQty}</div>
                          <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                            £{r.hounslowTotalSales.toFixed(2)}
                          </div>
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1 max-w-[180px]">
                            {r.batchCodes.length === 0 ? (
                              <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>—</span>
                            ) : (
                              r.batchCodes.slice(0, 3).map((code) => (
                                <Link
                                  key={code}
                                  href={`/batch-genealogy?batch=${encodeURIComponent(code)}`}
                                  className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] font-mono font-semibold"
                                  style={{ background: '#DCFCE7', color: '#166534', textDecoration: 'none' }}
                                >
                                  {code}
                                </Link>
                              ))
                            )}
                          </div>
                        </td>
                        <td>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: '4px 8px', fontSize: 11.5 }}
                              onClick={() => openEditRecipe(r)}
                            >
                              <Edit3 size={12} /> Qty &amp; Price
                            </button>
                            <button
                              type="button"
                              className="btn-ghost"
                              style={{ padding: '4px 6px' }}
                              onClick={() => setExpandedId(isExpanded ? null : r.id)}
                              aria-label="Toggle ingredients"
                            >
                              {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={9} style={{ background: 'var(--background)', padding: 16 }}>
                            <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                              <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                                Ingredient Cost Breakdown (Batch Yield {r.yieldQty} {r.yieldUnit} · Total Cost £{r.ingredientCostTotal.toFixed(2)})
                              </span>
                              {r.batchCodes[0] && (
                                <Link
                                  href={`/batch-genealogy?batch=${encodeURIComponent(r.batchCodes[0])}`}
                                  className="inline-flex items-center gap-1 text-xs font-semibold"
                                  style={{ color: 'var(--primary)', textDecoration: 'none' }}
                                >
                                  Trace Latest Batch ({r.batchCodes[0]}) <ExternalLink size={11} />
                                </Link>
                              )}
                            </div>
                            <table className="data-table">
                              <thead>
                                <tr>
                                  <th>Ingredient</th>
                                  <th>Batch Qty</th>
                                  <th>Unit Cost</th>
                                  <th>Batch Cost</th>
                                  <th>Raw / GRN Batch Codes</th>
                                </tr>
                              </thead>
                              <tbody>
                                {r.components.map((c, idx) => (
                                  <tr key={`${r.id}-ing-${idx}`}>
                                    <td style={{ fontSize: 12, fontWeight: 600 }}>{c.ingredient}</td>
                                    <td style={{ fontSize: 12 }}>
                                      {(c.quantityBase / 1000).toFixed(2)} {c.unit}
                                    </td>
                                    <td style={{ fontSize: 12 }}>£{c.costPerDisplayUnit.toFixed(2)}/{c.unit}</td>
                                    <td style={{ fontSize: 12, fontWeight: 600 }}>£{c.portionCost.toFixed(2)}</td>
                                    <td style={{ fontSize: 11.5, fontFamily: 'monospace' }}>
                                      {c.grnBatchCodes.length > 0 ? (
                                        <div className="flex flex-wrap gap-1">
                                          {c.grnBatchCodes.map((gc) => (
                                            <Link
                                              key={gc}
                                              href={`/batch-genealogy?batch=${encodeURIComponent(gc)}`}
                                              className="rounded px-1.5 py-0.5 text-[11px]"
                                              style={{ background: '#DBEAFE', color: '#1E40AF', textDecoration: 'none' }}
                                            >
                                              {gc}
                                            </Link>
                                          ))}
                                        </div>
                                      ) : (
                                        '—'
                                      )}
                                    </td>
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

      {/* Add / Edit Recipe + Quantity-Based Pricing Modal */}
      {editorDraft && draftMetrics && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.5)' }}
          onClick={() => setEditorDraft(null)}
        >
          <div
            className="card w-full max-w-4xl max-h-[92vh] overflow-y-auto"
            style={{ background: 'var(--card)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between mb-5 pb-3 border-b" style={{ borderColor: 'var(--border)' }}>
              <div>
                <h2 style={{ fontSize: 17, fontWeight: 700 }} className="flex items-center gap-2">
                  <Calculator size={18} style={{ color: 'var(--primary)' }} />
                  {editorDraft.isNew ? 'Add New Recipe & Costing' : `Edit Recipe & Costing · ${editorDraft.menuItem}`}
                </h2>
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)', marginTop: 2 }}>
                  Add ingredients from inventory to calculate actual price, selling price, and profit margin
                </p>
              </div>
              <button type="button" className="btn-ghost p-1.5" onClick={() => setEditorDraft(null)}>
                <X size={18} />
              </button>
            </div>

            {/* Recipe Details */}
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3 mb-5">
              <div className="col-span-2">
                <label className="label-text block mb-1">Recipe Name *</label>
                <input
                  className="input-field"
                  value={editorDraft.menuItem}
                  placeholder="e.g. Special Masala Dosa Mix"
                  onChange={(e) => setEditorDraft({ ...editorDraft, menuItem: e.target.value })}
                />
              </div>
              <div>
                <label className="label-text block mb-1">Code</label>
                <input
                  className="input-field"
                  value={editorDraft.recipeCode}
                  onChange={(e) => setEditorDraft({ ...editorDraft, recipeCode: e.target.value.toUpperCase() })}
                />
              </div>
              <div>
                <label className="label-text block mb-1">Category</label>
                <input
                  className="input-field"
                  value={editorDraft.category}
                  onChange={(e) => setEditorDraft({ ...editorDraft, category: e.target.value })}
                />
              </div>
              <div>
                <label className="label-text block mb-1">Yield Qty &amp; Unit</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0.01}
                    step="any"
                    className="input-field"
                    style={{ width: 65 }}
                    value={editorDraft.yieldQty}
                    onChange={(e) => {
                      const y = Number(e.target.value) || 1;
                      setEditorDraft({ ...editorDraft, yieldQty: y, selectedQty: y });
                    }}
                  />
                  <select
                    className="input-field"
                    style={{ width: 70, padding: '8px 6px' }}
                    value={editorDraft.yieldUnit}
                    onChange={(e) => setEditorDraft({ ...editorDraft, yieldUnit: e.target.value })}
                  >
                    {Array.from(new Set([editorDraft.yieldUnit, ...RECIPE_UNITS].filter(Boolean))).map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="label-text block mb-1">Selling Price (£/{editorDraft.yieldUnit})</label>
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  className="input-field"
                  value={editorDraft.sellingPrice}
                  onChange={(e) => setEditorDraft({ ...editorDraft, sellingPrice: Number(e.target.value) })}
                />
              </div>
            </div>

            {/* Direct Costing Summary: Selling Price, Actual Price, Net Profit, Profit Margin */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
              <div className="p-3 rounded-xl bg-white border" style={{ borderColor: 'var(--border)' }}>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Selling Price</div>
                <div style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>
                  £{editorDraft.sellingPrice.toFixed(2)} <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--muted-foreground)' }}>/ {editorDraft.yieldUnit}</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 2 }}>
                  Batch ({draftMetrics.baseYield} {editorDraft.yieldUnit}): £{draftMetrics.totalRevenue.toFixed(2)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-white border" style={{ borderColor: 'var(--border)' }}>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Actual Price (Cost)</div>
                <div style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>
                  £{draftMetrics.actualPricePerUnit.toFixed(2)} <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--muted-foreground)' }}>/ {editorDraft.yieldUnit}</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 2 }}>
                  Ingredient Total: £{draftMetrics.baseCost.toFixed(2)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-white border" style={{ borderColor: 'var(--border)' }}>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Profit</div>
                <div
                  style={{
                    fontSize: 17,
                    fontWeight: 700,
                    marginTop: 2,
                    color: draftMetrics.profitPerUnit >= 0 ? '#166534' : '#991B1B',
                  }}
                >
                  £{draftMetrics.profitPerUnit.toFixed(2)} <span style={{ fontSize: 12, fontWeight: 500 }}>/ {editorDraft.yieldUnit}</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 2 }}>
                  Batch Profit: £{draftMetrics.totalProfit.toFixed(2)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-white border" style={{ borderColor: 'var(--border)' }}>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Profit Margin</div>
                <div
                  style={{
                    fontSize: 17,
                    fontWeight: 700,
                    marginTop: 2,
                    color: draftMetrics.marginPct >= 30 ? '#166534' : draftMetrics.marginPct > 0 ? '#92400E' : '#991B1B',
                  }}
                >
                  {draftMetrics.marginPct.toFixed(1)}%
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 2 }}>
                  Food Cost: {draftMetrics.foodCostPct.toFixed(1)}%
                </div>
              </div>
            </div>

            {/* Current Inventory Ingredient Picker */}
            <div className="flex flex-wrap gap-2 items-center mb-3">
              <select
                className="input-field flex-1 min-w-[240px]"
                value={pickerItemId}
                onChange={(e) => setPickerItemId(e.target.value)}
              >
                {currentInventory.length === 0 ? (
                  <option value="">No items in Current Inventory (custom ingredient will be added)</option>
                ) : (
                  currentInventory.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({item.sku}) · {item.availableQuantity} {item.unit} avail · £{(item.costPerUnit > 0 ? item.costPerUnit : item.sellingPrice).toFixed(2)}/{item.unit}
                    </option>
                  ))
                )}
              </select>
              <button type="button" className="btn-secondary" onClick={addIngredientToDraft}>
                <Plus size={14} /> Add Ingredient
              </button>
            </div>

            {/* Editable Ingredients Table */}
            <div className="overflow-x-auto border rounded-lg mb-5" style={{ borderColor: 'var(--border)' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Ingredient</th>
                    <th>Quantity</th>
                    <th>Unit Price (£)</th>
                    <th>Actual Cost (£)</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {editorDraft.components.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center py-6" style={{ color: 'var(--muted-foreground)' }}>
                        Select an ingredient above and click &ldquo;Add Ingredient&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    editorDraft.components.map((c, idx) => {
                      const lineCost = c.qtyDisplay * c.costPerDisplayUnit;
                      return (
                        <tr key={`${c.itemId}-${idx}`}>
                          <td>
                            <input
                              className="input-field"
                              style={{ minWidth: 160, padding: '6px 10px', fontSize: 12.5 }}
                              value={c.ingredient}
                              onChange={(e) => {
                                const next = [...editorDraft.components];
                                next[idx] = { ...c, ingredient: e.target.value };
                                setEditorDraft({ ...editorDraft, components: next });
                              }}
                            />
                          </td>
                          <td>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0}
                                step="any"
                                className="input-field"
                                style={{ width: 85, padding: '6px 8px', fontSize: 12.5 }}
                                value={c.qtyDisplay}
                                onChange={(e) => {
                                  const next = [...editorDraft.components];
                                  next[idx] = { ...c, qtyDisplay: Number(e.target.value) };
                                  setEditorDraft({ ...editorDraft, components: next });
                                }}
                              />
                              <select
                                className="input-field"
                                style={{ width: 85, padding: '6px 6px', fontSize: 12 }}
                                value={c.unit}
                                onChange={(e) => {
                                  const newUnit = e.target.value;
                                  const baseType = inferUnitBaseType(newUnit, c.baseUnitType);
                                  const calc = calculateUnitPricing({
                                    primaryPrice: c.primaryCost,
                                    primaryUnit: c.primaryUnit,
                                    selectedQty: c.qtyDisplay,
                                    selectedUnit: newUnit,
                                    packMultiplierBase: c.packMultiplierBase || 1000,
                                    baseUnitType: baseType,
                                  });
                                  const next = [...editorDraft.components];
                                  next[idx] = {
                                    ...c,
                                    unit: newUnit,
                                    baseUnitType: baseType,
                                    costPerDisplayUnit: calc.unitPriceInSelected,
                                  };
                                  setEditorDraft({ ...editorDraft, components: next });
                                }}
                              >
                                {Array.from(new Set([c.unit, ...RECIPE_UNITS].filter(Boolean))).map((u) => (
                                  <option key={u} value={u}>
                                    {u}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </td>
                          <td>
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                step="any"
                                className="input-field"
                                style={{ width: 90, padding: '6px 8px', fontSize: 12.5 }}
                                value={c.costPerDisplayUnit}
                                onChange={(e) => {
                                  const editedUnitCost = Number(e.target.value);
                                  const oneCur = toBaseUnits(1, c.unit, c.packMultiplierBase || 1000, c.baseUnitType) || 1;
                                  const onePrim = toBaseUnits(1, c.primaryUnit, c.packMultiplierBase || 1000, c.baseUnitType) || 1;
                                  const next = [...editorDraft.components];
                                  next[idx] = {
                                    ...c,
                                    costPerDisplayUnit: editedUnitCost,
                                    primaryCost: Number((editedUnitCost * (onePrim / oneCur)).toFixed(4)),
                                  };
                                  setEditorDraft({ ...editorDraft, components: next });
                                }}
                              />
                              <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>/{c.unit}</span>
                            </div>
                          </td>
                          <td style={{ fontSize: 12.5, fontWeight: 700 }}>£{lineCost.toFixed(2)}</td>
                          <td>
                            <button
                              type="button"
                              className="btn-ghost"
                              style={{ padding: 6 }}
                              onClick={() =>
                                setEditorDraft({
                                  ...editorDraft,
                                  components: editorDraft.components.filter((_, i) => i !== idx),
                                })
                              }
                            >
                              <Trash2 size={14} style={{ color: '#991B1B' }} />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setEditorDraft(null)}>
                Cancel
              </button>
              <button type="button" className="btn-primary" disabled={savingDraft} onClick={() => void saveDraft()}>
                <Save size={14} /> {savingDraft ? 'Saving...' : 'Save Recipe & Pricing'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
