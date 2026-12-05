import React, { useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  ChefHat,
  CheckCircle2,
  ClipboardCheck,
  Fingerprint,
  LayoutGrid,
  Mail,
  Package,
  Printer,
  ShieldCheck,
  ShoppingBag,
  TicketPercent,
  Wallet,
} from 'lucide-react';
import { Branch, RestaurantState } from '../types/restaurant';
import { formatMoney, formatTimeAgo } from '../utils/format';

interface ReportsSystemViewProps {
  mode: 'reports' | 'branches' | 'audit' | 'features';
  state: RestaurantState;
  branch: Branch;
  onMutate: (url: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<unknown>;
  onNavigate?: (nav: string) => void;
}

export const ReportsSystemView: React.FC<ReportsSystemViewProps> = ({
  mode,
  state,
  branch,
  onMutate,
  onNavigate,
}) => {
  const [vatRate, setVatRate] = useState(String(branch.vat_rate));
  const [svcRate, setSvcRate] = useState(String(branch.service_charge_rate));
  const [vatInclusive, setVatInclusive] = useState(branch.vat_inclusive);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  if (mode === 'features') {
    const branchOrders = state.orders.filter((o) => o.branch_id === branch.id && !o.deleted_at);
    const paidOrders = branchOrders.filter((o) => o.status === 'paid');
    const branchLowStock = state.ingredients.filter((i) => i.current_stock <= i.min_stock);
    const branchEmails = state.email_alerts.filter((e) => e.branch_id === branch.id);
    const activeTables = state.tables.filter(
      (t) => t.branch_id === branch.id && t.status === 'occupied'
    );
    const activeKots = state.kot_tickets.filter(
      (k) => k.branch_id === branch.id && k.status !== 'served'
    );
    const branchStaff = state.staff.filter((s) => s.branch_id === branch.id);
    const onlineBiometric = state.biometric_devices.filter(
      (d) => d.branch_id === branch.id && d.status === 'online'
    );
    const activeCoupons = state.coupons.filter((c) => c.is_active);

    const modules = [
      {
        title: 'Multi-Channel POS & Promo Coupons',
        nav: 'pos',
        icon: ShoppingBag,
        metric: `${activeCoupons.length} active coupons · ${branchOrders.length} orders`,
        summary:
          'Dine-in, Takeaway, and Delivery tickets with modifiers, split/hold draft orders, promo coupon codes, and live Recipe BOM deduction preview.',
        capabilities: [
          'Instant dine-in table assignment & takeaway/delivery channels',
          'Promo codes (WELCOME10, VIP150, LUNCH50) & manager discounts',
          'Auto-BOM ingredient deduction triggered immediately upon sale',
        ],
      },
      {
        title: 'Floor Plan, Reservations & Waitlist',
        nav: 'floor',
        icon: LayoutGrid,
        metric: `${activeTables.length}/${state.tables.filter((t) => t.branch_id === branch.id).length} tables occupied`,
        summary:
          'Visual dining hall zoning, table merge/transfer, guest capacity alerts, and reservation/walk-in waitlist queue with SMS status tracking.',
        capabilities: [
          '1-click table transfer & multi-table party merging',
          'Walk-in waitlist & scheduled table reservation booking',
          'Live occupied/available/reserved status synced over WebSockets',
        ],
      },
      {
        title: 'Live WebSocket Kitchen Display (KDS)',
        nav: 'kds',
        icon: ChefHat,
        metric: `${activeKots.length} active kitchen tickets`,
        summary:
          'Real-time station routing (Grill, Fry, Drinks, Tandoor) with elapsed prep timers and 1-tap ticket transitions pushed to POS and Floor views.',
        capabilities: [
          'Station-filtered KOT tickets with modifier alerts',
          'Server-authoritative WebSocket push on Pending → Preparing → Ready',
          'Clickable KDS alerts jump directly to the ticket on screen',
        ],
      },
      {
        title: 'Manager Stock Intake (+/-) & Low-Stock Emails',
        nav: 'inventory',
        icon: Package,
        metric: `${branchLowStock.length} low-stock · ${branchEmails.length} email alerts`,
        summary:
          'Branch Manager purchases flow directly into stock with automatic Previous + Bought = New calculation, weighted avg cost, BOM auto-minus on sale, and automated low-stock emails.',
        capabilities: [
          'Manager Purchase Intake with live Prev + Qty = New preview & expense sync',
          'Wastage & stock audit (+/-) adjustments with weighted cost ledger',
          'Automated low-stock emails sent to Branch Manager & Super Admin',
        ],
      },
      {
        title: 'Biometric Attendance & Super Admin Payroll RBAC',
        nav: 'hr',
        icon: Fingerprint,
        metric: `${onlineBiometric.length} biometric terminals · ${branchStaff.length} staff`,
        summary:
          'ZKTeco/Suprema biometric punch ingestion with shift tardiness tracking, leave approvals, and strict Super Admin-only salary & payroll visibility.',
        capabilities: [
          'Real-time biometric terminal clock-in/out & device sync events',
          'Super Admin full staff onboarding, removal, salary & NID/bank access',
          'Redacted payroll payloads on both REST API & WebSockets for other roles',
        ],
      },
      {
        title: 'Cash Register Reconciliation & End-of-Day Z-Report',
        nav: 'reports',
        icon: Wallet,
        metric: `${paidOrders.length} settled bills · ${state.expenses.filter((e) => e.branch_id === branch.id).length} expenses`,
        summary:
          'Shift cash drawer opening/closing variance check, multi-tender settlements, supplier payable settlements, VAT/service charge audit, and printable Z-Report.',
        capabilities: [
          'Cash, Card, Mobile Wallet & Split-tender order settlements',
          'Supplier payable ledger & cash/bank expense recording',
          'Printable End-of-Day Z-Report + immutable system audit logs',
        ],
      },
    ];

    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Restaurant OS Essential Capabilities &amp; Operational Modules
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Complete end-to-end restaurant operating system modules active for {branch.name}. Click any module to jump directly into its workspace.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
            <span className="px-2.5 py-1 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded">
              WS Real-Time Sync Active
            </span>
            <span className="px-2.5 py-1 bg-slate-100 border border-slate-200 text-slate-700 rounded">
              {state.products.length} Menu Items · {state.ingredients.length} BOM Ingredients
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {modules.map((mod) => {
            const Icon = mod.icon;
            return (
              <div
                key={mod.title}
                className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 bg-slate-100 rounded-md text-slate-800">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">{mod.title}</h3>
                        <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                          {mod.metric}
                        </div>
                      </div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{mod.summary}</p>
                  <ul className="space-y-1.5 pt-1">
                    {mod.capabilities.map((cap) => (
                      <li key={cap} className="flex items-start gap-2 text-xs text-slate-700">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{cap}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {onNavigate && (
                  <div className="pt-3 border-t border-slate-100 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onNavigate(mod.nav)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
                    >
                      <span>Open Module</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex items-start gap-3">
            <TicketPercent className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-semibold text-slate-900">Active Promo Codes</div>
              <div className="text-[11px] font-mono text-slate-600 mt-1">
                {activeCoupons.map((c) => c.code).join(' · ') || 'None'}
              </div>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex items-start gap-3">
            <Mail className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-semibold text-slate-900">Low-Stock Email Dispatch</div>
              <div className="text-[11px] text-slate-600 mt-1">
                Automatically notifies Branch Manager &amp; Super Admin when inventory hits reorder threshold.
              </div>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex items-start gap-3">
            <ClipboardCheck className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
            <div>
              <div className="text-xs font-semibold text-slate-900">Click-to-Details Alerts</div>
              <div className="text-[11px] text-slate-600 mt-1">
                Every Bell notification and live WebSocket banner jumps straight to the target ticket, stock item, or staff profile.
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'audit') {
    return (
      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Immutable System Audit Logs</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Tracks sensitive operations: voids, refunds, discounts, tax updates, stock purchases, email alerts, and register closes.
          </p>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
              <th className="text-left px-4 py-3 font-medium">Timestamp</th>
              <th className="text-left px-4 py-3 font-medium">Actor</th>
              <th className="text-left px-4 py-3 font-medium">Action</th>
              <th className="text-left px-4 py-3 font-medium">Entity</th>
              <th className="text-left px-4 py-3 font-medium">Audit Summary</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {state.audit_logs.map((log) => (
              <tr key={log.id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                  {formatTimeAgo(log.created_at)}
                </td>
                <td className="px-4 py-3 text-xs">
                  <div className="font-medium text-slate-900">{log.user_name}</div>
                  <div className="text-slate-500">{log.role_name}</div>
                </td>
                <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800">
                  {log.action}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-slate-500">{log.entity}</td>
                <td className="px-4 py-3 text-xs text-slate-700">{log.summary}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (mode === 'branches') {
    const saveTaxConfig = async (e: React.FormEvent) => {
      e.preventDefault();
      await onMutate('/api/branches/settings', 'POST', {
        branch_id: branch.id,
        vat_rate: Number(vatRate),
        service_charge_rate: Number(svcRate),
        vat_inclusive: vatInclusive,
      });
      setSavedMsg('Tax & Service Charge settings saved.');
      setTimeout(() => setSavedMsg(null), 2500);
    };

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={saveTaxConfig}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <h2 className="text-base font-semibold text-slate-900 border-b border-slate-100 pb-3">
              Branch Tax &amp; Service Charge ({branch.name})
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">VAT Rate (%)</label>
                <input
                  type="number"
                  step="0.5"
                  value={vatRate}
                  onChange={(e) => setVatRate(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Dine-In Service Charge (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={svcRate}
                  onChange={(e) => setSvcRate(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-md"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={vatInclusive}
                onChange={(e) => setVatInclusive(e.target.checked)}
              />
              Menu prices are VAT-Inclusive
            </label>
            {savedMsg && <div className="text-xs text-emerald-700 font-medium">{savedMsg}</div>}
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
            >
              Update Branch Settings
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h2 className="text-base font-semibold text-slate-900 border-b border-slate-100 pb-3">
              Configured Branches
            </h2>
            <div className="divide-y divide-slate-100">
              {state.branches.map((br) => (
                <div key={br.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {br.name} ({br.code})
                    </div>
                    <div className="text-slate-500">
                      {br.address} · BIN: {br.vat_no}
                    </div>
                  </div>
                  <span className="font-mono text-emerald-700 font-semibold">ACTIVE</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* RBAC Roles */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <div className="px-5 py-3 border-b border-slate-200 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-slate-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              RBAC Roles &amp; Module Permissions Matrix
            </h3>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                <th className="text-left px-4 py-2.5 font-medium">Role</th>
                <th className="text-left px-4 py-2.5 font-medium">Scope</th>
                <th className="text-left px-4 py-2.5 font-medium">Permission Codes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.roles.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                    {r.name}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{r.description}</td>
                  <td className="px-4 py-2.5 font-mono text-xs text-slate-700">
                    {r.permissions.join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // Reports & Analytics + End-of-Day Z-Report Mode
  const branchPayments = state.payments.filter((p) => p.branch_id === branch.id);
  const byMethod = new Map<string, number>();
  branchPayments.forEach((p) => {
    byMethod.set(p.method, (byMethod.get(p.method) || 0) + p.amount);
  });

  const branchOrders = state.orders.filter(
    (o) => o.branch_id === branch.id && o.status !== 'void' && !o.deleted_at
  );
  const paidOrders = branchOrders.filter((o) => o.status === 'paid');
  const grossSales = paidOrders.reduce((s, o) => s + o.subtotal, 0);
  const totalDiscounts = paidOrders.reduce((s, o) => s + o.discount, 0);
  const netRevenue = paidOrders.reduce((s, o) => s + o.total, 0);
  const totalVat = branchOrders.reduce((s, o) => s + o.vat, 0);
  const totalService = branchOrders.reduce((s, o) => s + o.service_charge, 0);
  const totalWasteValue = state.inventory_ledger
    .filter((l) => l.branch_id === branch.id && l.type === 'wastage')
    .reduce((s, l) => s + Math.abs(l.qty_change) * l.unit_cost, 0);
  const totalBomConsumption = state.inventory_ledger
    .filter((l) => l.branch_id === branch.id && l.type === 'sale')
    .reduce((s, l) => s + Math.abs(l.qty_change) * l.unit_cost, 0);
  const totalBranchExpenses = state.expenses
    .filter((e) => e.branch_id === branch.id)
    .reduce((s, e) => s + e.amount, 0);
  const activeShift = state.cash_sessions.find((s) => s.branch_id === branch.id && s.status === 'open');
  const cashCollected = byMethod.get('cash') || 0;

  return (
    <div className="space-y-6">
      {/* End-of-Day Z-Report Summary */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-slate-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                End-of-Day Z-Report ({branch.name})
              </h2>
              <p className="text-xs text-slate-500">
                Live shift reconciliation across POS orders, BOM COGS, cash drawer, and branch expenses.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-md hover:bg-slate-50 text-slate-700 cursor-pointer print:hidden"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print Z-Report</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-[11px] text-slate-500">Gross Menu Sales</div>
            <div className="text-base font-mono font-bold tabular-nums text-slate-900 mt-1">
              {formatMoney(grossSales, branch.currency)}
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-[11px] text-slate-500">Collected Net Total</div>
            <div className="text-base font-mono font-bold tabular-nums text-emerald-700 mt-1">
              {formatMoney(netRevenue, branch.currency)}
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-[11px] text-slate-500">Auto-Deducted BOM Cost</div>
            <div className="text-base font-mono font-bold tabular-nums text-slate-900 mt-1">
              {formatMoney(totalBomConsumption, branch.currency)}
            </div>
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-md">
            <div className="text-[11px] text-slate-500">Expected Cash Drawer</div>
            <div className="text-base font-mono font-bold tabular-nums text-slate-900 mt-1">
              {formatMoney(
                (activeShift?.opening_cash || 0) + cashCollected,
                branch.currency
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
          <div className="flex justify-between p-2.5 border border-slate-100 rounded">
            <span className="text-slate-500">Settled Bills</span>
            <span className="font-mono font-semibold text-slate-900">{paidOrders.length}</span>
          </div>
          <div className="flex justify-between p-2.5 border border-slate-100 rounded">
            <span className="text-slate-500">Promo &amp; Manual Discounts</span>
            <span className="font-mono font-semibold text-amber-700">
              -{formatMoney(totalDiscounts, branch.currency)}
            </span>
          </div>
          <div className="flex justify-between p-2.5 border border-slate-100 rounded">
            <span className="text-slate-500">Branch Expenses</span>
            <span className="font-mono font-semibold text-red-600">
              {formatMoney(totalBranchExpenses, branch.currency)}
            </span>
          </div>
          <div className="flex justify-between p-2.5 border border-slate-100 rounded">
            <span className="text-slate-500">Shift Status</span>
            <span className="font-mono font-semibold text-emerald-700 uppercase">
              {activeShift ? 'OPEN' : 'CLOSED'}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 border-b border-slate-100 pb-3">
            Payment Method Breakdown
          </h2>
          {byMethod.size === 0 ? (
            <p className="text-xs text-slate-500">No settled payments recorded yet for this branch.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {Array.from(byMethod.entries()).map(([method, amt]) => (
                <div key={method} className="py-2.5 flex justify-between text-sm">
                  <span className="uppercase font-medium text-slate-700">
                    {method.replace('_', ' ')}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {formatMoney(amt, branch.currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 border-b border-slate-100 pb-3">
            VAT, Service Charge &amp; Wastage Summary
          </h2>
          <div className="divide-y divide-slate-100 text-sm">
            <div className="py-2.5 flex justify-between">
              <span className="text-slate-600">Collected / Billed VAT ({branch.vat_rate}%)</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {formatMoney(totalVat, branch.currency)}
              </span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span className="text-slate-600">Dine-In Service Charge</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {formatMoney(totalService, branch.currency)}
              </span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span className="text-slate-600">Recorded Ingredient Wastage Cost</span>
              <span className="font-mono tabular-nums font-semibold text-red-600">
                {formatMoney(totalWasteValue, branch.currency)}
              </span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span className="text-slate-600">Refunds Issued</span>
              <span className="font-mono tabular-nums font-semibold text-amber-700">
                {formatMoney(
                  state.refunds
                    .filter((r) => r.branch_id === branch.id)
                    .reduce((s, r) => s + r.amount, 0),
                  branch.currency
                )}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

