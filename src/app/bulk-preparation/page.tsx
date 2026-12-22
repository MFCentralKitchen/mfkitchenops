'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Flame, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '@/components/AppLayout';
import { useAuth } from '@/contexts/AuthContext';
import { useHounslowTracking, clearTrackingClientCache } from '@/lib/tracking/useHounslowTracking';
import {
  PREP_CATEGORIES,
  PrepAuditEntry,
  PrepBatchEvent,
  PrepProductionBatch,
  PreparationMaster,
} from '@/lib/tracking/bulkPrepTypes';
import PrepMasterPanel from './components/PrepMasterPanel';
import ProductionPanel from './components/ProductionPanel';
import PreparedInventoryPanel from './components/PreparedInventoryPanel';

type Tab = 'master' | 'production' | 'prepared' | 'audit';

export default function BulkPreparationPage() {
  const { user, selectedRestaurantId } = useAuth();
  const { data: trackingData, refresh: refreshTracking } = useHounslowTracking();

  const [tab, setTab] = useState<Tab>('master');
  const [preps, setPreps] = useState<PreparationMaster[]>([]);
  const [prepCategories, setPrepCategories] = useState<string[]>(PREP_CATEGORIES);
  const [batches, setBatches] = useState<PrepProductionBatch[]>([]);
  const [events, setEvents] = useState<PrepBatchEvent[]>([]);
  const [audit, setAudit] = useState<PrepAuditEntry[]>([]);
  const [loadingPrep, setLoadingPrep] = useState(true);

  const restaurantId = trackingData?.restaurant?.id || selectedRestaurantId || 'siwJnQooDjEYtCJ7elZT';
  const restaurantName = trackingData?.restaurant?.name || user?.restaurant || 'Madras Flavours Hounslow';
  const byName = user?.name || user?.email || 'Chef';
  const canApprove =
    user?.roleKey === 'superadmin' ||
    user?.roleKey === 'kitchen_admin' ||
    user?.roleKey === 'restaurant_manager';

  const loadBulkPrep = useCallback(async () => {
    setLoadingPrep(true);
    try {
      const qs = restaurantId && restaurantId !== 'all' ? `?restaurantId=${encodeURIComponent(restaurantId)}` : '';
      const res = await fetch(`/api/bulk-prep${qs}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Failed to load Bulk Preparation data');
      const json = (await res.json()) as {
        preps?: PreparationMaster[];
        prepCategories?: string[];
        batches?: PrepProductionBatch[];
        events?: PrepBatchEvent[];
        audit?: PrepAuditEntry[];
      };
      setPreps(json.preps ?? []);
      setPrepCategories(
        json.prepCategories && json.prepCategories.length > 0 ? json.prepCategories : PREP_CATEGORIES
      );
      setBatches(json.batches ?? []);
      setEvents(json.events ?? []);
      setAudit(json.audit ?? []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unable to load bulk preparation');
    } finally {
      setLoadingPrep(false);
    }
  }, [restaurantId]);

  useEffect(() => {
    void loadBulkPrep();
  }, [loadBulkPrep]);

  const handleSavePrep = async (prep: PreparationMaster, auditDetail: string) => {
    const res = await fetch('/api/bulk-prep', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prep, auditDetail }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      toast.error(err.error || 'Failed to save preparation');
      throw new Error(err.error || 'Save failed');
    }
    await loadBulkPrep();
  };

  const handleAddPrepCategory = async (categoryName: string) => {
    const res = await fetch('/api/bulk-prep', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'category',
        categoryName,
        restaurantId,
        restaurantName,
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      toast.error(err.error || 'Failed to add category');
      throw new Error(err.error || 'Category add failed');
    }
    await loadBulkPrep();
  };

  const handleProductionOrEventSynced = async () => {
    clearTrackingClientCache();
    await Promise.all([loadBulkPrep(), refreshTracking()]);
  };

  const inventory = trackingData?.inventory ?? [];
  const tabs: [Tab, string][] = [
    ['master', `Preparation Master (${preps.length})`],
    ['production', `Production (${batches.length})`],
    ['prepared', 'Prepared Inventory'],
    ['audit', `Audit Trail (${audit.length})`],
  ];

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <Flame size={22} style={{ color: 'var(--primary)' }} /> Bulk Preparation · {restaurantName}
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Current Inventory (FIFO batches) &rarr; Preparation Master &rarr; Production (Julian batch ID) &rarr; Prepared Inventory &amp; Audit Trail
          </p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => void handleProductionOrEventSynced()}
        >
          <RefreshCw size={14} className={loadingPrep ? 'animate-spin' : ''} /> Sync Live Data
        </button>
      </div>

      <div className="flex gap-2 mb-5 flex-wrap">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={tab === k ? 'btn-primary' : 'btn-secondary'}
            style={{ padding: '8px 14px' }}
            onClick={() => setTab(k)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'master' && (
        <PrepMasterPanel
          preps={preps}
          prepCategories={prepCategories}
          batches={batches}
          inventory={inventory}
          restaurantId={restaurantId}
          restaurantName={restaurantName}
          byName={byName}
          onSavePrep={handleSavePrep}
          onAddCategory={handleAddPrepCategory}
        />
      )}

      {tab === 'production' && (
        <ProductionPanel
          preps={preps}
          batches={batches}
          events={events}
          inventory={inventory}
          restaurantId={restaurantId}
          restaurantName={restaurantName}
          byName={byName}
          canApprove={canApprove}
          onProduced={handleProductionOrEventSynced}
        />
      )}

      {tab === 'prepared' && (
        <PreparedInventoryPanel
          batches={batches}
          events={events}
          onRecorded={handleProductionOrEventSynced}
        />
      )}

      {tab === 'audit' && (
        <div className="card p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>User</th>
                  <th>Batch / Ref</th>
                  <th>Change / Movement</th>
                </tr>
              </thead>
              <tbody>
                {audit.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="text-center py-8" style={{ fontSize: 12.5, color: 'var(--muted-foreground)' }}>
                      No bulk preparation activity recorded yet.
                    </td>
                  </tr>
                ) : (
                  audit.map((a) => (
                    <tr key={a.id}>
                      <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                        {a.at.slice(0, 16).replace('T', ' ')}
                      </td>
                      <td style={{ fontSize: 12 }}>{a.by}</td>
                      <td className="font-mono font-semibold" style={{ fontSize: 12 }}>
                        {a.ref}
                      </td>
                      <td style={{ fontSize: 12.5 }}>{a.detail}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AppLayout>
  );
}
