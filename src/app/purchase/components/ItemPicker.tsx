'use client';

import React, { useMemo, useState } from 'react';
import { Search, Plus, X, Tag, PackagePlus } from 'lucide-react';
import { toast } from 'sonner';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import { CatalogueItem } from './purchaseStore';

interface ItemPickerProps {
  onPick: (item: CatalogueItem) => void;
  pickedSkus: string[];
  selectedVendor?: string;
  placeholder?: string;
}

const UNIT_OPTIONS = ['kg', 'g', 'L', 'ml', 'Boxes', 'Packets', 'Bucket', 'bunch', 'Each', 'pcs'];

export default function ItemPicker({
  onPick,
  pickedSkus,
  selectedVendor,
  placeholder = 'Search items by name, category, or SKU...',
}: ItemPickerProps) {
  const { data, loading, refresh } = useHounslowTracking();
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [vendorOnly, setVendorOnly] = useState(false);

  // One-time / Catalogue Add Custom Item & Category modal
  const [customOpen, setCustomOpen] = useState(false);
  const [savingCustom, setSavingCustom] = useState(false);
  const [creatingCat, setCreatingCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [customForm, setCustomForm] = useState({
    name: '',
    categoryName: '',
    categoryId: '',
    unit: 'kg',
    unitCost: 0,
    saveToCatalog: true,
  });

  const storeCategories = data?.storeCategories ?? [];

  const liveCatalogue = useMemo<CatalogueItem[]>(() => {
    const items: CatalogueItem[] = [];
    const seen = new Set<string>();

    for (const inv of data?.inventory ?? []) {
      const sku = inv.sku || inv.id;
      if (!sku || seen.has(sku)) continue;
      seen.add(sku);
      items.push({
        sku,
        itemId: inv.ckItemId || inv.id,
        name: inv.name,
        category: inv.category || 'Restaurant Stock',
        vendor: inv.vendor,
        unit: inv.unit || inv.baseUnitType || 'kg',
        unitCost: inv.costPerUnit > 0 ? inv.costPerUnit : inv.sellingPrice,
      });
    }

    for (const menu of data?.menuCatalog ?? []) {
      const sku = menu.sku || menu.id;
      if (!sku || seen.has(sku)) continue;
      seen.add(sku);
      items.push({
        sku,
        itemId: menu.ckMappedItemId || menu.id,
        name: menu.title,
        category: menu.category || 'Storefront Menu',
        vendor: menu.vendor,
        unit: menu.units || 'kg',
        unitCost: menu.price,
      });
    }

    return items.sort((a, b) => a.name.localeCompare(b.name));
  }, [data?.inventory, data?.menuCatalog]);

  const categories = useMemo(
    () =>
      [
        'All',
        ...Array.from(
          new Set([
            ...liveCatalogue.map((i) => i.category),
            ...storeCategories.map((c) => c.name),
          ])
        ).sort(),
      ],
    [liveCatalogue, storeCategories]
  );

  const results = useMemo(() => {
    const q = search.trim().toLowerCase();
    const vNorm = (selectedVendor ?? '').trim().toLowerCase();
    return liveCatalogue.filter((c) => {
      const matchCat = category === 'All' || c.category === category;
      const matchVendor =
        !vendorOnly || !vNorm || (c.vendor ?? '').trim().toLowerCase() === vNorm;
      const matchSearch =
        !q || c.name.toLowerCase().includes(q) || c.sku.toLowerCase().includes(q);
      return matchCat && matchVendor && matchSearch && !pickedSkus.includes(c.sku);
    });
  }, [liveCatalogue, category, vendorOnly, selectedVendor, search, pickedSkus]);

  const handleAddInlineCategory = async () => {
    const clean = newCatName.trim();
    if (!clean) return;
    setCreatingCat(true);
    try {
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: clean }),
      });
      if (!res.ok) throw new Error('Failed to create category');
      const catJson = (await res.json().catch(() => ({}))) as { id?: string };
      await refresh();
      setCustomForm((f) => ({ ...f, categoryName: clean, categoryId: catJson.id || '' }));
      setNewCatName('');
      toast.success(`Category "${clean}" created`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to create category');
    } finally {
      setCreatingCat(false);
    }
  };

  const handleCreateCustomItem = async () => {
    const name = customForm.name.trim();
    if (!name) {
      toast.error('Enter an item name');
      return;
    }
    const chosenCatName = customForm.categoryName || storeCategories[0]?.name || 'General';
    let chosenCatId =
      storeCategories.find((c) => c.name.toLowerCase() === chosenCatName.toLowerCase())?.id ||
      customForm.categoryId;

    setSavingCustom(true);
    try {
      let persistedSku = `CUSTOM-${Date.now().toString(36).toUpperCase()}`;
      let persistedItemId = persistedSku;

      if (customForm.saveToCatalog) {
        // Ensure new category exists if typed
        if (!chosenCatId && chosenCatName && chosenCatName !== 'General') {
          const catRes = await fetch('/api/categories', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ category: chosenCatName }),
          });
          if (catRes.ok) {
            const catJson = (await catRes.json().catch(() => ({}))) as { id?: string };
            if (catJson.id) chosenCatId = catJson.id;
            await refresh();
          }
        }

        const invRes = await fetch('/api/inventory', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: name,
            brand: selectedVendor || 'Madras Flavours',
            vendor: selectedVendor || 'Madras Flavours',
            categoryId: chosenCatId || '',
            categoryName: chosenCatName,
            units: customForm.unit,
            availableQuantity: 0,
            price: Number(customForm.unitCost) || 0,
            isActive: true,
          }),
        });
        if (!invRes.ok) throw new Error('Failed to save item');
        const invJson = (await invRes.json()) as { id?: string };
        if (invJson.id) {
          persistedItemId = invJson.id;
          persistedSku = `SF-${invJson.id.slice(0, 6).toUpperCase()}`;
        }
        await refresh();
      }

      onPick({
        sku: persistedSku,
        itemId: persistedItemId,
        name,
        category: chosenCatName,
        vendor: selectedVendor,
        unit: customForm.unit,
        unitCost: Number(customForm.unitCost) || 0,
      });

      toast.success(`Added "${name}" (${chosenCatName}) to order`);
      setCustomOpen(false);
      setCustomForm({
        name: '',
        categoryName: '',
        categoryId: '',
        unit: 'kg',
        unitCost: 0,
        saveToCatalog: true,
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to add custom item');
    } finally {
      setSavingCustom(false);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
        <div className="flex flex-wrap gap-1.5">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={category === c ? 'btn-primary' : 'btn-secondary'}
              style={{ padding: '5px 11px', fontSize: 12 }}
            >
              {c}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn-primary shrink-0"
          style={{ padding: '6px 12px', fontSize: 12 }}
          onClick={() => {
            setCustomForm((f) => ({
              ...f,
              categoryName:
                category !== 'All'
                  ? category
                  : storeCategories[0]?.name || 'Fresh Vegetables',
            }));
            setCustomOpen(true);
          }}
        >
          <PackagePlus size={14} /> Add Custom Item / Category
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--muted-foreground)' }}
          />
          <input
            className="input-field pl-9"
            placeholder={placeholder}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {selectedVendor && (
          <label className="flex items-center gap-2 text-xs font-medium cursor-pointer px-2.5 py-2 rounded-lg border" style={{ borderColor: 'var(--border)' }}>
            <input
              type="checkbox"
              checked={vendorOnly}
              onChange={(e) => setVendorOnly(e.target.checked)}
            />
            {selectedVendor} items only
          </label>
        )}
      </div>

      <div
        className="grid gap-2 overflow-y-auto"
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', maxHeight: 240 }}
      >
        {loading && liveCatalogue.length === 0 ? (
          <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)', padding: 8 }}>
            Loading storefront items...
          </p>
        ) : results.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--muted-foreground)', padding: 8 }}>
            No matching items found.{' '}
            <button
              type="button"
              className="underline font-semibold bg-transparent border-0 p-0 cursor-pointer"
              style={{ color: 'var(--primary)' }}
              onClick={() => {
                setCustomForm((f) => ({
                  ...f,
                  name: search.trim(),
                  categoryName: category !== 'All' ? category : 'Fresh Vegetables',
                }));
                setCustomOpen(true);
              }}
            >
              + Add &ldquo;{search.trim() || 'New Item'}&rdquo; under {selectedVendor || 'vendor'}
            </button>
          </div>
        ) : (
          results.slice(0, 60).map((item) => (
            <button
              key={item.sku}
              type="button"
              onClick={() => onPick(item)}
              className="text-left rounded-lg border transition-colors"
              style={{
                padding: '10px 12px',
                borderColor: 'var(--border)',
                background: 'var(--card)',
                cursor: 'pointer',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold truncate" style={{ fontSize: 13 }}>
                  {item.name}
                </span>
                <Plus size={14} style={{ color: 'var(--primary)' }} />
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                {item.sku} · {item.category} · £{item.unitCost.toFixed(2)}/{item.unit}
              </div>
            </button>
          ))
        )}
      </div>

      {/* Add Custom Item + Vendor-Based Category Modal */}
      {customOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15, 23, 42, 0.5)' }}
          onClick={() => setCustomOpen(false)}
        >
          <div className="card w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-4 pb-3 border-b" style={{ borderColor: 'var(--border)' }}>
              <div>
                <h3 className="section-title">Add Item &amp; Category for {selectedVendor || 'Order'}</h3>
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                  Add a new item (e.g. vegetables) and create a new category on the spot
                </p>
              </div>
              <button type="button" className="btn-ghost" onClick={() => setCustomOpen(false)}>
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="label-text block mb-1">Item Name *</label>
                <input
                  className="input-field"
                  value={customForm.name}
                  onChange={(e) => setCustomForm({ ...customForm, name: e.target.value })}
                  placeholder="e.g. Fresh Coriander / Baby Carrots"
                />
              </div>

              <div>
                <label className="label-text block mb-1">Category *</label>
                <select
                  className="input-field mb-2"
                  value={customForm.categoryName}
                  onChange={(e) => setCustomForm({ ...customForm, categoryName: e.target.value })}
                >
                  {Array.from(
                    new Set([
                      ...storeCategories.map((c) => c.name),
                      'Fresh Vegetables',
                      'Dry Goods',
                      'Dairy',
                      'Packaging',
                      ...(customForm.categoryName ? [customForm.categoryName] : []),
                    ])
                  )
                    .sort()
                    .map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                </select>

                <div className="flex gap-2">
                  <input
                    className="input-field flex-1"
                    placeholder="Or type a missing category name..."
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-secondary shrink-0"
                    disabled={creatingCat || !newCatName.trim()}
                    onClick={() => void handleAddInlineCategory()}
                  >
                    <Tag size={13} /> {creatingCat ? 'Adding...' : 'Add Category'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text block mb-1">Unit</label>
                  <select
                    className="input-field"
                    value={customForm.unit}
                    onChange={(e) => setCustomForm({ ...customForm, unit: e.target.value })}
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-text block mb-1">Unit Cost (£)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    className="input-field"
                    value={customForm.unitCost}
                    onChange={(e) => setCustomForm({ ...customForm, unitCost: Number(e.target.value) })}
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={customForm.saveToCatalog}
                  onChange={(e) => setCustomForm({ ...customForm, saveToCatalog: e.target.checked })}
                />
                Save item &amp; category under {selectedVendor || 'catalogue'} (uncheck for strict one-time order line only)
              </label>
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button type="button" className="btn-secondary" onClick={() => setCustomOpen(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={savingCustom}
                onClick={() => void handleCreateCustomItem()}
              >
                <Plus size={14} /> {savingCustom ? 'Adding...' : 'Add to Order'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
