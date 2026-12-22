'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import { CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { HounslowInventoryRow } from '@/lib/tracking/types';
import {
  PrepBatchEvent,
  PrepProductionBatch,
  PreparationMaster,
  activePrepVersion,
  addDaysIso,
  buildPreparedInventoryBatches,
  computeJulianDayCode,
  isoToUkDate,
  planPrepBatchIssue,
} from '@/lib/tracking/bulkPrepTypes';

interface Props {
  preps: PreparationMaster[];
  batches: PrepProductionBatch[];
  events: PrepBatchEvent[];
  inventory: HounslowInventoryRow[];
  restaurantId: string;
  restaurantName: string;
  byName: string;
  canApprove: boolean;
  onProduced: () => Promise<void>;
}

const fmt = (n: number) => Number(n.toFixed(3)).toString();

export default function ProductionPanel({
  preps,
  batches,
  events,
  inventory,
  restaurantId,
  restaurantName,
  canApprove,
  onProduced,
}: Props) {
  const [prepId, setPrepId] = useState('');
  const [mode, setMode] = useState<'batches' | 'yield'>('batches');
  const [target, setTarget] = useState('1');
  const [actual, setActual] = useState('');
  const [otherCost, setOtherCost] = useState('');
  const [temp, setTemp] = useState('4');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [decidingBatchNo, setDecidingBatchNo] = useState<string | null>(null);

  const today = new Date().toISOString().slice(0, 10);
  const julianToday = computeJulianDayCode();

  const approvedPreps = useMemo(
    () => preps.filter((p) => p.active && activePrepVersion(p)?.status === 'approved'),
    [preps]
  );
  const prep = approvedPreps.find((p) => p.id === prepId) ?? null;
  const version = activePrepVersion(prep);

  const preparedBatches = useMemo(
    () => buildPreparedInventoryBatches(batches, events, today),
    [batches, events, today]
  );

  const qty = Number(target) || 0;
  const scale =
    version && qty > 0
      ? mode === 'batches'
        ? qty
        : qty / Math.max(version.expectedYield, 1e-9)
      : 0;

  const plan = useMemo(
    () =>
      prep && version && scale > 0
        ? planPrepBatchIssue({
            version,
            scale,
            inventory,
            preparedBatches,
            allPreps: preps,
            today,
          })
        : [],
    [prep, version, scale, inventory, preparedBatches, preps, today]
  );

  const shortfalls = plan.filter((l) => l.shortfall > 1e-6);
  const issuedCost = plan.reduce(
    (s, l) => s + l.allocations.reduce((a, x) => a + x.qty * x.unitCost, 0),
    0
  );
  const targetYield = version ? version.expectedYield * scale : 0;
  const actualYield = Number(actual) || 0;
  const loss = Math.max(0, targetYield - actualYield);
  const totalCost = issuedCost + (Number(otherCost) || 0);
  const unitCost = actualYield > 0 ? totalCost / actualYield : 0;
  const missingCost = plan.some((l) => l.allocations.some((a) => a.unitCost <= 0));

  const nextJulianPreview = useMemo(() => {
    const sameDay = batches.filter((b) => b.batchCode === julianToday).length;
    return `${julianToday}-${String(sameDay + 1).padStart(3, '0')}`;
  }, [batches, julianToday]);

  const resetForm = () => {
    setTarget('1');
    setActual('');
    setOtherCost('');
    setConfirmed(false);
  };

  const completeProduction = async () => {
    if (!prep || !version) return;
    if (scale <= 0) {
      toast.error('Enter a batch count or target yield');
      return;
    }
    if (shortfalls.length > 0) {
      toast.error(`Insufficient stock: ${shortfalls.map((s) => s.name).join(', ')}`);
      return;
    }
    if (!confirmed) {
      toast.error('Confirm ingredients issued from Current Inventory FIFO batches');
      return;
    }
    if (actualYield <= 0) {
      toast.error('Record the actual usable yield');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/bulk-prep/produce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prepId: prep.id,
          prepName: prep.name,
          recipeVersion: version.version,
          restaurantId,
          restaurantName,
          unit: prep.unit,
          shelfLifeDays: prep.shelfLifeDays,
          storageLocation: prep.storageLocation,
          tempC: temp,
          allergens: prep.allergens,
          targetYield,
          actualYield,
          otherCost: Number(otherCost) || 0,
          planAllocations: plan.map((l) => ({
            isPrep: l.isPrep,
            sku: l.sku,
            name: l.name,
            unit: l.unit,
            allocations: l.allocations,
          })),
        }),
      });
      const json = (await res.json()) as {
        batchNo?: string;
        approvalStatus?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || 'Failed to complete production');

      toast.success(
        json.approvalStatus === 'approved'
          ? `Julian Batch ${json.batchNo} produced & added to Prepared Inventory`
          : `Julian Batch ${json.batchNo} recorded — awaiting approval`
      );
      resetForm();
      await onProduced();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Production failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecision = async (batchNo: string, decision: 'approved' | 'rejected') => {
    setDecidingBatchNo(batchNo);
    try {
      const res = await fetch('/api/bulk-prep/produce', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ batchNo, decision }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Decision failed');
      toast.success(
        decision === 'approved'
          ? `${batchNo} approved — deducted raw FIFO stock & added to Prepared Inventory`
          : `${batchNo} rejected`
      );
      await onProduced();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Decision failed');
    } finally {
      setDecidingBatchNo(null);
    }
  };

  const pending = batches.filter((b) => b.approvalStatus === 'pending-approval');
  const recent = batches.slice(0, 12);

  return (
    <div className="space-y-6">
      <div className="card space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 style={{ fontSize: 15, fontWeight: 700 }}>New Production Run</h3>
          <span
            className="font-mono rounded px-2.5 py-1 text-xs font-bold"
            style={{ background: '#DCFCE7', color: '#166534' }}
          >
            Next Julian Batch ID: {nextJulianPreview} (Julian {julianToday})
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label style={{ fontSize: 11 }} className="md:col-span-2">
            1. Select bulk preparation
            <select
              className="input-field"
              value={prepId}
              onChange={(e) => {
                const picked = approvedPreps.find((p) => p.id === e.target.value);
                setPrepId(e.target.value);
                const v = activePrepVersion(picked);
                setTarget('1');
                setActual(v ? String(v.expectedYield) : '');
                setConfirmed(false);
              }}
            >
              <option value="">Choose approved preparation…</option>
              {approvedPreps.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.id} · v{activePrepVersion(p)?.version})
                </option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: 11 }}>
            2. Quantity basis
            <select
              className="input-field"
              value={mode}
              onChange={(e) => setMode(e.target.value as 'batches' | 'yield')}
              disabled={!prep}
            >
              <option value="batches">Number of recipe batches</option>
              <option value="yield">Target yield{prep ? ` (${prep.unit})` : ''}</option>
            </select>
          </label>
          <label style={{ fontSize: 11 }}>
            {mode === 'batches' ? 'Batches' : `Target yield (${prep?.unit ?? ''})`}
            <input
              type="number"
              min={0}
              step="any"
              className="input-field"
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                setConfirmed(false);
              }}
              disabled={!prep}
            />
          </label>
        </div>

        {approvedPreps.length === 0 && (
          <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)' }}>
            No approved bulk preparations yet. Go to <strong>Preparation Master</strong> and approve a recipe first.
          </p>
        )}

        {prep && version && plan.length > 0 && (
          <>
            <div className="overflow-x-auto border rounded-lg" style={{ borderColor: 'var(--border)' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>3. Ingredient</th>
                    <th className="text-right">Required</th>
                    <th className="text-right">4. Available</th>
                    <th>5. FIFO Source Batches</th>
                    <th className="text-right">Item Cost</th>
                    <th className="text-center">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.map((l) => {
                    const lineCost = l.allocations.reduce((s, a) => s + a.qty * a.unitCost, 0);
                    return (
                    <tr key={l.ingredientId}>
                      <td style={{ fontSize: 13, fontWeight: 500 }}>
                        {l.name}
                        {l.isPrep && (
                          <span
                            style={{
                              fontSize: 10,
                              marginLeft: 6,
                              background: '#EDE9FE',
                              color: '#5B21B6',
                              padding: '1px 5px',
                              borderRadius: 3,
                            }}
                          >
                            PREP
                          </span>
                        )}
                      </td>
                      <td className="text-right" style={{ fontSize: 12 }}>
                        {fmt(l.required)} {l.unit}
                      </td>
                      <td className="text-right" style={{ fontSize: 12 }}>
                        {fmt(l.allocated)} {l.unit}
                      </td>
                      <td style={{ fontSize: 11.5 }}>
                        {l.allocations.length === 0 ? (
                          <span style={{ color: 'var(--muted-foreground)' }}>No batch stock</span>
                        ) : (
                          l.allocations.map((a, idx) => (
                            <div key={`${a.batchCode}-${idx}`}>
                              <Link
                                href={`/batch-genealogy?batch=${encodeURIComponent(a.batchCode)}`}
                                className="font-mono font-semibold"
                                style={{ color: 'var(--primary)', textDecoration: 'none' }}
                              >
                                {a.batchCode}
                              </Link>{' '}
                              · {fmt(a.qty)} {l.unit} · {a.supplier} · £{a.unitCost.toFixed(2)}
                            </div>
                          ))
                        )}
                      </td>
                      <td className="text-right font-mono" style={{ fontSize: 12.5, fontWeight: 700, color: '#166534' }}>
                        £{lineCost.toFixed(2)}
                      </td>
                      <td className="text-center">
                        {l.shortfall > 1e-6 ? (
                          <span style={{ color: '#991B1B', fontSize: 11.5, fontWeight: 600 }}>
                            <XCircle size={12} style={{ display: 'inline', marginRight: 3 }} />
                            Short {fmt(l.shortfall)} {l.unit}
                          </span>
                        ) : (
                          <span style={{ color: '#166534', fontSize: 11.5, fontWeight: 600 }}>
                            <CheckCircle2 size={12} style={{ display: 'inline', marginRight: 3 }} />
                            OK
                          </span>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr style={{ background: '#F9FAFB', borderTop: '1px solid var(--border)' }}>
                    <td colSpan={4} style={{ fontSize: 12, fontWeight: 700 }}>
                      Total Issued Ingredient Cost
                    </td>
                    <td className="text-right font-mono" style={{ fontSize: 13.5, fontWeight: 800, color: '#166534' }}>
                      £{issuedCost.toFixed(2)}
                    </td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>

            {missingCost && (
              <p style={{ fontSize: 11.5, color: '#92400E' }}>
                <AlertTriangle size={11} style={{ display: 'inline', marginRight: 4 }} />
                Some source batches have no unit cost recorded yet.
              </p>
            )}

            <label className="flex items-center gap-2 cursor-pointer" style={{ fontSize: 12.5 }}>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                disabled={shortfalls.length > 0}
              />
              6. Confirm ingredients issued for production (deducted strictly in FIFO order from Current Inventory batches)
            </label>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <label style={{ fontSize: 11 }}>
                Target yield ({prep.unit})
                <input className="input-field" readOnly value={fmt(targetYield)} />
              </label>
              <label style={{ fontSize: 11 }}>
                7. Actual usable yield ({prep.unit}) *
                <input
                  type="number"
                  min={0}
                  step="any"
                  className="input-field"
                  value={actual}
                  onChange={(e) => setActual(e.target.value)}
                />
              </label>
              <label style={{ fontSize: 11 }}>
                8. Production loss ({prep.unit})
                <input className="input-field" readOnly value={actualYield > 0 ? fmt(loss) : '—'} />
              </label>
              <label style={{ fontSize: 11 }}>
                Other direct cost (£)
                <input
                  type="number"
                  min={0}
                  step="any"
                  className="input-field"
                  value={otherCost}
                  onChange={(e) => setOtherCost(e.target.value)}
                />
              </label>
              <label style={{ fontSize: 11 }}>
                Storage temp (°C)
                <input className="input-field" value={temp} onChange={(e) => setTemp(e.target.value)} />
              </label>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { l: '9. Total batch cost', v: `£${totalCost.toFixed(2)}` },
                { l: `Cost per ${prep.unit} (usable)`, v: actualYield > 0 ? `£${unitCost.toFixed(4)}` : '—' },
                { l: 'Assigned Julian Batch', v: nextJulianPreview },
                { l: 'Expiry (shelf life)', v: isoToUkDate(addDaysIso(today, prep.shelfLifeDays)) },
              ].map((x) => (
                <div
                  key={x.l}
                  className="p-3 rounded-lg border"
                  style={{ background: 'var(--background)', borderColor: 'var(--border)' }}
                >
                  <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{x.l}</div>
                  <div style={{ fontSize: 15, fontWeight: 700, marginTop: 2 }}>{x.v}</div>
                </div>
              ))}
            </div>

            <button
              type="button"
              className="btn-primary"
              disabled={shortfalls.length > 0 || submitting}
              onClick={() => void completeProduction()}
            >
              {submitting
                ? 'Recording Production...'
                : canApprove
                  ? `10–12. Complete Production (${nextJulianPreview}) & Add to Prepared Inventory`
                  : `10–12. Submit Production (${nextJulianPreview}) for Approval`}
            </button>
          </>
        )}
      </div>

      {/* Pending Approvals */}
      {pending.length > 0 && (
        <div className="card p-0 overflow-hidden">
          <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--border)', fontSize: 13.5, fontWeight: 700 }}>
            Awaiting Approval ({pending.length})
          </div>
          {pending.map((b) => (
            <div
              key={b.batchNo}
              className="px-4 py-3 border-b flex items-center justify-between gap-3 flex-wrap"
              style={{ borderColor: 'var(--border)' }}
            >
              <div style={{ fontSize: 12.5 }}>
                <strong className="font-mono">{b.batchNo}</strong> · {b.prepName} · {fmt(b.actualYield)} {b.unit} · by {b.preparedBy}
              </div>
              {canApprove ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={decidingBatchNo === b.batchNo}
                    className="btn-primary"
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => void handleDecision(b.batchNo, 'approved')}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={decidingBatchNo === b.batchNo}
                    className="btn-secondary"
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => void handleDecision(b.batchNo, 'rejected')}
                  >
                    Reject
                  </button>
                </div>
              ) : (
                <span style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>
                  Needs Kitchen Admin / Manager / Super Admin approval
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Recent Production Batches */}
      <div className="card p-0 overflow-hidden">
        <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--border)', fontSize: 13.5, fontWeight: 700 }}>
          Recent Production Batches ({recent.length})
        </div>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Julian Batch</th>
                <th>Preparation</th>
                <th>Ver.</th>
                <th className="text-right">Yield</th>
                <th className="text-right">Cost</th>
                <th>Produced</th>
                <th>Expiry</th>
                <th>By / Status</th>
                <th>Raw Source Batches</th>
              </tr>
            </thead>
            <tbody>
              {recent.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center py-6" style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                    No bulk preparation batches produced yet.
                  </td>
                </tr>
              ) : (
                recent.map((b) => (
                  <tr key={b.batchNo}>
                    <td className="font-mono font-bold" style={{ fontSize: 12 }}>
                      {b.batchNo}
                    </td>
                    <td style={{ fontSize: 12.5, fontWeight: 600 }}>{b.prepName}</td>
                    <td style={{ fontSize: 12 }}>v{b.recipeVersion}</td>
                    <td className="text-right" style={{ fontSize: 12 }}>
                      {fmt(b.actualYield)} {b.unit}
                    </td>
                    <td className="text-right" style={{ fontSize: 12 }}>
                      £{b.totalCost.toFixed(2)}{' '}
                      <span style={{ color: 'var(--muted-foreground)' }}>
                        (£{b.unitCost.toFixed(4)}/{b.unit})
                      </span>
                    </td>
                    <td style={{ fontSize: 12 }}>{isoToUkDate(b.producedAt)}</td>
                    <td style={{ fontSize: 12 }}>{isoToUkDate(b.expiryDate)}</td>
                    <td style={{ fontSize: 12 }}>
                      {b.preparedBy} / {b.approvedBy ?? b.approvalStatus}
                    </td>
                    <td style={{ fontSize: 11.5 }} className="font-mono">
                      {Array.from(
                        new Set(b.issued.map((i) => i.rawBatchCode ?? i.prepBatchNo).filter(Boolean))
                      ).join(', ') || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
