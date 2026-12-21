'use client';

import React, { useEffect, useMemo, useState } from 'react';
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
import { doc, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Collections } from '@/lib/collections';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import { HounslowRecipeCostRow, RecipeComponentCost } from '@/lib/tracking/types';

const CUSTOM_RECIPES_KEY = 'madrasops-custom-recipes-v1';
const RECIPE_EDITS_KEY = 'madrasops-recipe-edits-v1';

interface EditableIngredientDraft {
  itemId: string;
  ingredient: string;
  qtyDisplay: number;
  unit: string;
  costPerDisplayUnit: number;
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

function readStoredMap<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStoredMap<T>(key: string, val: T) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore
  }
}

function buildRecipeRowFromDraft(draft: RecipeEditorDraft, existing?: HounslowRecipeCostRow): HounslowRecipeCostRow {
  const safeYield = draft.yieldQty > 0 ? draft.yieldQty : 1;
  const components: RecipeComponentCost[] = draft.components.map((c) => {
    const portionCost = Number((c.qtyDisplay * c.costPerDisplayUnit).toFixed(2));
    return {
      itemId: c.itemId,
      ingredient: c.ingredient,
      quantityBase: Math.round(c.qtyDisplay * 1000),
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
  const [customRecipes, setCustomRecipes] = useState<HounslowRecipeCostRow[]>([]);
  const [editedRecipes, setEditedRecipes] = useState<Record<string, HounslowRecipeCostRow>>({});
  const [editorDraft, setEditorDraft] = useState<RecipeEditorDraft | null>(null);
  const [pickerItemId, setPickerItemId] = useState('');

  useEffect(() => {
    setCustomRecipes(readStoredMap<HounslowRecipeCostRow[]>(CUSTOM_RECIPES_KEY, []));
    setEditedRecipes(readStoredMap<Record<string, HounslowRecipeCostRow>>(RECIPE_EDITS_KEY, {}));
  }, []);

  const ckCatalog = data?.ckInventoryCatalog ?? [];

  const recipeData = useMemo(() => {
    const base = (data?.recipes ?? []).map((r) => editedRecipes[r.id] ?? r);
    const mergedCustom = customRecipes.map((c) => editedRecipes[c.id] ?? c);
    return [...mergedCustom, ...base];
  }, [data?.recipes, customRecipes, editedRecipes]);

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
    const firstInv = ckCatalog[0];
    setPickerItemId(firstInv?.id ?? '');
    setEditorDraft({
      id: `custom-${Date.now()}`,
      isNew: true,
      menuItem: '',
      recipeCode: 'MF-NEW',
      category: 'Central Kitchen',
      yieldQty: 10,
      yieldUnit: 'kg',
      sellingPrice: 8.5,
      isActive: true,
      selectedQty: 10,
      components: [],
    });
  };

  const openEditRecipe = (r: HounslowRecipeCostRow) => {
    setPickerItemId(ckCatalog[0]?.id ?? '');
    setEditorDraft({
      id: r.id,
      isNew: Boolean(r.isCustom),
      menuItem: r.menuItem,
      recipeCode: r.recipeCode,
      category: r.category,
      yieldQty: r.yieldQty || 1,
      yieldUnit: r.yieldUnit || 'kg',
      sellingPrice: r.sellingPrice,
      isActive: r.isActive,
      selectedQty: r.yieldQty || 1,
      components: r.components.map((c) => ({
        itemId: c.itemId,
        ingredient: c.ingredient,
        qtyDisplay: Number((c.quantityBase / 1000).toFixed(3)),
        unit: c.unit,
        costPerDisplayUnit: c.costPerDisplayUnit,
        availableStockBase: c.availableStockBase,
        grnBatchCodes: c.grnBatchCodes,
      })),
    });
  };

  const addIngredientToDraft = () => {
    if (!editorDraft) return;
    const inv = ckCatalog.find((i) => i.id === pickerItemId);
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
            availableStockBase: 0,
            grnBatchCodes: [],
          },
        ],
      });
      return;
    }

    const unitCost =
      inv.topLevelCostPrice > 0
        ? inv.topLevelCostPrice
        : Number((inv.actualPriceBase * 1000).toFixed(2));
    const unitLabel = inv.baseUnitType.toLowerCase() === 'l' || inv.baseUnitType.toLowerCase() === 'ml' ? 'L' : inv.baseUnitType === 'pcs' ? 'pcs' : 'kg';

    setEditorDraft({
      ...editorDraft,
      components: [
        ...editorDraft.components,
        {
          itemId: inv.id,
          ingredient: inv.name,
          qtyDisplay: 1,
          unit: unitLabel,
          costPerDisplayUnit: unitCost,
          availableStockBase: inv.stockBase,
          grnBatchCodes: [],
        },
      ],
    });
  };

  const saveDraft = () => {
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

    if (editorDraft.isNew && !customRecipes.some((c) => c.id === updatedRow.id)) {
      const nextCustom = [updatedRow, ...customRecipes];
      setCustomRecipes(nextCustom);
      writeStoredMap(CUSTOM_RECIPES_KEY, nextCustom);
    } else if (customRecipes.some((c) => c.id === updatedRow.id)) {
      const nextCustom = customRecipes.map((c) => (c.id === updatedRow.id ? updatedRow : c));
      setCustomRecipes(nextCustom);
      writeStoredMap(CUSTOM_RECIPES_KEY, nextCustom);
    } else {
      const nextEdits = { ...editedRecipes, [updatedRow.id]: updatedRow };
      setEditedRecipes(nextEdits);
      writeStoredMap(RECIPE_EDITS_KEY, nextEdits);
    }

    void setDoc(doc(db, Collections.SETTINGS, `recipe_${updatedRow.id}`), updatedRow, { merge: true }).catch(() => {
      // Optional Firestore backup if provisioned
    });

    toast.success(`Recipe "${updatedRow.menuItem}" saved`, {
      description: `Cost/unit: £${updatedRow.costPerUnit.toFixed(2)} · Margin: ${updatedRow.grossMarginPct}%`,
    });
    setEditorDraft(null);
  };

  // Live quantity-based pricing calculation inside the modal
  const draftMetrics = useMemo(() => {
    if (!editorDraft) return null;
    const baseYield = editorDraft.yieldQty > 0 ? editorDraft.yieldQty : 1;
    const selectedQty = editorDraft.selectedQty > 0 ? editorDraft.selectedQty : baseYield;
    const scale = selectedQty / baseYield;

    const baseCost = editorDraft.components.reduce(
      (s, c) => s + c.qtyDisplay * c.costPerDisplayUnit,
      0
    );
    const scaledCost = baseCost * scale;
    const costPerUnit = baseCost / baseYield;
    const revenueAtSelected = selectedQty * editorDraft.sellingPrice;
    const grossProfitAtSelected = revenueAtSelected - scaledCost;
    const foodCostPct =
      revenueAtSelected > 0 ? (scaledCost / revenueAtSelected) * 100 : 0;
    const marginPct = 100 - foodCostPct;

    return {
      scale,
      baseCost,
      scaledCost,
      costPerUnit,
      revenueAtSelected,
      grossProfitAtSelected,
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
            Live Central Kitchen recipe costing, ingredient batch links, custom recipe builder &amp; quantity-based pricing calculator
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
                <th>Selling</th>
                <th>CK Cost / Unit</th>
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
                    No recipes matched your filters.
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
                  {editorDraft.isNew ? 'Add New Recipe & Costing' : `Edit Recipe & Quantity Pricing · ${editorDraft.menuItem}`}
                </h2>
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)', marginTop: 2 }}>
                  Adjust yield quantity, ingredient costs, selling price, or simulate pricing for any target batch quantity
                </p>
              </div>
              <button type="button" className="btn-ghost p-1.5" onClick={() => setEditorDraft(null)}>
                <X size={18} />
              </button>
            </div>

            {/* Recipe Details */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-5">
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

            {/* Quantity-Based Pricing Simulator */}
            <div
              className="rounded-xl p-4 mb-5"
              style={{ background: '#FFFBEB', border: '1px solid #FDE68A' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#92400E' }}>
                    Selected Quantity Pricing Calculator
                  </div>
                  <div style={{ fontSize: 11.5, color: '#78350F' }}>
                    Base Yield: {editorDraft.yieldQty} {editorDraft.yieldUnit} · Scale Factor: {draftMetrics.scale.toFixed(2)}×
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {[1, 2, 5, 10].map((mult) => {
                    const target = Number((editorDraft.yieldQty * mult).toFixed(1));
                    return (
                      <button
                        key={mult}
                        type="button"
                        className="rounded px-2.5 py-1 text-xs font-semibold"
                        style={{
                          background: editorDraft.selectedQty === target ? 'var(--primary)' : '#fff',
                          color: editorDraft.selectedQty === target ? '#fff' : '#78350F',
                          border: '1px solid #FCD34D',
                          cursor: 'pointer',
                        }}
                        onClick={() => setEditorDraft({ ...editorDraft, selectedQty: target })}
                      >
                        {mult}× ({target} {editorDraft.yieldUnit})
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-6 gap-3 items-end">
                <div>
                  <label className="label-text block mb-1">Base Yield ({editorDraft.yieldUnit})</label>
                  <input
                    type="number"
                    min={0.1}
                    step={0.5}
                    className="input-field"
                    value={editorDraft.yieldQty}
                    onChange={(e) => setEditorDraft({ ...editorDraft, yieldQty: Number(e.target.value) || 1 })}
                  />
                </div>
                <div>
                  <label className="label-text block mb-1">Selected Qty ({editorDraft.yieldUnit})</label>
                  <input
                    type="number"
                    min={0.1}
                    step={0.5}
                    className="input-field"
                    value={editorDraft.selectedQty}
                    onChange={(e) => setEditorDraft({ ...editorDraft, selectedQty: Number(e.target.value) || 1 })}
                  />
                </div>
                <div className="p-2.5 rounded bg-white border" style={{ borderColor: '#FDE68A' }}>
                  <div style={{ fontSize: 10.5, color: 'var(--muted-foreground)' }}>Cost at Selected Qty</div>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>£{draftMetrics.scaledCost.toFixed(2)}</div>
                </div>
                <div className="p-2.5 rounded bg-white border" style={{ borderColor: '#FDE68A' }}>
                  <div style={{ fontSize: 10.5, color: 'var(--muted-foreground)' }}>Cost / {editorDraft.yieldUnit}</div>
                  <div style={{ fontSize: 15, fontWeight: 700 }}>£{draftMetrics.costPerUnit.toFixed(2)}</div>
                </div>
                <div className="p-2.5 rounded bg-white border" style={{ borderColor: '#FDE68A' }}>
                  <div style={{ fontSize: 10.5, color: 'var(--muted-foreground)' }}>Revenue / Profit</div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: '#166534' }}>
                    £{draftMetrics.revenueAtSelected.toFixed(2)} / £{draftMetrics.grossProfitAtSelected.toFixed(2)}
                  </div>
                </div>
                <div className="p-2.5 rounded bg-white border" style={{ borderColor: '#FDE68A' }}>
                  <div style={{ fontSize: 10.5, color: 'var(--muted-foreground)' }}>Food Cost % / Margin</div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: draftMetrics.foodCostPct > 70 ? '#991B1B' : '#166534' }}>
                    {draftMetrics.foodCostPct.toFixed(1)}% / {draftMetrics.marginPct.toFixed(1)}%
                  </div>
                </div>
              </div>
            </div>

            {/* Ingredient Picker */}
            <div className="flex flex-wrap gap-2 items-center mb-3">
              <select
                className="input-field flex-1 min-w-[240px]"
                value={pickerItemId}
                onChange={(e) => setPickerItemId(e.target.value)}
              >
                {ckCatalog.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} ({item.itemCode}) · £{(item.topLevelCostPrice || item.actualPriceBase * 1000).toFixed(2)}/{item.baseUnitType}
                  </option>
                ))}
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
                    <th>Base Qty</th>
                    <th>Scaled Qty ({draftMetrics.scale.toFixed(2)}×)</th>
                    <th>Unit Cost (£)</th>
                    <th>Scaled Cost</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {editorDraft.components.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="text-center py-6" style={{ color: 'var(--muted-foreground)' }}>
                        Select an ingredient above and click &ldquo;Add Ingredient&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    editorDraft.components.map((c, idx) => {
                      const scaledQty = c.qtyDisplay * draftMetrics.scale;
                      const scaledLineCost = scaledQty * c.costPerDisplayUnit;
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
                                step={0.1}
                                className="input-field"
                                style={{ width: 85, padding: '6px 8px', fontSize: 12.5 }}
                                value={c.qtyDisplay}
                                onChange={(e) => {
                                  const next = [...editorDraft.components];
                                  next[idx] = { ...c, qtyDisplay: Number(e.target.value) };
                                  setEditorDraft({ ...editorDraft, components: next });
                                }}
                              />
                              <span style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>{c.unit}</span>
                            </div>
                          </td>
                          <td style={{ fontSize: 12.5, fontWeight: 600, color: '#1E40AF' }}>
                            {scaledQty.toFixed(2)} {c.unit}
                          </td>
                          <td>
                            <input
                              type="number"
                              min={0}
                              step={0.05}
                              className="input-field"
                              style={{ width: 90, padding: '6px 8px', fontSize: 12.5 }}
                              value={c.costPerDisplayUnit}
                              onChange={(e) => {
                                const next = [...editorDraft.components];
                                next[idx] = { ...c, costPerDisplayUnit: Number(e.target.value) };
                                setEditorDraft({ ...editorDraft, components: next });
                              }}
                            />
                          </td>
                          <td style={{ fontSize: 12.5, fontWeight: 700 }}>£{scaledLineCost.toFixed(2)}</td>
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
              <button type="button" className="btn-primary" onClick={saveDraft}>
                <Save size={14} /> Save Recipe &amp; Pricing
              </button>
            </div>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
