'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import AppLogo from '@/components/ui/AppLogo';
import {
  LayoutDashboard,
  FlaskConical,
  Truck,
  PackageCheck,
  ShoppingCart,
  BarChart3,
  Settings,
  Users,
  FileText,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Layers,
  Zap,
  AlertTriangle,
  ClipboardList,
  TrendingUp,
  Package,
  GitBranch,
  Receipt,
  FileSpreadsheet,
  Link2,
  Flame,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { hasModuleAccess, moduleForPath } from '@/lib/auth/permissions';

interface NavItem {
  id: string;
  label: string;
  href: string;
  icon: React.ReactNode;
}

interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

const purchaseChildren: { id: string; label: string; href: string }[] = [
  { id: 'nav-purchase-create', label: 'Create Order', href: '/purchase/create' },
  { id: 'nav-purchase-pending', label: 'Pending Orders', href: '/purchase/pending' },
  { id: 'nav-purchase-history', label: 'Purchase History', href: '/purchase/history' },
  { id: 'nav-purchase-quick', label: 'Quick Purchase', href: '/purchase/quick' },
  { id: 'nav-purchase-quick-history', label: 'Quick Purchase History', href: '/purchase/quick-history' },
];

const navGroups: NavGroup[] = [
  {
    id: 'nav-group-main',
    label: 'Overview',
    items: [
      {
        id: 'nav-dashboard',
        label: 'Overview Dashboard',
        href: '/',
        icon: <LayoutDashboard size={17} />,
      },
    ],
  },
  {
    id: 'nav-group-kitchen',
    label: 'Central Kitchen',
    items: [
      {
        id: 'nav-production-batches',
        label: 'Production Batches',
        href: '/production-batches',
        icon: <FlaskConical size={17} />,
      },
      {
        id: 'nav-dispatch',
        label: 'Dispatch Management',
        href: '/dispatch-management',
        icon: <Truck size={17} />,
      },
    ],
  },
  {
    id: 'nav-group-restaurant',
    label: 'Restaurant Ops',
    items: [
      {
        id: 'nav-goods-received',
        label: 'Goods Received',
        href: '/goods-received',
        icon: <PackageCheck size={17} />,
      },
      {
        id: 'nav-epos-orders',
        label: 'Orders & Batches',
        href: '/epos-orders',
        icon: <ShoppingCart size={17} />,
      },
      {
        id: 'nav-inventory',
        label: 'Inventory',
        href: '/inventory',
        icon: <Package size={17} />,
      },
      {
        id: 'nav-bulk-preparation',
        label: 'Bulk Preparation',
        href: '/bulk-preparation',
        icon: <Flame size={17} />,
      },
      {
        id: 'nav-menu-mapping',
        label: 'Menu Mapping',
        href: '/menu-mapping',
        icon: <Link2 size={17} />,
      },
      {
        id: 'nav-wastage',
        label: 'Wastage',
        href: '/wastage',
        icon: <AlertTriangle size={17} />,
      },
    ],
  },
  {
    id: 'nav-group-billing',
    label: 'Billing & Invoices',
    items: [
      {
        id: 'nav-invoices',
        label: 'Invoices',
        href: '/invoices',
        icon: <FileText size={17} />,
      },
      {
        id: 'nav-consolidated-invoices',
        label: 'Consolidated Invoices',
        href: '/consolidated-invoices',
        icon: <FileSpreadsheet size={17} />,
      },
    ],
  },
  {
    id: 'nav-group-costing',
    label: 'Costing & Profitability',
    items: [
      {
        id: 'nav-recipe-costing',
        label: 'Recipe Costing',
        href: '/recipe-costing',
        icon: <TrendingUp size={17} />,
      },
      {
        id: 'nav-profitability',
        label: 'Profitability',
        href: '/profitability',
        icon: <BarChart3 size={17} />,
      },
    ],
  },
  {
    id: 'nav-group-trace',
    label: 'Traceability',
    items: [
      {
        id: 'nav-batch-genealogy',
        label: 'Batch Genealogy',
        href: '/batch-genealogy',
        icon: <GitBranch size={17} />,
      },
      {
        id: 'nav-traceability',
        label: 'Product Journey',
        href: '/product-journey',
        icon: <Layers size={17} />,
      },
    ],
  },
  {
    id: 'nav-group-admin',
    label: 'Administration',
    items: [
      {
        id: 'nav-reports',
        label: 'Reports & Analytics',
        href: '/reports-analytics',
        icon: <FileText size={17} />,
      },
      {
        id: 'nav-integrations',
        label: 'Integrations & EPOS',
        href: '/integrations-epos',
        icon: <Zap size={17} />,
      },
      {
        id: 'nav-users',
        label: 'Users & Permissions',
        href: '/users-permissions',
        icon: <Users size={17} />,
      },
      {
        id: 'nav-audit',
        label: 'Audit Logs',
        href: '/audit-logs',
        icon: <ClipboardList size={17} />,
      },
      {
        id: 'nav-settings',
        label: 'Settings',
        href: '/settings',
        icon: <Settings size={17} />,
      },
    ],
  },
];

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

export default function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const pathname = usePathname();
  const { user, lockedRestaurant } = useAuth();
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const purchaseActive = pathname.startsWith('/purchase');
  const purchaseExpanded = purchaseOpen || purchaseActive;

  const canPurchase = hasModuleAccess(user?.roleKey, 'purchase');

  const visibleGroups = navGroups
    .map((g) => ({
      ...g,
      items: g.items.filter((item) => hasModuleAccess(user?.roleKey, moduleForPath(item.href))),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <aside
      className="sidebar-transition flex flex-col h-screen fixed left-0 top-0 z-40 overflow-hidden"
      style={{
        width: collapsed ? 64 : 240,
        backgroundColor: 'var(--sidebar-bg)',
      }}
    >
      {/* Logo */}
      <div
        className="flex items-center border-b shrink-0"
        style={{
          height: 60,
          borderColor: 'rgba(255,255,255,0.08)',
          padding: collapsed ? '0 14px' : '0 16px',
          justifyContent: collapsed ? 'center' : 'space-between',
        }}
      >
        {!collapsed && (
          <div className="flex items-center gap-2 min-w-0">
            <AppLogo size={30} />
            <div className="min-w-0">
              <div
                className="font-bold truncate"
                style={{ fontSize: 13, color: 'var(--sidebar-fg)', lineHeight: 1.2 }}
              >
                Madras Flavours
              </div>
              <div
                className="truncate"
                style={{ fontSize: 10, color: 'var(--sidebar-muted)', letterSpacing: '0.06em' }}
              >
                KITCHENS
              </div>
            </div>
          </div>
        )}
        {collapsed && <AppLogo size={30} />}
        {!collapsed && (
          <button
            onClick={onToggle}
            className="rounded-md p-1 transition-colors"
            style={{ color: 'var(--sidebar-muted)' }}
            aria-label="Collapse sidebar"
          >
            <ChevronLeft size={16} />
          </button>
        )}
      </div>

      {/* Nav Groups */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden py-2 px-2">
        {visibleGroups.map((group) => (
          <React.Fragment key={group.id}>
            <div className="mb-1">
              {!collapsed && <div className="sidebar-section-label">{group.label}</div>}
              {collapsed && (
                <div className="my-2 mx-2" style={{ height: 1, background: 'rgba(255,255,255,0.06)' }} />
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const isActive =
                    item.href === '/'
                      ? pathname === '/'
                      : pathname.startsWith(item.href);
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      className={`sidebar-item ${isActive ? 'active' : ''}`}
                      style={{
                        justifyContent: collapsed ? 'center' : 'flex-start',
                        padding: collapsed ? '9px 0' : '8px 10px',
                      }}
                      title={collapsed ? item.label : undefined}
                    >
                      <span className="shrink-0">{item.icon}</span>
                      {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            </div>

            {group.id === 'nav-group-main' && canPurchase && (
              <div className="mb-1">
                {!collapsed && <div className="sidebar-section-label">Purchase</div>}
                {collapsed ? (
                  <Link
                    href="/purchase/create"
                    className={`sidebar-item ${purchaseActive ? 'active' : ''}`}
                    style={{ justifyContent: 'center', padding: '9px 0' }}
                    title="Purchase"
                  >
                    <span className="shrink-0"><Receipt size={17} /></span>
                  </Link>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setPurchaseOpen((v) => !v)}
                      className={`sidebar-item w-full text-left ${purchaseActive ? 'active' : ''}`}
                      style={{
                        justifyContent: 'flex-start',
                        padding: '8px 10px',
                        border: 'none',
                        background: purchaseActive ? 'var(--sidebar-active-bg)' : 'transparent',
                      }}
                    >
                      <span className="shrink-0"><Receipt size={17} /></span>
                      <span className="flex-1 truncate">Purchase</span>
                      <ChevronDown
                        size={14}
                        className="shrink-0 transition-transform"
                        style={{ transform: purchaseExpanded ? 'rotate(180deg)' : 'rotate(0deg)' }}
                      />
                    </button>
                    {purchaseExpanded && (
                      <div className="mt-0.5 space-y-0.5 pl-6">
                        {purchaseChildren.map((c) => {
                          const cActive = pathname === c.href;
                          return (
                            <Link
                              key={c.id}
                              href={c.href}
                              className={`sidebar-item ${cActive ? 'active' : ''}`}
                              style={{
                                justifyContent: 'flex-start',
                                padding: '6px 10px',
                                fontSize: 12.5,
                              }}
                            >
                              <span className="flex-1 truncate">{c.label}</span>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </React.Fragment>
        ))}
      </div>

      {/* Bottom */}
      <div
        className="shrink-0 border-t"
        style={{ borderColor: 'rgba(255,255,255,0.08)', padding: '12px 8px' }}
      >
        {!collapsed ? (
          <div className="flex items-center gap-2 px-2">
            <div
              className="shrink-0 rounded-full flex items-center justify-center font-bold text-white"
              style={{ width: 30, height: 30, background: user?.color ?? 'var(--primary)', fontSize: 12 }}
            >
              {user?.initials ?? 'MF'}
            </div>
            <div className="flex-1 min-w-0">
              <div
                className="font-semibold truncate"
                style={{ fontSize: 12, color: 'var(--sidebar-fg)' }}
              >
                {user?.name ?? 'User'}
              </div>
              <div className="truncate" style={{ fontSize: 10, color: 'var(--sidebar-muted)' }}>
                {user ? (lockedRestaurant ? `${lockedRestaurant} · ${user.role}` : user.role) : ''}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex justify-center">
            <div
              className="rounded-full flex items-center justify-center font-bold text-white"
              style={{ width: 30, height: 30, background: user?.color ?? 'var(--primary)', fontSize: 12 }}
            >
              {user?.initials ?? 'MF'}
            </div>
          </div>
        )}
        {collapsed && (
          <button
            onClick={onToggle}
            className="w-full flex justify-center mt-3 rounded-md p-1 transition-colors"
            style={{ color: 'var(--sidebar-muted)' }}
            aria-label="Expand sidebar"
          >
            <ChevronRight size={16} />
          </button>
        )}
      </div>
    </aside>
  );
}
