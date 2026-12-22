export type StandardUnit = 'g' | 'kg' | 'ml' | 'L' | 'Box' | 'Pack' | 'Packet' | 'Tray' | 'Bucket' | 'pcs' | 'Portion' | 'Each';

export interface HierarchyStep {
  label: string;
  multiplier: number;
  baseUnit?: string;
}

const WEIGHT_MULT: Record<string, number> = {
  g: 1,
  gram: 1,
  grams: 1,
  kg: 1000,
  kgs: 1000,
};

const VOLUME_MULT: Record<string, number> = {
  ml: 1,
  l: 1000,
  liter: 1000,
  liters: 1000,
};

/**
 * Infers pack size in base units (g / ml / pcs) from an item's unit label, title, or CK hierarchy.
 * Example: "Dosa Masala 2kg" with unit "Packets" -> 2000 g per Packet.
 * Example: "1 Box of 12 x 1kg" -> 12000 g per Box.
 */
export function inferPackMultiplierBase(
  title: string,
  unitLabel: string,
  baseUnitType: string,
  hierarchy?: HierarchyStep[]
): number {
  if (hierarchy && hierarchy.length > 0) {
    let total = 1;
    const lastBase = (hierarchy[hierarchy.length - 1]?.baseUnit || baseUnitType || 'g').toLowerCase();
    const baseMult = WEIGHT_MULT[lastBase] ?? VOLUME_MULT[lastBase] ?? 1;
    for (const step of hierarchy) {
      total *= Number(step.multiplier) || 1;
    }
    if (total * baseMult > 0) return total * baseMult;
  }

  const u = (unitLabel || '').trim().toLowerCase();
  if (WEIGHT_MULT[u]) return WEIGHT_MULT[u];
  if (VOLUME_MULT[u]) return VOLUME_MULT[u];

  // Parse embedded size from title e.g. "2kg", "500gm", "1.5Kg", "3L", "45 Pieces"
  const m = title.match(/(\d+(?:\.\d+)?)\s*(kg|g|gm|l|ml|pcs|pieces)/i);
  if (m) {
    const val = parseFloat(m[1]);
    const unit = m[2].toLowerCase();
    if (unit === 'kg') return val * 1000;
    if (unit === 'g' || unit === 'gm') return val;
    if (unit === 'l') return val * 1000;
    if (unit === 'ml') return val;
    if (unit === 'pcs' || unit === 'pieces') return val;
  }

  const b = (baseUnitType || '').toLowerCase();
  if (b === 'kg' || b === 'l') return 1000;
  return 1;
}

/**
 * Converts a quantity in `selectedUnit` into base units (`g`, `ml`, or `pcs`).
 */
export function toBaseUnits(
  qty: number,
  selectedUnit: string,
  packMultiplierBase: number,
  baseUnitType: string
): number {
  const u = (selectedUnit || '').trim().toLowerCase();
  if (WEIGHT_MULT[u]) return qty * WEIGHT_MULT[u];
  if (VOLUME_MULT[u]) return qty * VOLUME_MULT[u];
  if (u === 'pcs' || u === 'pc' || u === 'pieces' || u === 'portion' || u === 'portions' || u === 'each') {
    return baseUnitType.toLowerCase() === 'pcs' ? qty : qty * packMultiplierBase;
  }
  // Box / Pack / Packet / Bucket / Tray / Each -> 1 pack = packMultiplierBase
  return qty * (packMultiplierBase > 0 ? packMultiplierBase : 1);
}

/**
 * Converts a base-unit quantity (`g`/`ml`/`pcs`) to `targetUnit`.
 */
export function fromBaseUnits(
  baseQty: number,
  targetUnit: string,
  packMultiplierBase: number
): number {
  const u = (targetUnit || '').trim().toLowerCase();
  if (WEIGHT_MULT[u]) return baseQty / WEIGHT_MULT[u];
  if (VOLUME_MULT[u]) return baseQty / VOLUME_MULT[u];
  const mult = packMultiplierBase > 0 ? packMultiplierBase : 1;
  return baseQty / mult;
}

/**
 * Given the item's unit price in its primary unit (`primaryUnit`), computes:
 * - unitPriceInSelected: price per 1 `selectedUnit` (e.g. per g, per kg, per Box, per Packet)
 * - totalPrice: total £ for `selectedQty` of `selectedUnit`
 * - pricePerKgOrL: £ per kg (or L / pc)
 * - pricePerGramOrMl: £ per g (or ml / pc)
 */
export function calculateUnitPricing(params: {
  primaryPrice: number;
  primaryUnit: string;
  selectedQty: number;
  selectedUnit: string;
  packMultiplierBase: number;
  baseUnitType: string;
}) {
  const { primaryPrice, primaryUnit, selectedQty, selectedUnit, packMultiplierBase, baseUnitType } = params;
  const onePrimaryInBase = toBaseUnits(1, primaryUnit, packMultiplierBase, baseUnitType) || 1;
  const pricePerBaseUnit = primaryPrice / onePrimaryInBase;

  const oneSelectedInBase = toBaseUnits(1, selectedUnit, packMultiplierBase, baseUnitType) || 1;
  const unitPriceInSelected = pricePerBaseUnit * oneSelectedInBase;
  const totalPrice = unitPriceInSelected * selectedQty;

  const isVolume = baseUnitType.toLowerCase() === 'l' || baseUnitType.toLowerCase() === 'ml';
  const isPcs = baseUnitType.toLowerCase() === 'pcs';

  return {
    pricePerBaseUnit,
    unitPriceInSelected: Number(unitPriceInSelected.toFixed(4)),
    totalPrice: Number(totalPrice.toFixed(2)),
    pricePerKgOrL: isPcs ? Number(pricePerBaseUnit.toFixed(2)) : Number((pricePerBaseUnit * 1000).toFixed(2)),
    pricePerSmallUnit: Number(pricePerBaseUnit.toFixed(4)),
    pricePerBoxOrPack: Number((pricePerBaseUnit * packMultiplierBase).toFixed(2)),
    baseUnitLabel: isVolume ? 'ml' : isPcs ? 'pcs' : 'g',
    majorUnitLabel: isVolume ? 'L' : isPcs ? 'pcs' : 'kg',
  };
}

export function getAvailableUnitsForItem(
  primaryUnit: string,
  baseUnitType: string
): string[] {
  const b = (baseUnitType || '').toLowerCase();
  const baseList =
    b === 'l' || b === 'ml'
      ? ['ml', 'L', 'Box', 'Pack', 'Packet']
      : b === 'pcs'
        ? ['pcs', 'Portion', 'Each', 'Box', 'Pack', 'Packet', 'Tray']
        : ['g', 'kg', 'Box', 'Pack', 'Packet', 'Bucket'];

  const set = new Set<string>();
  if (primaryUnit) set.add(primaryUnit);
  baseList.forEach((u) => set.add(u));
  return Array.from(set);
}
