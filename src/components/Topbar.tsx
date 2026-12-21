'use client';

import React, { useState } from 'react';
import { Search, Bell, ChevronDown, MapPin, RefreshCw, Lock, LogOut } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';

interface TopbarProps {
  sidebarCollapsed: boolean;
}

export default function Topbar({ sidebarCollapsed }: TopbarProps) {
  const router = useRouter();
  const { user, lockedRestaurant, selectedRestaurantId, setSelectedRestaurantId, logout } = useAuth();
  const { data: trackingData, loading: trackingLoading, refresh: refreshTracking } = useHounslowTracking();
  const [locationOpen, setLocationOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');

  const restaurantList = trackingData?.restaurants ?? [];
  const locations = [
    { id: 'all', label: 'All Restaurants' },
    ...restaurantList.map((r) => ({ id: r.id, label: r.name })),
  ];

  const selectedLabel = lockedRestaurant
    ? lockedRestaurant
    : locations.find((l) => l.id === selectedRestaurantId)?.label ??
      (selectedRestaurantId === 'all' ? 'All Restaurants' : trackingData?.restaurant.name ?? 'All Restaurants');

  const handleLogout = async () => {
    await logout();
    router.replace('/sign-up-login-screen');
  };

  const notifications = (trackingData?.alerts ?? []).slice(0, 6).map((a) => ({
    id: a.id,
    type: a.severity === 'critical' ? 'alert' : 'warning',
    message: `${a.title} · ${a.detail}`,
    time: a.refCode || 'Live',
  }));

  const syncedLabel = trackingData?.fetchedAt
    ? new Date(trackingData.fetchedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : 'Syncing…';

  const notifTypeColor = (type: string) => {
    if (type === 'alert') return 'bg-red-500';
    if (type === 'warning') return 'bg-amber-400';
    return 'bg-blue-500';
  };

  return (
    <header
      className="fixed top-0 right-0 z-30 flex items-center border-b"
      style={{
        left: sidebarCollapsed ? 64 : 240,
        height: 60,
        backgroundColor: 'var(--topbar-bg)',
        borderColor: 'var(--topbar-border)',
        paddingLeft: 20,
        paddingRight: 20,
        transition: 'left 300ms ease',
      }}
    >
      {/* Restaurant Selector */}
      <div className="relative">
        {lockedRestaurant ? (
          <div
            className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium"
            style={{ borderColor: 'var(--border)', color: 'var(--foreground)', fontSize: 13, background: 'var(--muted)' }}
            title="Your account is scoped to this restaurant"
          >
            <MapPin size={14} style={{ color: 'var(--primary)' }} />
            <span className="max-w-[200px] truncate">{selectedLabel}</span>
            <Lock size={12} style={{ color: 'var(--muted-foreground)' }} />
          </div>
        ) : (
          <button
            onClick={() => { setLocationOpen(!locationOpen); setNotifOpen(false); setUserOpen(false); }}
            className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors hover:bg-muted"
            style={{ borderColor: 'var(--border)', color: 'var(--foreground)', fontSize: 13 }}
          >
            <MapPin size={14} style={{ color: 'var(--primary)' }} />
            <span className="max-w-[220px] truncate">{selectedLabel}</span>
            <ChevronDown size={13} style={{ color: 'var(--muted-foreground)' }} />
          </button>
        )}
        {locationOpen && !lockedRestaurant && (
          <div
            className="absolute top-full left-0 mt-1 rounded-lg border shadow-lg z-50 animate-fade-in overflow-y-auto"
            style={{
              background: 'var(--card)',
              borderColor: 'var(--border)',
              minWidth: 250,
              maxHeight: 360,
              boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
            }}
          >
            {locations.map((loc) => (
              <button
                key={loc.id}
                onClick={() => {
                  setSelectedRestaurantId(loc.id);
                  setLocationOpen(false);
                }}
                className="w-full text-left px-4 py-2.5 text-sm transition-colors hover:bg-muted"
                style={{
                  fontSize: 13,
                  color: selectedRestaurantId === loc.id ? 'var(--primary)' : 'var(--foreground)',
                  fontWeight: selectedRestaurantId === loc.id ? 600 : 400,
                }}
              >
                {loc.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Search */}
      <div className="flex-1 max-w-md mx-6">
        <div className="relative">
          <Search
            size={15}
            className="absolute left-3 top-1/2 -translate-y-1/2"
            style={{ color: 'var(--muted-foreground)' }}
          />
          <input
            type="text"
            placeholder="Search batch code (e.g. 26351) and press Enter…"
            value={quickSearch}
            onChange={(e) => setQuickSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && quickSearch.trim()) {
                router.push(`/batch-genealogy?batch=${encodeURIComponent(quickSearch.trim())}`);
              }
            }}
            className="w-full rounded-lg border py-2 pl-9 pr-4 text-sm"
            style={{
              borderColor: 'var(--border)',
              background: 'var(--muted)',
              color: 'var(--foreground)',
              fontSize: 13,
              outline: 'none',
            }}
          />
        </div>
      </div>

      <div className="ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={() => void refreshTracking()}
          className="hidden md:flex items-center gap-1.5 text-sm rounded-lg border px-3 py-2 cursor-pointer transition-colors hover:bg-muted"
          style={{ borderColor: 'var(--border)', color: 'var(--muted-foreground)', fontSize: 12, background: 'transparent' }}
          title="Refresh live tracking data"
        >
          <RefreshCw size={12} className={trackingLoading ? 'animate-spin' : ''} />
          <span>Synced {syncedLabel}</span>
        </button>

        {/* Notifications */}
        <div className="relative">
          <button
            onClick={() => { setNotifOpen(!notifOpen); setLocationOpen(false); setUserOpen(false); }}
            className="relative p-2 rounded-lg transition-colors hover:bg-muted"
            aria-label="Notifications"
          >
            <Bell size={18} style={{ color: 'var(--foreground)' }} />
            {notifications.length > 0 && (
              <span
                className="absolute top-1 right-1 rounded-full bg-primary text-white font-bold"
                style={{ width: 14, height: 14, fontSize: 9, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                {notifications.length}
              </span>
            )}
          </button>
          {notifOpen && (
            <div
              className="absolute top-full right-0 mt-1 rounded-lg border shadow-lg z-50 animate-fade-in"
              style={{
                background: 'var(--card)',
                borderColor: 'var(--border)',
                width: 320,
                boxShadow: '0 4px 20px rgba(0,0,0,0.12)',
              }}
            >
              <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
                <span className="font-semibold" style={{ fontSize: 13 }}>Notifications</span>
              </div>
              {notifications.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs" style={{ color: 'var(--muted-foreground)' }}>
                  No active alerts
                </div>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className="flex items-start gap-3 px-4 py-3 border-b transition-colors hover:bg-muted"
                    style={{ borderColor: 'var(--border)' }}
                  >
                    <div className={`mt-1 rounded-full shrink-0 ${notifTypeColor(n.type)}`} style={{ width: 7, height: 7 }} />
                    <div className="flex-1 min-w-0">
                      <p style={{ fontSize: 12.5, color: 'var(--foreground)', lineHeight: 1.4 }}>{n.message}</p>
                      <p style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 2 }}>{n.time}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* User */}
        <div className="relative">
          <button
            onClick={() => { setUserOpen(!userOpen); setLocationOpen(false); setNotifOpen(false); }}
            className="flex items-center gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-muted"
          >
            <div
              className="rounded-full flex items-center justify-center font-bold text-white"
              style={{ width: 30, height: 30, background: user?.color ?? 'var(--primary)', fontSize: 12 }}
            >
              {user?.initials ?? 'MF'}
            </div>
            <div className="hidden md:block text-left">
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--foreground)', lineHeight: 1.2 }}>
                {user?.name ?? 'User'}
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>
                {user ? (lockedRestaurant ? `${user.role} · ${lockedRestaurant}` : user.role) : ''}
              </div>
            </div>
            <ChevronDown size={13} style={{ color: 'var(--muted-foreground)' }} />
          </button>
          {userOpen && (
            <div
              className="absolute top-full right-0 mt-1 rounded-lg border shadow-lg z-50 animate-fade-in"
              style={{ background: 'var(--card)', borderColor: 'var(--border)', minWidth: 220, boxShadow: '0 4px 16px rgba(0,0,0,0.1)' }}
            >
              <div className="px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{user?.name}</div>
                <div className="truncate" style={{ fontSize: 11, color: 'var(--muted-foreground)' }}>{user?.email}</div>
                <div style={{ fontSize: 10.5, color: 'var(--primary)', marginTop: 2 }}>{user?.role}</div>
              </div>
              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-2 text-left px-4 py-2.5 text-sm transition-colors hover:bg-muted"
                style={{ fontSize: 13, color: '#991B1B' }}
              >
                <LogOut size={14} /> Sign out
              </button>
            </div>
          )}
        </div>
      </div>

      {(locationOpen || notifOpen || userOpen) && (
        <div
          className="fixed inset-0 z-40"
          onClick={() => { setLocationOpen(false); setNotifOpen(false); setUserOpen(false); }}
        />
      )}
    </header>
  );
}
