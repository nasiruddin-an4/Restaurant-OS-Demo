import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  ChefHat,
  Clock,
  Users,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { Branch, RestaurantState } from '../types/restaurant';
import {
  formatClockTime,
  formatDurationMmSs,
  formatMoney,
  formatTimeAgo,
  getOrderPrepInfo,
} from '../utils/format';

interface DashboardViewProps {
  state: RestaurantState;
  branch: Branch;
  onNavigate: (tab: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  state,
  branch,
  onNavigate,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const branchOrders = state.orders.filter(
    (o) => o.branch_id === branch.id && !o.deleted_at && o.status !== 'void' && o.status !== 'cancelled'
  );
  const paidOrders = branchOrders.filter((o) => o.status === 'paid');
  const activeOrders = branchOrders.filter((o) => o.status !== 'paid' && o.status !== 'draft');
  const preparingMonitors = branchOrders
    .filter((o) => o.status === 'preparing' || o.status === 'placed')
    .map((ord) => ({
      order: ord,
      prep: getOrderPrepInfo(ord, state.kot_tickets, nowMs),
    }))
    .slice(0, 6);

  const todaySales = branchOrders.reduce((s, o) => s + o.total, 0);
  const collectedRevenue = state.payments
    .filter((p) => p.branch_id === branch.id)
    .reduce((s, p) => s + p.amount, 0);

  // Estimate recipe COGS from BOM
  const estimatedCogs = branchOrders.reduce((sum, ord) => {
    return (
      sum +
      ord.items.reduce((iSum, item) => {
        const prod = state.products.find((p) => p.id === item.product_id);
        if (!prod) return iSum;
        const unitCost = prod.recipe_items.reduce((rSum, rec) => {
          const ing = state.ingredients.find((i) => i.id === rec.ingredient_id);
          return rSum + (ing ? ing.cost_price * rec.qty : 0);
        }, 0);
        return iSum + (unitCost > 0 ? unitCost * item.qty : item.total * 0.32);
      }, 0)
    );
  }, 0);

  const branchExpenses = state.expenses
    .filter((e) => e.branch_id === branch.id)
    .reduce((s, e) => s + e.amount, 0);
  const grossProfit = Math.max(0, todaySales - estimatedCogs);
  const netProfit = grossProfit - branchExpenses;

  const branchTables = state.tables.filter((t) => t.branch_id === branch.id);
  const availableTables = branchTables.filter((t) => t.status === 'available').length;
  const occupiedTables = branchTables.length - availableTables;

  const pendingKots = state.kot_tickets.filter(
    (k) => k.branch_id === branch.id && (k.status === 'pending' || k.status === 'preparing')
  ).length;

  const lowStockItems = state.ingredients.filter(
    (i) => i.branch_id === branch.id && i.current_stock <= i.min_stock
  );

  const checkedInStaff = state.staff.filter(
    (s) => s.branch_id === branch.id && (s.attendance_status === 'checked_in' || s.attendance_status === 'late')
  ).length;

  const orderTypeSplit = [
    { label: 'Dine-in', value: branchOrders.filter((o) => o.type === 'dine_in').reduce((s, o) => s + o.total, 0) },
    { label: 'Takeaway', value: branchOrders.filter((o) => o.type === 'takeaway').reduce((s, o) => s + o.total, 0) },
    { label: 'Delivery', value: branchOrders.filter((o) => o.type === 'delivery').reduce((s, o) => s + o.total, 0) },
    { label: 'Online', value: branchOrders.filter((o) => o.type === 'online').reduce((s, o) => s + o.total, 0) },
  ];

  // Top-selling items
  const itemSalesMap = new Map<string, { name: string; qty: number; revenue: number }>();
  for (const ord of branchOrders) {
    for (const item of ord.items) {
      const prev = itemSalesMap.get(item.product_id) || {
        name: item.product_name,
        qty: 0,
        revenue: 0,
      };
      prev.qty += item.qty;
      prev.revenue += item.total;
      itemSalesMap.set(item.product_id, prev);
    }
  }
  const topSelling = Array.from(itemSalesMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5);

  // Hourly / Daily trend bars
  const hourlyBuckets = [
    { slot: '11 AM', amount: 2450 },
    { slot: '12 PM', amount: 4820 },
    { slot: '01 PM', amount: 8940 },
    { slot: '02 PM', amount: 6410 },
    { slot: '04 PM', amount: 3120 },
    { slot: '06 PM', amount: 5280 },
    { slot: 'Now', amount: Math.max(2200, Math.round(todaySales)) },
  ];
  const maxBar = Math.max(...hourlyBuckets.map((b) => b.amount), 1);

  return (
    <div className="space-y-6">
      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Today&apos;s Sales ({branchOrders.length} orders)</span>
            <Wallet className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums font-mono">
            {formatMoney(todaySales, branch.currency)}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span className="text-emerald-700 font-medium">
              Collected {formatMoney(collectedRevenue, branch.currency)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{paidOrders.length} settled</span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Gross &amp; Net Profit</span>
            <ArrowUpRight className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums font-mono">
            {formatMoney(grossProfit, branch.currency)}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span>Net {formatMoney(netProfit, branch.currency)}</span>
            <span aria-hidden="true">·</span>
            <span>COGS {formatMoney(estimatedCogs, branch.currency)}</span>
          </div>
        </div>

        <button
          onClick={() => onNavigate('floor')}
          className="text-left bg-white border border-slate-200 rounded-lg p-5 hover:border-slate-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Active vs Available Tables</span>
            <UtensilsCrossed className="w-4 h-4 text-slate-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums font-mono">
            {occupiedTables} / {branchTables.length}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span>{availableTables} available</span>
            <span aria-hidden="true">·</span>
            <span>{activeOrders.length} live orders</span>
          </div>
        </button>

        <button
          onClick={() => onNavigate('kds')}
          className="text-left bg-white border border-slate-200 rounded-lg p-5 hover:border-slate-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Kitchen &amp; Operations</span>
            <ChefHat className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums font-mono">
            {pendingKots} KOTs
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500 tabular-nums">
            <span className={lowStockItems.length > 0 ? 'text-red-600 font-medium' : 'text-slate-600'}>
              {lowStockItems.length} low-stock
            </span>
            <span aria-hidden="true">·</span>
            <span>{checkedInStaff}/{state.staff.length} staff active</span>
          </div>
        </button>
      </div>

      {/* Live Kitchen Prep & Customer ETA Tracker for Admin / Cashier */}
      {preparingMonitors.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-600" />
              <h2 className="text-sm font-semibold text-slate-900">
                Live Kitchen Prep Start &amp; Customer ETA
              </h2>
            </div>
            <button
              onClick={() => onNavigate('orders')}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              View All Orders →
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {preparingMonitors.map(({ order, prep }) => (
              <div
                key={order.id}
                className={`border rounded-md p-3 text-xs flex items-center justify-between gap-3 ${
                  prep.isLate
                    ? 'bg-red-50/70 border-red-200'
                    : prep.hasStarted
                    ? 'bg-amber-50/50 border-amber-200'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-mono font-bold text-slate-900 truncate">
                    {order.order_no}
                    {order.table_number ? ` · ${order.table_number}` : ''}
                  </div>
                  <div className="text-[11px] text-slate-600 truncate mt-0.5">
                    {prep.hasStarted
                      ? `Started ${formatClockTime(prep.startedAt)} · Elapsed ${formatDurationMmSs(prep.elapsedMs)}`
                      : `Waiting Kitchen · Est. ~${prep.estimatedMins}m`}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  {prep.hasStarted ? (
                    prep.isLate ? (
                      <span className="inline-block px-2 py-0.5 font-mono font-bold text-[11px] bg-red-600 text-white rounded">
                        LATE +{prep.lateMins}m
                      </span>
                    ) : (
                      <span className="inline-block px-2 py-0.5 font-mono font-semibold text-[11px] bg-white border border-amber-300 text-amber-900 rounded">
                        ~{prep.remainingMins}m left
                      </span>
                    )
                  ) : (
                    <span className="inline-block px-2 py-0.5 font-mono text-[11px] bg-white border border-slate-200 text-slate-600 rounded">
                      Queued
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Middle Row: Sales Chart + Channel Split + Low Stock / Staff */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Hourly Revenue Curve */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Intraday Revenue Velocity</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {branch.name} · Hourly order volume &amp; active shift contribution
              </p>
            </div>
            <button
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-slate-700 hover:text-slate-900 border border-slate-200 rounded-md px-3 py-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Full Analytics
            </button>
          </div>

          <div className="h-52 flex items-end gap-3 pt-4 border-b border-slate-100 pb-3">
            {hourlyBuckets.map((bucket) => {
              const pct = Math.max(8, Math.round((bucket.amount / maxBar) * 100));
              return (
                <div key={bucket.slot} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    ৳{(bucket.amount / 1000).toFixed(1)}k
                  </span>
                  <div className="w-full max-w-[44px] bg-slate-100 rounded-t-sm h-36 flex items-end overflow-hidden">
                    <div
                      className={`w-full rounded-t-sm transition-all duration-300 ${
                        bucket.slot === 'Now' ? 'bg-slate-900' : 'bg-slate-700/80'
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="text-xs text-slate-500 whitespace-nowrap">{bucket.slot}</span>
                </div>
              );
            })}
          </div>

          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2">
            {orderTypeSplit.map((ch) => (
              <div key={ch.label}>
                <div className="text-xs text-slate-500">{ch.label}</div>
                <div className="text-sm font-semibold font-mono tabular-nums text-slate-900 mt-0.5">
                  {formatMoney(ch.value, branch.currency)}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Low Stock & Attendance Summary */}
        <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between space-y-5">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-semibold text-slate-900">Inventory Alerts</h2>
              <button
                onClick={() => onNavigate('inventory')}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Ledger
              </button>
            </div>
            {lowStockItems.length === 0 ? (
              <p className="text-xs text-slate-500 py-3 border-t border-slate-100">
                All raw ingredients are above minimum threshold levels.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 border-t border-slate-100">
                {lowStockItems.map((ing) => (
                  <div key={ing.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span className="truncate">{ing.name}</span>
                      </div>
                      <div className="text-xs text-slate-500">
                        Min {ing.min_stock} {ing.unit} · {ing.supplier_name}
                      </div>
                    </div>
                    <span className="text-xs font-mono font-semibold tabular-nums text-red-600 shrink-0">
                      {ing.current_stock} {ing.unit}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-slate-500" />
                Shift Attendance
              </span>
              <button
                onClick={() => onNavigate('hr')}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Manage HR
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 rounded-md p-2.5 border border-slate-100">
              <div>
                <div className="text-base font-bold font-mono tabular-nums text-emerald-700">
                  {state.staff.filter((s) => s.attendance_status === 'checked_in').length}
                </div>
                <div className="text-[11px] text-slate-500">On Time</div>
              </div>
              <div>
                <div className="text-base font-bold font-mono tabular-nums text-amber-600">
                  {state.staff.filter((s) => s.attendance_status === 'late').length}
                </div>
                <div className="text-[11px] text-slate-500">Late</div>
              </div>
              <div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-600">
                  {state.staff.filter((s) => s.attendance_status === 'on_leave').length}
                </div>
                <div className="text-[11px] text-slate-500">On Leave</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Row: Top-Selling Items & Branch Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900">Top-Selling Menu Items</h2>
            <button
              onClick={() => onNavigate('pos')}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Open POS
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="text-left py-2 font-medium">Item</th>
                  <th className="text-right py-2 font-medium">Qty Sold</th>
                  <th className="text-right py-2 font-medium">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {topSelling.map((item) => (
                  <tr key={item.name} className="hover:bg-slate-50/70">
                    <td className="py-2.5 font-medium text-slate-900">{item.name}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-slate-600">{item.qty}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatMoney(item.revenue, branch.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-slate-900">Branch-Wise &amp; Recent Activity</h2>
            <span className="text-xs text-slate-500">Multi-branch ledger</span>
          </div>
          <div className="divide-y divide-slate-100">
            {state.branches.map((br) => {
              const brOrders = state.orders.filter(
                (o) => o.branch_id === br.id && o.status !== 'void' && !o.deleted_at
              );
              const brRev = brOrders.reduce((s, o) => s + o.total, 0);
              return (
                <div key={br.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div>
                    <div className="font-medium text-slate-900">
                      {br.name} <span className="text-xs font-mono text-slate-500">({br.code})</span>
                    </div>
                    <div className="text-xs text-slate-500">{br.address}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono tabular-nums font-semibold text-slate-900">
                      {formatMoney(brRev, br.currency)}
                    </div>
                    <div className="text-xs text-slate-500 tabular-nums">{brOrders.length} orders</div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100">
            <div className="text-xs font-medium text-slate-500 mb-2">Latest Audit Events</div>
            <div className="space-y-1.5">
              {state.audit_logs.slice(0, 2).map((log) => (
                <div key={log.id} className="text-xs text-slate-600 flex items-center justify-between gap-3">
                  <span className="truncate">{log.summary}</span>
                  <span className="text-slate-400 whitespace-nowrap shrink-0">
                    {formatTimeAgo(log.created_at)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
