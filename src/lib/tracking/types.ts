export type BatchType = 'production' | 'raw_grn' | 'bulk_prep';

export interface RestaurantOption {
  id: string;
  name: string;
  contactName: string;
  email: string;
  phone?: string;
  address?: string;
  isCentralKitchen?: boolean;
}

export interface RestaurantComparisonRow {
  id: string;
  name: string;
  ordersCount: number;
  totalSales: number;
  paidAmount: number;
  pendingAmount: number;
  wastageCount: number;
  wastageValue: number;
  trackedLines: number;
  deficitLines: number;
}

export interface CKInventoryOption {
  id: string;
  itemCode: string;
  name: string;
  baseUnitType: string;
  stockBase: number;
  actualPriceBase: number;
  topLevelCostPrice: number;
  packingTypes: { id: string; name: string; totalBaseMultiplier: number }[];
}

export interface MenuMappingRow {
  id: string;
  sku: string;
  title: string;
  brand: string;
  vendor: string;
  categoryId: string;
  category: string;
  units: string;
  availableQuantity: number;
  soldQuantity: number;
  price: number;
  isActive: boolean;
  opsOnly?: boolean;
  isMapped: boolean;
  ckMappedItemId?: string;
  ckMappedItemCode?: string;
  ckMappedItemName?: string;
  ckMappedPackingTypeId?: string;
  ckMappedPackingTypeName?: string;
  ckStockBase: number;
  baseUnitType: string;
  orderedQty: number;
  orderedValue: number;
  linkedBatchCodes: string[];
}

export interface HounslowBatchAllocation {
  batchCode: string;
  batchId: string;
  batchType: BatchType | 'deficit';
  packingTypeId?: string;
  quantity: number;
  source?: string;
}

export interface HounslowOrderLine {
  title: string;
  brand: string;
  units: string;
  price: number;
  quantity: number;
  lineTotal: number;
  ckMappedItemId?: string;
  ckMappedPackingTypeId?: string;
  stockProcessed: boolean;
  batchCodes: string[];
  batchAllocations: HounslowBatchAllocation[];
}

export interface HounslowOrder {
  id: string;
  sourceType?: 'app_order' | 'purchase_order' | 'quick_purchase';
  sourceDocId?: string;
  vendorName?: string;
  invoiceNo?: string;
  restaurantName: string;
  userId: string;
  name?: string;
  email?: string;
  phone?: string;
  address?: string;
  createdAt: string;
  updatedAt?: string;
  orderStatus: string;
  paymentStatus?: string;
  isBillPaid: boolean;
  totalPrice: number;
  discountedTotal?: number;
  discountType?: 'none' | 'percent' | 'fixed';
  discountValue?: number;
  discountPercent?: number;
  discountAmount?: number;
  discountReason?: string;
  tax: number;
  deliveryCharges: number;
  batchCodes: string[];
  hasDeficit: boolean;
  items: HounslowOrderLine[];
}

export interface TraceNode {
  id: string;
  type:
    | 'ingredient'
    | 'production'
    | 'packing'
    | 'order'
    | 'receipt'
    | 'usage'
    | 'bulk_prep'
    | 'recipe'
    | 'wastage'
    | 'dispatch';
  label: string;
  detail: string;
  date: string;
  quantity: string;
  location: string;
  refCode?: string;
  status: 'ok' | 'warning' | 'alert';
}

