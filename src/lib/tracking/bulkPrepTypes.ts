import { HounslowInventoryRow } from './types';
import { calculateUnitPricing, fromBaseUnits, toBaseUnits } from '@/lib/units/unitConversion';

export const PREP_CATEGORIES = [
  'Sauce',
  'Marinade',
  'Dressing',
  'Batter / Coating',
  'Soup Base',
  'Masala / Paste',
  'Filling',
  'Rice / Grain Prep',
  'Salad Prep',
  'Dessert Prep',
  'Other',
];

export const ALLERGENS = [
  'Gluten',
  'Milk',
  'Eggs',
  'Fish',
  'Crustaceans',
  'Molluscs',
  'Peanuts',
  'Nuts',
  'Soya',
  'Celery',
  'Mustard',
  'Sesame',
  'Sulphites',
  'Lupin',
];

export const PREP_STOCK_UNITS = ['kg', 'g', 'L', 'ml', 'pcs', 'portion', 'Box', 'Pack', 'Bucket'];
export const PREP_RECIPE_UNITS = ['g', 'kg', 'ml', 'L', 'pcs', 'portion', 'Box', 'Pack', 'Packet', 'Bucket', 'Each'];

export interface PrepIngredient {
  id: string;
  sku: string; // Current Inventory id/sku OR prepId when isPrep
  name?: string;
  isPrep?: boolean;
  quantity: number;
  unit: string;
}

export interface PrepVersion {
  version: number;
  ingredients: PrepIngredient[];
  expectedYield: number;
  prepLossPct: number;
  instructions: string;
  status: 'draft' | 'approved';
  updatedAt: string;
  updatedBy: string;
}

export interface PreparationMaster {
  id: string;
  restaurantId: string;
  restaurantName: string;
  name: string;
  category: string;
  description: string;
  unit: string;
  storageLocation: string;
  shelfLifeDays: number;
  allergens: string[];
  active: boolean;
  versions: PrepVersion[];
  createdAt: string;
  createdBy: string;
}

export interface IssuedPrepIngredientLine {
  sku: string;
  name: string;
  isPrep?: boolean;
  rawBatchCode?: string;
  prepBatchNo?: string;
  sourceRef?: string;
  supplier?: string;
  quantity: number;
  unit: string;
  unitCost: number;
  cost: number;
}

export type PrepProdStatus = 'pending-approval' | 'approved' | 'rejected';
export type PreparedBatchStatus =
  | 'awaiting-approval'
  | 'active'
  | 'depleted'
  | 'expired'
  | 'rejected'
  | 'quarantined';

export interface PrepProductionBatch {
  batchNo: string; // Julian-based batch ID e.g. 26355-001
  batchCode: string; // Julian calendar code e.g. 26355
  prepId: string;
  prepName: string;
  recipeVersion: number;
  restaurantId: string;
  restaurantName: string;
  unit: string;
  targetYield: number;
  actualYield: number;
  productionLoss: number;
  issued: IssuedPrepIngredientLine[];
  totalCost: number;
  otherCost: number;
  unitCost: number;
  producedAt: string;
  expiryDate: string;
  preparedBy: string;
  approvedBy: string | null;
  approvalStatus: PrepProdStatus;
  storageLocation: string;
  tempC: string;
  allergens: string[];
}

export type PrepMovementType =
  | 'usage'
  | 'wastage'
  | 'expired'
  | 'spoiled'
  | 'rejected'
  | 'adjustment'
  | 'transfer-out'
  | 'reserve';

export interface PrepBatchEvent {
  id: string;
  batchNo: string;
  restaurantId: string;
  restaurantName: string;
  type: PrepMovementType;
  quantity: number;
  at: string;
  by: string;
  note: string;
}

export interface PrepAuditEntry {
  id: string;
  at: string;
  by: string;
  ref: string;
  detail: string;
  restaurantId: string;
  restaurantName: string;
}

export interface PreparedInventoryBatch {
  batchNo: string;
  batchCode: string;
  prepId: string;
  prepName: string;
  restaurantId: string;
  restaurantName: string;
  unit: string;
  recipeVersion: number;
  producedAt: string;
  expiryDate: string;
  qtyProduced: number;
  qtyConsumed: number;
  qtyWasted: number;
  qtyReserved: number;
  qtyTransferredOut: number;
  qtyAdjusted: number;
  qtyRemaining: number;
  unitCost: number;
  valuation: number;
  status: PreparedBatchStatus;
  source: PrepProductionBatch;
}

