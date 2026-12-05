import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Flame, Radio, Search, X } from 'lucide-react';
import {
  Branch,
  KotStatus,
  KotTicket,
  LiveSocketEvent,
  RestaurantState,
} from '../types/restaurant';
import {
  formatClockTime,
  formatDurationMmSs,
  formatElapsedTimer,
  formatTimeAgo,
  getDefaultStationPrepMins,
  getKotPrepMetrics,
} from '../utils/format';

interface KdsViewProps {
  state: RestaurantState;
  branch: Branch;
  onMutate: (url: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<unknown>;
  wsConnected?: boolean;
  liveEvents?: LiveSocketEvent[];
  focusedKotId?: string | null;
  onClearFocus?: () => void;
}

const STATIONS = ['All', 'Main Kitchen', 'Grill', 'Beverage', 'Dessert'] as const;

export const KdsView: React.FC<KdsViewProps> = ({
  state,
  branch,
  onMutate,
  wsConnected = true,
  liveEvents = [],
  focusedKotId = null,
  onClearFocus,
}) => {
  const [stationFilter, setStationFilter] = useState<(typeof STATIONS)[number]>('All');
  const [search, setSearch] = useState('');
  const [showServed, setShowServed] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!focusedKotId) return;
    const match = state.kot_tickets.find((k) => k.id === focusedKotId);
    if (match) {
      setStationFilter('All');
      if (match.status === 'served') setShowServed(true);
    }
  }, [focusedKotId, state.kot_tickets]);

  const kitchenLiveEvents = liveEvents.filter((e) => e.domain === 'kitchen').slice(0, 3);

  const tickets = state.kot_tickets.filter((k) => {
    if (k.branch_id !== branch.id) return false;
    if (k.status === 'cancelled') return false;
    if (!showServed && k.status === 'served' && k.id !== focusedKotId) return false;
    if (stationFilter !== 'All' && k.station !== stationFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const matchesMeta =
        k.order_no.toLowerCase().includes(q) ||
        (k.table_number || '').toLowerCase().includes(q) ||
        k.order_type.toLowerCase().includes(q) ||
        k.station.toLowerCase().includes(q) ||
        k.status.toLowerCase().includes(q);
      const matchesItem = k.items.some(
        (it) =>
          it.name.toLowerCase().includes(q) ||
          (it.variant_name || '').toLowerCase().includes(q) ||
          (it.note || '').toLowerCase().includes(q) ||
          it.addons.some((a) => a.toLowerCase().includes(q))
      );
      if (!matchesMeta && !matchesItem) return false;
    }
    return true;
  });

  const advanceStatus = (kot: KotTicket, next: KotStatus, estimatedPrepMins?: number) => {
    onMutate(`/api/kot/${kot.id}`, 'PATCH', {
      status: next,
      ...(typeof estimatedPrepMins === 'number' ? { estimated_prep_mins: estimatedPrepMins } : {}),
    });
  };

  const adjustPrepEta = (kot: KotTicket, nextMins: number) => {
    onMutate(`/api/kot/${kot.id}`, 'PATCH', {
      estimated_prep_mins: Math.max(1, nextMins),
    });
  };

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 text-white rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {STATIONS.map((st) => (
            <button
              key={st}
              onClick={() => setStationFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                stationFilter === st
                  ? 'bg-white text-slate-900'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-60 sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search KOT #, table, dish, note..."
              aria-label="Search Kitchen Display tickets"
              className="w-full pl-8 pr-7 py-1.5 text-xs bg-slate-800 border border-slate-700 text-white placeholder:text-slate-400 rounded-md focus:outline-none focus:border-slate-500"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Clear KDS search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-300">
            <Radio
              className={`w-3.5 h-3.5 ${wsConnected ? 'text-emerald-400' : 'text-amber-400'}`}
            />
            <span>{wsConnected ? 'KDS WS Live' : 'Reconnecting'}</span>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showServed}
              onChange={(e) => setShowServed(e.target.checked)}
            />
            Show Served Tickets
          </label>
        </div>
      </div>

      {kitchenLiveEvents.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono font-semibold text-emerald-700 shrink-0">
              LIVE KITCHEN STREAM
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-slate-700 truncate">{kitchenLiveEvents[0].summary}</span>
            <span className="text-[11px] font-mono text-slate-400 shrink-0">
              {formatTimeAgo(kitchenLiveEvents[0].timestamp)}
            </span>
          </div>
          {focusedKotId && onClearFocus && (
            <button
              type="button"
              onClick={onClearFocus}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Clear Highlight
            </button>
          )}
        </div>
      )}

      {tickets.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
          <div className="text-sm font-semibold text-slate-900">
            {search.trim() ? 'No Matching KOT Tickets' : 'Kitchen Queue Clear'}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {search.trim()
              ? `No kitchen tickets matched "${search.trim()}".`
              : 'New orders placed from the POS Terminal will appear here automatically via WebSocket.'}
          </p>
          {search.trim() && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="mt-3 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-md text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Clear Search
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {tickets.map((kot) => {
            const isRush = kot.priority === 'rush';
            const isFocused = focusedKotId === kot.id;
            const prep = getKotPrepMetrics(kot);
            const targetEst = kot.estimated_prep_mins || getDefaultStationPrepMins(kot.station);
            return (
              <div
                key={kot.id}
                className={`bg-white border rounded-lg p-4 flex flex-col justify-between space-y-4 ${
                  isFocused
                    ? 'border-emerald-600 ring-2 ring-emerald-500/30'
                    : prep.isLate
                    ? 'border-red-500'
                    : isRush
                    ? 'border-red-400'
                    : 'border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-sm text-slate-900">
                          {kot.table_number ? `Table ${kot.table_number}` : kot.order_type.toUpperCase()}
                        </span>
                        {isRush && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                            <Flame className="w-3 h-3" /> RUSH
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 font-mono">
                        {kot.order_no} · {kot.station}
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums text-slate-800">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {kot.started_at
                          ? formatDurationMmSs(prep.elapsedMs)
                          : formatElapsedTimer(kot.created_at)}
                      </div>
                      <div
                        className={`text-[11px] font-semibold uppercase mt-0.5 ${
                          prep.isLate
                            ? 'text-red-700'
                            : kot.status === 'ready'
                            ? 'text-emerald-700'
                            : kot.status === 'preparing'
                            ? 'text-amber-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {kot.status}
                        {prep.isLate ? ` · LATE +${prep.lateMins}m` : ''}
                      </div>
                    </div>
                  </div>

                  {/* Start Time & Customer ETA Strip */}
                  <div className="mt-2.5 px-2.5 py-1.5 rounded bg-slate-50 border border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                    {kot.started_at ? (
                      <>
                        <span className="text-slate-600">
                          Started <span className="font-mono font-semibold text-slate-900">{formatClockTime(kot.started_at)}</span>
                        </span>
                        {kot.status === 'ready' || kot.status === 'served' ? (
                          <span className="font-mono font-semibold text-emerald-700">
                            Ready {formatClockTime(kot.ready_at)}
                          </span>
                        ) : prep.isLate ? (
                          <span className="font-mono font-bold text-red-700">
                            Overdue +{prep.lateMins}m
                          </span>
                        ) : (
                          <span className="font-mono font-semibold text-amber-800">
                            ~{prep.remainingMins}m left (ETA {formatClockTime(prep.estimatedReadyIso)})
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="text-slate-500">
                          Queued {formatClockTime(kot.created_at)}
                        </span>
                        <span className="font-mono font-medium text-slate-700">
                          Est. {targetEst}m prep
                        </span>
                      </>
                    )}
                  </div>

                  <div className="mt-3 space-y-2.5">
                    {kot.items.map((item) => (
                      <div key={item.order_item_id} className="text-sm">
                        <div className="flex items-start gap-2">
                          <span className="font-mono font-bold text-slate-900 tabular-nums">
                            {item.qty}×
                          </span>
                          <div>
                            <div className="font-medium text-slate-900 leading-snug">
                              {item.name}
                              {item.variant_name ? ` (${item.variant_name})` : ''}
                            </div>
                            {item.addons.length > 0 && (
                              <div className="text-xs text-slate-500">+ {item.addons.join(', ')}</div>
                            )}
                            {item.note && (
                              <div className="text-xs font-medium text-amber-700 mt-0.5">
                                Note: {item.note}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 space-y-2">
                  {(kot.status === 'pending' || kot.status === 'preparing') && (
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="text-slate-500">Prep ETA:</span>
                      <div className="flex items-center gap-1">
                        {kot.status === 'pending' ? (
                          [10, 15, 20, 30].map((mins) => (
                            <button
                              key={mins}
                              type="button"
                              onClick={() => adjustPrepEta(kot, mins)}
                              className={`px-1.5 py-0.5 font-mono rounded border cursor-pointer ${
                                targetEst === mins
                                  ? 'bg-slate-900 text-white border-slate-900'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {mins}m
                            </button>
                          ))
                        ) : (
                          <>
                            <span className="font-mono font-semibold text-slate-700 mr-1">
                              {targetEst}m
                            </span>
                            <button
                              type="button"
                              onClick={() => adjustPrepEta(kot, targetEst + 5)}
                              className="px-1.5 py-0.5 font-mono rounded border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 cursor-pointer"
                              title="Add 5 more mins if running late"
                            >
                              +5m
                            </button>
                            <button
                              type="button"
                              onClick={() => adjustPrepEta(kot, targetEst + 10)}
                              className="px-1.5 py-0.5 font-mono rounded border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 cursor-pointer"
                              title="Add 10 more mins if running late"
                            >
                              +10m
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {kot.status === 'pending' && (
                    <button
                      onClick={() => advanceStatus(kot, 'preparing', targetEst)}
                      className="w-full py-2 text-xs font-semibold bg-amber-600 text-white rounded-md hover:bg-amber-700 cursor-pointer"
                    >
                      Start Preparing ({targetEst}m)
                    </button>
                  )}
                  {kot.status === 'preparing' && (
                    <button
                      onClick={() => advanceStatus(kot, 'ready')}
                      className="w-full py-2 text-xs font-semibold bg-emerald-600 text-white rounded-md hover:bg-emerald-700 cursor-pointer"
                    >
                      Mark Ready
                    </button>
                  )}
                  {kot.status === 'ready' && (
                    <button
                      onClick={() => advanceStatus(kot, 'served')}
                      className="w-full py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
                    >
                      Confirm Served
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
