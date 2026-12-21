'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { X, ShoppingCart, AlertTriangle, CheckCircle, ExternalLink, Save } from 'lucide-react';
import { toast } from 'sonner';
import { HounslowOrder, HounslowOrderLine } from '@/lib/tracking/types';
import { calculateUnitPricing, inferPackMultiplierBase } from '@/lib/units/unitConversion';
import StatusBadge from '@/components/ui/StatusBadge';

interface EPOSOrderDetailPanelProps {
  order: HounslowOrder;
  open: boolean;
  onClose: () => void;
  onUpdated?: () => Promise<void>;
}

const ORDER_STATUSES = ['pending', 'accepted', 'shipped', 'delivered', 'received', 'cancelled'];
const UNIT_CHOICES = ['Packets', 'Boxes', 'kg', 'g', 'L', 'ml', 'Bucket', 'Each', 'pcs'];

function mapStatusVariant(status: string): 'completed' | 'processing' | 'pending' | 'delivered' | 'cancelled' {
  const s = status.toLowerCase();
  if (s === 'delivered' || s === 'received' || s === 'completed') return 'delivered';
  if (s === 'accepted' || s === 'processing' || s === 'shipped') return 'processing';
  if (s === 'cancelled') return 'cancelled';
  return 'pending';
}

