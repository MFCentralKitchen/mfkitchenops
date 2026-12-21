'use client';

import React, { useMemo, useState } from 'react';
import { Search, Plus, X, Tag, PackagePlus, Edit3, Trash2, Settings2 } from 'lucide-react';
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

  // Add / Edit Custom Item & Category modal
  const [customOpen, setCustomOpen] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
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

  // Manage Custom Categories modal
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [editingCatVendor, setEditingCatVendor] = useState('');
  const [savingCat, setSavingCat] = useState(false);

  const storeCategories = data?.storeCategories ?? [];
  const opsCategories = data?.opsCategories ?? [];

  const liveCatalogue = useMemo<CatalogueItem[]>(() => {
    const items: CatalogueItem[] = [];
    const seen = new Set<string>();

    for (const inv of data?.inventory ?? []) {
      const sku = inv.sku || inv.id;
      if (!sku || seen.has(sku)) continue;
      seen.add(sku);
      items.push({
        sku,
        itemId: inv.storefrontItemId || inv.ckItemId || inv.id,
        name: inv.name,
        category: inv.category || 'Restaurant Stock',
        vendor: inv.vendor,
        unit: inv.unit || inv.baseUnitType || 'kg',
        unitCost: inv.costPerUnit > 0 ? inv.costPerUnit : inv.sellingPrice,
        opsOnly: inv.opsOnly,
      });
    }

    for (const menu of data?.menuCatalog ?? []) {
      const sku = menu.sku || menu.id;
      if (!sku || seen.has(sku)) continue;
      seen.add(sku);
      items.push({
        sku,
        itemId: menu.id,
        name: menu.title,
        category: menu.category || 'Storefront Menu',
        vendor: menu.vendor,
        unit: menu.units || 'kg',
        unitCost: menu.price,
        opsOnly: menu.opsOnly,
      });
    }

    return items.sort((a, b) => a.name.localeCompare(b.name));
  }, [data?.inventory, data?.menuCatalog]);

  // Categories filtered dynamically when vendorOnly is active
  const categories = useMemo(() => {
    const vNorm = (selectedVendor ?? '').trim().toLowerCase();
    if (vendorOnly && vNorm) {
      const vendorItemCats = liveCatalogue
        .filter((i) => (i.vendor ?? '').trim().toLowerCase() === vNorm)
        .map((i) => i.category);
      const vendorCustomCats = opsCategories
        .filter((c) => !c.vendor || c.vendor.trim().toLowerCase() === vNorm)
        .map((c) => c.name);
      return ['All', ...Array.from(new Set([...vendorItemCats, ...vendorCustomCats])).sort()];
    }
    return [
      'All',
      ...Array.from(
        new Set([...liveCatalogue.map((i) => i.category), ...storeCategories.map((c) => c.name)])
      ).sort(),
    ];
  }, [liveCatalogue, storeCategories, opsCategories, vendorOnly, selectedVendor]);

  const activeOpsCategory = useMemo(
    () =>
      category !== 'All'
        ? opsCategories.find((c) => c.name.toLowerCase() === category.toLowerCase()) ?? null
        : null,
    [opsCategories, category]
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
        body: JSON.stringify({ category: clean, vendor: selectedVendor || '' }),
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

  const handleSaveCustomItem = async () => {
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
      if (editingItemId) {
        const res = await fetch(`/api/inventory/${encodeURIComponent(editingItemId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: name,
            vendor: selectedVendor || 'Madras Flavours',
            categoryId: chosenCatId || '',
            categoryName: chosenCatName,
            units: customForm.unit,
            price: Number(customForm.unitCost) || 0,
          }),
        });
        if (!res.ok) throw new Error('Failed to update item');
        await refresh();
        toast.success(`Updated "${name}"`);
        setCustomOpen(false);
        setEditingItemId(null);
        return;
      }

      let persistedSku = `CUSTOM-${Date.now().toString(36).toUpperCase()}`;
      let persistedItemId = persistedSku;

      if (customForm.saveToCatalog) {
        if (!chosenCatId && chosenCatName && chosenCatName !== 'General') {
          const catRes = await fetch('/api/categories', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ category: chosenCatName, vendor: selectedVendor || '' }),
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
        opsOnly: true,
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
      toast.error(e instanceof Error ? e.message : 'Unable to save item');
    } finally {
      setSavingCustom(false);
    }
  };

  const handleDeleteCustomItem = async (e: React.MouseEvent, item: CatalogueItem) => {
    e.stopPropagation();
    if (!item.itemId) return;
    try {
      const res = await fetch(`/api/inventory/${encodeURIComponent(item.itemId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Failed to delete item');
      await refresh();
      toast.success(`Deleted "${item.name}"`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to delete item');
    }
  };

  const handleRenameCategory = async (catId: string, name: string, catVendor?: string) => {
    if (!name.trim()) return;
    setSavingCat(true);
    try {
      const res = await fetch(`/api/categories/${encodeURIComponent(catId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: name.trim(), vendor: catVendor }),
      });
      if (!res.ok) throw new Error('Update failed');
      await refresh();
      if (activeOpsCategory?.id === catId) setCategory(name.trim());
      setEditingCatId(null);
      toast.success(`Category renamed to "${name.trim()}"`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update category');
    } finally {
      setSavingCat(false);
    }
  };

  const handleDeleteCategory = async (catId: string, catName: string) => {
    setSavingCat(true);
    try {
      const res = await fetch(`/api/categories/${encodeURIComponent(catId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Delete failed');
      await refresh();
      if (category === catName) setCategory('All');
      toast.success(`Deleted category "${catName}"`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete category');
    } finally {
      setSavingCat(false);
    }
  };

  return (
    <div>
      {/* Category Pills + Action Buttons */}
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
        <div className="flex items-center gap-2 shrink-0">
          {activeOpsCategory && (
            <>
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => {
                  setEditingCatId(activeOpsCategory.id);
                  setEditingCatName(activeOpsCategory.name);
                  setEditingCatVendor(activeOpsCategory.vendor || selectedVendor || '');
                  setCatManagerOpen(true);
                }}
              >
                <Edit3 size={12} /> Edit {activeOpsCategory.name}
              </button>
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: '5px 10px', fontSize: 12, color: '#991B1B' }}
                disabled={savingCat}
                onClick={() => void handleDeleteCategory(activeOpsCategory.id, activeOpsCategory.name)}
              >
                <Trash2 size={12} /> Delete
              </button>
            </>
          )}
          <button
            type="button"
            className="btn-secondary"
            style={{ padding: '6px 11px', fontSize: 12 }}
            onClick={() => setCatManagerOpen(true)}
          >
            <Settings2 size={13} /> Categories ({opsCategories.length})
          </button>
          <button
            type="button"
            className="btn-primary"
            style={{ padding: '6px 12px', fontSize: 12 }}
            onClick={() => {
              setEditingItemId(null);
              setCustomForm({
                name: '',
                categoryName:
                  category !== 'All' ? category : storeCategories[0]?.name || 'Fresh Vegetables',
                categoryId: '',
                unit: 'kg',
                unitCost: 0,
                saveToCatalog: true,
              });
              setCustomOpen(true);
            }}
          >
            <PackagePlus size={14} /> Add Custom Item / Category
          </button>
        </div>
      </div>

      {/* Search + Vendor Filter Toggle */}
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
          <label
            className="flex items-center gap-2 text-xs font-semibold cursor-pointer px-3 py-2 rounded-lg border"
            style={{
              borderColor: vendorOnly ? 'var(--primary)' : 'var(--border)',
              background: vendorOnly ? '#FEF2F2' : 'var(--card)',
              color: vendorOnly ? 'var(--primary)' : 'var(--foreground)',
            }}
          >
            <input
              type="checkbox"
              checked={vendorOnly}
              onChange={(e) => {
                setVendorOnly(e.target.checked);
                setCategory('All');
              }}
            />
            Filter by {selectedVendor} (Vendor &amp; Categories)
          </label>
        )}
      </div>

      {/* Item Grid */}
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
                setEditingItemId(null);
                setCustomForm({
                  name: search.trim(),
                  categoryName: category !== 'All' ? category : 'Fresh Vegetables',
                  categoryId: '',
                  unit: 'kg',
                  unitCost: 0,
                  saveToCatalog: true,
                });
                setCustomOpen(true);
              }}
            >
              + Add &ldquo;{search.trim() || 'New Item'}&rdquo; under {selectedVendor || 'vendor'}
            </button>
          </div>
        ) : (
          results.slice(0, 60).map((item) => (
            <div
              key={item.sku}
              onClick={() => onPick(item)}
              className="text-left rounded-lg border transition-colors relative"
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
                <div className="flex items-center gap-1 shrink-0">
                  {item.opsOnly && item.itemId && (
                    <>
                      <button
                        type="button"
                        className="btn-ghost p-0.5"
                        title="Edit item"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingItemId(item.itemId!);
                          setCustomForm({
                            name: item.name,
                            categoryName: item.category,
                            categoryId: '',
                            unit: item.unit,
                            unitCost: item.unitCost,
                            saveToCatalog: true,
                          });
                          setCustomOpen(true);
                        }}
                      >
                        <Edit3 size={12} />
                      </button>
                      <button
                        type="button"
                        className="btn-ghost p-0.5"
                        style={{ color: '#991B1B' }}
                        title="Delete item"
                        onClick={(e) => void handleDeleteCustomItem(e, item)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </>
                  )}
                  <Plus size={14} style={{ color: 'var(--primary)' }} />
                </div>
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                {item.sku} · {item.category} · £{item.unitCost.toFixed(2)}/{item.unit}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Add / Edit Custom Item Modal */}
      {customOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15, 23, 42, 0.5)' }}
          onClick={() => {
            setCustomOpen(false);
            setEditingItemId(null);
          }}
        >
          <div className="card w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-4 pb-3 border-b" style={{ borderColor: 'var(--border)' }}>
              <div>
                <h3 className="section-title">
                  {editingItemId ? `Edit Item (${selectedVendor || 'Custom'})` : `Add Item & Category for ${selectedVendor || 'Order'}`}
                </h3>
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                  Saved inside MadrasOps only — never modifies MF-kitchen-web
                </p>
              </div>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setCustomOpen(false);
                  setEditingItemId(null);
                }}
              >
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

              {!editingItemId && (
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={customForm.saveToCatalog}
                    onChange={(e) => setCustomForm({ ...customForm, saveToCatalog: e.target.checked })}
                  />
                  Save item &amp; category under {selectedVendor || 'catalogue'} (uncheck for strict one-time order line only)
                </label>
              )}
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setCustomOpen(false);
                  setEditingItemId(null);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={savingCustom}
                onClick={() => void handleSaveCustomItem()}
              >
                <Plus size={14} /> {savingCustom ? 'Saving...' : editingItemId ? 'Save Changes' : 'Add to Order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manage Custom MadrasOps Categories Modal (Edit / Delete / Filter by Vendor) */}
      {catManagerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15, 23, 42, 0.5)' }}
          onClick={() => setCatManagerOpen(false)}
        >
          <div className="card w-full max-w-lg max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4 pb-3 border-b" style={{ borderColor: 'var(--border)' }}>
              <div>
                <h3 className="section-title">Manage Custom Categories</h3>
                <p style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>
                  Edit or delete MadrasOps categories (never modifies MF-kitchen-web)
                </p>
              </div>
              <button type="button" className="btn-ghost" onClick={() => setCatManagerOpen(false)}>
                <X size={16} />
              </button>
            </div>

            <div className="flex gap-2 mb-4">
              <input
                type="text"
                className="input-field flex-1"
                placeholder={`New category for ${selectedVendor || 'MadrasOps'}...`}
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
              />
              <button
                type="button"
                className="btn-primary shrink-0"
                disabled={creatingCat || !newCatName.trim()}
                onClick={() => void handleAddInlineCategory()}
              >
                <Plus size={14} /> Add
              </button>
            </div>

            <div className="space-y-2">
              {opsCategories.length === 0 ? (
                <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)' }}>
                  No custom MadrasOps categories created yet. Add one above!
                </p>
              ) : (
                opsCategories.map((cat) => (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg"
                    style={{ border: '1px solid var(--border)', backgroundColor: '#F9FAFB' }}
                  >
                    {editingCatId === cat.id ? (
                      <div className="flex-1 grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          className="input-field"
                          value={editingCatName}
                          onChange={(e) => setEditingCatName(e.target.value)}
                          placeholder="Category name"
                        />
                        <input
                          type="text"
                          className="input-field"
                          value={editingCatVendor}
                          onChange={(e) => setEditingCatVendor(e.target.value)}
                          placeholder="Vendor (optional)"
                        />
                      </div>
                    ) : (
                      <div>
                        <span className="font-medium text-sm">{cat.name}</span>
                        {cat.vendor && (
                          <span className="ml-2 badge badge-neutral" style={{ fontSize: 10.5 }}>
                            {cat.vendor}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="flex items-center gap-1 shrink-0">
                      {editingCatId === cat.id ? (
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          disabled={savingCat}
                          onClick={() => void handleRenameCategory(cat.id, editingCatName, editingCatVendor)}
                        >
                          Save
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-ghost p-1.5"
                          onClick={() => {
                            setEditingCatId(cat.id);
                            setEditingCatName(cat.name);
                            setEditingCatVendor(cat.vendor || selectedVendor || '');
                          }}
                          title="Edit category"
                        >
                          <Edit3 size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-ghost p-1.5"
                        style={{ color: '#991B1B' }}
                        disabled={savingCat}
                        onClick={() => void handleDeleteCategory(cat.id, cat.name)}
                        title="Delete category"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
