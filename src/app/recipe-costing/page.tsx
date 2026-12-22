'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { useAuth } from '@/contexts/AuthContext';
import { useHounslowTracking, clearTrackingClientCache } from '@/lib/tracking/useHounslowTracking';
import { HounslowRecipeCostRow, RecipeComponentCost } from '@/lib/tracking/types';
import {
  PrepBatchEvent,
  PrepProductionBatch,
  PreparationMaster,
  activePrepVersion,
  buildPreparedInventoryBatches,
  estimatePrepVersionCost,
  latestPrepUnitCost,
} from '@/lib/tracking/bulkPrepTypes';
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
  manualActualPrice: number | null;
  isActive: boolean;
  selectedQty: number;
  components: EditableIngredientDraft[];
}

function fmtCost(n: number): string {
  if (n > 0 && n < 0.01) return n.toFixed(4);
  return n.toFixed(2);
}

function DecimalInput({
  value,
  onChangeValue,
  minValue = 0,
  fallbackOnEmpty = 0,
  className = 'input-field',
  style,
  ariaLabel,
  placeholder,
}: {
  value: number;
  onChangeValue: (val: number) => void;
  minValue?: number;
  fallbackOnEmpty?: number;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
  placeholder?: string;
}) {
  const [focused, setFocused] = useState(false);
  const [text, setText] = useState(() => String(value));

  useEffect(() => {
    if (!focused) {
      setText(String(value));
    }
  }, [value, focused]);

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      placeholder={placeholder}
      className={className}
      style={style}
      value={focused ? text : String(value)}
      onFocus={(e) => {
        setText(String(value));
        setFocused(true);
        requestAnimationFrame(() => e.target.select());
      }}
      onChange={(e) => {
        const next = e.target.value;
        if (!/^\d*\.?\d*$/.test(next)) return;
        setText(next);
        if (next === '' || next === '.') {
          onChangeValue(fallbackOnEmpty);
          return;
        }
        const n = Number(next);
        if (Number.isFinite(n) && n >= minValue) {
          onChangeValue(n);
        }
      }}
      onBlur={() => {
        setFocused(false);
        const trimmed = text.trim();
        if (trimmed === '' || trimmed === '.') {
          onChangeValue(fallbackOnEmpty);
          setText(String(fallbackOnEmpty));
          return;
        }
        const n = Number(trimmed);
        const clamped = Number.isFinite(n) ? Math.max(minValue, n) : fallbackOnEmpty;
        onChangeValue(clamped);
        setText(String(clamped));
      }}
    />
  );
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
  const rawCostPerUnit =
    draft.manualActualPrice !== null ? draft.manualActualPrice : ingredientCostTotal / safeYield;
  const costPerUnit =
    rawCostPerUnit > 0 && rawCostPerUnit < 0.01
      ? Number(rawCostPerUnit.toFixed(4))
      : Number(rawCostPerUnit.toFixed(2));
  const sellingPrice = Number(draft.sellingPrice.toFixed(2));
  const grossProfitPerUnit = Number((sellingPrice - costPerUnit).toFixed(4));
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
    manualActualPrice: draft.manualActualPrice,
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
  const { selectedRestaurantId } = useAuth();
  const { data, loading, error, refresh } = useHounslowTracking();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editorDraft, setEditorDraft] = useState<RecipeEditorDraft | null>(null);
  const [pickerItemId, setPickerItemId] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);
  const [bulkPreps, setBulkPreps] = useState<PreparationMaster[]>([]);
  const [bulkBatches, setBulkBatches] = useState<PrepProductionBatch[]>([]);
  const [bulkEvents, setBulkEvents] = useState<PrepBatchEvent[]>([]);
  const [loadingBulk, setLoadingBulk] = useState(false);

  const activeScopeId = data?.restaurant?.id || selectedRestaurantId || 'all';

  const loadBulkApproved = useCallback(async () => {
    setLoadingBulk(true);
    try {
      const qs =
        activeScopeId && activeScopeId !== 'all'
          ? `?restaurantId=${encodeURIComponent(activeScopeId)}`
          : '';
      const res = await fetch(`/api/bulk-prep${qs}`, { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as {
        preps?: PreparationMaster[];
        batches?: PrepProductionBatch[];
        events?: PrepBatchEvent[];
      };
      setBulkPreps(json.preps ?? []);
      setBulkBatches(json.batches ?? []);
      setBulkEvents(json.events ?? []);
    } catch {
      // keep existing state if transient network error
    } finally {
      setLoadingBulk(false);
    }
  }, [activeScopeId]);

  useEffect(() => {
    void loadBulkApproved();
  }, [loadBulkApproved]);

  const currentInventory = useMemo(
    () => [...(data?.inventory ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
    [data?.inventory]
  );

  const preparedBulkInventory = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const livePreparedBatches = buildPreparedInventoryBatches(bulkBatches, bulkEvents, today);
    const list: {
      id: string;
      name: string;
      category: string;
      unit: string;
      availQty: number;
      costPerUnit: number;
      batchCodes: string[];
      packMultiplierBase: number;
      baseUnitType: string;
    }[] = [];

    for (const p of bulkPreps) {
      if (!p.active) continue;
      const v = activePrepVersion(p);
      if (!v || v.status !== 'approved') continue;

      const est = estimatePrepVersionCost(v, currentInventory, bulkPreps, bulkBatches);
      const latestBatchCost = latestPrepUnitCost(bulkBatches, p.id);
      const costPerUnit =
        latestBatchCost > 0 ? latestBatchCost : Number(est.unitCost.toFixed(2));
      const activeForPrep = livePreparedBatches.filter(
        (b) => b.prepId === p.id && b.status === 'active'
      );
      const availQty = Number(
        activeForPrep.reduce((s, b) => s + (b.qtyRemaining || 0), 0).toFixed(3)
      );
      const batchCodes = Array.from(
        new Set(
          (activeForPrep.length > 0
            ? activeForPrep.flatMap((b) => [b.batchNo, b.batchCode])
            : bulkBatches
                .filter((b) => b.prepId === p.id && b.approvalStatus === 'approved')
                .flatMap((b) => [b.batchNo, b.batchCode])
          ).filter(Boolean)
        )
      );
      const baseUnitType = inferUnitBaseType(p.unit || 'kg');
      const packMultiplierBase =
        baseUnitType === 'kg' || baseUnitType === 'l' ? 1000 : 1;

      list.push({
        id: p.id,
        name: p.name,
        category: p.category,
        unit: p.unit || 'kg',
        availQty,
        costPerUnit,
        batchCodes,
        packMultiplierBase,
        baseUnitType,
      });
    }

    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [bulkPreps, bulkBatches, bulkEvents, currentInventory]);

  const recipeData = useMemo(() => {
    const raw = data?.recipes ?? [];
    return raw.map((r) => {
      const components = r.components.map((c) => {
        const bulkMatch = preparedBulkInventory.find(
          (b) =>
            b.id === c.itemId ||
            b.name.trim().toLowerCase() === c.ingredient.trim().toLowerCase()
        );
        const invMatch = currentInventory.find(
          (i) =>
            i.id === c.itemId ||
            i.ckItemId === c.itemId ||
            i.name.trim().toLowerCase() === c.ingredient.trim().toLowerCase()
        );
        const mergedCodes = Array.from(
          new Set([
            ...(c.grnBatchCodes ?? []),
            ...(bulkMatch?.batchCodes ?? []),
            ...(invMatch?.batchCodes ?? []),
          ])
        ).filter((code) => code && !code.startsWith('DEFICIT-'));
        return { ...c, grnBatchCodes: mergedCodes };
      });
      const batchCodes = Array.from(
        new Set([
          ...(r.batchCodes ?? []),
          ...components.flatMap((c) => c.grnBatchCodes),
        ])
      ).filter((code) => code && !code.startsWith('DEFICIT-'));
      return { ...r, components, batchCodes };
    });
  }, [data?.recipes, preparedBulkInventory, currentInventory]);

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

  const defaultPickerValue = useMemo(() => {
    if (preparedBulkInventory[0]) return `bulk:${preparedBulkInventory[0].id}`;
    if (currentInventory[0]) return `inv:${currentInventory[0].id}`;
    return '';
  }, [preparedBulkInventory, currentInventory]);

  const openAddRecipe = () => {
    setPickerItemId(defaultPickerValue);
    setEditorDraft({
      id: `custom-${Date.now()}`,
      isNew: true,
      menuItem: '',
      recipeCode: 'MF-NEW',
      category: 'Central Kitchen',
      yieldQty: 1,
      yieldUnit: 'kg',
      sellingPrice: 8.5,
      manualActualPrice: null,
      isActive: true,
      selectedQty: 1,
      components: [],
    });
  };

  const openEditRecipe = (r: HounslowRecipeCostRow) => {
    setPickerItemId(defaultPickerValue);
    setEditorDraft({
      id: r.id,
      isNew: false,
      menuItem: r.menuItem,
      recipeCode: r.recipeCode,
      category: r.category,
      yieldQty: r.yieldQty || 1,
      yieldUnit: r.yieldUnit || 'kg',
      sellingPrice: r.sellingPrice,
      manualActualPrice: r.manualActualPrice ?? null,
      isActive: r.isActive,
      selectedQty: r.yieldQty || 1,
      components: r.components.map((c) => {
        const inv = currentInventory.find(
          (i) =>
            i.id === c.itemId ||
            i.ckItemId === c.itemId ||
            i.name.trim().toLowerCase() === c.ingredient.trim().toLowerCase()
        );
        const bulkMatch = !inv
          ? preparedBulkInventory.find(
              (b) => b.id === c.itemId || b.name.trim().toLowerCase() === c.ingredient.trim().toLowerCase()
            )
          : undefined;
        const packMult = inv?.packMultiplierBase || bulkMatch?.packMultiplierBase || 1000;
        const baseType = inferUnitBaseType(c.unit, inv?.baseUnitType || bulkMatch?.baseUnitType || 'kg');
        const primaryUnit = inv?.unit || bulkMatch?.unit || c.unit || 'kg';
        const primaryCost = inv
          ? inv.costPerUnit > 0
            ? inv.costPerUnit
            : inv.sellingPrice
          : bulkMatch
            ? bulkMatch.costPerUnit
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
    if (pickerItemId.startsWith('bulk:')) {
      const prepId = pickerItemId.slice('bulk:'.length);
      const bulk = preparedBulkInventory.find((b) => b.id === prepId);
      if (bulk) {
        setEditorDraft({
          ...editorDraft,
          components: [
            ...editorDraft.components,
            {
              itemId: bulk.id,
              ingredient: bulk.name,
              qtyDisplay: 1,
              unit: bulk.unit,
              costPerDisplayUnit: bulk.costPerUnit,
              primaryUnit: bulk.unit,
              primaryCost: bulk.costPerUnit,
              packMultiplierBase: bulk.packMultiplierBase,
              baseUnitType: bulk.baseUnitType,
              availableStockBase: bulk.availQty * bulk.packMultiplierBase,
              grnBatchCodes: bulk.batchCodes,
            },
          ],
        });
        return;
      }
    }

    const rawInvId = pickerItemId.startsWith('inv:') ? pickerItemId.slice('inv:'.length) : pickerItemId;
    const inv = currentInventory.find((i) => i.id === rawInvId);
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
    if (editorDraft.components.length === 0 && editorDraft.manualActualPrice === null) {
      toast.error('Add at least one ingredient or enter an Actual Price');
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
      grnBatchCodes: c.grnBatchCodes,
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
          manualActualPrice: editorDraft.manualActualPrice,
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
    const autoPricePerUnit = baseCost / baseYield;
    const isManualActual = editorDraft.manualActualPrice !== null;
    const actualPricePerUnit = isManualActual
      ? editorDraft.manualActualPrice!
      : autoPricePerUnit;
    const totalBatchCost = isManualActual ? actualPricePerUnit * baseYield : baseCost;
    const profitPerUnit = editorDraft.sellingPrice - actualPricePerUnit;
    const totalRevenue = baseYield * editorDraft.sellingPrice;
    const totalProfit = totalRevenue - totalBatchCost;
    const foodCostPct =
      editorDraft.sellingPrice > 0 ? (actualPricePerUnit / editorDraft.sellingPrice) * 100 : 0;
    const marginPct = editorDraft.sellingPrice > 0 ? 100 - foodCostPct : 0;

    return {
      baseYield,
      baseCost,
      autoPricePerUnit,
      isManualActual,
      actualPricePerUnit,
      totalBatchCost,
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
          <button
            className="btn-secondary"
            style={{ padding: '8px 12px' }}
            onClick={() => void Promise.all([refresh(), loadBulkApproved()])}
          >
            <RefreshCw size={14} className={loading || loadingBulk ? 'animate-spin' : ''} /> Sync Live Data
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
                          <div className="flex items-center gap-1.5 flex-wrap">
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
                        <td style={{ fontSize: 12.5 }}>£{fmtCost(r.costPerUnit)}</td>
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
                                {r.components.map((c, idx) => {
                                  const dispQty = Number(fromBaseUnits(c.quantityBase, c.unit, 1000).toFixed(3));
                                  return (
                                    <tr key={`${r.id}-ing-${idx}`}>
                                      <td style={{ fontSize: 12, fontWeight: 600 }}>{c.ingredient}</td>
                                      <td style={{ fontSize: 12 }}>
                                        {dispQty} {c.unit}
                                      </td>
                                      <td style={{ fontSize: 12 }}>
                                        £{c.costPerDisplayUnit > 0 && c.costPerDisplayUnit < 0.01
                                          ? c.costPerDisplayUnit.toFixed(4)
                                          : c.costPerDisplayUnit.toFixed(2)}/{c.unit}
                                      </td>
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
                                  );
                                })}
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
                  <DecimalInput
                    ariaLabel="Yield Qty"
                    value={editorDraft.yieldQty}
                    minValue={0.01}
                    fallbackOnEmpty={1}
                    style={{ width: 65 }}
                    onChangeValue={(y) =>
                      setEditorDraft({ ...editorDraft, yieldQty: y, selectedQty: y })
                    }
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
                <DecimalInput
                  ariaLabel="Selling Price"
                  value={editorDraft.sellingPrice}
                  minValue={0}
                  fallbackOnEmpty={0}
                  onChangeValue={(p) => setEditorDraft({ ...editorDraft, sellingPrice: p })}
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
              <div className="p-3 rounded-xl bg-white border" style={{ borderColor: draftMetrics.isManualActual ? '#93C5FD' : 'var(--border)' }}>
                <div className="flex items-center justify-between gap-1">
                  <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Actual Price (Cost)</span>
                  {draftMetrics.isManualActual ? (
                    <button
                      type="button"
                      onClick={() => setEditorDraft({ ...editorDraft, manualActualPrice: null })}
                      style={{
                        fontSize: 10.5,
                        fontWeight: 600,
                        color: '#1D4ED8',
                        background: '#EFF6FF',
                        border: 'none',
                        borderRadius: 4,
                        padding: '1px 6px',
                        cursor: 'pointer',
                      }}
                    >
                      Manual · Reset
                    </button>
                  ) : (
                    <span style={{ fontSize: 10.5, color: 'var(--muted-foreground)' }}>Editable</span>
                  )}
                </div>
                <div className="flex items-center gap-1 mt-1">
                  <span style={{ fontSize: 15, fontWeight: 700 }}>£</span>
                  <DecimalInput
                    ariaLabel="Actual Price (Cost)"
                    className="input-field font-bold"
                    style={{ padding: '4px 8px', fontSize: 15, width: 96 }}
                    minValue={0}
                    fallbackOnEmpty={0}
                    placeholder="0.00"
                    value={
                      draftMetrics.isManualActual
                        ? editorDraft.manualActualPrice ?? 0
                        : Number(
                            draftMetrics.autoPricePerUnit.toFixed(
                              draftMetrics.autoPricePerUnit > 0 && draftMetrics.autoPricePerUnit < 0.01 ? 4 : 2
                            )
                          )
                    }
                    onChangeValue={(numVal) =>
                      setEditorDraft({ ...editorDraft, manualActualPrice: numVal })
                    }
                  />
                  <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--muted-foreground)' }}>
                    / {editorDraft.yieldUnit}
                  </span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 3 }}>
                  Auto: £{fmtCost(draftMetrics.autoPricePerUnit)} (Total £{draftMetrics.baseCost.toFixed(2)} &divide; {draftMetrics.baseYield} {editorDraft.yieldUnit})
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

            {/* Prepared Bulk Inventory & Current Inventory Ingredient Picker */}
            <div className="flex flex-wrap gap-2 items-center mb-3">
              <select
                className="input-field flex-1 min-w-[240px]"
                value={pickerItemId}
                onChange={(e) => setPickerItemId(e.target.value)}
              >
                {preparedBulkInventory.length === 0 && currentInventory.length === 0 ? (
                  <option value="">No items in Bulk or Current Inventory (custom ingredient will be added)</option>
                ) : (
                  <>
                    {preparedBulkInventory.length > 0 && (
                      <optgroup label={`Prepared Bulk Inventory (${preparedBulkInventory.length})`}>
                        {preparedBulkInventory.map((b) => (
                          <option key={`bulk-${b.id}`} value={`bulk:${b.id}`}>
                            {b.name} ({b.id} · {b.category}) · {b.availQty} {b.unit} avail · £{b.costPerUnit.toFixed(2)}/{b.unit}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {currentInventory.length > 0 && (
                      <optgroup label={`Current Inventory (${currentInventory.length})`}>
                        {currentInventory.map((item) => (
                          <option key={`inv-${item.id}`} value={`inv:${item.id}`}>
                            {item.name} ({item.sku}) · {item.availableQuantity} {item.unit} avail · £{(item.costPerUnit > 0 ? item.costPerUnit : item.sellingPrice).toFixed(2)}/{item.unit}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </>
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
                              <DecimalInput
                                ariaLabel="Ingredient Quantity"
                                className="input-field"
                                style={{ width: 85, padding: '6px 8px', fontSize: 12.5 }}
                                minValue={0}
                                fallbackOnEmpty={0}
                                value={c.qtyDisplay}
                                onChangeValue={(qty) => {
                                  const next = [...editorDraft.components];
                                  next[idx] = { ...c, qtyDisplay: qty };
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
                              <DecimalInput
                                ariaLabel="Ingredient Unit Price"
                                className="input-field"
                                style={{ width: 90, padding: '6px 8px', fontSize: 12.5 }}
                                minValue={0}
                                fallbackOnEmpty={0}
                                value={c.costPerDisplayUnit}
                                onChangeValue={(editedUnitCost) => {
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