export default function EPOSOrderDetailPanel({ order, open, onClose, onUpdated }: EPOSOrderDetailPanelProps) {
  const [editStatus, setEditStatus] = useState(order.orderStatus);
  const [editItems, setEditItems] = useState<HounslowOrderLine[]>(order.items);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setEditStatus(order.orderStatus);
    setEditItems(order.items.map((it) => ({ ...it })));
  }, [order]);

  const recalculatedTotal = useMemo(
    () =>
      Number(
        editItems.reduce((s, l) => s + (Number(l.price) || 0) * (Number(l.quantity) || 0), 0).toFixed(2)
      ),
    [editItems]
  );

  if (!open) return null;

  const saveOrderChanges = async (overrideStatus?: string) => {
    const nextStatus = overrideStatus ?? editStatus;
    setSaving(true);
    try {
      const cleanItems = editItems.map((it) => ({
        title: it.title,
        brand: it.brand || 'Madras Flavours',
        units: it.units || 'Each',
        price: Number(it.price) || 0,
        quantity: Number(it.quantity) || 0,
        ...(it.ckMappedItemId ? { ckMappedItemId: it.ckMappedItemId } : {}),
        ...(it.ckMappedPackingTypeId ? { ckMappedPackingTypeId: it.ckMappedPackingTypeId } : {}),
        ...(it.stockProcessed ? { _stockProcessed: true } : {}),
        ...(it.batchCodes.length > 0 ? { batchCodes: it.batchCodes } : {}),
        ...(it.batchAllocations.length > 0 ? { batchAllocations: it.batchAllocations } : {}),
      }));

      const res = await fetch(`/api/invoices/${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderStatus: nextStatus,
          items: cleanItems,
          totalPrice: recalculatedTotal,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to update order');
      }

      toast.success(
        overrideStatus === 'accepted'
          ? `Order ${order.id} accepted & posted to Inventory`
          : `Order ${order.id} saved`
      );
      if (onUpdated) await onUpdated();
      if (overrideStatus === 'accepted') onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-40"
        style={{ background: 'rgba(0,0,0,0.35)' }}
        onClick={onClose}
      />
      <div
        className="fixed right-0 top-0 h-full z-50 flex flex-col animate-slide-in-right overflow-y-auto"
        style={{
          width: 600,
          maxWidth: '100%',
          background: 'var(--card)',
          borderLeft: '1px solid var(--border)',
          boxShadow: '-4px 0 24px rgba(0,0,0,0.12)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-6 py-4 border-b shrink-0"
          style={{ borderColor: 'var(--border)' }}
        >
          <div className="flex items-center gap-3">
            <div
              className="rounded-lg flex items-center justify-center"
              style={{ width: 36, height: 36, background: '#FEE2E2', color: 'var(--primary)' }}
            >
              <ShoppingCart size={18} />
            </div>
            <div>
              <h2 className="font-bold font-mono" style={{ fontSize: 15, color: 'var(--foreground)' }}>
                {order.id}
              </h2>
              <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                {order.restaurantName} · {order.createdAt.slice(0, 16).replace('T', ' ')}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="btn-ghost p-2" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 px-6 py-5 space-y-5">
          {/* Status + Accept Action */}
          <div className="flex items-center justify-between flex-wrap gap-3 p-3.5 rounded-xl" style={{ background: 'var(--muted)' }}>
            <div className="flex items-center gap-2.5 flex-wrap">
              <StatusBadge variant={mapStatusVariant(editStatus)} label={editStatus} dot />
              <select
                className="input-field"
                style={{ width: 135, padding: '5px 8px', fontSize: 12.5 }}
                value={editStatus.toLowerCase()}
                onChange={(e) => setEditStatus(e.target.value)}
              >
                {ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              {editStatus.toLowerCase() === 'pending' && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveOrderChanges('accepted')}
                  className="btn-primary"
                  style={{ padding: '6px 12px', fontSize: 12, background: '#168447' }}
                >
                  <CheckCircle size={13} /> Accept → Inventory
                </button>
              )}
              <Link
                href={`/product-journey?order=${encodeURIComponent(order.id)}`}
                className="inline-flex items-center gap-1 text-xs font-semibold"
                style={{ color: 'var(--primary)', textDecoration: 'none' }}
              >
                Journey <ExternalLink size={12} />
              </Link>
            </div>
          </div>

          {/* Totals */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg p-3" style={{ background: 'var(--muted)' }}>
              <p className="label-text" style={{ fontSize: 10.5 }}>Calculated Total</p>
              <p className="font-bold tabular-nums mt-1" style={{ fontSize: 15 }}>£{recalculatedTotal.toFixed(2)}</p>
            </div>
            <div className="rounded-lg p-3" style={{ background: 'var(--muted)' }}>
              <p className="label-text" style={{ fontSize: 10.5 }}>Line Items</p>
              <p className="font-bold tabular-nums mt-1" style={{ fontSize: 15 }}>{editItems.length}</p>
            </div>
            <div className="rounded-lg p-3" style={{ background: 'var(--muted)' }}>
              <p className="label-text" style={{ fontSize: 10.5 }}>Unique Batch Codes</p>
              <p className="font-bold tabular-nums mt-1" style={{ fontSize: 15 }}>{order.batchCodes.length}</p>
            </div>
          </div>

          {/* Editable Order Lines + Batch Allocations */}
          <div>
            <h3 className="font-semibold mb-3" style={{ fontSize: 14, color: 'var(--foreground)' }}>
              Editable Line Items &amp; Batch Allocations
            </h3>
            <div className="space-y-3">
              {editItems.map((line, idx) => {
                const lineTotal = (Number(line.price) || 0) * (Number(line.quantity) || 0);
                return (
                  <div
                    key={`${order.id}-${idx}`}
                    className="rounded-lg border p-3.5"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div className="flex items-start justify-between gap-2 mb-2.5">
                      <div className="font-semibold" style={{ fontSize: 13 }}>{line.title}</div>
                      <div className="font-bold shrink-0" style={{ fontSize: 13 }}>£{lineTotal.toFixed(2)}</div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 mb-2.5">
                      <div>
                        <label style={{ fontSize: 10.5, color: 'var(--muted-foreground)' }}>Quantity</label>
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          className="input-field"
                          style={{ padding: '5px 8px', fontSize: 12 }}
                          value={line.quantity}
                          onChange={(e) => {
                            const next = [...editItems];
                            next[idx] = { ...line, quantity: Number(e.target.value) };
                            setEditItems(next);
                          }}
                        />
                      </div>
                      <div>
                        <label style={{ fontSize: 10.5, color: 'var(--muted-foreground)' }}>Unit</label>
                        <select
                          className="input-field"
                          style={{ padding: '5px 8px', fontSize: 12 }}
                          value={UNIT_CHOICES.includes(line.units) ? line.units : 'Other'}
                          onChange={(e) => {
                            const nextUnit = e.target.value;
                            const mult = inferPackMultiplierBase(line.title, line.units, 'kg');
                            const pricing = calculateUnitPricing({
                              primaryPrice: Number(line.price) || 0,
                              primaryUnit: line.units || 'kg',
                              selectedQty: 1,
                              selectedUnit: nextUnit,
                              packMultiplierBase: mult,
                              baseUnitType: nextUnit.toLowerCase() === 'l' || nextUnit.toLowerCase() === 'ml' ? 'l' : 'kg',
                            });
                            const next = [...editItems];
                            next[idx] = { ...line, units: nextUnit, price: Number(pricing.unitPriceInSelected.toFixed(4)) };
                            setEditItems(next);
                          }}
                        >
                          {!UNIT_CHOICES.includes(line.units) && (
                            <option value="Other">{line.units}</option>
                          )}
                          {UNIT_CHOICES.map((u) => (
                            <option key={u} value={u}>{u}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label style={{ fontSize: 10.5, color: 'var(--muted-foreground)' }}>Price (£)</label>
                        <input
                          type="number"
                          min={0}
                          step={0.01}
                          className="input-field"
                          style={{ padding: '5px 8px', fontSize: 12 }}
                          value={line.price}
                          onChange={(e) => {
                            const next = [...editItems];
                            next[idx] = { ...line, price: Number(e.target.value) };
                            setEditItems(next);
                          }}
                        />
                      </div>
                    </div>

                    {line.batchAllocations.length > 0 ? (
                      <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--border)' }}>
                        {line.batchAllocations.map((alloc, aIdx) => {
                          const isDeficit = alloc.batchType === 'deficit';
                          const isRaw = alloc.batchType === 'raw_grn';
                          return (
                            <div key={`${alloc.batchCode}-${aIdx}`} className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-center gap-1.5">
                                {isDeficit ? (
                                  <AlertTriangle size={12} style={{ color: '#991B1B' }} />
                                ) : (
                                  <CheckCircle size={12} style={{ color: '#166534' }} />
                                )}
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 700,
                                    padding: '1px 5px',
                                    borderRadius: 3,
                                    background: isDeficit ? '#FEE2E2' : isRaw ? '#DBEAFE' : '#DCFCE7',
                                    color: isDeficit ? '#991B1B' : isRaw ? '#1E40AF' : '#166534',
                                  }}
                                >
                                  {isDeficit ? 'DEFICIT' : isRaw ? 'RAW/GRN' : 'CK PROD'}
                                </span>
                                <Link
                                  href={`/batch-genealogy?batch=${encodeURIComponent(alloc.batchCode)}`}
                                  className="font-mono font-semibold"
                                  style={{ color: 'var(--primary)', textDecoration: 'none' }}
                                >
                                  {alloc.batchCode}
                                </Link>
                              </div>
                              <span style={{ color: 'var(--muted-foreground)' }}>
                                {alloc.quantity} allocated
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                        {line.ckMappedItemId
                          ? 'Mapped item — awaiting batch allocation'
                          : 'Storefront item not mapped to Central Kitchen batch'}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Sticky Footer Save */}
        <div className="px-6 py-4 border-t flex justify-end gap-2 shrink-0" style={{ borderColor: 'var(--border)' }}>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={saving}
            onClick={() => void saveOrderChanges()}
          >
            <Save size={14} /> {saving ? 'Saving…' : 'Save Order Changes'}
          </button>
        </div>
      </div>
    </>
  );
}
