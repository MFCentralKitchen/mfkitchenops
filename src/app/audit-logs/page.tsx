'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { History, Search, Download, RefreshCw, AlertTriangle, ShieldAlert, Info } from 'lucide-react';
import AppLayout from '@/components/AppLayout';
import { matchesScope, useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';

interface AuditRow {
  id: string;
  timestamp: string;
  user: string;
  userRole: string;
  action: string;
  module: string;
  entity: string;
  entityId: string;
  details: string;
  severity: 'info' | 'warning' | 'critical';
  restaurant: string;
}

export default function AuditLogsPage() {
  const { lockedRestaurant, selectedRestaurantId } = useAuth();
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/audit-logs?restaurantId=${encodeURIComponent(selectedRestaurantId || 'all')}`,
        { cache: 'no-store' }
      );
      if (!res.ok) throw new Error('Failed to fetch audit logs');
      const json = (await res.json()) as { logs?: AuditRow[] };
      setLogs(json.logs ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to load audit logs');
    } finally {
      setLoading(false);
    }
  }, [selectedRestaurantId]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  const modules = useMemo(
    () => Array.from(new Set(logs.map((l) => l.module))).sort(),
    [logs]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (lockedRestaurant && l.restaurant !== 'All' && l.restaurant !== 'Central Kitchen') {
        if (!matchesScope(lockedRestaurant, l.restaurant)) return false;
      }
      if (moduleFilter !== 'all' && l.module !== moduleFilter) return false;
      if (severityFilter !== 'all' && l.severity !== severityFilter) return false;
      if (!q) return true;
      return (
        l.action.toLowerCase().includes(q) ||
        l.entity.toLowerCase().includes(q) ||
        l.entityId.toLowerCase().includes(q) ||
        l.user.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q)
      );
    });
  }, [logs, lockedRestaurant, moduleFilter, severityFilter, search]);

  const criticalCount = filtered.filter((l) => l.severity === 'critical').length;
  const warningCount = filtered.filter((l) => l.severity === 'warning').length;

  const exportCsv = () => {
    const headers = ['Timestamp', 'User', 'Role', 'Module', 'Action', 'Entity', 'Restaurant', 'Severity', 'Details'];
    const lines = filtered.map((l) =>
      [l.timestamp, l.user, l.userRole, l.module, l.action, l.entity, l.restaurant, l.severity, l.details]
        .map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`)
        .join(',')
    );
    const blob = new Blob([[headers.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Audit trail exported');
  };

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <History size={22} style={{ color: 'var(--primary)' }} /> Live System Audit Logs
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Immutable activity trail across invoices, inventory mutations, recipes, purchase orders, batches &amp; wastage.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn-secondary" onClick={() => void fetchLogs()}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
          <button type="button" className="btn-primary" onClick={exportCsv}>
            <Download size={14} /> Export CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="metric-card">
          <p className="label-text">Total Events</p>
          <p className="metric-value">{filtered.length}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Warnings</p>
          <p className="metric-value" style={{ color: '#B45309' }}>{warningCount}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Critical / Deficit Events</p>
          <p className="metric-value" style={{ color: '#991B1B' }}>{criticalCount}</p>
        </div>
      </div>

      <div className="card mb-5">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="relative md:col-span-2">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
            <input
              type="text"
              className="input-field pl-9"
              placeholder="Search user, action, entity ID, details..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select className="input-field" value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)}>
            <option value="all">All Modules</option>
            {modules.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
          <select className="input-field" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)}>
            <option value="all">All Severities</option>
            <option value="info">Info</option>
            <option value="warning">Warning</option>
            <option value="critical">Critical</option>
          </select>
        </div>
      </div>

      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Severity</th>
                <th>Module &amp; Action</th>
                <th>User / Source</th>
                <th>Restaurant</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {loading && filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    Loading live audit events...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                    No audit events matched your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((row) => (
                  <tr key={row.id}>
                    <td style={{ fontSize: 12, whiteSpace: 'nowrap', fontFamily: 'monospace' }}>
                      {row.timestamp ? row.timestamp.replace('T', ' ').slice(0, 19) : '—'}
                    </td>
                    <td>
                      <span
                        className={`badge inline-flex items-center gap-1 ${
                          row.severity === 'critical'
                            ? 'badge-danger'
                            : row.severity === 'warning'
                            ? 'badge-warning'
                            : 'badge-info'
                        }`}
                      >
                        {row.severity === 'critical' ? <ShieldAlert size={11} /> : row.severity === 'warning' ? <AlertTriangle size={11} /> : <Info size={11} />}
                        {row.severity}
                      </span>
                    </td>
                    <td>
                      <p className="font-semibold" style={{ fontSize: 12.5 }}>{row.action}</p>
                      <p style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{row.module} · {row.entityId}</p>
                    </td>
                    <td>
                      <p className="font-medium" style={{ fontSize: 12.5 }}>{row.user}</p>
                      <p style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{row.userRole}</p>
                    </td>
                    <td><span className="badge badge-neutral">{row.restaurant}</span></td>
                    <td style={{ fontSize: 12.5, maxWidth: 340 }}>{row.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppLayout>
  );
}
