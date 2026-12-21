'use client';

import React, { useEffect, useState } from 'react';
import {
  Settings,
  Save,
  Building2,
  MapPin,
  Bell,
  Shield,
  Database,
  Check,
  Palette,
  RefreshCw,
} from 'lucide-react';
import AppLayout from '@/components/AppLayout';
import { useAuth, matchesScope } from '@/contexts/AuthContext';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';
import { toast } from 'sonner';

interface SystemSettings {
  businessName: string;
  country: string;
  currency: string;
  timezone: string;
  dateFormat: string;
  vatNumber: string;
  consumptionRule: string;
  criticalAlertDays: number;
  warningAlertDays: number;
  infoAlertDays: number;
  defaultVatRate: number;
}

const DEFAULT_SETTINGS: SystemSettings = {
  businessName: 'Madras Flavours Kitchens',
  country: 'United Kingdom',
  currency: 'GBP (£)',
  timezone: 'Europe/London (GMT/BST)',
  dateFormat: 'DD/MM/YYYY',
  vatNumber: '',
  consumptionRule: 'FEFO (First Expired, First Out)',
  criticalAlertDays: 1,
  warningAlertDays: 3,
  infoAlertDays: 7,
  defaultVatRate: 20,
};

export default function SettingsPage() {
  const { user, lockedRestaurant } = useAuth();
  const { data, loading, refresh } = useHounslowTracking();
  const [activeTab, setActiveTab] = useState('general');
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch('/api/settings', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { settings?: Partial<SystemSettings> } | null) => {
        if (json?.settings) setSettings((prev) => ({ ...prev, ...json.settings }));
      })
      .catch(() => undefined);
  }, []);

  const locations = (data?.restaurants ?? []).filter((r) => matchesScope(lockedRestaurant, r.name));

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      if (!res.ok) throw new Error('Failed to save settings');
      toast.success('System settings saved to Central Kitchen configuration');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save settings');
    } finally {
      setSaving(false);
    }
  };

  const tabs = [
    { id: 'general', label: 'General & Organization', icon: <Building2 size={15} /> },
    { id: 'locations', label: 'Kitchen Locations', icon: <MapPin size={15} /> },
    { id: 'notifications', label: 'Alerts & Notifications', icon: <Bell size={15} /> },
    { id: 'security', label: 'Security & Roles', icon: <Shield size={15} /> },
    { id: 'data', label: 'Data & Firestore Sync', icon: <Database size={15} /> },
    { id: 'appearance', label: 'Theme & Display', icon: <Palette size={15} /> },
  ];

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title flex items-center gap-2">
            <Settings size={22} style={{ color: 'var(--primary)' }} /> System Settings
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Configure organization profile, FEFO rules, expiry thresholds, and view connected kitchen locations.
          </p>
        </div>
        <button type="button" onClick={handleSave} disabled={saving} className="btn-primary">
          {saving ? <RefreshCw size={14} className="animate-spin" /> : <Save size={14} />}
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        <div className="card p-3 h-fit space-y-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left transition-colors"
              style={{
                backgroundColor: activeTab === tab.id ? '#FEF2F2' : 'transparent',
                color: activeTab === tab.id ? 'var(--primary)' : 'var(--foreground)',
                fontWeight: activeTab === tab.id ? 600 : 500,
                fontSize: 13.5,
              }}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        <div className="lg:col-span-3 space-y-6">
          {activeTab === 'general' && (
            <div className="card">
              <h2 className="section-title mb-4">Organization Profile &amp; Stock Policy</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="label-text block mb-1.5">Company / Organization Name</label>
                  <input
                    type="text"
                    className="input-field"
                    value={settings.businessName}
                    onChange={(e) => setSettings({ ...settings, businessName: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label-text block mb-1.5">Country &amp; Currency</label>
                  <input
                    type="text"
                    className="input-field"
                    value={settings.currency}
                    onChange={(e) => setSettings({ ...settings, currency: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label-text block mb-1.5">Operating Timezone</label>
                  <select
                    className="input-field"
                    value={settings.timezone}
                    onChange={(e) => setSettings({ ...settings, timezone: e.target.value })}
                  >
                    <option value="Europe/London (GMT/BST)">Europe/London (GMT/BST)</option>
                    <option value="UTC">UTC</option>
                  </select>
                </div>
                <div>
                  <label className="label-text block mb-1.5">Default VAT Rate (%)</label>
                  <input
                    type="number"
                    className="input-field"
                    value={settings.defaultVatRate}
                    onChange={(e) => setSettings({ ...settings, defaultVatRate: Number(e.target.value) || 0 })}
                  />
                </div>
                <div>
                  <label className="label-text block mb-1.5">Consumption Rule</label>
                  <select
                    className="input-field"
                    value={settings.consumptionRule}
                    onChange={(e) => setSettings({ ...settings, consumptionRule: e.target.value })}
                  >
                    <option value="FEFO (First Expired, First Out)">FEFO (First Expired, First Out)</option>
                    <option value="FIFO (First In, First Out)">FIFO (First In, First Out)</option>
                  </select>
                </div>
                <div>
                  <label className="label-text block mb-1.5">VAT Registration Number</label>
                  <input
                    type="text"
                    className="input-field"
                    placeholder="GB ..."
                    value={settings.vatNumber}
                    onChange={(e) => setSettings({ ...settings, vatNumber: e.target.value })}
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'locations' && (
            <div className="card p-0 overflow-hidden">
              <div className="px-5 py-4 border-b flex items-center justify-between" style={{ borderColor: 'var(--border)' }}>
                <div>
                  <h2 className="section-title">Connected Kitchen Locations</h2>
                  <p style={{ fontSize: 12.5, color: 'var(--muted-foreground)' }}>
                    Live outlets synced from Central Kitchen users &amp; storefronts
                  </p>
                </div>
                <button type="button" className="btn-secondary" onClick={() => void refresh()}>
                  <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Sync
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Restaurant</th>
                      <th>Contact</th>
                      <th>Email</th>
                      <th>Type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {locations.map((loc) => (
                      <tr key={loc.id}>
                        <td className="font-semibold">{loc.name}</td>
                        <td>{loc.contactName || '—'}</td>
                        <td style={{ fontSize: 12.5 }}>{loc.email || '—'}</td>
                        <td>
                          <span className={`badge ${loc.isCentralKitchen ? 'badge-info' : 'badge-success'}`}>
                            {loc.isCentralKitchen ? 'Central Kitchen' : 'Storefront'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'notifications' && (
            <div className="card">
              <h2 className="section-title mb-4">Expiry &amp; Stock Alert Thresholds</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="label-text block mb-1.5">Critical Expiry (Days)</label>
                  <input
                    type="number"
                    className="input-field"
                    value={settings.criticalAlertDays}
                    onChange={(e) => setSettings({ ...settings, criticalAlertDays: Number(e.target.value) || 0 })}
                  />
                </div>
                <div>
                  <label className="label-text block mb-1.5">Warning Expiry (Days)</label>
                  <input
                    type="number"
                    className="input-field"
                    value={settings.warningAlertDays}
                    onChange={(e) => setSettings({ ...settings, warningAlertDays: Number(e.target.value) || 0 })}
                  />
                </div>
                <div>
                  <label className="label-text block mb-1.5">Info Expiry (Days)</label>
                  <input
                    type="number"
                    className="input-field"
                    value={settings.infoAlertDays}
                    onChange={(e) => setSettings({ ...settings, infoAlertDays: Number(e.target.value) || 0 })}
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'security' && (
            <div className="card">
              <h2 className="section-title mb-3">Active Session &amp; Access Scope</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                <div className="p-3 rounded-lg" style={{ backgroundColor: '#F9FAFB', border: '1px solid var(--border)' }}>
                  <p className="label-text">Signed-In User</p>
                  <p className="font-semibold mt-1">{user?.name} ({user?.email})</p>
                </div>
                <div className="p-3 rounded-lg" style={{ backgroundColor: '#F9FAFB', border: '1px solid var(--border)' }}>
                  <p className="label-text">Role &amp; Restaurant Scope</p>
                  <p className="font-semibold mt-1">
                    {user?.role} · {lockedRestaurant || 'All Restaurants'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'data' && (
            <div className="card">
              <h2 className="section-title mb-3">Live Central Kitchen Data Pipeline</h2>
              <div className="flex items-center justify-between p-3 rounded-lg" style={{ backgroundColor: '#ECFDF5', border: '1px solid #A7F3D0' }}>
                <div>
                  <p className="font-semibold text-sm" style={{ color: '#065F46' }}>Firestore REST API Active</p>
                  <p className="text-xs" style={{ color: '#047857' }}>
                    {data?.orders.length ?? 0} orders · {data?.batches.length ?? 0} batches · {data?.inventory.length ?? 0} inventory SKUs
                  </p>
                </div>
                <span className="badge badge-success inline-flex items-center gap-1"><Check size={12} /> Synced</span>
              </div>
            </div>
          )}

          {activeTab === 'appearance' && (
            <div className="card">
              <h2 className="section-title mb-2">Brand Theme</h2>
              <p style={{ fontSize: 13, color: 'var(--muted-foreground)' }}>
                MadrasOps uses the Madras Flavours crimson kitchen visual palette (`#991B22` primary) with dense tabular views.
              </p>
            </div>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
