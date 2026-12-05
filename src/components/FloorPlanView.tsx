import React, { useEffect, useRef, useState } from 'react';
import { ArrowRightLeft, Clock, Move, Plus, Receipt, Utensils } from 'lucide-react';
import { Branch, RestaurantState, RestaurantTable, TableStatus } from '../types/restaurant';
import { formatClockTime, formatMoney, getOrderPrepInfo } from '../utils/format';

interface FloorPlanViewProps {
  state: RestaurantState;
  branch: Branch;
  onMutate: (url: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<unknown>;
  onSelectTableForPos: (tableId: string) => void;
  onOpenOrderBilling: (orderId: string) => void;
}

const STATUS_META: Record<
  TableStatus,
  { label: string; bg: string; border: string; text: string }
> = {
  available: {
    label: 'Available',
    bg: 'bg-white',
    border: 'border-slate-300',
    text: 'text-emerald-700',
  },
  occupied: {
    label: 'Occupied',
    bg: 'bg-slate-50',
    border: 'border-slate-400',
    text: 'text-slate-800',
  },
  reserved: {
    label: 'Reserved',
    bg: 'bg-indigo-50/70',
    border: 'border-indigo-300',
    text: 'text-indigo-700',
  },
  preparing: {
    label: 'Preparing',
    bg: 'bg-amber-50/80',
    border: 'border-amber-300',
    text: 'text-amber-800',
  },
  ready_to_serve: {
    label: 'Ready to Serve',
    bg: 'bg-emerald-50',
    border: 'border-emerald-400',
    text: 'text-emerald-800',
  },
  billing: {
    label: 'Billing',
    bg: 'bg-sky-50',
    border: 'border-sky-300',
    text: 'text-sky-800',
  },
  cleaning: {
    label: 'Cleaning',
    bg: 'bg-rose-50/70',
    border: 'border-rose-300',
    text: 'text-rose-700',
  },
};

export const FloorPlanView: React.FC<FloorPlanViewProps> = ({
  state,
  branch,
  onMutate,
  onSelectTableForPos,
  onOpenOrderBilling,
}) => {
  const branchFloors = state.floors.filter((f) => f.branch_id === branch.id);
  const [selectedFloorId, setSelectedFloorId] = useState<string>(branchFloors[0]?.id || '');
  const activeFloorId = branchFloors.some((f) => f.id === selectedFloorId)
    ? selectedFloorId
    : branchFloors[0]?.id || '';

  const floorTables = state.tables.filter(
    (t) => t.branch_id === branch.id && t.floor_id === activeFloorId
  );

  const [editLayout, setEditLayout] = useState(false);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(floorTables[0]?.id || null);
  const [transferTargetId, setTransferTargetId] = useState<string>('');
  const [showAddTable, setShowAddTable] = useState(false);
  const [newTableNo, setNewTableNo] = useState('');
  const [newTableCap, setNewTableCap] = useState(4);
  const [newTableShape, setNewTableShape] = useState<'square' | 'round' | 'rectangle'>('square');
  const [statusError, setStatusError] = useState<string | null>(null);

  const dragRef = useRef<{
    tableId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [dragPositions, setDragPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const selectedTable = state.tables.find((t) => t.id === selectedTableId) || null;
  const activeOrder = selectedTable?.current_order_id
    ? state.orders.find((o) => o.id === selectedTable.current_order_id) || null
    : null;
  const activeOrderPrep = activeOrder
    ? getOrderPrepInfo(activeOrder, state.kot_tickets, nowMs)
    : null;

  const handlePointerDown = (e: React.PointerEvent, table: RestaurantTable) => {
    if (!editLayout) {
      setSelectedTableId(table.id);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      tableId: table.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: dragPositions[table.id]?.x ?? table.pos_x,
      origY: dragPositions[table.id]?.y ?? table.pos_y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const x = Math.max(16, Math.min(700, dragRef.current.origX + dx));
    const y = Math.max(16, Math.min(380, dragRef.current.origY + dy));
    setDragPositions((prev) => ({
      ...prev,
      [dragRef.current!.tableId]: { x, y },
    }));
  };

  const handlePointerUp = async () => {
    if (!dragRef.current) return;
    const { tableId } = dragRef.current;
    const pos = dragPositions[tableId];
    dragRef.current = null;
    if (pos) {
      await onMutate(`/api/tables/${tableId}`, 'PATCH', {
        pos_x: pos.x,
        pos_y: pos.y,
      });
    }
  };

  const handleStatusChange = async (table: RestaurantTable, status: TableStatus) => {
    setStatusError(null);
    try {
      await onMutate(`/api/tables/${table.id}`, 'PATCH', {
        status,
        expected_version: table.version,
      });
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to update table');
    }
  };

  const handleTransfer = async () => {
    if (!selectedTable || !transferTargetId) return;
    setStatusError(null);
    try {
      await onMutate('/api/tables/transfer', 'POST', {
        from_table_id: selectedTable.id,
        to_table_id: transferTargetId,
      });
      setSelectedTableId(transferTargetId);
      setTransferTargetId('');
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Transfer failed');
    }
  };

  const handleCreateTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTableNo.trim()) return;
    setStatusError(null);
    try {
      await onMutate('/api/tables', 'POST', {
        branch_id: branch.id,
        floor_id: activeFloorId,
        number: newTableNo.trim().toUpperCase(),
        capacity: newTableCap,
        shape: newTableShape,
      });
      setNewTableNo('');
      setShowAddTable(false);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Failed to add table');
    }
  };

  return (
    <div className="space-y-4">
      {/* Controls & Floor Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-lg px-4 py-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {branchFloors.map((floor) => (
            <button
              key={floor.id}
              onClick={() => setSelectedFloorId(floor.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeFloorId === floor.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {floor.name} · {floor.section}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setEditLayout((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer ${
              editLayout
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Move className="w-3.5 h-3.5" />
            {editLayout ? 'Done Positioning' : 'Drag & Drop Layout'}
          </button>
          <button
            onClick={() => setShowAddTable((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Table
          </button>
        </div>
      </div>

      {statusError && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs px-4 py-2.5 rounded-lg">
          {statusError}
        </div>
      )}

      {showAddTable && (
        <form
          onSubmit={handleCreateTable}
          className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-end gap-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Table Number</label>
            <input
              value={newTableNo}
              onChange={(e) => setNewTableNo(e.target.value)}
              placeholder="e.g. G-09"
              className="px-3 py-1.5 text-sm border border-slate-300 rounded-md w-32"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Seats</label>
            <select
              value={newTableCap}
              onChange={(e) => setNewTableCap(Number(e.target.value))}
              className="px-3 py-1.5 text-sm border border-slate-300 rounded-md"
            >
              {[2, 4, 6, 8, 10].map((c) => (
                <option key={c} value={c}>
                  {c} Guests
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Shape</label>
            <select
              value={newTableShape}
              onChange={(e) => setNewTableShape(e.target.value as 'square' | 'round' | 'rectangle')}
              className="px-3 py-1.5 text-sm border border-slate-300 rounded-md"
            >
              <option value="square">Square</option>
              <option value="round">Round</option>
              <option value="rectangle">Rectangle</option>
            </select>
          </div>
          <button
            type="submit"
            className="px-4 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
          >
            Save Table
          </button>
        </form>
      )}

      {/* Canvas + Inspector Split */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 bg-white border border-slate-200 rounded-lg p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100 text-xs text-slate-500">
            <span>
              {editLayout
                ? 'Drag any table node to reposition on this floor.'
                : 'Click a table to inspect order, update status, or launch POS.'}
            </span>
            <div className="flex flex-wrap items-center gap-3">
              {Object.entries(STATUS_META).map(([key, meta]) => (
                <span key={key} className={`font-medium ${meta.text}`}>
                  {meta.label}
                </span>
              ))}
            </div>
          </div>

          <div
            className="relative w-full h-[460px] bg-slate-50/70 border border-slate-200 rounded-md overflow-auto"
            style={{
              backgroundImage:
                'radial-gradient(#cbd5e1 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          >
            {floorTables.map((table) => {
              const meta = STATUS_META[table.status];
              const pos = dragPositions[table.id] || { x: table.pos_x, y: table.pos_y };
              const isSelected = selectedTableId === table.id;
              const ord = table.current_order_id
                ? state.orders.find((o) => o.id === table.current_order_id)
                : null;
              const waiter = table.assigned_waiter_id
                ? state.staff.find((s) => s.id === table.assigned_waiter_id)
                : null;

              return (
                <div
                  key={table.id}
                  onPointerDown={(e) => handlePointerDown(e, table)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  style={{
                    left: `${pos.x}px`,
                    top: `${pos.y}px`,
                    width: `${table.width}px`,
                    height: `${table.height}px`,
                  }}
                  className={`absolute select-none border p-3 flex flex-col justify-between transition-shadow ${
                    table.shape === 'round' ? 'rounded-2xl' : 'rounded-lg'
                  } ${meta.bg} ${meta.border} ${
                    isSelected ? 'ring-2 ring-slate-900 shadow-sm' : ''
                  } ${editLayout ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer hover:border-slate-500'}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-bold text-sm text-slate-900">
                      {table.number}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      {table.capacity}P
                    </span>
                  </div>

                  <div>
                    <div className={`text-[11px] font-semibold leading-tight ${meta.text}`}>
                      {meta.label}
                    </div>
                    {ord ? (
                      <>
                        <div className="text-[11px] font-mono tabular-nums text-slate-700 mt-0.5 truncate">
                          {formatMoney(ord.total, branch.currency)}
                        </div>
                        {(() => {
                          const p = getOrderPrepInfo(ord, state.kot_tickets, nowMs);
                          if (!p.hasStarted || p.isAllReady) return null;
                          return (
                            <div
                              className={`text-[10px] font-mono font-semibold truncate ${
                                p.isLate ? 'text-red-700' : 'text-amber-800'
                              }`}
                            >
                              {p.isLate ? `LATE +${p.lateMins}m` : `~${p.remainingMins}m left`}
                            </div>
                          );
                        })()}
                      </>
                    ) : (
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {waiter ? waiter.name.split(' ')[0] : 'Unassigned'}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Table Inspector */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between space-y-5">
          {selectedTable ? (
            <>
              <div className="space-y-4">
                <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                  <div>
                    <div className="text-xs text-slate-500">Selected Table</div>
                    <h3 className="text-xl font-bold text-slate-900 font-mono mt-0.5">
                      {selectedTable.number}
                    </h3>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {selectedTable.capacity} Seats · Lock v{selectedTable.version}
                    </div>
                  </div>
                  <span className={`text-xs font-semibold ${STATUS_META[selectedTable.status].text}`}>
                    {STATUS_META[selectedTable.status].label}
                  </span>
                </div>

                {/* Primary Actions */}
                <div className="grid grid-cols-1 gap-2">
                  <button
                    onClick={() => onSelectTableForPos(selectedTable.id)}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
                  >
                    <Utensils className="w-3.5 h-3.5" />
                    {activeOrder ? 'Add Items in POS' : 'New Dine-In Order'}
                  </button>

                  {activeOrder && (
                    <button
                      onClick={() => onOpenOrderBilling(activeOrder.id)}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold border border-slate-300 text-slate-800 rounded-md hover:bg-slate-50 cursor-pointer"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      Settle Bill ({formatMoney(activeOrder.total, branch.currency)})
                    </button>
                  )}
                </div>

                {/* Waiter Assignment */}
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Assigned Waiter
                  </label>
                  <select
                    value={selectedTable.assigned_waiter_id || ''}
                    onChange={(e) =>
                      onMutate(`/api/tables/${selectedTable.id}`, 'PATCH', {
                        assigned_waiter_id: e.target.value || null,
                      })
                    }
                    className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
                  >
                    <option value="">Unassigned</option>
                    {state.staff
                      .filter((s) => s.branch_id === branch.id)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.role_name})
                        </option>
                      ))}
                  </select>
                </div>

                {/* Quick Status Switcher */}
                <div>
                  <div className="text-xs font-medium text-slate-600 mb-1.5">Table Status</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(Object.keys(STATUS_META) as TableStatus[]).map((st) => (
                      <button
                        key={st}
                        onClick={() => handleStatusChange(selectedTable, st)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded border text-left transition-colors cursor-pointer ${
                          selectedTable.status === st
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {STATUS_META[st].label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Table Transfer */}
                {activeOrder && (
                  <div className="pt-3 border-t border-slate-100">
                    <div className="text-xs font-medium text-slate-600 mb-1.5 flex items-center gap-1.5">
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      Transfer Order to Available Table
                    </div>
                    <div className="flex gap-2">
                      <select
                        value={transferTargetId}
                        onChange={(e) => setTransferTargetId(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                      >
                        <option value="">Select target table...</option>
                        {state.tables
                          .filter((t) => t.branch_id === branch.id && t.status === 'available')
                          .map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.number} ({t.capacity} seats)
                            </option>
                          ))}
                      </select>
                      <button
                        onClick={handleTransfer}
                        disabled={!transferTargetId}
                        className="px-3 py-1.5 text-xs font-medium bg-slate-800 text-white rounded-md disabled:opacity-40 cursor-pointer"
                      >
                        Transfer
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {activeOrder && (
                <div className="pt-3 border-t border-slate-200 text-xs space-y-1.5">
                  <div className="flex justify-between font-medium text-slate-900">
                    <span>Active Order {activeOrder.order_no}</span>
                    <span className="font-mono tabular-nums">
                      {formatMoney(activeOrder.total, branch.currency)}
                    </span>
                  </div>
                  {activeOrderPrep && (
                    <div
                      className={`px-2.5 py-1.5 rounded border text-[11px] flex items-center justify-between gap-2 ${
                        activeOrderPrep.isLate
                          ? 'bg-red-50 border-red-200 text-red-800'
                          : activeOrderPrep.hasStarted
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {activeOrderPrep.hasStarted
                          ? `Started ${formatClockTime(activeOrderPrep.startedAt)}`
                          : 'Queued for Kitchen'}
                      </span>
                      <span className="font-mono font-semibold">
                        {activeOrderPrep.isAllReady
                          ? 'Ready'
                          : activeOrderPrep.hasStarted
                          ? activeOrderPrep.isLate
                            ? `LATE +${activeOrderPrep.lateMins}m`
                            : `~${activeOrderPrep.remainingMins}m left`
                          : `Est. ~${activeOrderPrep.estimatedMins}m`}
                      </span>
                    </div>
                  )}
                  <div className="text-slate-500">
                    {activeOrder.items.map((i) => `${i.qty}x ${i.product_name}`).join(', ')}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="text-sm text-slate-500 py-10 text-center">
              Select a table on the floor plan to manage seating, waiter assignment, or orders.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
