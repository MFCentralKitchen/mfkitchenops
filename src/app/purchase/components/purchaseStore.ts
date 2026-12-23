'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { clearTrackingClientCache } from '@/lib/tracking/useHounslowTracking';

export type PurchaseSource = string;

export const SUPPLIERS: string[] = [
  'KTC Wholesale',
  'Spice Route Foods',
  'Fresh Fields Produce',
  'Dairy Direct UK',
  'Local Cash & Carry',
];

export interface CatalogueItem {
  sku: string;
  itemId?: string;
  name: string;
  category: string;
  vendor?: string;
  unit: string;
  unitCost: number;
  opsOnly?: boolean;
}

export interface OrderLine {
  sku: string;
  itemId?: string;
  name: string;
  category: string;
  unit: string;
  unitCost: number;
  orderedQty: number;
  receivedQty: number;
  acceptedQty?: number;
  expiryDate: string;
  temperature?: string;
  condition?: string;
  notes?: string;
}

export type OrderStatus = 'pending' | 'received';

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  restaurant: string;
  vendor: string;
  invoiceNo: string;
  invoiceDate: string;
  expectedDate: string;
  notes: string;
  status: OrderStatus;
  createdAt: string;
  createdBy: string;
  lines: OrderLine[];
  total: number;
  grnNumber?: string;
  receivedAt?: string;
  receivedBy?: string;
  receivedTime?: string;
}

export interface QuickPurchase {
  id: string;
  invoiceNo: string;
  restaurant: string;
  createdAt: string;
  purchasedBy: string;
  payment: 'Cash' | 'Card';
  receiptName: string;
  lines: {
    sku: string;
    itemId?: string;
    name: string;
    unit: string;
    unitCost: number;
    qty: number;
    expiryDate: string;
  }[];
  total: number;
}

export interface StockReceipt {
  id: string;
  restaurant: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  unitCost: number;
  quantity: number;
  expiryDate: string;
  grnNumber: string;
  sourceType: 'Purchase Order' | 'Quick Purchase';
  sourceRef: string;
  receivedAt: string;
}

export interface PurchaseState {
  orders: PurchaseOrder[];
  quickPurchases: QuickPurchase[];
  receipts: StockReceipt[];
}

const EVENT_NAME = 'madrasops-purchase-updated';
const EMPTY: PurchaseState = { orders: [], quickPurchases: [], receipts: [] };

let sharedState: PurchaseState = EMPTY;

function notifyPurchaseUpdate(next: PurchaseState) {
  sharedState = next;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(EVENT_NAME));
  }
}