export interface UnifiedBatchRecord {
  uid: string;
  batchType: BatchType;
  batchCode: string;
  batchId: string;
  itemName: string;
  itemId?: string;
  recipeId?: string;
  category: string;
  supplierOrStation: string;
  date: string;
  completedAt?: string;
  expiryDate?: string;
  unit: string;
  qtyInitial: number;
  qtyRemaining: number;
  qtyAllocatedToHounslow: number;
  unitCost: number;
  status: string;
  hounslowOrders: {
    orderId: string;
    restaurantName: string;
    createdAt: string;
    itemTitle: string;
    quantity: number;
    orderStatus: string;
  }[];
  hounslowWaste: {
    id: string;
    date: string;
    restaurantName: string;
    itemName: string;
    quantity: number;
    unit: string;
    estimatedValue: number;
    reason: string;
  }[];
  ingredientsUsed: {
    itemId: string;
    itemName: string;
    unitType: string;
    requiredQty: number;
    issuedQty: number;
    grnBatchNumbers: string[];
  }[];
  packingResults: {
    packingTypeId: string;
    packingTypeName: string;
    storefrontItemId?: string;
    quantityPacked: number;
    quantityRemaining: number;
    multiplier: number;
  }[];
  nodes: TraceNode[];
}

export interface InventoryBatchLot {
  lotId: string;
  batchCode: string;
  initialQty: number;
  usedQty: number;
  remainingQty: number;
  unit: string;
  receivedAt: string;
  sourceType: 'app_order' | 'purchase_order' | 'quick_purchase' | 'manual';
  sourceRef: string;
  expiryDate?: string;
}

export interface HounslowInventoryRow {
  id: string;
  sku: string;
  name: string;
  brand: string;
  vendor: string;
  category: string;
  categoryId?: string;
  isActive: boolean;
  opsOnly?: boolean;
  ckItemId?: string;
  ckMappedPackingTypeId?: string;
  storefrontItemId?: string;
  availableQuantity: number;
  soldQuantity: number;
  acceptedOrderQty: number;
  pendingOrderQty: number;
  ckStockBase: number;
  baseUnitType: string;
  unit: string;
  packMultiplierBase: number;
  hierarchy: { label: string; multiplier: number; baseUnit?: string }[];
  costPerUnit: number;
  sellingPrice: number;
  totalValue: number;
  orderedByHounslowQty: number;
  orderedByHounslowValue: number;
  expiryDate: string;
  batchCodes: string[];
  acceptedBatchCodes: string[];
  batchLots?: InventoryBatchLot[];
  productionBatchCount: number;
  rawBatchCount: number;
  status: 'healthy' | 'low' | 'deficit' | 'expiring';
}

export interface RecipeComponentCost {
  itemId: string;
  ingredient: string;
  quantityBase: number;
  unit: string;
  costPerDisplayUnit: number;
  portionCost: number;
  availableStockBase: number;
  grnBatchCodes: string[];
}

export interface HounslowRecipeCostRow {
  id: string;
  recipeCode: string;
  menuItem: string;
  description?: string;
  category: string;
  yieldQty: number;
  yieldUnit: string;
  sellingPrice: number;
  manualActualPrice?: number | null;
  ingredientCostTotal: number;
  costPerUnit: number;
  grossProfitPerUnit: number;
  grossMarginPct: number;
  foodCostPct: number;
  hounslowSoldQty: number;
  hounslowTotalSales: number;
  hounslowTotalCost: number;
  batchCodes: string[];
  latestBatchId?: string;
  isActive: boolean;
  isDeleted?: boolean;
  isCustom?: boolean;
  components: RecipeComponentCost[];
}

export interface JourneyStep {
  step: number;
  type: 'ingredient' | 'production' | 'packing' | 'order' | 'wastage';
  title: string;
  description: string;
  date: string;
  location: string;
  reference: string;
  quantity: string;
  cost?: string;
  status: 'completed' | 'warning' | 'alert';
}

export interface HounslowProductJourney {
  journeyId: string;
  orderId: string;
  menuItem: string;
  restaurant: string;
  orderDate: string;
  orderStatus: string;
  quantity: number;
  units: string;
  sellingPrice: number;
  lineTotal: number;
  ingredientCost: number;
  batchCodes: string[];
  batchTypes: ('production' | 'raw_grn' | 'deficit')[];
  steps: JourneyStep[];
}

