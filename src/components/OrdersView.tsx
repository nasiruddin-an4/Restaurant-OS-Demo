import React, { useEffect, useState } from 'react';
import {
  Ban,
  Clock,
  CreditCard,
  Eye,
  Play,
  Printer,
  Radio,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  Branch,
  LiveSocketEvent,
  Order,
  PaymentMethod,
  RestaurantState,
} from '../types/restaurant';
import {
  formatClockTime,
  formatDurationMmSs,
  formatMoney,
  formatTimeAgo,
  getKotPrepMetrics,
  getOrderPrepInfo,
} from '../utils/format';

interface OrdersViewProps {
  state: RestaurantState;
  branch: Branch;
  focusedOrderId: string | null;
  onClearFocus: () => void;
  onMutate: (url: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<unknown>;
  wsConnected?: boolean;
  liveEvents?: LiveSocketEvent[];
}

const PAYMENT_METHODS: { id: PaymentMethod; label: string }[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'card', label: 'Card' },
  { id: 'bkash', label: 'bKash' },
  { id: 'nagad', label: 'Nagad' },
  { id: 'rocket', label: 'Rocket' },
  { id: 'bank_transfer', label: 'Bank Transfer' },
  { id: 'sslcommerz', label: 'SSLCommerz' },
];

export const OrdersView: React.FC<OrdersViewProps> = ({
  state,
  branch,
  focusedOrderId,
  onClearFocus,
  onMutate,
  wsConnected = true,
  liveEvents = [],
}) => {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [detailOrderId, setDetailOrderId] = useState<string | null>(focusedOrderId);
  const [billingOrderId, setBillingOrderId] = useState<string | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (focusedOrderId) {
      setDetailOrderId(focusedOrderId);
    }
  }, [focusedOrderId]);

  // Split payment lines
  const [payLines, setPayLines] = useState<
    { method: PaymentMethod; amount: string; reference: string }[]
  >([{ method: 'cash', amount: '', reference: '' }]);
  const [discountEdit, setDiscountEdit] = useState<string>('');
  const [payError, setPayError] = useState<string | null>(null);

  const activeDetailOrder = state.orders.find((o) => o.id === detailOrderId) || null;
  const activeBillingOrder = state.orders.find((o) => o.id === billingOrderId) || null;

  const orderLiveEvents = liveEvents.filter((e) => e.domain === 'order').slice(0, 3);

  const branchOrders = state.orders.filter((o) => {
    if (o.branch_id !== branch.id || o.deleted_at) return false;
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        o.order_no.toLowerCase().includes(q) ||
        (o.table_number || '').toLowerCase().includes(q) ||
        (o.customer_name || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const openSettlement = (order: Order) => {
    setDetailOrderId(null);
    setBillingOrderId(order.id);
    setDiscountEdit(String(order.discount));
    const due = Math.max(0, order.total - order.paid_amount);
    setPayLines([{ method: 'cash', amount: due.toFixed(2), reference: '' }]);
    setPayError(null);
  };

  const handleSettle = async () => {
    if (!activeBillingOrder) return;
    setPayError(null);
    const parsed = payLines
      .map((l) => ({
        method: l.method,
        amount: Number(l.amount) || 0,
        reference: l.reference,
      }))
      .filter((l) => l.amount > 0);
    if (parsed.length === 0) {
      setPayError('Enter at least one payment amount.');
      return;
    }

    try {
      const updated = (await onMutate(`/api/orders/${activeBillingOrder.id}/pay`, 'POST', {
        payments: parsed,
        discount: Number(discountEdit) || 0,
      })) as Order;
      setBillingOrderId(null);
      onClearFocus();
      if (updated.status === 'paid') {
        setReceiptOrder(updated);
      }
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Payment failed');
    }
  };

  const handleVoid = async (order: Order) => {
    await onMutate(`/api/orders/${order.id}/void`, 'POST', {
      reason: 'Voided from Orders Console',
    });
  };

  const handleRefund = async (order: Order) => {
    await onMutate(`/api/orders/${order.id}/refund`, 'POST', {
      amount: order.paid_amount,
      reason: 'Customer bill adjustment / return',
    });
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {['all', 'draft', 'preparing', 'ready', 'served', 'billed', 'paid', 'void'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap cursor-pointer ${
                statusFilter === st
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-slate-200 rounded-md text-xs font-mono">
            <Radio
              className={`w-3.5 h-3.5 ${wsConnected ? 'text-emerald-600' : 'text-amber-600'}`}
            />
            <span className="text-slate-700">
              {wsConnected ? 'Order WS Live' : 'Reconnecting'}
            </span>
          </div>

          <div className="relative w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Order #, table, or guest..."
              className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-md"
            />
          </div>
        </div>
      </div>

      {/* Live WebSocket Order Event Feed */}
      {orderLiveEvents.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono font-semibold text-emerald-700 shrink-0">
              LIVE ORDER STREAM
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-slate-700 truncate">{orderLiveEvents[0].summary}</span>
            <span className="text-[11px] font-mono text-slate-400 shrink-0">
              {formatTimeAgo(orderLiveEvents[0].timestamp)}
            </span>
          </div>
          {orderLiveEvents[0].entity_id && (
            <button
              type="button"
              onClick={() => setDetailOrderId(orderLiveEvents[0].entity_id!)}
              className="text-xs font-semibold text-slate-900 hover:underline cursor-pointer shrink-0"
            >
              Open Order Details →
            </button>
          )}
        </div>
      )}

      {/* Orders Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-xs text-slate-500">
              <th className="text-left px-4 py-3 font-medium whitespace-nowrap">Order No</th>
              <th className="text-left px-4 py-3 font-medium whitespace-nowrap">Type / Table</th>
              <th className="text-left px-4 py-3 font-medium min-w-[200px]">Items</th>
              <th className="text-left px-4 py-3 font-medium whitespace-nowrap">Kitchen Prep / ETA</th>
              <th className="text-left px-4 py-3 font-medium whitespace-nowrap">Status</th>
              <th className="text-right px-4 py-3 font-medium whitespace-nowrap">Total</th>
              <th className="text-right px-4 py-3 font-medium whitespace-nowrap">Paid</th>
              <th className="text-right px-4 py-3 font-medium whitespace-nowrap">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {branchOrders.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-xs text-slate-400">
                  No orders match the current filter or search query.
                </td>
              </tr>
            ) : (
              branchOrders.map((ord) => {
                const prep = getOrderPrepInfo(ord, state.kot_tickets, nowMs);
                const statusBadgeStyle =
                  ord.status === 'paid'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : ord.status === 'void' || ord.status === 'cancelled'
                    ? 'bg-red-50 text-red-700 border-red-200'
                    : ord.status === 'billed'
                    ? 'bg-sky-50 text-sky-700 border-sky-200'
                    : ord.status === 'draft'
                    ? 'bg-slate-100 text-slate-700 border-slate-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200';

                return (
                  <tr
                    key={ord.id}
                    className={`hover:bg-slate-50/80 transition-colors ${
                      detailOrderId === ord.id ? 'bg-slate-50' : ''
                    }`}
                  >
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setDetailOrderId(ord.id)}
                        className="font-mono font-semibold text-xs text-slate-900 hover:underline cursor-pointer whitespace-nowrap block"
                      >
                        {ord.order_no}
                      </button>
                      <div className="text-[11px] text-slate-500 mt-0.5 whitespace-nowrap">
                        {formatTimeAgo(ord.created_at)}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      <div className="font-medium text-slate-800 capitalize whitespace-nowrap">
                        {ord.type.replace('_', ' ')}
                        {ord.table_number ? ` · ${ord.table_number}` : ''}
                      </div>
                      <div className="text-slate-500 mt-0.5 whitespace-nowrap">
                        {ord.customer_name || 'Walk-in'}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700">
                      <div className="line-clamp-1 font-medium text-slate-800">
                        {ord.items.map((i) => `${i.qty}× ${i.product_name}`).join(', ')}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {ord.items.reduce((s, i) => s + i.qty, 0)} item
                        {ord.items.reduce((s, i) => s + i.qty, 0) === 1 ? '' : 's'}
                        {ord.waiter_name ? ` · ${ord.waiter_name}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      {ord.status === 'draft' ? (
                        <span className="text-slate-400">Held draft</span>
                      ) : ord.status === 'void' || ord.status === 'cancelled' ? (
                        <span className="text-slate-400">—</span>
                      ) : prep.hasStarted ? (
                        <div>
                          <div className="font-mono font-semibold text-slate-800 flex items-center gap-1">
                            <Clock className="w-3 h-3 text-slate-400" />
                            <span>Start {formatClockTime(prep.startedAt)}</span>
                          </div>
                          {prep.isAllReady ? (
                            <div className="text-[11px] font-mono text-emerald-700 mt-0.5">
                              {prep.readyAt
                                ? `Ready ${formatClockTime(prep.readyAt)}`
                                : 'Ready to serve'}
                            </div>
                          ) : prep.isLate ? (
                            <div className="text-[11px] font-mono font-bold text-red-700 mt-0.5">
                              LATE +{prep.lateMins}m ({formatDurationMmSs(prep.elapsedMs)})
                            </div>
                          ) : (
                            <div className="text-[11px] font-mono text-amber-800 mt-0.5">
                              ~{prep.remainingMins}m left ({formatDurationMmSs(prep.elapsedMs)})
                            </div>
                          )}
                        </div>
                      ) : (
                        <div>
                          <div className="text-slate-600 font-medium">Waiting Kitchen</div>
                          <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                            Est. ~{prep.estimatedMins}m once started
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-[11px] font-semibold uppercase border rounded ${statusBadgeStyle}`}
                      >
                        {ord.status}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatMoney(ord.total, branch.currency)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {formatMoney(ord.paid_amount, branch.currency)}
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {ord.status === 'draft' && (
                          <button
                            type="button"
                            onClick={() => onMutate(`/api/orders/${ord.id}/resume`, 'POST')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-amber-600 text-white rounded hover:bg-amber-700 cursor-pointer"
                            title="Send Draft to Kitchen (KOT)"
                          >
                            <Play className="w-3 h-3" />
                            <span>Send KOT</span>
                          </button>
                        )}
                        {ord.status !== 'paid' && ord.status !== 'void' && (
                          <button
                            type="button"
                            onClick={() => openSettlement(ord)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer"
                            title="Settle Bill"
                          >
                            <CreditCard className="w-3 h-3" />
                            <span>Pay</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDetailOrderId(ord.id)}
                          className="p-1.5 border border-slate-200 text-slate-600 rounded hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                          title="View Order Details"
                          aria-label="View Order Details"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setReceiptOrder(ord)}
                          className="p-1.5 border border-slate-200 text-slate-600 rounded hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                          title="Print Receipt"
                          aria-label="Print Receipt"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        {ord.status === 'paid' && ord.paid_amount > 0 && (
                          <button
                            type="button"
                            onClick={() => handleRefund(ord)}
                            className="p-1.5 border border-amber-200 text-amber-800 rounded hover:bg-amber-50 cursor-pointer"
                            title="Issue Refund"
                            aria-label="Issue Refund"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {ord.status !== 'paid' && ord.status !== 'void' && (
                          <button
                            type="button"
                            onClick={() => handleVoid(ord)}
                            className="p-1.5 border border-red-200 text-red-700 rounded hover:bg-red-50 cursor-pointer"
                            title="Void Order"
                            aria-label="Void Order"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Order Details Modal (opened directly from notifications or table row) */}
      {activeDetailOrder && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setDetailOrderId(null);
              onClearFocus();
            }
          }}
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-semibold font-mono text-slate-900">
                    {activeDetailOrder.order_no}
                  </h3>
                  <span className="text-xs font-semibold uppercase text-amber-700">
                    {activeDetailOrder.status}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 capitalize">
                  {activeDetailOrder.type.replace('_', ' ')}
                  {activeDetailOrder.table_number ? ` · Table ${activeDetailOrder.table_number}` : ''} ·{' '}
                  {activeDetailOrder.customer_name || 'Walk-in Guest'} · Waiter:{' '}
                  {activeDetailOrder.waiter_name || 'Cashier'} ·{' '}
                  {formatTimeAgo(activeDetailOrder.created_at)}
                </p>
              </div>
              <button
                onClick={() => {
                  setDetailOrderId(null);
                  onClearFocus();
                }}
                className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            {(() => {
              const detailPrep = getOrderPrepInfo(activeDetailOrder, state.kot_tickets, nowMs);
              const detailKots = state.kot_tickets.filter(
                (k) => k.order_id === activeDetailOrder.id && k.status !== 'cancelled'
              );
              if (activeDetailOrder.status === 'draft' || activeDetailOrder.status === 'void') {
                return null;
              }
              return (
                <div
                  className={`rounded-md border p-3.5 text-xs space-y-2 ${
                    detailPrep.isLate
                      ? 'bg-red-50/70 border-red-200'
                      : detailPrep.hasStarted && !detailPrep.isAllReady
                      ? 'bg-amber-50/70 border-amber-200'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-600" />
                      <span>Kitchen Prep &amp; Customer ETA</span>
                    </div>
                    {detailPrep.hasStarted ? (
                      detailPrep.isAllReady ? (
                        <span className="font-mono font-semibold text-emerald-700">
                          Ready {detailPrep.readyAt ? `at ${formatClockTime(detailPrep.readyAt)}` : ''}
                        </span>
                      ) : detailPrep.isLate ? (
                        <span className="font-mono font-bold text-red-700">
                          Running Late (+{detailPrep.lateMins}m overdue)
                        </span>
                      ) : (
                        <span className="font-mono font-semibold text-amber-800">
                          ~{detailPrep.remainingMins} mins left · Ready ~{formatClockTime(detailPrep.estimatedReadyIso)}
                        </span>
                      )
                    ) : (
                      <span className="font-mono text-slate-600">
                        Not started yet · Est. {detailPrep.estimatedMins}m once started
                      </span>
                    )}
                  </div>

                  {detailPrep.hasStarted && (
                    <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                      <div>
                        <div className="text-slate-500">Started At</div>
                        <div className="font-mono font-semibold text-slate-900">
                          {formatClockTime(detailPrep.startedAt)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Elapsed Time</div>
                        <div className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatDurationMmSs(detailPrep.elapsedMs)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">Target Prep</div>
                        <div className="font-mono font-semibold text-slate-900">
                          {detailPrep.estimatedMins} mins
                        </div>
                      </div>
                    </div>
                  )}

                  {detailKots.length > 0 && (
                    <div className="pt-2 border-t border-slate-200/70 space-y-1">
                      {detailKots.map((k) => {
                        const km = getKotPrepMetrics(k, nowMs);
                        return (
                          <div
                            key={k.id}
                            className="flex items-center justify-between text-[11px] font-mono"
                          >
                            <span className="text-slate-700">
                              {k.station} ({k.status.toUpperCase()})
                            </span>
                            <span
                              className={
                                km.isLate
                                  ? 'text-red-700 font-bold'
                                  : k.status === 'ready' || k.status === 'served'
                                  ? 'text-emerald-700 font-semibold'
                                  : 'text-slate-600'
                              }
                            >
                              {k.started_at
                                ? k.status === 'ready' || k.status === 'served'
                                  ? `Started ${formatClockTime(k.started_at)} · Ready ${formatClockTime(k.ready_at)}`
                                  : km.isLate
                                  ? `Started ${formatClockTime(k.started_at)} · LATE +${km.lateMins}m`
                                  : `Started ${formatClockTime(k.started_at)} · ~${km.remainingMins}m left`
                                : `Queued · Est. ${km.estimatedMins}m`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="border border-slate-200 rounded-md divide-y divide-slate-100">
              {activeDetailOrder.items.map((item) => (
                <div key={item.id} className="px-3.5 py-2.5 flex items-start justify-between gap-3 text-xs">
                  <div>
                    <div className="font-medium text-slate-900">
                      <span className="font-mono font-bold mr-1.5">{item.qty}×</span>
                      {item.product_name}
                      {item.variant_name ? ` (${item.variant_name})` : ''}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      Station: {item.kitchen_station} · Prep:{' '}
                      <span className="uppercase font-semibold">{item.status}</span>
                    </div>
                    {item.addons.length > 0 && (
                      <div className="text-slate-500 mt-0.5">
                        Add-ons: {item.addons.map((a) => a.name).join(', ')}
                      </div>
                    )}
                    {item.note && (
                      <div className="text-amber-700 font-medium mt-0.5">Note: {item.note}</div>
                    )}
                  </div>
                  <div className="font-mono font-semibold tabular-nums text-slate-900 shrink-0">
                    {formatMoney(item.total, branch.currency)}
                  </div>
                </div>
              ))}
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 text-xs space-y-1">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(activeDetailOrder.subtotal, branch.currency)}
                </span>
              </div>
              {activeDetailOrder.discount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount</span>
                  <span className="font-mono tabular-nums">
                    -{formatMoney(activeDetailOrder.discount, branch.currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-slate-600">
                <span>VAT ({branch.vat_rate}%)</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(activeDetailOrder.vat, branch.currency)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Service Charge</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(activeDetailOrder.service_charge, branch.currency)}
                </span>
              </div>
              <div className="flex justify-between font-bold text-sm text-slate-900 pt-1.5 border-t border-slate-200">
                <span>Total</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(activeDetailOrder.total, branch.currency)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Paid Amount</span>
                <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                  {formatMoney(activeDetailOrder.paid_amount, branch.currency)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                onClick={() => {
                  setReceiptOrder(activeDetailOrder);
                  setDetailOrderId(null);
                  onClearFocus();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Receipt
              </button>
              {activeDetailOrder.status !== 'paid' && activeDetailOrder.status !== 'void' && (
                <button
                  onClick={() => openSettlement(activeDetailOrder)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  Settle Bill
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Split & Multi-Method Settlement Modal */}
      {activeBillingOrder && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setBillingOrderId(null);
              onClearFocus();
            }
          }}
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Bill Settlement · {activeBillingOrder.order_no}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {activeBillingOrder.table_number
                    ? `Table ${activeBillingOrder.table_number}`
                    : activeBillingOrder.type}{' '}
                  · Supports split payments across Cash, Card &amp; MFS
                </p>
              </div>
              <button
                onClick={() => {
                  setBillingOrderId(null);
                  onClearFocus();
                }}
                className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 bg-slate-50 p-3 rounded-md border border-slate-100 text-xs">
              <div>
                <div className="text-slate-500">Order Total</div>
                <div className="font-mono font-bold text-sm text-slate-900 tabular-nums mt-0.5">
                  {formatMoney(activeBillingOrder.total, branch.currency)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Already Paid</div>
                <div className="font-mono font-semibold text-sm text-emerald-700 tabular-nums mt-0.5">
                  {formatMoney(activeBillingOrder.paid_amount, branch.currency)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Balance Due</div>
                <div className="font-mono font-bold text-sm text-red-700 tabular-nums mt-0.5">
                  {formatMoney(
                    Math.max(0, activeBillingOrder.total - activeBillingOrder.paid_amount),
                    branch.currency
                  )}
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Order Discount ({branch.currency})
              </label>
              <input
                type="number"
                min="0"
                value={discountEdit}
                onChange={(e) => setDiscountEdit(e.target.value)}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-md"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-700">Payment Lines</span>
                <button
                  onClick={() =>
                    setPayLines((prev) => [...prev, { method: 'bkash', amount: '', reference: '' }])
                  }
                  className="text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                >
                  + Add Split Method
                </button>
              </div>
              {payLines.map((line, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2">
                  <select
                    value={line.method}
                    onChange={(e) =>
                      setPayLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, method: e.target.value as PaymentMethod } : l
                        )
                      )
                    }
                    className="col-span-4 px-2 py-1.5 text-xs border border-slate-200 rounded-md"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm.id} value={pm.id}>
                        {pm.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    placeholder="Amount"
                    value={line.amount}
                    onChange={(e) =>
                      setPayLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, amount: e.target.value } : l))
                      )
                    }
                    className="col-span-4 px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
                  />
                  <input
                    placeholder="Ref / TrxID"
                    value={line.reference}
                    onChange={(e) =>
                      setPayLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, reference: e.target.value } : l))
                      )
                    }
                    className="col-span-4 px-2 py-1.5 text-xs border border-slate-200 rounded-md"
                  />
                </div>
              ))}
            </div>

            {payError && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 px-3 py-2 rounded">
                {payError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                onClick={() => {
                  setBillingOrderId(null);
                  onClearFocus();
                }}
                className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-md text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleSettle}
                className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Confirm Payment &amp; Deduct BOM
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 80mm Thermal ESC/POS Receipt Preview Modal */}
      {receiptOrder && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setReceiptOrder(null);
            }
          }}
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-sm w-full p-6 space-y-4">
            <div className="font-mono text-xs text-slate-900 space-y-2 border border-dashed border-slate-300 p-4 rounded bg-slate-50/40">
              <div className="text-center border-b border-dashed border-slate-300 pb-2">
                <div className="font-bold text-sm">{branch.name}</div>
                <div>{branch.address}</div>
                <div>Tel: {branch.phone}</div>
                <div>BIN/VAT: {branch.vat_no}</div>
              </div>
              <div className="flex justify-between">
                <span>Order: {receiptOrder.order_no}</span>
                <span>{receiptOrder.table_number || receiptOrder.type}</span>
              </div>
              <div className="border-t border-b border-dashed border-slate-300 py-2 space-y-1">
                {receiptOrder.items.map((it) => (
                  <div key={it.id} className="flex justify-between">
                    <span>
                      {it.qty}x {it.product_name}
                    </span>
                    <span className="tabular-nums">{it.total.toFixed(2)}</span>
                  </div>
                ))}
              </div>
              <div className="space-y-0.5">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{receiptOrder.subtotal.toFixed(2)}</span>
                </div>
                {receiptOrder.discount > 0 && (
                  <div className="flex justify-between">
                    <span>Discount</span>
                    <span>-{receiptOrder.discount.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>VAT ({branch.vat_rate}%)</span>
                  <span>{receiptOrder.vat.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Service Charge</span>
                  <span>{receiptOrder.service_charge.toFixed(2)}</span>
                </div>
                <div className="flex justify-between font-bold text-sm border-t border-dashed border-slate-300 pt-1">
                  <span>TOTAL ({branch.currency})</span>
                  <span>{receiptOrder.total.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Paid</span>
                  <span>{receiptOrder.paid_amount.toFixed(2)}</span>
                </div>
              </div>
              <div className="text-center pt-2 border-t border-dashed border-slate-300">
                Thank you for dining with us!
              </div>
            </div>

            <div className="flex justify-end gap-2 no-print">
              <button
                onClick={() => setReceiptOrder(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-md cursor-pointer"
              >
                Close
              </button>
              <button
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Print 80mm Receipt
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
