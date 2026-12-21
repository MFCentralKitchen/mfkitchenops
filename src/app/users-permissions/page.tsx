'use client';

import React, { useEffect, useMemo, useState } from 'react';
import AppLayout from '@/components/AppLayout';
import { Search, CheckCircle, XCircle, RefreshCw } from 'lucide-react';

interface LiveUserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  location: string;
  status: 'active' | 'inactive';
  source: string;
}

const roles = [
  {
    name: 'SaaS Super Admin',
    permissions: ['All modules', 'All restaurants + location switcher', 'Invoices & Consolidated Invoices', 'Recipe create/edit', 'Users & Settings'],
    color: '#991B1B',
  },
  {
    name: 'Central Kitchen Manager',
    permissions: ['All restaurants view', 'Production Batches & Dispatch', 'Inventory & Recipes', 'Invoices & Batch Genealogy'],
    color: '#168447',
  },
  {
    name: 'Central Kitchen Staff',
    permissions: ['Production Batches', 'Inventory', 'Wastage', 'Recipe Costing', 'Batch Genealogy'],
    color: '#166534',
  },
  {
    name: 'Restaurant Manager',
    permissions: ['Locked to assigned restaurant', 'Orders & Goods Received', 'Invoices & Consolidated Invoices', 'Inventory, Wastage, Product Journey'],
    color: '#0EA5E9',
  },
];

export default function UsersPermissionsPage() {
  const [usersData, setUsersData] = useState<LiveUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [activeTab, setActiveTab] = useState<'users' | 'roles'>('users');

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/users', { cache: 'no-store' });
      if (res.ok) {
        const body = (await res.json()) as { users?: LiveUserRow[] };
        setUsersData(body.users ?? []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchUsers();
  }, []);

  const allRoles = useMemo(
    () => ['All', ...Array.from(new Set(usersData.map((u) => u.role)))],
    [usersData]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return usersData.filter((u) => {
      const matchSearch =
        !q ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.location.toLowerCase().includes(q);
      const matchRole = roleFilter === 'All' || u.role === roleFilter;
      return matchSearch && matchRole;
    });
  }, [usersData, search, roleFilter]);

  return (
    <AppLayout>
      <div className="flex items-start justify-between mb-6 flex-wrap gap-4">
        <div>
          <h1 className="page-title">Users &amp; Permissions</h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
            Live restaurant accounts, Central Kitchen logins, and role-based access rules
          </p>
        </div>
        <button className="btn-secondary" style={{ padding: '8px 12px' }} onClick={() => void fetchUsers()}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="metric-card">
          <p className="label-text">Total Accounts</p>
          <p className="metric-value">{usersData.length}</p>
        </div>
        <div className="metric-card">
          <p className="label-text">Active</p>
          <p className="metric-value" style={{ color: '#166534' }}>
            {usersData.filter((u) => u.status === 'active').length}
          </p>
        </div>
        <div className="metric-card">
          <p className="label-text">Restaurant Accounts</p>
          <p className="metric-value" style={{ color: '#1E40AF' }}>
            {usersData.filter((u) => u.role === 'Restaurant Manager').length}
          </p>
        </div>
        <div className="metric-card">
          <p className="label-text">Roles Defined</p>
          <p className="metric-value">{roles.length}</p>
        </div>
      </div>

      {/* Tabs */}
      <div
        className="flex gap-1 mb-5 p-1 rounded-lg"
        style={{ background: 'var(--card)', width: 'fit-content', border: '1px solid var(--border)' }}
      >
        {(['users', 'roles'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            style={{
              padding: '7px 18px',
              borderRadius: 6,
              fontSize: 13,
              fontWeight: 600,
              border: 'none',
              cursor: 'pointer',
              background: activeTab === tab ? 'var(--primary)' : 'transparent',
              color: activeTab === tab ? 'white' : 'var(--muted-foreground)',
              textTransform: 'capitalize',
            }}
          >
            {tab === 'users' ? 'Users' : 'Roles & Permissions'}
          </button>
        ))}
      </div>

      {activeTab === 'users' && (
        <>
          <div className="card mb-5 flex flex-wrap gap-3 items-center">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--muted-foreground)' }} />
              <input
                className="input-field pl-9"
                placeholder="Search by name, email, or restaurant..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className="input-field"
              style={{ width: 220 }}
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              {allRoles.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </div>

          <div className="card p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Role</th>
                    <th>Restaurant / Scope</th>
                    <th>Source</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && usersData.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center py-8" style={{ color: 'var(--muted-foreground)' }}>
                        Loading accounts…
                      </td>
                    </tr>
                  ) : (
                    filtered.map((user) => (
                      <tr key={user.id}>
                        <td>
                          <div style={{ fontSize: 13, fontWeight: 600 }}>{user.name}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--muted-foreground)' }}>{user.email}</div>
                        </td>
                        <td style={{ fontSize: 12.5 }}>{user.role}</td>
                        <td style={{ fontSize: 12.5, fontWeight: 500 }}>{user.location}</td>
                        <td style={{ fontSize: 12, color: 'var(--muted-foreground)' }}>{user.source}</td>
                        <td>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '2px 8px',
                              borderRadius: 4,
                              fontSize: 11,
                              fontWeight: 600,
                              background: user.status === 'active' ? '#DCFCE7' : '#F3F4F6',
                              color: user.status === 'active' ? '#166534' : '#6B7280',
                              textTransform: 'capitalize',
                            }}
                          >
                            {user.status === 'active' ? <CheckCircle size={10} /> : <XCircle size={10} />}
                            {user.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {activeTab === 'roles' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {roles.map((r) => (
            <div key={r.name} className="card">
              <div className="flex items-center gap-2 mb-3">
                <div className="rounded-full" style={{ width: 10, height: 10, background: r.color }} />
                <h3 style={{ fontSize: 15, fontWeight: 700 }}>{r.name}</h3>
              </div>
              <ul className="space-y-1.5" style={{ fontSize: 12.5, color: 'var(--muted-foreground)' }}>
                {r.permissions.map((p) => (
                  <li key={p}>• {p}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </AppLayout>
  );
}
