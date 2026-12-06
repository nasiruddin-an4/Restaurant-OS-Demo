import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  ChefHat,
  ChevronDown,
  ClipboardList,
  FileSpreadsheet,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  MapPin,
  Menu,
  Package,
  Plus,
  Radio,
  Receipt,
  ShieldCheck,
  ShoppingBag,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import { DashboardView } from './components/DashboardView';
import { FloorPlanView } from './components/FloorPlanView';
import { HrFinanceView } from './components/HrFinanceView';
import { InventoryView } from './components/InventoryView';
import { KdsView } from './components/KdsView';
import { MenuRecipeView } from './components/MenuRecipeView';
import { OrdersView } from './components/OrdersView';
import { PosTerminalView } from './components/PosTerminalView';
import { ReportsSystemView } from './components/ReportsSystemView';
import { ReservationsCrmView } from './components/ReservationsCrmView';
import { RoleLauncherView } from './components/RoleLauncherView';
import { useRestaurantStore } from './hooks/useRestaurantStore';
import { AppNotification, LiveSocketEvent } from './types/restaurant';
import { formatTimeAgo } from './utils/format';
import {
  getAllowedNavsForRole,
  getDefaultNavForRole,
  NAV_TITLES,
  NavId,
} from './utils/rbac';

interface NavGroup {
  label: string;
  items: { id: NavId; label: string; icon: React.ComponentType<{ className?: string }> }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'pos', label: 'POS Terminal', icon: ShoppingBag },
      { id: 'orders', label: 'Orders & Billing', icon: Receipt },
      { id: 'floor', label: 'Floor & Tables', icon: LayoutGrid },
      { id: 'reservations', label: 'Reservations', icon: CalendarClock },
      { id: 'kds', label: 'Kitchen Display', icon: ChefHat },
    ],
  },
  {
    label: 'Menu & Inventory',
    items: [
      { id: 'menu', label: 'Menu & Recipes', icon: UtensilsCrossed },
      { id: 'inventory', label: 'Inventory & Ledger', icon: Package },
    ],
  },
  {
    label: 'People & Finance',
    items: [
      { id: 'hr', label: 'Staff & HR', icon: Users },
      { id: 'customers', label: 'Customers & CRM', icon: ClipboardList },
      { id: 'finance', label: 'Cash Register & Finance', icon: Wallet },
      { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
    ],
  },
  {
    label: 'System',
    items: [
      { id: 'branches', label: 'Branches & RBAC', icon: Building2 },
      { id: 'audit', label: 'Audit Logs', icon: FileSpreadsheet },
      { id: 'features', label: 'OS Features & Modules', icon: Layers },
    ],
  },
];