function uid(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function dateCode(d: Date) {
  const yy = String(d.getFullYear()).slice(2);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yy}${mm}${dd}`;
}

export function usePurchaseStore() {
  const [state, setState] = useState<PurchaseState>(sharedState);
  const [hydrated, setHydrated] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/purchase', { cache: 'no-store' });
      if (!res.ok) throw new Error('Failed to load purchases');
      const json = (await res.json()) as Partial<PurchaseState>;
      const next: PurchaseState = {
        orders: json.orders ?? [],
        quickPurchases: json.quickPurchases ?? [],
        receipts: json.receipts ?? [],
      };
      notifyPurchaseUpdate(next);
      setState(next);
    } catch (err) {
      console.error('[usePurchaseStore] load failed:', err);
    } finally {
      setHydrated(true);
    }
  }, []);

  useEffect(() => {
    const sync = () => setState(sharedState);
    if (typeof window !== 'undefined') {
      window.addEventListener(EVENT_NAME, sync);
    }
    void refresh();
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener(EVENT_NAME, sync);
      }
    };
  }, [refresh]);

  const createOrder = useCallback(
    (input: {
      restaurant: string;
      restaurantId?: string;
      vendor: string;
      invoiceNo: string;
      invoiceDate: string;
      expectedDate: string;
      notes: string;
      createdBy: string;
      lines: { item: CatalogueItem; qty: number }[];
    }) => {
      const now = new Date();
      const poNumber = `PO-${dateCode(now)}-${String(sharedState.orders.length + 1).padStart(3, '0')}`;
      const lines: OrderLine[] = input.lines.map((l) => ({
        sku: l.item.sku,
        itemId: l.item.itemId || l.item.sku,
        name: l.item.name,
        category: l.item.category,
        unit: l.item.unit,
        unitCost: l.item.unitCost,
        orderedQty: l.qty,
        receivedQty: l.qty,
        expiryDate: '',
      }));
      const total = Number(lines.reduce((s, l) => s + l.orderedQty * l.unitCost, 0).toFixed(2));
      const order: PurchaseOrder & { restaurantId?: string } = {
        id: uid('po'),
        poNumber,
        restaurant: input.restaurant,
        ...(input.restaurantId ? { restaurantId: input.restaurantId } : {}),
        vendor: input.vendor,
        invoiceNo: input.invoiceNo,
        invoiceDate: input.invoiceDate,
        expectedDate: input.expectedDate,
        notes: input.notes,
        status: 'pending',
        createdAt: now.toISOString(),
        createdBy: input.createdBy,
        lines,
        total,
      };

      notifyPurchaseUpdate({
        ...sharedState,
        orders: [order, ...sharedState.orders],
      });

      void fetch('/api/purchase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'po',
          payload: { ...order, items: order.lines },
        }),
      })
        .then(async (res) => {
          if (!res.ok) throw new Error('Failed to save Purchase Order');
          await refresh();
        })
        .catch((err) => {
          toast.error(err instanceof Error ? err.message : 'Unable to persist Purchase Order');
        });

      return order;
    },
    [refresh]
  );

  const receiveOrder = useCallback(
    (
      orderId: string,
      payload: {
        grnNumber: string;
        receivedBy: string;
        receivedTime?: string;
        lines: {
          sku: string;
          receivedQty: number;
          acceptedQty?: number;
          expiryDate: string;
          temperature?: string;
          condition?: string;
          notes?: string;
        }[];
      }
    ) => {
      const target = sharedState.orders.find((o) => o.id === orderId);
      if (!target) return;

      const now = new Date().toISOString();
      const updatedLines: OrderLine[] = target.lines.map((l) => {
        const match = payload.lines.find((p) => p.sku === l.sku);
        return match
          ? {
              ...l,
              receivedQty: match.receivedQty,
              acceptedQty: match.acceptedQty ?? match.receivedQty,
              expiryDate: match.expiryDate,
              temperature: match.temperature,
              condition: match.condition,
              notes: match.notes,
            }
          : l;
      });
      const updatedTotal = Number(
        updatedLines.reduce((s, l) => s + (l.acceptedQty ?? l.receivedQty) * l.unitCost, 0).toFixed(2)
      );

      const nextOrders: PurchaseOrder[] = sharedState.orders.map((o) =>
        o.id === orderId
          ? {
              ...o,
              status: 'received',
              grnNumber: payload.grnNumber,
              receivedAt: now,
              receivedBy: payload.receivedBy,
              receivedTime: payload.receivedTime,
              lines: updatedLines,
              total: updatedTotal,
            }
          : o
      );

      const newReceipts: StockReceipt[] = updatedLines
        .filter((l) => (l.acceptedQty ?? l.receivedQty) > 0)
        .map((l) => ({
          id: uid('grn'),
          restaurant: target.restaurant,
          sku: l.sku,
          name: l.name,
          category: l.category,
          unit: l.unit,
          unitCost: l.unitCost,
          quantity: l.acceptedQty ?? l.receivedQty,
          expiryDate: l.expiryDate,
          grnNumber: payload.grnNumber,
          sourceType: 'Purchase Order',
          sourceRef: target.poNumber,
          receivedAt: now,
        }));

      notifyPurchaseUpdate({
        ...sharedState,
        orders: nextOrders,
        receipts: [...newReceipts, ...sharedState.receipts],
      });

      void fetch(`/api/purchase/${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          poNumber: target.poNumber,
          vendor: target.vendor,
          restaurant: target.restaurant,
          restaurantId: (target as PurchaseOrder & { restaurantId?: string }).restaurantId,
          grnNumber: payload.grnNumber,
          receivedBy: payload.receivedBy,
          receivedTime: payload.receivedTime,
          lines: updatedLines,
          total: updatedTotal,
        }),
      })
        .then(async (res) => {
          if (!res.ok) throw new Error('Failed to post GRN to Central Kitchen');
          clearTrackingClientCache();
          await refresh();
        })
        .catch((err) => {
          toast.error(err instanceof Error ? err.message : 'Unable to save GRN receipt');
        });
    },
    [refresh]
  );

  const createQuickPurchase = useCallback(
    (input: {
      restaurant: string;
      restaurantId?: string;
      purchasedBy: string;
      payment: 'Cash' | 'Card';
      receiptName: string;
      lines: { item: CatalogueItem; qty: number; expiryDate: string }[];
    }) => {
      const now = new Date();
      const invoiceNo = `QP-${dateCode(now)}-${String(sharedState.quickPurchases.length + 1).padStart(3, '0')}`;
      const lines = input.lines.map((l) => ({
        sku: l.item.sku,
        itemId: l.item.itemId || l.item.sku,
        name: l.item.name,
        unit: l.item.unit,
        unitCost: l.item.unitCost,
        qty: l.qty,
        expiryDate: l.expiryDate,
      }));
      const total = Number(lines.reduce((s, l) => s + l.qty * l.unitCost, 0).toFixed(2));
      const qp: QuickPurchase & { restaurantId?: string } = {
        id: uid('qp'),
        invoiceNo,
        restaurant: input.restaurant,
        ...(input.restaurantId ? { restaurantId: input.restaurantId } : {}),
        createdAt: now.toISOString(),
        purchasedBy: input.purchasedBy,
        payment: input.payment,
        receiptName: input.receiptName,
        lines,
        total,
      };

      const newReceipts: StockReceipt[] = input.lines.map((l) => ({
        id: uid('qrec'),
        restaurant: input.restaurant,
        sku: l.item.sku,
        name: l.item.name,
        category: l.item.category,
        unit: l.item.unit,
        unitCost: l.item.unitCost,
        quantity: l.qty,
        expiryDate: l.expiryDate,
        grnNumber: invoiceNo,
        sourceType: 'Quick Purchase',
        sourceRef: invoiceNo,
        receivedAt: now.toISOString(),
      }));

      notifyPurchaseUpdate({
        ...sharedState,
        quickPurchases: [qp, ...sharedState.quickPurchases],
        receipts: [...newReceipts, ...sharedState.receipts],
      });

      void fetch('/api/purchase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'quick', payload: qp }),
      })
        .then(async (res) => {
          if (!res.ok) throw new Error('Failed to save Quick Purchase');
          clearTrackingClientCache();
          await refresh();
        })
        .catch((err) => {
          toast.error(err instanceof Error ? err.message : 'Unable to persist Quick Purchase');
        });

      return qp;
    },
    [refresh]
  );

  return { ...state, hydrated, refresh, createOrder, receiveOrder, createQuickPurchase };
}

export function formatDateTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const date = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `${date} ${time}`;
}

export function formatDate(iso: string) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
