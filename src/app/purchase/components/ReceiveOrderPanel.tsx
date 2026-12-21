'use client';

import React, { useState } from 'react';
import { X, PackageCheck, AlertCircle, Thermometer } from 'lucide-react';
import { toast } from 'sonner';
import { PurchaseOrder, formatDate, usePurchaseStore } from './purchaseStore';

interface ReceiveOrderPanelProps {
  order: PurchaseOrder;
  receivedBy: string;
  onClose: () => void;
}

const CONDITION_OPTIONS = [
  'Good — Accept in full',
  'Short Delivery — Partial Accept',
  'Damaged / Compromised',
  'Rejected — Out of Temp',
];

function currentTimeHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function ReceiveOrderPanel({ order, receivedBy, onClose }: ReceiveOrderPanelProps) {
  const { receiveOrder } = usePurchaseStore();
  const [grnNumber, setGrnNumber] = useState('');
  const [receiverName, setReceiverName] = useState(receivedBy);
  const [receivedTime, setReceivedTime] = useState(currentTimeHHMM);

  const [receivedQtys, setReceivedQtys] = useState<Record<string, number>>(
    Object.fromEntries(order.lines.map((l) => [l.sku, l.orderedQty]))
  );
  const [acceptedQtys, setAcceptedQtys] = useState<Record<string, number>>(
    Object.fromEntries(order.lines.map((l) => [l.sku, l.orderedQty]))
  );
  const [expiries, setExpiries] = useState<Record<string, string>>({});
  const [temps, setTemps] = useState<Record<string, string>>({});
  const [conditions, setConditions] = useState<Record<string, string>>(
    Object.fromEntries(order.lines.map((l) => [l.sku, CONDITION_OPTIONS[0]]))
  );
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const submit = () => {
    const e: Record<string, string> = {};
    const grn = grnNumber.trim();
    if (!grn) e.grn = 'GRN number is required';
    if (!receiverName.trim()) e.receiver = 'Received By is required';
    if (!receivedTime) e.time = 'Time of Receipt is required';

    order.lines.forEach((l) => {
      const rQty = receivedQtys[l.sku] ?? 0;
      const aQty = acceptedQtys[l.sku] ?? 0;
      const cond = conditions[l.sku] ?? CONDITION_OPTIONS[0];
      if (!(rQty >= 0)) e[`rq-${l.sku}`] = 'Invalid';
      if (!(aQty >= 0)) e[`aq-${l.sku}`] = 'Invalid';
      if (aQty > 0 && !expiries[l.sku]) e[`e-${l.sku}`] = 'Expiry date required';
      if (cond !== CONDITION_OPTIONS[0] && !(notes[l.sku] ?? '').trim()) {
        e[`n-${l.sku}`] = 'Notes required when condition is not Good';
      }
    });

    setErrors(e);
    if (Object.keys(e).length > 0) {
      toast.error('Please fill all required receipt verification fields');
      return;
    }
    if (order.lines.every((l) => (acceptedQtys[l.sku] ?? 0) <= 0)) {
      toast.error('At least one item must have an accepted quantity > 0');
      return;
    }

    setSubmitting(true);
    setTimeout(() => {
      receiveOrder(order.id, {
        grnNumber: grn,
        receivedBy: receiverName.trim(),
        receivedTime,
        lines: order.lines.map((l) => ({
          sku: l.sku,
          receivedQty: receivedQtys[l.sku] ?? 0,
          acceptedQty: acceptedQtys[l.sku] ?? 0,
          expiryDate: expiries[l.sku] ?? '',
          temperature: temps[l.sku] ?? '',
          condition: conditions[l.sku] ?? CONDITION_OPTIONS[0],
          notes: notes[l.sku] ?? '',
        })),
      });
      toast.success(`${order.poNumber} received`, {
        description: `GRN ${grn} posted by ${receiverName.trim()} — accepted quantities added to inventory.`,
      });
      setSubmitting(false);
      onClose();
    }, 300);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" style={{ background: 'rgba(0,0,0,0.4)' }} onClick={onClose}>
      <div
        className="h-full overflow-y-auto shadow-2xl animate-slide-in-right"
        style={{ width: 660, maxWidth: '100%', background: 'var(--card)', padding: 28 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-5">
          <div>
            <h2 style={{ fontSize: 17, fontWeight: 700 }} className="flex items-center gap-2">
              <PackageCheck size={18} style={{ color: 'var(--primary)' }} /> Verify Delivery &amp; Receive Goods
            </h2>
            <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)', marginTop: 2 }}>
              {order.poNumber} · {order.vendor} · {order.restaurant}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="btn-ghost" style={{ padding: 6 }}>
            <X size={18} />
          </button>
        </div>

        {/* Receipt Details */}
        <div className="mb-5 pb-4 border-b" style={{ borderColor: 'var(--border)' }}>
          <h3 style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>Receipt Details</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="label-text block mb-1">GRN Number *</label>
              <input
                className="input-field"
                placeholder="e.g. GRN-0101"
                value={grnNumber}
                onChange={(e) => setGrnNumber(e.target.value)}
                style={errors.grn ? { borderColor: '#991B1B' } : undefined}
              />
              {errors.grn && (
                <p className="flex items-center gap-1" style={{ fontSize: 11, color: '#991B1B', marginTop: 4 }}>
                  <AlertCircle size={11} /> {errors.grn}
                </p>
              )}
            </div>
            <div>
              <label className="label-text block mb-1">Received By *</label>
              <input
                className="input-field"
                placeholder="Your name"
                value={receiverName}
                onChange={(e) => setReceiverName(e.target.value)}
                style={errors.receiver ? { borderColor: '#991B1B' } : undefined}
              />
              {errors.receiver && (
                <p style={{ fontSize: 11, color: '#991B1B', marginTop: 4 }}>{errors.receiver}</p>
              )}
            </div>
            <div>
              <label className="label-text block mb-1">Time of Receipt *</label>
              <input
                type="time"
                className="input-field"
                value={receivedTime}
                onChange={(e) => setReceivedTime(e.target.value)}
                style={errors.time ? { borderColor: '#991B1B' } : undefined}
              />
            </div>
          </div>
        </div>

        {/* Verify Each Item */}
        <div className="flex items-center justify-between mb-3">
          <h3 style={{ fontSize: 13.5, fontWeight: 700 }}>Verify Each Item</h3>
          <span className="badge badge-warning">Per-Item Verification</span>
        </div>

        <div className="space-y-3">
          {order.lines.map((l) => {
            const cond = conditions[l.sku] ?? CONDITION_OPTIONS[0];
            const needsNotes = cond !== CONDITION_OPTIONS[0];
            return (
              <div key={l.sku} className="rounded-lg border" style={{ borderColor: 'var(--border)', padding: 14, background: '#FAFAFA' }}>
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <div className="font-semibold" style={{ fontSize: 13.5 }}>{l.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>
                      <span className="font-mono">{l.sku}</span> · Expected: <strong>{l.orderedQty} {l.unit}</strong>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="label-text block mb-1">Received Qty ({l.unit}) *</label>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      className="input-field"
                      value={receivedQtys[l.sku] ?? 0}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setReceivedQtys((p) => ({ ...p, [l.sku]: v }));
                        setAcceptedQtys((p) => ({ ...p, [l.sku]: v }));
                      }}
                    />
                  </div>
                  <div>
                    <label className="label-text block mb-1">Accepted Qty ({l.unit}) *</label>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      className="input-field"
                      value={acceptedQtys[l.sku] ?? 0}
                      onChange={(e) => setAcceptedQtys((p) => ({ ...p, [l.sku]: Number(e.target.value) }))}
                    />
                  </div>

                  <div>
                    <label className="label-text flex items-center gap-1 mb-1">
                      <Thermometer size={12} /> Temperature (°C)
                    </label>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="e.g. 4°C"
                      value={temps[l.sku] ?? ''}
                      onChange={(e) => setTemps((p) => ({ ...p, [l.sku]: e.target.value }))}
                    />
                  </div>
                  <div>
                    <label className="label-text block mb-1">Condition *</label>
                    <select
                      className="input-field"
                      value={cond}
                      onChange={(e) => setConditions((p) => ({ ...p, [l.sku]: e.target.value }))}
                    >
                      {CONDITION_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="label-text block mb-1">Expiry Date *</label>
                    <input
                      type="date"
                      className="input-field"
                      value={expiries[l.sku] ?? ''}
                      onChange={(e) => setExpiries((p) => ({ ...p, [l.sku]: e.target.value }))}
                      style={errors[`e-${l.sku}`] ? { borderColor: '#991B1B' } : undefined}
                    />
                    {errors[`e-${l.sku}`] && (
                      <p className="flex items-center gap-1" style={{ fontSize: 11, color: '#991B1B', marginTop: 4 }}>
                        <AlertCircle size={11} /> {errors[`e-${l.sku}`]}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="label-text block mb-1">
                      Notes / Reason {needsNotes ? '*' : '(required if condition ≠ Good)'}
                    </label>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="e.g. 2 kg short — vehicle capacity issue"
                      value={notes[l.sku] ?? ''}
                      onChange={(e) => setNotes((p) => ({ ...p, [l.sku]: e.target.value }))}
                      style={errors[`n-${l.sku}`] ? { borderColor: '#991B1B' } : undefined}
                    />
                    {errors[`n-${l.sku}`] && (
                      <p style={{ fontSize: 11, color: '#991B1B', marginTop: 4 }}>{errors[`n-${l.sku}`]}</p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex gap-2">
          <button type="button" className="btn-secondary flex-1" style={{ padding: 10 }} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary flex-1"
            style={{ padding: 10, opacity: submitting ? 0.7 : 1 }}
            disabled={submitting}
            onClick={submit}
          >
            <PackageCheck size={14} /> {submitting ? 'Posting…' : 'Received — Post to Inventory'}
          </button>
        </div>
        <p style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 10 }}>
          Expected delivery: {formatDate(order.expectedDate)} · Invoice {order.invoiceNo}
        </p>
      </div>
    </div>
  );
}
