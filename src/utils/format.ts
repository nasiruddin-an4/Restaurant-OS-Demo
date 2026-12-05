export function formatMoney(amount: number, currency = '৳'): string {
  const val = Number.isFinite(amount) ? amount : 0;
  return `${currency}${val.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatTimeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m ago`;
  return new Date(iso).toLocaleDateString();
}

export function formatElapsedTimer(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function normalizeMobile(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.startsWith('880') && digits.length >= 13) {
    return '0' + digits.slice(3);
  }
  if (digits.startsWith('88') && digits.length >= 12) {
    return '0' + digits.slice(2);
  }
  return digits;
}

export function formatClockTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDurationMmSs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getDefaultStationPrepMins(
  station: 'Main Kitchen' | 'Grill' | 'Beverage' | 'Dessert'
): number {
  if (station === 'Beverage') return 6;
  if (station === 'Dessert') return 8;
  if (station === 'Grill') return 18;
  return 15;
}

export interface PrepMetrics {
  startedAt: string | null;
  readyAt: string | null;
  estimatedMins: number;
  estimatedReadyIso: string | null;
  elapsedMs: number;
  remainingMs: number;
  remainingMins: number;
  lateMins: number;
  isLate: boolean;
}

export function getKotPrepMetrics(
  kot: {
    station: 'Main Kitchen' | 'Grill' | 'Beverage' | 'Dessert';
    started_at: string | null;
    ready_at: string | null;
    estimated_prep_mins?: number;
  },
  nowMs: number = Date.now()
): PrepMetrics {
  const estimatedMins = kot.estimated_prep_mins || getDefaultStationPrepMins(kot.station);
  if (!kot.started_at) {
    return {
      startedAt: null,
      readyAt: kot.ready_at,
      estimatedMins,
      estimatedReadyIso: null,
      elapsedMs: 0,
      remainingMs: estimatedMins * 60000,
      remainingMins: estimatedMins,
      lateMins: 0,
      isLate: false,
    };
  }
  const startMs = new Date(kot.started_at).getTime();
  const endRefMs = kot.ready_at ? new Date(kot.ready_at).getTime() : nowMs;
  const elapsedMs = Math.max(0, endRefMs - startMs);
  const targetEndMs = startMs + estimatedMins * 60000;
  const remainingMs = targetEndMs - endRefMs;
  const isLate = !kot.ready_at && remainingMs < 0;
  return {
    startedAt: kot.started_at,
    readyAt: kot.ready_at,
    estimatedMins,
    estimatedReadyIso: new Date(targetEndMs).toISOString(),
    elapsedMs,
    remainingMs,
    remainingMins: Math.max(0, Math.ceil(remainingMs / 60000)),
    lateMins: isLate ? Math.max(1, Math.ceil(Math.abs(remainingMs) / 60000)) : 0,
    isLate,
  };
}

export function getOrderPrepInfo(
  order: {
    id: string;
    status: string;
    prep_started_at?: string | null;
    estimated_prep_mins?: number | null;
    prep_ready_at?: string | null;
  },
  kotTickets: {
    order_id: string;
    station: 'Main Kitchen' | 'Grill' | 'Beverage' | 'Dessert';
    status: string;
    started_at: string | null;
    ready_at: string | null;
    estimated_prep_mins?: number;
  }[],
  nowMs: number = Date.now()
): {
  hasStarted: boolean;
  isAllReady: boolean;
  startedAt: string | null;
  readyAt: string | null;
  estimatedMins: number;
  estimatedReadyIso: string | null;
  elapsedMs: number;
  remainingMins: number;
  lateMins: number;
  isLate: boolean;
  kotsCount: number;
  startedCount: number;
  readyCount: number;
} {
  const orderKots = kotTickets.filter(
    (k) => k.order_id === order.id && k.status !== 'cancelled'
  );
  const startedKots = orderKots.filter((k) => Boolean(k.started_at));
  const readyKots = orderKots.filter((k) => k.status === 'ready' || k.status === 'served');

  const earliestStart =
    startedKots.length > 0
      ? startedKots
          .map((k) => k.started_at!)
          .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())[0]
      : order.prep_started_at || null;

  // Target completion time = latest estimated finish across active/started KOTs
  let latestTargetEndMs = 0;
  let maxEstMins = order.estimated_prep_mins || 15;
  if (orderKots.length > 0) {
    maxEstMins = Math.max(
      ...orderKots.map((k) => k.estimated_prep_mins || getDefaultStationPrepMins(k.station))
    );
  }
  if (startedKots.length > 0) {
    latestTargetEndMs = Math.max(
      ...startedKots.map((k) => {
        const est = k.estimated_prep_mins || getDefaultStationPrepMins(k.station);
        return new Date(k.started_at!).getTime() + est * 60000;
      })
    );
  } else if (earliestStart) {
    latestTargetEndMs = new Date(earliestStart).getTime() + maxEstMins * 60000;
  }

  const isAllReady =
    (orderKots.length > 0 && readyKots.length === orderKots.length) ||
    order.status === 'ready' ||
    order.status === 'served' ||
    order.status === 'paid';

  const latestReadyAt =
    isAllReady && readyKots.length > 0
      ? readyKots
          .map((k) => k.ready_at)
          .filter((r): r is string => Boolean(r))
          .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] ||
        order.prep_ready_at ||
        null
      : order.prep_ready_at || null;

  if (!earliestStart) {
    return {
      hasStarted: false,
      isAllReady,
      startedAt: null,
      readyAt: latestReadyAt,
      estimatedMins: maxEstMins,
      estimatedReadyIso: null,
      elapsedMs: 0,
      remainingMins: maxEstMins,
      lateMins: 0,
      isLate: false,
      kotsCount: orderKots.length,
      startedCount: startedKots.length,
      readyCount: readyKots.length,
    };
  }

  const startMs = new Date(earliestStart).getTime();
  const refMs = isAllReady && latestReadyAt ? new Date(latestReadyAt).getTime() : nowMs;
  const elapsedMs = Math.max(0, refMs - startMs);
  const remainingMs = latestTargetEndMs - refMs;
  const isLate = !isAllReady && remainingMs < 0;

  return {
    hasStarted: true,
    isAllReady,
    startedAt: earliestStart,
    readyAt: latestReadyAt,
    estimatedMins: Math.max(1, Math.round((latestTargetEndMs - startMs) / 60000)),
    estimatedReadyIso: new Date(latestTargetEndMs).toISOString(),
    elapsedMs,
    remainingMins: Math.max(0, Math.ceil(remainingMs / 60000)),
    lateMins: isLate ? Math.max(1, Math.ceil(Math.abs(remainingMs) / 60000)) : 0,
    isLate,
    kotsCount: orderKots.length,
    startedCount: startedKots.length,
    readyCount: readyKots.length,
  };
}