export default function App() {
  const [showRoleLauncher, setShowRoleLauncher] = useState<boolean>(true);
  const [actorRole, setActorRole] = useState<string>('Super Admin');
  const [selectedBranchId, setSelectedBranchId] = useState<string>('br-dhk-01');
  const {
    state,
    loading,
    error,
    wsConnected,
    connectedClients,
    liveEvents,
    lastEvent,
    dismissLastEvent,
    mutate,
  } = useRestaurantStore(actorRole, selectedBranchId);

  const [activeNav, setActiveNav] = useState<NavId>('dashboard');
  const [preselectedTableId, setPreselectedTableId] = useState<string | null>(null);
  const [focusedOrderId, setFocusedOrderId] = useState<string | null>(null);
  const [focusedKotId, setFocusedKotId] = useState<string | null>(null);
  const [focusedIngredientId, setFocusedIngredientId] = useState<string | null>(null);
  const [focusedHrTab, setFocusedHrTab] = useState<'staff' | 'biometric' | 'leaves' | null>(null);
  const [focusedStaffId, setFocusedStaffId] = useState<string | null>(null);
  const [focusedLeaveId, setFocusedLeaveId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  const allowedNavs = getAllowedNavsForRole(actorRole);

  useEffect(() => {
    if (!allowedNavs.includes(activeNav)) {
      setActiveNav(getDefaultNavForRole(actorRole));
    }
  }, [actorRole, activeNav, allowedNavs]);

  useEffect(() => {
    if (!notifOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [notifOpen]);

  const handleEnterRole = (roleName: string) => {
    setActorRole(roleName);
    setActiveNav(getDefaultNavForRole(roleName));
    setPreselectedTableId(null);
    setFocusedOrderId(null);
    setFocusedKotId(null);
    setFocusedIngredientId(null);
    setFocusedHrTab(null);
    setFocusedStaffId(null);
    setFocusedLeaveId(null);
    setShowRoleLauncher(false);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-6 space-y-3">
          <div className="h-5 w-40 bg-slate-200 rounded animate-pulse" />
          <div className="h-4 w-64 bg-slate-100 rounded animate-pulse" />
          <div className="h-24 w-full bg-slate-100 rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !state) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-red-200 rounded-lg p-6 max-w-md w-full space-y-3">
          <h1 className="text-base font-semibold text-red-700">Connection Error</h1>
          <p className="text-sm text-slate-600">
            {error || 'Unable to connect to the Restaurant OS server.'}
          </p>
        </div>
      </div>
    );
  }

  if (showRoleLauncher) {
    return (
      <RoleLauncherView
        roles={state.roles}
        branches={state.branches}
        selectedBranchId={selectedBranchId}
        onSelectBranch={setSelectedBranchId}
        onSelectRole={handleEnterRole}
        wsConnected={wsConnected}
      />
    );
  }

  const branch =
    state.branches.find((b) => b.id === selectedBranchId) || state.branches[0];

  const unreadCount = state.notifications.filter(
    (n) => n.branch_id === branch.id && !n.is_read
  ).length;

  const activeKotsCount = state.kot_tickets.filter(
    (k) => k.branch_id === branch.id && (k.status === 'pending' || k.status === 'preparing')
  ).length;

  const handleNavigate = (nav: string) => {
    const nextNav = nav as NavId;
    if (!allowedNavs.includes(nextNav)) return;
    setActiveNav(nextNav);
    setMobileMenuOpen(false);
  };

  const handleOpenNotification = (n: AppNotification) => {
    if (!n.is_read) {
      void mutate(`/api/notifications/${n.id}/read`, 'POST').catch(() => {});
    }
    setNotifOpen(false);
    setMobileMenuOpen(false);

    const targetNav =
      (n.target_nav as NavId | undefined) ||
      (n.type === 'new_order'
        ? 'orders'
        : n.type === 'kot_ready'
        ? 'kds'
        : n.type === 'low_stock'
        ? 'inventory'
        : n.type === 'leave_request'
        ? 'hr'
        : 'dashboard');

    if (!allowedNavs.includes(targetNav)) return;

    if (targetNav === 'orders') {
      setFocusedOrderId(n.entity_id || null);
      setActiveNav('orders');
      return;
    }
    if (targetNav === 'kds') {
      setFocusedKotId(n.entity_id || null);
      setActiveNav('kds');
      return;
    }
    if (targetNav === 'inventory') {
      setFocusedIngredientId(n.entity_id || null);
      setActiveNav('inventory');
      return;
    }
    if (targetNav === 'hr') {
      if (n.type === 'leave_request') {
        setFocusedHrTab('leaves');
        setFocusedLeaveId(n.entity_id || null);
      } else {
        setFocusedHrTab('staff');
        setFocusedStaffId(n.entity_id || null);
      }
      setActiveNav('hr');
      return;
    }

    setActiveNav(targetNav);
  };

  const handleOpenLiveEvent = (ev: LiveSocketEvent) => {
    dismissLastEvent();
    if (ev.domain === 'order' && allowedNavs.includes('orders')) {
      setFocusedOrderId(ev.entity_id || null);
      setActiveNav('orders');
      return;
    }
    if (ev.domain === 'kitchen' && allowedNavs.includes('kds')) {
      setFocusedKotId(ev.entity_id || null);
      setActiveNav('kds');
      return;
    }
    if (ev.domain === 'staff' && allowedNavs.includes('hr')) {
      if (ev.event === 'staff:attendance' || ev.event === 'staff:device_sync') {
        setFocusedHrTab('biometric');
      } else if (ev.event === 'staff:leave') {
        setFocusedHrTab('leaves');
      } else {
        setFocusedHrTab('staff');
        const payload = ev.payload as { staff?: { id?: string } } | undefined;
        if (payload?.staff?.id) {
          setFocusedStaffId(payload.staff.id);
        }
      }
      setActiveNav('hr');
      return;
    }
    if (ev.domain === 'table' && allowedNavs.includes('floor')) {
      setActiveNav('floor');
      return;
    }
    if (ev.domain === 'inventory' && allowedNavs.includes('inventory')) {
      setFocusedIngredientId(ev.entity_id || null);
      setActiveNav('inventory');
    }
  };

  const visibleNavGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => allowedNavs.includes(item.id)),
  })).filter((group) => group.items.length > 0);

  const renderSidebar = () => (
    <div className="h-full flex flex-col justify-between bg-white border-r border-slate-200 w-64">
      <div className="overflow-y-auto px-3 py-4 space-y-5">
        <div className="px-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <img
              src="/Restro%20Restaurant%20Management%20Logo.png"
              alt="Restro — All-in-One Restaurant Management"
              className="h-11 w-auto max-w-[176px] object-contain"
            />
            <span
              title={
                wsConnected
                  ? `WebSocket Connected (${connectedClients} active client${connectedClients === 1 ? '' : 's'})`
                  : 'Reconnecting WebSocket'
              }
              className={`w-2 h-2 rounded-full shrink-0 ${
                wsConnected ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
          </div>
          <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500">
            <Radio className={`w-3 h-3 ${wsConnected ? 'text-emerald-600' : 'text-amber-600'}`} />
            <span>
              {wsConnected
                ? `WS Live · ${connectedClients} terminal${connectedClients === 1 ? '' : 's'}`
                : 'Reconnecting WS...'}
            </span>
          </div>
          <div className="pt-1">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-semibold rounded border ${
                actorRole === 'Super Admin'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              {actorRole !== 'Super Admin' && <Lock className="w-2.5 h-2.5" />}
              <span>{actorRole} View</span>
            </span>
          </div>
        </div>

        {visibleNavGroups.map((group) => (
          <div key={group.label}>
            <div className="px-2 mb-1.5 text-[11px] font-semibold text-slate-400 tracking-wide">
              {group.label}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleNavigate(item.id)}
                    className={`w-full flex items-center justify-between px-2.5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'kds' && activeKotsCount > 0 && (
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          active ? 'text-amber-300' : 'text-amber-700 font-semibold'
                        }`}
                      >
                        {activeKotsCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="p-3 border-t border-slate-200 space-y-2">
        <div className="md:hidden">
          <select
            value={branch.id}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            className="w-full px-2.5 py-2 text-xs font-medium border border-slate-200 rounded-md bg-white text-slate-700"
            aria-label="Select Branch Mobile"
          >
            {state.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code})
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setShowRoleLauncher(true);
          }}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Switch Demo Role</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen">
        {renderSidebar()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="relative z-10 h-full">{renderSidebar()}</div>
          <div
            className="flex-1 bg-slate-950/40"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="bg-white/95 backdrop-blur-xs border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden h-9 w-9 inline-flex items-center justify-center text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md cursor-pointer shrink-0"
              aria-label="Toggle Menu"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <div className="min-w-0">
              <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-medium text-slate-400 leading-none mb-1">
                <span className="truncate">{branch.name}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-500">{branch.code}</span>
              </div>
              <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 truncate leading-tight">
                {NAV_TITLES[activeNav]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Unified Role & Branch Selector Group */}
            <div className="inline-flex items-center h-9 border border-slate-200 rounded-md bg-white divide-x divide-slate-200">
              <button
                type="button"
                onClick={() => setShowRoleLauncher(true)}
                className="h-full px-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 rounded-l-md cursor-pointer whitespace-nowrap transition-colors"
                title="Back to opening role selector"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-slate-400" />
                <span className="hidden md:inline">All Roles</span>
              </button>

              <div className="relative h-full inline-flex items-center">
                <ShieldCheck
                  className={`w-3.5 h-3.5 absolute left-2.5 pointer-events-none ${
                    actorRole === 'Super Admin' ? 'text-slate-900' : 'text-slate-500'
                  }`}
                />
                <select
                  value={actorRole}
                  onChange={(e) => handleEnterRole(e.target.value)}
                  className="h-full pl-7 pr-7 text-xs font-semibold text-slate-800 bg-transparent hover:bg-slate-50 appearance-none cursor-pointer focus:outline-none"
                  aria-label="Active Role"
                  title="Switch active user role"
                >
                  {state.roles.map((r) => (
                    <option key={r.id} value={r.name}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 pointer-events-none" />
              </div>

              <div className="relative h-full hidden md:inline-flex items-center">
                <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                <select
                  value={branch.id}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  className="h-full pl-7 pr-7 text-xs font-medium text-slate-700 bg-transparent hover:bg-slate-50 rounded-r-md appearance-none cursor-pointer focus:outline-none"
                  aria-label="Select Branch"
                >
                  {state.branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 pointer-events-none" />
              </div>
            </div>

            {allowedNavs.includes('kds') && activeKotsCount > 0 && activeNav !== 'kds' && (
              <button
                type="button"
                onClick={() => handleNavigate('kds')}
                className="hidden xl:inline-flex items-center gap-1.5 h-9 px-2.5 text-xs font-semibold border border-amber-200 bg-amber-50 text-amber-800 rounded-md hover:bg-amber-100 transition-colors cursor-pointer whitespace-nowrap"
                title="Jump to active Kitchen Display tickets"
              >
                <ChefHat className="w-3.5 h-3.5" />
                <span className="font-mono tabular-nums">{activeKotsCount}</span>
                <span>KOT</span>
              </button>
            )}

            {/* Real Clickable Notification Center */}
            <div ref={notifContainerRef} className="relative">
              <button
                onClick={() => setNotifOpen((v) => !v)}
                className={`relative h-9 w-9 inline-flex items-center justify-center border rounded-md transition-colors cursor-pointer ${
                  notifOpen
                    ? 'border-slate-400 bg-slate-100 text-slate-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
                aria-label="Notifications"
                title="Operations Alerts"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 px-1 min-w-[17px] h-[17px] text-[10px] font-mono font-bold bg-red-600 text-white rounded flex items-center justify-center border border-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-lg shadow-lg z-50">
                  <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900">
                      Operations Alerts
                    </span>
                    <button
                      onClick={() => mutate('/api/notifications/read-all', 'POST')}
                      className="text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {state.notifications.filter((n) => n.branch_id === branch.id).length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400">
                        No alerts for this branch.
                      </div>
                    ) : (
                      state.notifications
                        .filter((n) => n.branch_id === branch.id)
                        .slice(0, 10)
                        .map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => handleOpenNotification(n)}
                            className={`w-full text-left p-3 text-xs hover:bg-slate-100/80 transition-colors cursor-pointer block ${
                              n.is_read ? 'opacity-70' : 'bg-slate-50/70'
                            }`}
                          >
                            <div className="flex justify-between gap-2 font-semibold text-slate-900">
                              <span>{n.title}</span>
                              <span className="text-[10px] font-normal text-slate-400 shrink-0">
                                {formatTimeAgo(n.created_at)}
                              </span>
                            </div>
                            <p className="text-slate-600 mt-0.5">{n.message}</p>
                            <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-slate-900">
                              <span>View Details</span>
                              <ArrowRight className="w-3 h-3" />
                            </div>
                          </button>
                        ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {allowedNavs.includes('pos') && (
              <button
                onClick={() => {
                  setPreselectedTableId(null);
                  setActiveNav('pos');
                }}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">New POS Order</span>
                <span className="sm:hidden">POS</span>
              </button>
            )}
          </div>
        </header>

        {/* Live WebSocket Event Toast (Clickable to jump straight to details) */}
        {lastEvent && (
          <div className="fixed top-16 right-4 sm:right-6 z-40 max-w-sm w-full bg-white border border-slate-200 rounded-lg shadow-lg p-3.5 flex items-start justify-between gap-3">
            <button
              type="button"
              onClick={() => handleOpenLiveEvent(lastEvent)}
              className="text-left flex-1 min-w-0 cursor-pointer group"
            >
              <div className="flex items-center gap-2 text-[11px] font-mono font-semibold text-emerald-700 uppercase">
                <Radio className="w-3 h-3 shrink-0" />
                <span>{lastEvent.domain} live update</span>
              </div>
              <div className="text-xs font-medium text-slate-900 mt-1 group-hover:underline">
                {lastEvent.summary}
              </div>
              <div className="text-[11px] font-semibold text-slate-600 mt-1 inline-flex items-center gap-1">
                <span>Open Details</span>
                <ArrowRight className="w-3 h-3" />
              </div>
            </button>
            <button
              type="button"
              onClick={dismissLastEvent}
              className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              aria-label="Dismiss live notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Active Module Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeNav === 'dashboard' && (
            <DashboardView state={state} branch={branch} onNavigate={handleNavigate} />
          )}
          {activeNav === 'pos' && (
            <PosTerminalView
              state={state}
              branch={branch}
              preselectedTableId={preselectedTableId}
              onMutate={mutate}
              onOrderPlaced={(orderId) => {
                setFocusedOrderId(orderId);
              }}
            />
          )}
          {activeNav === 'orders' && (
            <OrdersView
              state={state}
              branch={branch}
              focusedOrderId={focusedOrderId}
              onClearFocus={() => setFocusedOrderId(null)}
              onMutate={mutate}
              wsConnected={wsConnected}
              liveEvents={liveEvents}
            />
          )}
          {activeNav === 'floor' && (
            <FloorPlanView
              state={state}
              branch={branch}
              onMutate={mutate}
              onSelectTableForPos={(tblId) => {
                setPreselectedTableId(tblId);
                setActiveNav('pos');
              }}
              onOpenOrderBilling={(orderId) => {
                setFocusedOrderId(orderId);
                setActiveNav('orders');
              }}
            />
          )}
          {activeNav === 'reservations' && (
            <ReservationsCrmView
              mode="reservations"
              state={state}
              branch={branch}
              onMutate={mutate}
            />
          )}
          {activeNav === 'kds' && (
            <KdsView
              state={state}
              branch={branch}
              onMutate={mutate}
              wsConnected={wsConnected}
              liveEvents={liveEvents}
              focusedKotId={focusedKotId}
              onClearFocus={() => setFocusedKotId(null)}
            />
          )}
          {activeNav === 'menu' && (
            <MenuRecipeView state={state} branch={branch} onMutate={mutate} />
          )}
          {activeNav === 'inventory' && (
            <InventoryView
              state={state}
              branch={branch}
              onMutate={mutate}
              focusedIngredientId={focusedIngredientId}
              onClearFocus={() => setFocusedIngredientId(null)}
            />
          )}
          {activeNav === 'hr' && (
            <HrFinanceView
              mode="hr"
              actorRole={actorRole}
              state={state}
              branch={branch}
              onMutate={mutate}
              wsConnected={wsConnected}
              liveEvents={liveEvents}
              focusedTab={focusedHrTab}
              focusedStaffId={focusedStaffId}
              focusedLeaveId={focusedLeaveId}
              onClearFocus={() => {
                setFocusedHrTab(null);
                setFocusedStaffId(null);
                setFocusedLeaveId(null);
              }}
            />
          )}
          {activeNav === 'customers' && (
            <ReservationsCrmView
              mode="customers"
              state={state}
              branch={branch}
              onMutate={mutate}
            />
          )}
          {activeNav === 'finance' && (
            <HrFinanceView
              mode="finance"
              actorRole={actorRole}
              state={state}
              branch={branch}
              onMutate={mutate}
            />
          )}
          {activeNav === 'reports' && (
            <ReportsSystemView mode="reports" state={state} branch={branch} onMutate={mutate} />
          )}
          {activeNav === 'branches' && (
            <ReportsSystemView mode="branches" state={state} branch={branch} onMutate={mutate} />
          )}
          {activeNav === 'audit' && (
            <ReportsSystemView mode="audit" state={state} branch={branch} onMutate={mutate} />
          )}
          {activeNav === 'features' && (
            <ReportsSystemView
              mode="features"
              state={state}
              branch={branch}
              onMutate={mutate}
              onNavigate={handleNavigate}
            />
          )}
        </main>
      </div>
    </div>
  );
}
