'use client';

import React from 'react';
import {
  TrendingDown,
  Package,
  AlertTriangle,
  FlaskConical,
  Zap,
  Layers,
  ShoppingCart,
} from 'lucide-react';
import { useHounslowTracking } from '@/lib/tracking/useHounslowTracking';

export default function MetricsBentoGrid() {
  const { data, loading } = useHounslowTracking();
  const s = data?.summary;
  const scopeName = data?.restaurant.name ?? 'All Restaurants';

  const cards = [
    {
      id: 'metric-orders-val',
      label: `${scopeName} Order Volume`,
      value: loading && !s ? '—' : `£${(s?.totalOrderValue ?? 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      subValue: `${s?.totalOrders ?? 0} orders · Paid £${(s?.paidOrderValue ?? 0).toFixed(2)}`,
      icon: <ShoppingCart size={20} />,
      cardClass: 'metric-card-success',
      iconBg: '#DCFCE7',
      iconColor: '#166534',
      hero: true,
    },
    {
      id: 'metric-food-cost',
      label: 'Avg Recipe Food Cost %',
      value: loading && !s ? '—' : `${(s?.avgRecipeFoodCostPct ?? 0).toFixed(1)}%`,
      subValue: `${s?.activeRecipesCount ?? 0} active CK recipes`,
      icon: <TrendingDown size={18} />,
      cardClass: 'metric-card',
      iconBg: '#DBEAFE',
      iconColor: '#1E40AF',
      hero: false,
    },
    {
      id: 'metric-tracked-lines',
      label: 'Batch-Tracked Lines',
      value: loading && !s ? '—' : String(s?.trackedLineItemsCount ?? 0),
      subValue: 'Order lines with batchCodes',
      icon: <Zap size={18} />,
      cardClass: 'metric-card',
      iconBg: '#DCFCE7',
      iconColor: '#166534',
      hero: false,
    },
    {
      id: 'metric-wastage',
      label: 'Wastage Value',
      value: loading && !s ? '—' : `£${(s?.totalWastageValue ?? 0).toFixed(2)}`,
      subValue: `${s?.totalWastageCount ?? 0} wastage records`,
      icon: <AlertTriangle size={18} />,
      cardClass: (s?.totalWastageValue ?? 0) > 0 ? 'metric-card-warning' : 'metric-card',
      iconBg: '#FEF3C7',
      iconColor: '#92400E',
      hero: false,
    },
    {
      id: 'metric-prod-batches',
      label: 'Type 1 · CK Production Batches',
      value: loading && !s ? '—' : String(s?.productionBatchCount ?? 0),
      subValue: 'Julian batchCode',
      icon: <FlaskConical size={18} />,
      cardClass: 'metric-card',
      iconBg: '#DCFCE7',
      iconColor: '#166534',
      hero: false,
    },
    {
      id: 'metric-grn-batches',
      label: 'Type 2 · Raw / GRN Batches',
      value: loading && !s ? '—' : String(s?.rawGrnBatchCount ?? 0),
      subValue: 'Supplier GRN batchCode',
      icon: <Layers size={18} />,
      cardClass: 'metric-card',
      iconBg: '#EDE9FE',
      iconColor: '#5B21B6',
      hero: false,
    },
    {
      id: 'metric-inventory',
      label: 'Tracked Inventory SKUs',
      value: loading && !s ? '—' : String(s?.trackedInventoryItems ?? 0),
      subValue: `${s?.deficitInventoryItems ?? 0} SKUs in stock deficit`,
      icon: <Package size={18} />,
      cardClass: 'metric-card',
      iconBg: '#DBEAFE',
      iconColor: '#1E40AF',
      hero: false,
    },
    {
      id: 'metric-deficit',
      label: 'Deficit Batch Allocations',
      value: loading && !s ? '—' : String(s?.deficitLineItemsCount ?? 0),
      subValue: 'DEFICIT-ITM-* order lines',
      icon: <AlertTriangle size={18} />,
      cardClass: (s?.deficitLineItemsCount ?? 0) > 0 ? 'metric-card-alert' : 'metric-card',
      iconBg: '#FEE2E2',
      iconColor: '#991B1B',
      hero: false,
    },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((m) => (
        <div
          key={m.id}
          className={`${m.cardClass} ${m.hero ? 'col-span-2 lg:col-span-2' : ''}`}
          style={{ padding: m.hero ? 20 : 16 }}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="label-text" style={{ fontSize: 12 }}>
                {m.label}
              </p>
              <p
                className="metric-value mt-1"
                style={{ fontSize: m.hero ? 30 : 22, color: 'var(--foreground)' }}
              >
                {m.value}
              </p>
              <p style={{ fontSize: 11.5, color: 'var(--muted-foreground)', marginTop: 4 }}>
                {m.subValue}
              </p>
            </div>
            <div
              className="shrink-0 rounded-lg flex items-center justify-center"
              style={{
                width: m.hero ? 42 : 36,
                height: m.hero ? 42 : 36,
                background: m.iconBg,
                color: m.iconColor,
              }}
            >
              {m.icon}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
