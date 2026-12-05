export type NavId =
  | 'dashboard'
  | 'pos'
  | 'orders'
  | 'floor'
  | 'reservations'
  | 'kds'
  | 'menu'
  | 'inventory'
  | 'hr'
  | 'customers'
  | 'finance'
  | 'reports'
  | 'branches'
  | 'audit'
  | 'features';

export const ALL_NAV_IDS: NavId[] = [
  'dashboard',
  'pos',
  'orders',
  'floor',
  'reservations',
  'kds',
  'menu',
  'inventory',
  'hr',
  'customers',
  'finance',
  'reports',
  'branches',
  'audit',
  'features',
];

export const NAV_TITLES: Record<NavId, string> = {
  dashboard: 'Executive Dashboard',
  pos: 'POS Terminal',
  orders: 'Orders & Settlement',
  floor: 'Floor & Table Plan',
  reservations: 'Reservations & Waitlist',
  kds: 'Kitchen Display System',
  menu: 'Menu & Recipe BOM',
  inventory: 'Inventory, Suppliers & Ledger',
  hr: 'Staff, Attendance & Payroll',
  customers: 'Customers & Loyalty',
  finance: 'Cash Register & Expenses',
  reports: 'Reports & Z-Report',
  branches: 'Branches, Tax & RBAC',
  audit: 'System Audit Logs',
  features: 'Restaurant OS Capabilities',
};

export const NAV_SHORT_LABELS: Record<NavId, string> = {
  dashboard: 'Dashboard',
  pos: 'POS Terminal',
  orders: 'Orders & Billing',
  floor: 'Floor & Tables',
  reservations: 'Reservations',
  kds: 'Kitchen Display',
  menu: 'Menu & Recipes',
  inventory: 'Inventory & Ledger',
  hr: 'Staff & HR',
  customers: 'Customers & CRM',
  finance: 'Cash Register & Finance',
  reports: 'Reports & Analytics',
  branches: 'Branches & RBAC',
  audit: 'Audit Logs',
  features: 'OS Features & Modules',
};

export const ROLE_NAV_ACCESS: Record<string, NavId[]> = {
  'Super Admin': ALL_NAV_IDS,
  'Restaurant Owner': [
    'dashboard',
    'pos',
    'orders',
    'floor',
    'reservations',
    'kds',
    'menu',
    'inventory',
    'hr',
    'customers',
    'finance',
    'reports',
  ],
  'Branch Manager': [
    'dashboard',
    'pos',
    'orders',
    'floor',
    'reservations',
    'kds',
    'menu',
    'inventory',
    'hr',
    'customers',
    'reports',
  ],
  Cashier: ['pos', 'orders', 'customers', 'finance'],
  Waiter: ['floor', 'pos', 'orders', 'reservations'],
  'Head Chef': ['kds', 'menu'],
  'Inventory Manager': ['inventory', 'menu'],
  'HR & Accounts': ['hr', 'finance', 'reports'],
};

export const ROLE_DEFAULT_NAV: Record<string, NavId> = {
  'Super Admin': 'dashboard',
  'Restaurant Owner': 'dashboard',
  'Branch Manager': 'dashboard',
  Cashier: 'pos',
  Waiter: 'floor',
  'Head Chef': 'kds',
  'Inventory Manager': 'inventory',
  'HR & Accounts': 'hr',
};

export function getAllowedNavsForRole(roleName: string): NavId[] {
  return ROLE_NAV_ACCESS[roleName] || ['pos', 'orders'];
}

export function getDefaultNavForRole(roleName: string): NavId {
  return ROLE_DEFAULT_NAV[roleName] || getAllowedNavsForRole(roleName)[0] || 'dashboard';
}
