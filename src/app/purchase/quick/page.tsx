'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShoppingCart, Trash2, CreditCard, Receipt, CheckCircle2, Plus, X, Edit3 } from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '@/components/AppLayout';
import { useAuth } from '@/contexts/AuthContext';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import ItemPicker from '../components/ItemPicker';
import { CatalogueItem, SUPPLIERS, usePurchaseStore } from '../components/purchaseStore';

interface QuickLine {
  item: CatalogueItem;
  qty: number;
  expiryDate: string;
}

export default function QuickPurchasePage() {
  const router = useRouter();
  const { user, lockedRestaurant, selectedRestaurantId } = useAuth();
  const { data: trackingData } = useHounslowTracking();
  const { createQuickPurchase } = usePurchaseStore();
  const outletOptions = (trackingData?.restaurants ?? []).filter((r) => !r.isCentralKitchen);
  const activeOutlet =
    outletOptions.find((r) => r.name === lockedRestaurant) ??
    (!lockedRestaurant && selectedRestaurantId !== 'all'
      ? trackingData?.restaurant ?? outletOptions.find((r) => r.id === selectedRestaurantId)
      : outletOptions[0]);
  const restaurant =
    lockedRestaurant ??
    (selectedRestaurantId !== 'all' ? trackingData?.restaurant?.name : undefined) ??
    activeOutlet?.name ??
    'Madras Flavours Hounslow';
  const restaurantId = user?.restaurantId ?? activeOutlet?.id;

  const [lines, setLines] = useState<QuickLine[]>([]);
  const [vendors, setVendors] = useState<string[]>(SUPPLIERS);
  const [customVendors, setCustomVendors] = useState<{ id: string; name: string; collection: 'ops_vendors' | 'ck_vendors' }[]>([]);
  const [vendor, setVendor] = useState(SUPPLIERS[0]);
  const [vendorMode, setVendorMode] = useState<'none' | 'add' | 'edit'>('none');
  const [vendorInput, setVendorInput] = useState('');
  const [payment, setPayment] = useState<'Cash' | 'Card'>('Cash');
  const [receiptName, setReceiptName] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const loadVendors = async () => {
    try {
      const r = await fetch('/api/vendors', { cache: 'no-store' });
      if (!r.ok) return;
      const json = (await r.json()) as {
        vendors?: string[];
        customVendors?: { id: string; name: string; collection: 'ops_vendors' | 'ck_vendors' }[];
      };
      if (json.vendors && json.vendors.length > 0) setVendors(json.vendors);
      if (json.customVendors) setCustomVendors(json.customVendors);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadVendors();
  }, []);

  const selectedCustomVendor = customVendors.find((c) => c.name === vendor);

  const total = lines.reduce((s, l) => s + l.qty * l.item.unitCost, 0);

  const update = (sku: string, patch: Partial<QuickLine>) =>
    setLines((prev) => prev.map((l) => (l.item.sku === sku ? { ...l, ...patch } : l)));

  const submit = () => {
    const e: Record<string, string> = {};
    if (lines.length === 0) e.lines = 'Add at least one item';
    lines.forEach((l) => {
      if (!(l.qty > 0)) e[`q-${l.item.sku}`] = 'Qty required';
      if (!l.expiryDate) e[`e-${l.item.sku}`] = 'Expiry required';
    });
    setErrors(e);
    if (Object.keys(e).length > 0) {
      toast.error(e.lines ?? 'Enter quantity and expiry date for every item');
      return;
    }
    const qp = createQuickPurchase({
      restaurant,
      restaurantId,
      purchasedBy: user?.name ?? 'Restaurant Manager',
      payment,
      receiptName,
      lines,
    });
    toast.success(`${qp.invoiceNo} recorded`, { description: 'Stock added to restaurant inventory immediately.' });
    router.push('/purchase/quick-history');
  };

  return (
    <AppLayout>
      <div className="mb-6">
        <h1 className="page-title flex items-center gap-2">
          <ShoppingCart size={22} style={{ color: 'var(--primary)' }} /> Quick Purchase
        </h1>
        <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
          Log an emergency local purchase for {restaurant} and update inventory immediately.
        </p>
      </div>

      <div className="card mb-5">
        <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
          <h2 style={{ fontSize: 14, fontWeight: 700, color: 'var(--primary)' }}>Add Items</h2>
          <div className="flex items-center gap-2">
            {vendorMode !== 'none' ? (
              <div className="flex items-center gap-1.5">
                <input
                  className="input-field"
                  style={{ width: 170 }}
                  placeholder={vendorMode === 'edit' ? 'Rename vendor...' : 'New vendor name...'}
                  value={vendorInput}
                  onChange={(e) => setVendorInput(e.target.value)}
                />
                <button
                  type="button"
                  className="btn-primary"
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  onClick={async () => {
                    const clean = vendorInput.trim();
                    if (!clean) return;
                    if (vendorMode === 'edit' && selectedCustomVendor) {
                      const res = await fetch(`/api/vendors/${encodeURIComponent(selectedCustomVendor.id)}`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ name: clean, collection: selectedCustomVendor.collection }),
                      });
                      if (res.ok) {
                        await loadVendors();
                        setVendor(clean);
                        setVendorMode('none');
                        toast.success(`Renamed vendor to "${clean}"`);
                      }
                    } else {
                      const res = await fetch('/api/vendors', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ name: clean }),
                      });
                      if (res.ok) {
                        await loadVendors();
                        setVendor(clean);
                        setVendorInput('');
                        setVendorMode('none');
                        toast.success(`Vendor "${clean}" added`);
                      }
                    }
                  }}
                >
                  Save
                </button>
                <button type="button" className="btn-ghost p-1" onClick={() => setVendorMode('none')}>
                  <X size={14} />
                </button>
              </div>
            ) : (
              <>
                <select
                  className="input-field"
                  style={{ width: 190 }}
                  value={vendor}
                  onChange={(e) => setVendor(e.target.value)}
                >
                  {vendors.map((v) => (
                    <option key={v} value={v}>{v}</option>
                  ))}
                </select>
                {selectedCustomVendor && (
                  <>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '6px 8px', fontSize: 12 }}
                      onClick={() => {
                        setVendorInput(selectedCustomVendor.name);
                        setVendorMode('edit');
                      }}
                      title="Rename selected vendor"
                    >
                      <Edit3 size={12} />
                    </button>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '6px 8px', fontSize: 12, color: '#991B1B' }}
                      onClick={async () => {
                        const res = await fetch(
                          `/api/vendors/${encodeURIComponent(selectedCustomVendor.id)}?col=${selectedCustomVendor.collection}`,
                          { method: 'DELETE' }
                        );
                        if (res.ok) {
                          toast.success(`Deleted "${selectedCustomVendor.name}"`);
                          await loadVendors();
                          setVendor(SUPPLIERS[0]);
                        }
                      }}
                      title="Delete selected vendor"
                    >
                      <Trash2 size={12} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  onClick={() => {
                    setVendorInput('');
                    setVendorMode('add');
                  }}
                >
                  <Plus size={12} /> Vendor
                </button>
              </>
            )}
          </div>
        </div>
        <ItemPicker
          onPick={(item) => setLines((p) => [...p, { item, qty: 1, expiryDate: '' }])}
          pickedSkus={lines.map((l) => l.item.sku)}
          selectedVendor={vendor}
          placeholder={`Search ${vendor} items or add custom item...`}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-5">
          <div>
            <label className="label-text flex items-center gap-1"><CreditCard size={12} /> Payment</label>
            <select className="input-field" value={payment} onChange={(e) => setPayment(e.target.value as 'Cash' | 'Card')}>
              <option value="Cash">Cash</option>
              <option value="Card">Card</option>
            </select>
          </div>
          <div>
            <label className="label-text flex items-center gap-1"><Receipt size={12} /> Receipt</label>
            <input
              type="file"
              className="input-field"
              onChange={(e) => setReceiptName(e.target.files?.[0]?.name ?? '')}
            />
          </div>
        </div>
      </div>

      <div className="card mb-5">
        {lines.length === 0 ? (
          <div className="text-center" style={{ padding: 40, color: 'var(--muted-foreground)', fontSize: 13 }}>
            <ShoppingCart size={36} style={{ margin: '0 auto 10px', opacity: 0.4 }} />
            Search and add items above to start a quick purchase.
            {errors.lines && <p style={{ color: '#991B1B', marginTop: 6 }}>{errors.lines}</p>}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Unit Cost</th>
                  <th>Quantity</th>
                  <th>Expiry Date *</th>
                  <th>Line Total</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.item.sku}>
                    <td>
                      <div className="font-medium" style={{ fontSize: 13 }}>{l.item.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{l.item.sku}</div>
                    </td>
                    <td style={{ fontSize: 12 }}>£{l.item.unitCost.toFixed(2)}/{l.item.unit}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0.1}
                          step={0.1}
                          className="input-field"
                          style={{ width: 90, ...(errors[`q-${l.item.sku}`] ? { borderColor: '#991B1B' } : {}) }}
                          value={l.qty}
                          onChange={(e) => update(l.item.sku, { qty: Number(e.target.value) })}
                        />
                        <span style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{l.item.unit}</span>
                      </div>
                    </td>
                    <td>
                      <input
                        type="date"
                        className="input-field"
                        style={{ width: 160, ...(errors[`e-${l.item.sku}`] ? { borderColor: '#991B1B' } : {}) }}
                        value={l.expiryDate}
                        onChange={(e) => update(l.item.sku, { expiryDate: e.target.value })}
                      />
                    </td>
                    <td style={{ fontSize: 13, fontWeight: 600 }}>£{(l.qty * l.item.unitCost).toFixed(2)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ padding: 6 }}
                        aria-label={`Remove ${l.item.name}`}
                        onClick={() => setLines((p) => p.filter((x) => x.item.sku !== l.item.sku))}
                      >
                        <Trash2 size={14} style={{ color: '#991B1B' }} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="flex justify-end">
        <button type="button" className="btn-primary" style={{ padding: '10px 18px' }} onClick={submit}>
          <CheckCircle2 size={14} /> Complete Purchase — £{total.toFixed(2)}
        </button>
      </div>
    </AppLayout>
  );
}
