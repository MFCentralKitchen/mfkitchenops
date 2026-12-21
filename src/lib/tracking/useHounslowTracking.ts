'use client';

import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { HounslowTrackingSnapshot } from './types';

const clientCache = new Map<string, HounslowTrackingSnapshot>();
const inflightMap = new Map<string, Promise<HounslowTrackingSnapshot>>();

export function clearTrackingClientCache() {
  clientCache.clear();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('madrasops-tracking-invalidated'));
  }
}

async function fetchSnapshot(restaurantId: string, force = false): Promise<HounslowTrackingSnapshot> {
  const key = restaurantId || 'all';
  if (!force && clientCache.has(key)) {
    return clientCache.get(key)!;
  }
  if (!force && inflightMap.has(key)) {
    return inflightMap.get(key)!;
  }

  const params = new URLSearchParams({ restaurantId: key });
  if (force) params.set('refresh', '1');

  const req = fetch(`/api/tracking?${params.toString()}`, {
    cache: 'no-store',
  })
    .then(async (res) => {
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `Tracking API failed (${res.status})`);
      }
      const data = (await res.json()) as HounslowTrackingSnapshot;
      clientCache.set(key, data);
      return data;
    })
    .finally(() => {
      inflightMap.delete(key);
    });

  inflightMap.set(key, req);
  return req;
}

export function useHounslowTracking() {
  const { selectedRestaurantId, ready } = useAuth();
  const scopeKey = selectedRestaurantId || 'all';

  const [data, setData] = useState<HounslowTrackingSnapshot | null>(
    () => clientCache.get(scopeKey) ?? null
  );
  const [loading, setLoading] = useState<boolean>(!clientCache.has(scopeKey));
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (force = false) => {
      setLoading(true);
      setError(null);
      try {
        const snapshot = await fetchSnapshot(scopeKey, force);
        setData(snapshot);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load tracking data');
      } finally {
        setLoading(false);
      }
    },
    [scopeKey]
  );

  useEffect(() => {
    if (!ready) return;
    const cached = clientCache.get(scopeKey);
    if (cached) {
      setData(cached);
      setLoading(false);
    } else {
      void load(false);
    }
    const onInvalidated = () => {
      void load(true);
    };
    window.addEventListener('madrasops-tracking-invalidated', onInvalidated);
    return () => {
      window.removeEventListener('madrasops-tracking-invalidated', onInvalidated);
    };
  }, [ready, scopeKey, load]);

  const refresh = useCallback(() => load(true), [load]);

  return { data, loading, error, refresh, selectedRestaurantId: scopeKey };
}

export const useTracking = useHounslowTracking;
