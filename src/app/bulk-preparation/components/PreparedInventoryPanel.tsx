'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Search } from 'lucide-react';
import {
  PrepBatchEvent,
  PrepMovementType,
  PrepProductionBatch,
  PreparedInventoryBatch,
  buildPreparedInventoryBatches,
  isoToUkDate,
} from '@/lib/tracking/bulkPrepTypes';

interface Props {
  batches: PrepProductionBatch[];
  events: PrepBatchEvent[];
  onRecorded: () => Promise<void>;
}

const fmt = (n: number) => Number(n.toFixed(3)).toString();

const STATUS_STYLE: Record<string, { bg: string; text: string }> = {
  active: { bg: '#DCFCE7', text: '#166534' },
  depleted: { bg: '#F3F4F6', text: '#4B5563' },
  expired: { bg: '#FEE2E2', text: '#991B1B' },
  rejected: { bg: '#FEE2E2', text: '#991B1B' },
  quarantined: { bg: '#FEF3C7', text: '#92400E' },
  'awaiting-approval': { bg: '#DBEAFE', text: '#1E40AF' },
};

export default function PreparedInventoryPanel({ batches, events, onRecorded }: Props) {
  const [search, setSearch] = useState('');
  const [selectedBatchNo, setSelectedBatchNo] = useState<string | null>(null);
  const [evt, setEvt] = useState<{ type: PrepMovementType; qty: string; note: string }>({
    type: 'usage',
    qty: '',
    note: '',
  });
  const [savingEvt, setSavingEvt] = useState(false);

  const today = new Date().toISOString().slice(0, 10);

  const all = useMemo(
    () => buildPreparedInventoryBatches(batches, events, today),
    [batches, events, today]
  );

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (b) =>
        b.batchNo.toLowerCase().includes(q) ||
        b.batchCode.toLowerCase().includes(q) ||
        b.prepName.toLowerCase().includes(q)
    );
  }, [all, search]);

  const selected: PreparedInventoryBatch | null =
    list.find((b) => b.batchNo === selectedBatchNo) ?? list[0] ?? null;

  const totals = {
    value: all.filter((b) => b.status === 'active').reduce((s, b) => s + b.valuation, 0),
    active: all.filter((b) => b.status === 'active' && b.qtyRemaining > 0).length,
    expired: all.filter((b) => b.status === 'expired' && b.qtyRemaining > 0).length,
    wasted: all.reduce((s, b) => s + b.qtyWasted * b.unitCost, 0),
  };

  const recordMovement = async () => {
    if (!selected) return;
    const q = Number(evt.qty);
    if (!Number.isFinite(q) || q === 0 || (evt.type !== 'adjustment' && q < 0)) {
      toast.error('Enter a valid quantity');
      return;
    }
    if (evt.type !== 'adjustment' && q > selected.qtyRemaining + 0.001) {
      toast.error(`Cannot exceed remaining batch stock (${fmt(selected.qtyRemaining)} ${selected.unit})`);
      return;
    }

    setSavingEvt(true);
    try {
      const res = await fetch('/api/bulk-prep/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batchNo: selected.batchNo,
          prepName: selected.prepName,
          restaurantId: selected.restaurantId,
          restaurantName: selected.restaurantName,
          type: evt.type,
          quantity: q,
          unit: selected.unit,
          note: evt.note.trim(),
        }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Failed to record movement');

      toast.success(`Recorded ${evt.type} on Julian Batch ${selected.batchNo} with audit trail`);
      setEvt({ ...evt, qty: '', note: '' });
      await onRecorded();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to record movement');
    } finally {
      setSavingEvt(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="metric-card">
          <p className="label-text">Prepared Stock Value</p>
          <p className="metric-value">£{totals.value.toFixed(2)}</p>
        </div>
        <div className="metric-card-success">
          <p className="label-text">Active Julian Batches</p>
          <p className="metric-value" style={{ color: '#166534' }}>{totals.active}</p>
        </div>
        <div className={totals.expired > 0 ? 'metric-card-alert' : 'metric-card'}>
          <p className="label-text">Expired With Stock</p>
          <p className="metric-value" style={{ color: totals.expired > 0 ? '#991B1B' : undefined }}>
            {totals.expired}
          </p>
        </div>
        <div className="metric-card">
          <p className="label-text">Wastage Value</p>
          <p className="metric-value">£{totals.wasted.toFixed(2)}</p>
        </div>
      </div>

      <div className="card">
        <div className="relative max-w-md">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--muted-foreground)' }}
          />
          <input
            className="input-field pl-9"
            placeholder="Search Julian batch number or preparation name…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Julian Batch</th>
                <th>Preparation</th>
                <th>Restaurant</th>
                <th>Produced</th>
                <th>Expiry</th>
                <th className="text-right">Leftover</th>
                <th className="text-right">Used</th>
                <th className="text-right">Wasted</th>
                <th className="text-right">Cost / Unit</th>
                <th className="text-right">Valuation</th>
                <th className="text-center">Status</th>
              </tr>
            </thead>
            <tbody>
              {list.length === 0 ? (
                <tr>
                  <td colSpan={11} className="text-center py-8" style={{ fontSize: 12.5, color: 'var(--muted-foreground)' }}>
                    No prepared batches yet. Complete a Production run to add stock to Prepared Inventory.
                  </td>
                </tr>
              ) : (
                list.map((b) => {
                  const st = STATUS_STYLE[b.status] ?? STATUS_STYLE.active;
                  const isSel = selected?.batchNo === b.batchNo;
                  return (
                    <tr
                      key={b.batchNo}
                      className="cursor-pointer"
                      style={{ background: isSel ? '#F0FDF4' : undefined }}
                      onClick={() => setSelectedBatchNo(b.batchNo)}
                    >
                      <td className="font-mono font-bold" style={{ fontSize: 12 }}>
                        {b.batchNo}
                      </td>
                      <td style={{ fontSize: 12.5, fontWeight: 600 }}>{b.prepName}</td>
                      <td style={{ fontSize: 12 }}>{b.restaurantName}</td>
                      <td style={{ fontSize: 12 }}>{isoToUkDate(b.producedAt)}</td>
                      <td style={{ fontSize: 12 }}>{isoToUkDate(b.expiryDate)}</td>
                      <td className="text-right font-bold" style={{ fontSize: 12.5, color: b.qtyRemaining > 0 ? '#166534' : '#6B7280' }}>
                        {fmt(b.qtyRemaining)} {b.unit}
                      </td>
                      <td className="text-right" style={{ fontSize: 12 }}>
                        {fmt(b.qtyConsumed + b.qtyTransferredOut)}
                      </td>
                      <td className="text-right" style={{ fontSize: 12 }}>
                        {fmt(b.qtyWasted)}
                      </td>
                      <td className="text-right" style={{ fontSize: 12 }}>
                        £{b.unitCost.toFixed(4)}
                      </td>
                      <td className="text-right font-semibold" style={{ fontSize: 12 }}>
                        £{b.valuation.toFixed(2)}
                      </td>
                      <td className="text-center">
                        <span
                          className="inline-block rounded px-2 py-0.5 text-[11px] font-semibold"
                          style={{ background: st.bg, color: st.text }}
                        >
                          {b.status.replace('-', ' ')}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <div className="card space-y-3">
          <div style={{ fontSize: 14.5, fontWeight: 700 }}>
            Julian Batch {selected.batchNo} · {selected.prepName}{' '}
            <span style={{ fontSize: 11.5, fontWeight: 400, color: 'var(--muted-foreground)' }}>
              (Recipe v{selected.recipeVersion} · Leftover {fmt(selected.qtyRemaining)} {selected.unit})
            </span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
            Prepared by {selected.source.preparedBy} · Approved by {selected.source.approvedBy ?? 'pending'} ·{' '}
            {selected.source.storageLocation}
            {selected.source.tempC ? ` · ${selected.source.tempC}°C` : ''} · Allergens:{' '}
            {selected.source.allergens.join(', ') || 'None declared'}
          </div>

          <div style={{ fontSize: 12 }}>
            <strong>Raw &amp; Prep Batches Issued (Traceability):</strong>
            <div className="mt-1 space-y-0.5">
              {selected.source.issued.map((i, idx) => {
                const code = i.rawBatchCode ?? i.prepBatchNo;
                return (
                  <div key={idx} style={{ fontSize: 11.5 }}>
                    {i.name} · {fmt(i.quantity)} {i.unit} · batch{' '}
                    {code ? (
                      <Link
                        href={`/batch-genealogy?batch=${encodeURIComponent(code)}`}
                        className="font-mono font-semibold"
                        style={{ color: 'var(--primary)', textDecoration: 'none' }}
                      >
                        {code}
                      </Link>
                    ) : (
                      '—'
                    )}{' '}
                    · {i.supplier || 'Internal'} · £{i.cost.toFixed(2)}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end pt-2 border-t" style={{ borderColor: 'var(--border)' }}>
            <label style={{ fontSize: 11 }}>
              Movement Type
              <select
                className="input-field"
                value={evt.type}
                onChange={(e) => setEvt({ ...evt, type: e.target.value as PrepMovementType })}
              >
                <option value="usage">Use / Portion (Service)</option>
                <option value="wastage">Wastage</option>
                <option value="expired">Expired (discard)</option>
                <option value="spoiled">Spoiled (quarantine)</option>
                <option value="rejected">Rejected (QC fail)</option>
                <option value="reserve">Reserve</option>
                <option value="adjustment">Adjustment (+/-)</option>
              </select>
            </label>
            <label style={{ fontSize: 11 }}>
              Quantity ({selected.unit})
              <input
                type="number"
                step="any"
                className="input-field"
                placeholder={`Qty (${selected.unit})`}
                value={evt.qty}
                onChange={(e) => setEvt({ ...evt, qty: e.target.value })}
              />
            </label>
            <label style={{ fontSize: 11 }}>
              Reason / Note
              <input
                className="input-field"
                placeholder="e.g. Dinner service portioning"
                value={evt.note}
                onChange={(e) => setEvt({ ...evt, note: e.target.value })}
              />
            </label>
            <button
              type="button"
              disabled={savingEvt}
              className="btn-primary justify-center"
              onClick={() => void recordMovement()}
            >
              {savingEvt ? 'Recording...' : 'Record Movement'}
            </button>
          </div>
          <p style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
            Expired, spoiled, and rejected batches are automatically locked out from Production and EPOS allocation while preserving full Julian batch audit traceability.
          </p>
        </div>
      )}
    </div>
  );
}