export interface HounslowWastageRow {
  id: string;
  date: string;
  userId: string;
  restaurantName: string;
  itemName: string;
  sourceItemId?: string;
  itemType: string;
  quantity: number;
  unit: string;
  estimatedValue: number;
  reason: string;
  userName: string;
  description: string;
  imageUrl?: string;
  linkedBatchCodes: string[];
}

export interface HounslowDispatchRow {
  id: string;
  dispatchCode: string;
  destination: string;
  status: string;
  createdAt: string;
  dispatchedAt?: string;
  deliveredAt?: string;
  driverName?: string;
  vehicleNumber?: string;
  temperatureAtDispatch?: string;
  items: {
    batchId: string;
    batchCode: string;
    productName: string;
    quantityDispatched: number;
    unit: string;
    expiryDate?: string;
    category?: string;
  }[];
}

export interface HounslowTrackingSummary {
  restaurantId: string;
  restaurantName: string;
  totalOrders: number;
  totalOrderValue: number;
  paidOrderValue: number;
  pendingOrderValue: number;
  totalWastageCount: number;
  totalWastageValue: number;
  estimatedFoodCostPct: number;
  productionBatchCount: number;
  rawGrnBatchCount: number;
  trackedLineItemsCount: number;
  deficitLineItemsCount: number;
  trackedInventoryItems: number;
  deficitInventoryItems: number;
  activeRecipesCount: number;
  avgRecipeFoodCostPct: number;
}

export interface HounslowActivityEvent {
  id: string;
  type: 'order' | 'production' | 'raw_grn' | 'wastage' | 'deficit';
  title: string;
  detail: string;
  sub: string;
  time: string;
  batchCodes: string[];
}

export interface HounslowAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  type: 'deficit' | 'expiry' | 'wastage' | 'unmapped';
  title: string;
  detail: string;
  refCode?: string;
}

export interface HounslowOrderTrendPoint {
  date: string;
  orders: number;
  sales: number;
  estimatedCost: number;
  foodCostPct: number;
}

export interface EposUnmappedItem {
  id: string;
  restaurantId: string;
  restaurantName: string;
  eposItemId: string;
  eposItemName: string;
  portion: string;
  occurrenceCount: number;
  lastSeenAt: string;
  sourceCollection?: 'ops_epos_unmapped' | 'epos_unmapped_items';
}

export interface EposMenuMappingRow {
  id: string;
  restaurantId: string;
  restaurantName: string;
  eposItemId: string;
  eposItemName: string;
  portion: string;
  recipeId: string;
  recipeName: string;
  recipeCode: string;
  qtyPerOrder: number;
  unit: string;
  isActive: boolean;
  updatedAt: string;
}

export interface HounslowTrackingSnapshot {
  restaurant: {
    id: string;
    name: string;
    email: string;
  };
  selectedRestaurantId: string;
  restaurants: RestaurantOption[];
  restaurantComparison: RestaurantComparisonRow[];
  ckInventoryCatalog: CKInventoryOption[];
  menuCatalog: MenuMappingRow[];
  storeCategories: { id: string; name: string }[];
  opsCategories?: { id: string; name: string; vendor?: string }[];
  eposUnmappedItems?: EposUnmappedItem[];
  eposMappings?: EposMenuMappingRow[];
  eposStats?: { totalEvents: number; processedEvents: number };
  fetchedAt: string;
  summary: HounslowTrackingSummary;
  orders: HounslowOrder[];
  vendorInvoices?: HounslowOrder[];
  batches: UnifiedBatchRecord[];
  inventory: HounslowInventoryRow[];
  recipes: HounslowRecipeCostRow[];
  journeys: HounslowProductJourney[];
  wastage: HounslowWastageRow[];
  dispatches: HounslowDispatchRow[];
  activityFeed: HounslowActivityEvent[];
  alerts: HounslowAlert[];
  orderTrend: HounslowOrderTrendPoint[];
}