export interface IssuePlanAllocation {
  batchCode: string;
  sourceRef: string;
  supplier: string;
  expiryDate: string;
  qty: number; // in ingredient stock unit
  qtyInInventoryUnit: number; // converted to raw inventory row's unit for ops_stock_usage deduction
  inventoryItemId: string;
  inventoryItemName: string;
  inventoryUnit: string;
  unitCost: number;
}

export interface IssuePlanLine {
  ingredientId: string;
  sku: string;
  name: string;
  isPrep: boolean;
  required: number;
  unit: string;
  allocations: IssuePlanAllocation[];
  allocated: number;
  shortfall: number;
}

export function computeJulianDayCode(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const start = new Date(safe.getFullYear(), 0, 0);
  const diff = safe.getTime() - start.getTime();
  const day = Math.floor(diff / (1000 * 60 * 60 * 24));
  return `${String(safe.getFullYear()).slice(2)}${String(day).padStart(3, '0')}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isoToUkDate(iso?: string): string {
  if (!iso) return '—';
  const clean = iso.slice(0, 10);
  const [y, m, d] = clean.split('-');
  if (!y || !m || !d) return clean;
  return `${d}/${m}/${y}`;
}

export function activePrepVersion(p?: PreparationMaster | null): PrepVersion | undefined {
  if (!p || !Array.isArray(p.versions) || p.versions.length === 0) return undefined;
  const approved = p.versions
    .filter((v) => v.status === 'approved')
    .sort((a, b) => b.version - a.version)[0];
  return approved ?? [...p.versions].sort((a, b) => b.version - a.version)[0];
}

export function emptyPrepVersion(version: number, by: string): PrepVersion {
  return {
    version,
    ingredients: [],
    expectedYield: 1,
    prepLossPct: 0,
    instructions: '',
    status: 'draft',
    updatedAt: new Date().toISOString(),
    updatedBy: by,
  };
}

export function latestPrepUnitCost(batches: PrepProductionBatch[], prepId: string): number {
  const list = batches
    .filter((b) => b.prepId === prepId && b.approvalStatus === 'approved')
    .sort((a, b) => b.producedAt.localeCompare(a.producedAt));
  return list[0]?.unitCost ?? 0;
}

export function inferBaseType(unit: string, fallback = 'kg'): string {
  const u = (unit || '').trim().toLowerCase();
  if (u === 'ml' || u === 'l' || u === 'litre' || u === 'liters') return 'l';
  if (u === 'pcs' || u === 'pc' || u === 'pieces' || u === 'portion') return 'pcs';
  if (u === 'g' || u === 'gm' || u === 'kg' || u === 'kgs') return 'kg';
  return fallback || 'kg';
}

export function normalizeStockUnit(u: string): string {
  const low = (u || '').trim().toLowerCase();
  if (low === 'litre' || low === 'litres' || low === 'liter' || low === 'liters') return 'L';
  if (low === 'piece' || low === 'pieces') return 'pcs';
  return u;
}

export function convertQtySafe(qty: number, fromUnit: string, toUnit: string, packMult = 1000, fallbackBase = 'kg'): number | null {
  const f = normalizeStockUnit(fromUnit);
  const t = normalizeStockUnit(toUnit);
  if (f.toLowerCase() === t.toLowerCase()) return qty;
  const fBaseType = inferBaseType(f, fallbackBase);
  const tBaseType = inferBaseType(t, fallbackBase);
  if (fBaseType !== tBaseType && !(fBaseType === 'kg' && tBaseType === 'kg')) {
    // Allow g/kg and ml/L across matching families; reject invalid kg <-> L unless generic pack
    if ((fBaseType === 'kg' && tBaseType === 'l') || (fBaseType === 'l' && tBaseType === 'kg')) {
      return null;
    }
  }
  const baseQty = toBaseUnits(qty, f, packMult, fBaseType);
  return fromBaseUnits(baseQty, t, packMult);
}

export interface IngredientCostEstimate {
  found: boolean;
  missingPrice: boolean;
  primaryPrice: number;
  primaryUnit: string;
  ratePerSelectedUnit: number;
  itemCost: number;
}

export function estimateIngredientLineCost(
  ing: PrepIngredient,
  inventory: HounslowInventoryRow[],
  allPreps: PreparationMaster[],
  allBatches: PrepProductionBatch[]
): IngredientCostEstimate {
  if (ing.isPrep) {
    const targetPrep = allPreps.find((p) => p.id === ing.sku);
    const pCost = latestPrepUnitCost(allBatches, ing.sku);
    if (!targetPrep || pCost <= 0) {
      return {
        found: Boolean(targetPrep),
        missingPrice: true,
        primaryPrice: pCost,
        primaryUnit: targetPrep?.unit || ing.unit,
        ratePerSelectedUnit: 0,
        itemCost: 0,
      };
    }
    const q = convertQtySafe(ing.quantity, ing.unit, targetPrep.unit);
    const oneRate = convertQtySafe(1, ing.unit, targetPrep.unit);
    if (q === null || oneRate === null) {
      return {
        found: true,
        missingPrice: true,
        primaryPrice: pCost,
        primaryUnit: targetPrep.unit,
        ratePerSelectedUnit: 0,
        itemCost: 0,
      };
    }
    const rate = Number((oneRate * pCost).toFixed(4));
    return {
      found: true,
      missingPrice: false,
      primaryPrice: pCost,
      primaryUnit: targetPrep.unit,
      ratePerSelectedUnit: rate,
      itemCost: Number((q * pCost).toFixed(2)),
    };
  }

  const inv = inventory.find(
    (i) =>
      i.id === ing.sku ||
      i.sku === ing.sku ||
      i.ckItemId === ing.sku ||
      i.name.toLowerCase() === (ing.name ?? '').toLowerCase()
  );
  if (!inv) {
    return {
      found: false,
      missingPrice: true,
      primaryPrice: 0,
      primaryUnit: ing.unit,
      ratePerSelectedUnit: 0,
      itemCost: 0,
    };
  }
  const primPrice = inv.costPerUnit > 0 ? inv.costPerUnit : inv.sellingPrice;
  const primUnit = inv.unit || 'kg';
  const calc = calculateUnitPricing({
    primaryPrice: primPrice,
    primaryUnit: primUnit,
    selectedQty: ing.quantity,
    selectedUnit: normalizeStockUnit(ing.unit),
    packMultiplierBase: inv.packMultiplierBase || 1000,
    baseUnitType: inferBaseType(ing.unit, inv.baseUnitType || 'kg'),
  });
  return {
    found: true,
    missingPrice: primPrice <= 0,
    primaryPrice: primPrice,
    primaryUnit: primUnit,
    ratePerSelectedUnit: calc.unitPriceInSelected,
    itemCost: calc.totalPrice,
  };
}

export function estimatePrepVersionCost(
  v: PrepVersion | undefined,
  inventory: HounslowInventoryRow[],
  allPreps: PreparationMaster[],
  allBatches: PrepProductionBatch[]
): { total: number; unitCost: number; missing: boolean } {
  if (!v) return { total: 0, unitCost: 0, missing: false };
  let total = 0;
  let missing = false;

  for (const ing of v.ingredients) {
    const est = estimateIngredientLineCost(ing, inventory, allPreps, allBatches);
    if (!est.found || est.missingPrice) missing = true;
    total += est.itemCost;
  }

  const usable = Math.max(v.expectedYield, 0) * (1 - Math.min(Math.max(v.prepLossPct, 0), 99) / 100);
  return {
    total: Number(total.toFixed(2)),
    unitCost: usable > 0 ? Number((total / usable).toFixed(4)) : 0,
    missing,
  };
}

export function buildPreparedInventoryBatches(
  batches: PrepProductionBatch[],
  events: PrepBatchEvent[],
  today: string
): PreparedInventoryBatch[] {
  const out: PreparedInventoryBatch[] = batches.map((b) => ({
    batchNo: b.batchNo,
    batchCode: b.batchCode,
    prepId: b.prepId,
    prepName: b.prepName,
    restaurantId: b.restaurantId,
    restaurantName: b.restaurantName,
    unit: b.unit,
    recipeVersion: b.recipeVersion,
    producedAt: b.producedAt,
    expiryDate: b.expiryDate,
    qtyProduced: b.approvalStatus === 'approved' ? b.actualYield : 0,
    qtyConsumed: 0,
    qtyWasted: 0,
    qtyReserved: 0,
    qtyTransferredOut: 0,
    qtyAdjusted: 0,
    qtyRemaining: 0,
    unitCost: b.unitCost,
    valuation: 0,
    status:
      b.approvalStatus === 'approved'
        ? 'active'
        : b.approvalStatus === 'rejected'
          ? 'rejected'
          : 'awaiting-approval',
    source: b,
  }));

  for (const e of events) {
    const b = out.find((x) => x.batchNo === e.batchNo);
    if (!b) continue;
    if (e.type === 'usage') b.qtyConsumed += e.quantity;
    else if (e.type === 'wastage' || e.type === 'expired' || e.type === 'spoiled' || e.type === 'rejected') {
      b.qtyWasted += e.quantity;
    } else if (e.type === 'adjustment') {
      b.qtyAdjusted += e.quantity;
    } else if (e.type === 'transfer-out') {
      b.qtyTransferredOut += e.quantity;
    } else if (e.type === 'reserve') {
      b.qtyReserved += e.quantity;
    }
    if (e.type === 'rejected') b.status = 'rejected';
    if (e.type === 'spoiled') b.status = 'quarantined';
  }

  for (const b of out) {
    const net =
      b.qtyProduced - b.qtyConsumed - b.qtyWasted - b.qtyTransferredOut + b.qtyAdjusted;
    b.qtyRemaining = Number(Math.max(0, net - b.qtyReserved).toFixed(3));
    b.valuation = Number((b.qtyRemaining * b.unitCost).toFixed(2));
    if (b.status === 'active') {
      if (b.qtyProduced > 0 && net <= 0.0001) b.status = 'depleted';
      else if (b.expiryDate && b.expiryDate < today) b.status = 'expired';
    }
  }

  return out;
}

/**
 * Plans strict FIFO / FEFO issue allocations against live Current Inventory batch lots
 * and active Prepared Inventory Julian batches.
 */
export function planPrepBatchIssue(params: {
  version: PrepVersion;
  scale: number;
  inventory: HounslowInventoryRow[];
  preparedBatches: PreparedInventoryBatch[];
  allPreps: PreparationMaster[];
  today: string;
}): IssuePlanLine[] {
  const { version, scale, inventory, preparedBatches, allPreps, today } = params;

  const remainingRawByLot = new Map<string, number>();
  for (const inv of inventory) {
    for (const lot of inv.batchLots ?? []) {
      remainingRawByLot.set(lot.lotId, lot.remainingQty);
    }
  }
  const remainingPrepByBatch = new Map<string, number>(
    preparedBatches.map((b) => [b.batchNo, b.qtyRemaining])
  );

  return version.ingredients.map((ing) => {
    if (ing.isPrep) {
      const subPrep = allPreps.find((p) => p.id === ing.sku);
      const stockUnit = subPrep?.unit || ing.unit;
      const reqInStockUnit =
        convertQtySafe(ing.quantity * scale, ing.unit, stockUnit) ?? ing.quantity * scale;
      let need = reqInStockUnit;
      const allocations: IssuePlanAllocation[] = [];

      const pool = preparedBatches
        .filter(
          (b) =>
            b.prepId === ing.sku &&
            b.status === 'active' &&
            (!b.expiryDate || b.expiryDate >= today)
        )
        .sort((a, b) => (a.expiryDate || a.producedAt).localeCompare(b.expiryDate || b.producedAt));

      for (const b of pool) {
        if (need <= 1e-6) break;
        const avail = remainingPrepByBatch.get(b.batchNo) ?? 0;
        if (avail <= 0) continue;
        const take = Math.min(avail, need);
        remainingPrepByBatch.set(b.batchNo, Number((avail - take).toFixed(4)));
        need = Number(Math.max(0, need - take).toFixed(4));
        allocations.push({
          batchCode: b.batchNo,
          sourceRef: b.batchCode,
          supplier: 'Internal Prepared Stock',
          expiryDate: b.expiryDate,
          qty: Number(take.toFixed(3)),
          qtyInInventoryUnit: Number(take.toFixed(3)),
          inventoryItemId: b.prepId,
          inventoryItemName: b.prepName,
          inventoryUnit: stockUnit,
          unitCost: b.unitCost,
        });
      }

      const allocated = Number(allocations.reduce((s, a) => s + a.qty, 0).toFixed(3));
      return {
        ingredientId: ing.id,
        sku: ing.sku,
        name: subPrep?.name ?? ing.name ?? ing.sku,
        isPrep: true,
        required: Number(reqInStockUnit.toFixed(3)),
        unit: stockUnit,
        allocations,
        allocated,
        shortfall: Number(Math.max(0, reqInStockUnit - allocated).toFixed(3)),
      };
    }

    // Raw / Current Inventory item -> drain strictly across inv.batchLots in FIFO order
    const inv = inventory.find(
      (i) =>
        i.id === ing.sku ||
        i.sku === ing.sku ||
        i.ckItemId === ing.sku ||
        i.name.toLowerCase() === (ing.name ?? '').toLowerCase()
    );
    const invUnit = inv?.unit || normalizeStockUnit(ing.unit);
    const packMult = inv?.packMultiplierBase || 1000;
    const baseType = inferBaseType(ing.unit, inv?.baseUnitType || 'kg');
    const reqQtyInInvUnit =
      convertQtySafe(ing.quantity * scale, ing.unit, invUnit, packMult, baseType) ??
      ing.quantity * scale;
    const primPrice = inv ? (inv.costPerUnit > 0 ? inv.costPerUnit : inv.sellingPrice) : 0;

    let needInv = reqQtyInInvUnit;
    const allocations: IssuePlanAllocation[] = [];
    const lots = (inv?.batchLots ?? []).filter((l) => l.remainingQty > 0);

    if (lots.length > 0 && inv) {
      for (const lot of lots) {
        if (needInv <= 1e-6) break;
        const avail = remainingRawByLot.get(lot.lotId) ?? lot.remainingQty;
        if (avail <= 0) continue;
        const takeInv = Math.min(avail, needInv);
        remainingRawByLot.set(lot.lotId, Number((avail - takeInv).toFixed(4)));
        needInv = Number(Math.max(0, needInv - takeInv).toFixed(4));
        allocations.push({
          batchCode: lot.batchCode,
          sourceRef: lot.sourceRef || lot.sourceType,
          supplier: inv.vendor || 'Madras Flavours',
          expiryDate: lot.expiryDate || inv.expiryDate || '—',
          qty: Number(takeInv.toFixed(3)),
          qtyInInventoryUnit: Number(takeInv.toFixed(3)),
          inventoryItemId: inv.ckItemId || inv.storefrontItemId || inv.id,
          inventoryItemName: inv.name,
          inventoryUnit: invUnit,
          unitCost: primPrice,
        });
      }
    } else if (inv && inv.availableQuantity > 0) {
      const takeInv = Math.min(inv.availableQuantity, needInv);
      needInv = Number(Math.max(0, needInv - takeInv).toFixed(4));
      allocations.push({
        batchCode: inv.batchCodes[0] || inv.sku,
        sourceRef: 'Current Stock',
        supplier: inv.vendor || 'Madras Flavours',
        expiryDate: inv.expiryDate || '—',
        qty: Number(takeInv.toFixed(3)),
        qtyInInventoryUnit: Number(takeInv.toFixed(3)),
        inventoryItemId: inv.ckItemId || inv.storefrontItemId || inv.id,
        inventoryItemName: inv.name,
        inventoryUnit: invUnit,
        unitCost: primPrice,
      });
    }

    const allocated = Number(allocations.reduce((s, a) => s + a.qty, 0).toFixed(3));
    return {
      ingredientId: ing.id,
      sku: inv?.id ?? ing.sku,
      name: inv?.name ?? ing.name ?? ing.sku,
      isPrep: false,
      required: Number(reqQtyInInvUnit.toFixed(3)),
      unit: invUnit,
      allocations,
      allocated,
      shortfall: Number(Math.max(0, reqQtyInInvUnit - allocated).toFixed(3)),
    };
  });
}
