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
  MADRAS_FLAVOURS_MENU,
  MENU_CATEGORIES_ORDER,
  MenuAllergen,
} from '@/lib/tracking/menuCatalogueData';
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

const RECIPE_UNITS = ['Portion', 'pcs', 'g', 'kg', 'ml', 'L', 'Box', 'Pack', 'Packet', 'Bucket', 'Tray', 'Each'];

function inferUnitBaseType(unit: string, fallback = 'kg'): string {
  const u = unit.trim().toLowerCase();
  if (u === 'ml' || u === 'l' || u === 'liter' || u === 'liters') return 'l';
  if (u === 'pcs' || u === 'pc' || u === 'pieces' || u === 'portion' || u === 'portions' || u === 'each') return 'pcs';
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
  description: string;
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

type EnrichedRecipeRow = HounslowRecipeCostRow & {
  menuNumber?: number;
  allergens?: MenuAllergen[];
  slowCooking?: boolean;
  isMenuDefault?: boolean;
};

const ALLERGEN_STYLE: Record<MenuAllergen, { label: string; bg: string; fg: string }> = {
  G: { label: 'Gluten', bg: '#DCFCE7', fg: '#166534' },
  D: { label: 'Dairy', bg: '#DBEAFE', fg: '#1E40AF' },
  N: { label: 'Nuts', bg: '#FEF3C7', fg: '#92400E' },
  M: { label: 'Mustard', bg: '#FFEDD5', fg: '#9A3412' },
  S: { label: 'Soya', bg: '#F3E8FF', fg: '#6B21A8' },
};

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
    description: draft.description.trim() || undefined,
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
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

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

  const recipeData = useMemo<EnrichedRecipeRow[]>(() => {
    const raw = data?.recipes ?? [];
    const savedRows: EnrichedRecipeRow[] = raw.map((r) => {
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

    // Merge saved restaurant overrides with the full Madras Flavours categorized menu
    const usedSavedIds = new Set<string>();
    const menuRows: EnrichedRecipeRow[] = [];
    for (const m of MADRAS_FLAVOURS_MENU) {
      const matched = savedRows.find(
        (s) =>
          !usedSavedIds.has(s.id) &&
          (s.recipeCode.toUpperCase() === m.code.toUpperCase() ||
            s.menuItem.trim().toLowerCase() === m.name.trim().toLowerCase())
      );
      if (matched) {
        usedSavedIds.add(matched.id);
        if (matched.isDeleted) continue;
        menuRows.push({
          ...matched,
          description: matched.description || m.description,
          menuNumber: m.menuNumber,
          allergens: m.allergens,
          slowCooking: m.slowCooking,
          isMenuDefault: false,
        });
        continue;
      }
      menuRows.push({
        id: `menu-default-${m.code}`,
        recipeCode: m.code,
        menuItem: m.name,
        description: m.description,
        category: m.category,
        yieldQty: 1,
        yieldUnit: m.defaultUnit || 'Portion',
        sellingPrice: m.price,
        manualActualPrice: null,
        ingredientCostTotal: 0,
        costPerUnit: 0,
        grossProfitPerUnit: m.price,
        grossMarginPct: 0,
        foodCostPct: 0,
        hounslowSoldQty: 0,
        hounslowTotalSales: 0,
        hounslowTotalCost: 0,
        batchCodes: [],
        isActive: true,
        isCustom: false,
        components: [],
        menuNumber: m.menuNumber,
        allergens: m.allergens,
        slowCooking: m.slowCooking,
        isMenuDefault: true,
      });
    }

    const extraCustom = savedRows.filter((s) => !usedSavedIds.has(s.id) && !s.isDeleted);
    return [...extraCustom, ...menuRows];
  }, [data?.recipes, preparedBulkInventory, currentInventory]);

  const categories = useMemo(() => {
    const present = Array.from(new Set(recipeData.map((r) => r.category)));
    const ordered = [
      ...MENU_CATEGORIES_ORDER.filter((c) => present.includes(c)),
      ...present.filter((c) => !MENU_CATEGORIES_ORDER.includes(c)),
    ];
    return ['All', ...ordered];
  }, [recipeData]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of recipeData) {
      map.set(r.category, (map.get(r.category) ?? 0) + 1);
    }
    return map;
  }, [recipeData]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recipeData.filter((r) => {
      const numStr = r.menuNumber !== undefined ? String(r.menuNumber).padStart(2, '0') : '';
      const matchSearch =
        !q ||
        r.menuItem.toLowerCase().includes(q) ||
        r.recipeCode.toLowerCase().includes(q) ||
        numStr.includes(q) ||
        (r.description ?? '').toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        r.batchCodes.some((b) => b.toLowerCase().includes(q));
      const matchCat = categoryFilter === 'All' || r.category === categoryFilter;
      const matchStatus =
        statusFilter === 'All' ||
        (statusFilter === 'active' && r.isActive) ||
        (statusFilter === 'inactive' && !r.isActive) ||
        (statusFilter === 'costed' && (!r.isMenuDefault || r.costPerUnit > 0 || r.components.length > 0)) ||
        (statusFilter === 'uncosted' && Boolean(r.isMenuDefault) && r.costPerUnit === 0 && r.components.length === 0);
      return matchSearch && matchCat && matchStatus;
    });
  }, [recipeData, search, categoryFilter, statusFilter]);

  const costedFiltered = filtered.filter((r) => r.costPerUnit > 0 || r.components.length > 0);
  const avgFoodCost =
    costedFiltered.length > 0
      ? costedFiltered.reduce((s, r) => s + r.foodCostPct, 0) / costedFiltered.length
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
      description: '',
      recipeCode: 'MF-NEW',
      category: categoryFilter !== 'All' ? categoryFilter : 'Starters',
      yieldQty: 1,
      yieldUnit: 'Portion',
      sellingPrice: 5.0,
      manualActualPrice: null,
      isActive: true,
      selectedQty: 1,
      components: [],
    });
  };

  const openEditRecipe = (r: EnrichedRecipeRow) => {
    setPickerItemId(defaultPickerValue);
    setEditorDraft({
      id: r.id,
      isNew: Boolean(r.isMenuDefault),
      menuItem: r.menuItem,
      description: r.description ?? '',
      recipeCode: r.recipeCode,
      category: r.category,
      yieldQty: r.yieldQty || 1,
      yieldUnit: r.yieldUnit || 'Portion',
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
        const baseType = inferUnitBaseType(c.unit, inv?.baseUnitType || bulkMatch?.baseUnitType || 'kg');
        const packMult = baseType === 'pcs' ? 1 : (inv?.packMultiplierBase || bulkMatch?.packMultiplierBase || 1000);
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

    const existing = recipeData.find((r) => r.id === editorDraft.id && !r.isMenuDefault);
    const updatedRow = buildRecipeRowFromDraft(editorDraft, existing);

    const ingredientsPayload = updatedRow.components.map((c) => ({
      itemId: c.itemId,
      itemName: c.ingredient,
      quantityBase: c.quantityBase,
      baseUnitType: inferUnitBaseType(c.unit),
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
          description: editorDraft.description.trim(),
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

  const handleToggleActive = async (r: EnrichedRecipeRow) => {
    const nextActive = !r.isActive;
    setTogglingId(r.id);
    try {
      const endpoint = r.isMenuDefault
        ? '/api/recipes'
        : `/api/recipes/${encodeURIComponent(r.id)}`;
      const method = r.isMenuDefault ? 'POST' : 'PATCH';
      const body = r.isMenuDefault
        ? {
            name: r.menuItem,
            description: r.description ?? '',
            recipeCode: r.recipeCode,
            category: r.category,
            yieldQty: r.yieldQty || 1,
            yieldUnit: r.yieldUnit || 'Portion',
            sellingPrice: r.sellingPrice,
            manualActualPrice: r.manualActualPrice ?? null,
            isActive: nextActive,
            restaurantId: data?.restaurant?.id || undefined,
            restaurantName: data?.restaurant?.name || undefined,
            ingredients: [],
          }
        : { isActive: nextActive };

      const res = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error('Failed to update status');
      clearTrackingClientCache();
      await refresh();
      toast.success(`"${r.menuItem}" turned ${nextActive ? 'ON' : 'OFF'}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to update item status');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeleteRecipe = async (r: EnrichedRecipeRow) => {
    const isMenuCode = MADRAS_FLAVOURS_MENU.some(
      (m) =>
        m.code.toUpperCase() === r.recipeCode.toUpperCase() ||
        m.name.trim().toLowerCase() === r.menuItem.trim().toLowerCase()
    );
    setDeletingId(r.id);
    try {
      let res: Response;
      if (r.isMenuDefault) {
        // Persist a tombstone record for this restaurant so the menu default stays removed
        res = await fetch('/api/recipes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: r.menuItem,
            description: r.description ?? '',
            recipeCode: r.recipeCode,
            category: r.category,
            yieldQty: r.yieldQty || 1,
            yieldUnit: r.yieldUnit || 'Portion',
            sellingPrice: r.sellingPrice,
            isActive: false,
            isDeleted: true,
            restaurantId: data?.restaurant?.id || undefined,
            restaurantName: data?.restaurant?.name || undefined,
            ingredients: [],
          }),
        });
      } else if (isMenuCode) {
        res = await fetch(`/api/recipes/${encodeURIComponent(r.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isDeleted: true, isActive: false }),
        });
      } else {
        res = await fetch(`/api/recipes/${encodeURIComponent(r.id)}`, {
          method: 'DELETE',
        });
      }
      if (!res.ok) throw new Error('Delete failed');
      clearTrackingClientCache();
      await refresh();
      toast.success(`Deleted "${r.menuItem}"`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to delete item');
    } finally {
      setDeletingId(null);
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
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-5">
        <div className="metric-card">
          <p className="label-text">Menu &amp; Costed Recipes</p>
          <p className="metric-value">
            {recipeData.length}
          </p>
          <p style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 2 }}>
            {recipeData.filter((r) => !r.isMenuDefault || r.costPerUnit > 0 || r.components.length > 0).length} costed / edited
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

      {/* Category Navigation Pills */}
      <div className="flex flex-wrap gap-1.5 mb-4">
        {categories.map((cat) => {
          const count = cat === 'All' ? recipeData.length : (categoryCounts.get(cat) ?? 0);
          const active = categoryFilter === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className="rounded-full px-3 py-1.5 text-xs font-semibold transition-colors"
              style={{
                background: active ? 'var(--primary)' : 'var(--card)',
                color: active ? '#FFFFFF' : 'var(--muted-foreground)',
                border: '1px solid var(--border)',
                cursor: 'pointer',
              }}
            >
              {cat} ({count})
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <div className="card mb-5 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
          <input
            className="input-field pl-9"
            placeholder="Search dish name, #no, MF code, description, category, or batch code..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="input-field" style={{ width: 210 }} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c === 'All' ? `All Categories (${recipeData.length})` : `${c} (${categoryCounts.get(c) ?? 0})`}
            </option>
          ))}
        </select>
        <select className="input-field" style={{ width: 155 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="All">All Items</option>
          <option value="costed">Costed / Edited</option>
          <option value="uncosted">Menu Default Only</option>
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
                  const isCosted = r.costPerUnit > 0 || r.components.length > 0 || !r.isMenuDefault;
                  return (
                    <React.Fragment key={r.id}>
                      <tr style={{ opacity: r.isActive ? 1 : 0.52 }}>
                        <td style={{ maxWidth: 320 }}>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {r.menuNumber !== undefined && (
                              <span
                                className="font-mono"
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  padding: '1px 6px',
                                  borderRadius: 4,
                                  background: '#FEF3C7',
                                  color: '#92400E',
                                }}
                              >
                                #{String(r.menuNumber).padStart(2, '0')}
                              </span>
                            )}
                            <span style={{ fontSize: 13, fontWeight: 600 }}>{r.menuItem}</span>
                            {r.isCustom ? (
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
                                SAVED
                              </span>
                            ) : (
                              <span
                                style={{
                                  fontSize: 10,
                                  fontWeight: 600,
                                  padding: '1px 5px',
                                  borderRadius: 4,
                                  background: '#F3F4F6',
                                  color: '#4B5563',
                                }}
                              >
                                MENU
                              </span>
                            )}
                            {r.slowCooking && (
                              <span
                                title="Slow cooking process dish"
                                style={{
                                  fontSize: 10,
                                  fontWeight: 600,
                                  padding: '1px 5px',
                                  borderRadius: 4,
                                  background: '#FFEDD5',
                                  color: '#9A3412',
                                }}
                              >
                                Slow Cook
                              </span>
                            )}
                          </div>
                          {r.description && (
                            <p
                              style={{
                                fontSize: 11.5,
                                color: 'var(--muted-foreground)',
                                marginTop: 2,
                                lineHeight: 1.35,
                              }}
                            >
                              {r.description}
                            </p>
                          )}
                          <div className="flex items-center gap-1.5 flex-wrap mt-1">
                            <span style={{ fontSize: 11, color: 'var(--muted-foreground)', fontFamily: 'monospace' }}>
                              {r.recipeCode} · {r.components.length} ingredients
                            </span>
                            {r.allergens && r.allergens.length > 0 && (
                              <span className="inline-flex items-center gap-1">
                                {r.allergens.map((al) => {
                                  const st = ALLERGEN_STYLE[al];
                                  return (
                                    <span
                                      key={al}
                                      title={st.label}
                                      style={{
                                        fontSize: 9.5,
                                        fontWeight: 700,
                                        padding: '0 4px',
                                        borderRadius: 999,
                                        background: st.bg,
                                        color: st.fg,
                                      }}
                                    >
                                      {al}
                                    </span>
                                  );
                                })}
                              </span>
                            )}
                          </div>
                        </td>
                        <td style={{ fontSize: 12 }}>{r.category}</td>
                        <td style={{ fontSize: 12 }}>
                          {r.yieldQty} {r.yieldUnit}
                        </td>
                        <td style={{ fontSize: 12.5, fontWeight: 600 }}>£{r.sellingPrice.toFixed(2)}</td>
                        <td style={{ fontSize: 12.5 }}>
                          {isCosted ? `£${fmtCost(r.costPerUnit)}` : <span style={{ color: 'var(--muted-foreground)' }}>—</span>}
                        </td>
                        <td>
                          {isCosted ? (
                            <span
                              style={{
                                fontSize: 12,
                                fontWeight: 700,
                                color: r.grossMarginPct >= 25 ? '#166534' : '#92400E',
                              }}
                            >
                              {r.grossMarginPct.toFixed(1)}%
                            </span>
                          ) : (
                            <span style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>Not costed</span>
                          )}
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
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={togglingId === r.id}
                              onClick={() => void handleToggleActive(r)}
                              title={r.isActive ? 'Turn Off item' : 'Turn On item'}
                              style={{
                                padding: '4px 9px',
                                borderRadius: 999,
                                fontSize: 11,
                                fontWeight: 700,
                                border: '1px solid',
                                cursor: 'pointer',
                                borderColor: r.isActive ? '#86EFAC' : '#FECACA',
                                background: r.isActive ? '#DCFCE7' : '#FEE2E2',
                                color: r.isActive ? '#166534' : '#991B1B',
                              }}
                            >
                              {togglingId === r.id ? '...' : r.isActive ? 'ON' : 'OFF'}
                            </button>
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
                              disabled={deletingId === r.id}
                              onClick={() => void handleDeleteRecipe(r)}
                              className="btn-ghost"
                              style={{ padding: '4px 6px', color: '#991B1B' }}
                              title={`Delete ${r.menuItem}`}
                              aria-label={`Delete ${r.menuItem}`}
                            >
                              <Trash2 size={13} />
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
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditorDraft({ ...editorDraft, isActive: !editorDraft.isActive })}
                  style={{
                    padding: '4px 11px',
                    borderRadius: 999,
                    fontSize: 11.5,
                    fontWeight: 700,
                    border: '1px solid',
                    cursor: 'pointer',
                    borderColor: editorDraft.isActive ? '#86EFAC' : '#FECACA',
                    background: editorDraft.isActive ? '#DCFCE7' : '#FEE2E2',
                    color: editorDraft.isActive ? '#166534' : '#991B1B',
                  }}
                >
                  {editorDraft.isActive ? 'Status: ON' : 'Status: OFF'}
                </button>
                <button type="button" className="btn-ghost p-1.5" onClick={() => setEditorDraft(null)}>
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Recipe Details */}
            <div className="grid grid-cols-2 md:grid-cols-6 gap-3 mb-3">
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
                  list="mf-menu-categories"
                  className="input-field"
                  value={editorDraft.category}
                  onChange={(e) => setEditorDraft({ ...editorDraft, category: e.target.value })}
                />
                <datalist id="mf-menu-categories">
                  {MENU_CATEGORIES_ORDER.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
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

            <div className="mb-5">
              <label className="label-text block mb-1">Menu Description</label>
              <input
                className="input-field"
                value={editorDraft.description}
                placeholder="Dish description shown on menu..."
                onChange={(e) => setEditorDraft({ ...editorDraft, description: e.target.value })}
              />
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
