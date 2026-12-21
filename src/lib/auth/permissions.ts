export type RoleKey = 'superadmin' | 'kitchen_admin' | 'chef' | 'finance' | 'restaurant_manager';

export type ModuleKey =
  | 'dashboard'
  | 'purchase'
  | 'production'
  | 'dispatch'
  | 'goods_received'
  | 'epos_orders'
  | 'invoices'
  | 'consolidated_invoices'
  | 'inventory'
  | 'bulk_preparation'
  | 'menu_mapping'
  | 'wastage'
  | 'recipe_costing'
  | 'profitability'
  | 'batch_genealogy'
  | 'product_journey'
  | 'reports'
  | 'integrations'
  | 'users'
  | 'audit_logs'
  | 'settings';

export const ROLE_PERMISSIONS: Record<RoleKey, Set<ModuleKey>> = {
  superadmin: new Set<ModuleKey>([
    'dashboard',
    'purchase',
    'production',
    'dispatch',
    'goods_received',
    'epos_orders',
    'invoices',
    'consolidated_invoices',
    'inventory',
    'bulk_preparation',
    'menu_mapping',
    'wastage',
    'recipe_costing',
    'profitability',
    'batch_genealogy',
    'product_journey',
    'reports',
    'integrations',
    'users',
    'audit_logs',
    'settings',
  ]),
  kitchen_admin: new Set<ModuleKey>([
    'dashboard',
    'purchase',
    'production',
    'dispatch',
    'goods_received',
    'epos_orders',
    'invoices',
    'consolidated_invoices',
    'inventory',
    'bulk_preparation',
    'menu_mapping',
    'wastage',
    'recipe_costing',
    'profitability',
    'batch_genealogy',
    'product_journey',
    'reports',
    'audit_logs',
  ]),
  chef: new Set<ModuleKey>([
    'dashboard',
    'production',
    'inventory',
    'bulk_preparation',
    'menu_mapping',
    'wastage',
    'recipe_costing',
    'batch_genealogy',
    'product_journey',
  ]),
  finance: new Set<ModuleKey>([
    'dashboard',
    'epos_orders',
    'invoices',
    'consolidated_invoices',
    'recipe_costing',
    'profitability',
    'reports',
    'audit_logs',
  ]),
  restaurant_manager: new Set<ModuleKey>([
    'dashboard',
    'purchase',
    'goods_received',
    'epos_orders',
    'invoices',
    'consolidated_invoices',
    'inventory',
    'bulk_preparation',
    'menu_mapping',
    'wastage',
    'recipe_costing',
    'batch_genealogy',
    'product_journey',
  ]),
};

export function moduleForPath(pathname: string): ModuleKey {
  if (pathname === '/' || pathname === '') return 'dashboard';
  if (pathname.startsWith('/purchase')) return 'purchase';
  if (pathname.startsWith('/production-batches')) return 'production';
  if (pathname.startsWith('/dispatch-management')) return 'dispatch';
  if (pathname.startsWith('/goods-received')) return 'goods_received';
  if (pathname.startsWith('/epos-orders')) return 'epos_orders';
  if (pathname.startsWith('/invoices')) return 'invoices';
  if (pathname.startsWith('/consolidated-invoices')) return 'consolidated_invoices';
  if (pathname.startsWith('/menu-mapping')) return 'menu_mapping';
  if (pathname.startsWith('/bulk-preparation')) return 'bulk_preparation';
  if (pathname.startsWith('/inventory')) return 'inventory';
  if (pathname.startsWith('/wastage')) return 'wastage';
  if (pathname.startsWith('/recipe-costing')) return 'recipe_costing';
  if (pathname.startsWith('/profitability')) return 'profitability';
  if (pathname.startsWith('/batch-genealogy')) return 'batch_genealogy';
  if (pathname.startsWith('/product-journey')) return 'product_journey';
  if (pathname.startsWith('/reports-analytics')) return 'reports';
  if (pathname.startsWith('/integrations-epos')) return 'integrations';
  if (pathname.startsWith('/users-permissions')) return 'users';
  if (pathname.startsWith('/audit-logs')) return 'audit_logs';
  if (pathname.startsWith('/settings')) return 'settings';
  return 'dashboard';
}

export function hasModuleAccess(roleKey: RoleKey | undefined, module: ModuleKey): boolean {
  const key = roleKey ?? 'restaurant_manager';
  return ROLE_PERMISSIONS[key]?.has(module) ?? false;
}
