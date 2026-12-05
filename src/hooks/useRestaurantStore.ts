import { useCallback, useEffect, useRef, useState } from 'react';
import { createInitialSeed } from '../../server/seed';
import { LiveSocketEvent, RestaurantState } from '../types/restaurant';
import { executeLocalMutation } from '../utils/localBackend';

const STORAGE_KEY = 'restaurant_os_local_state_v1';
const EVENTS_STORAGE_KEY = 'restaurant_os_local_events_v1';
const DIRTY_STORAGE_KEY = 'restaurant_os_local_dirty_v1';

interface StoredEnvelope {
  savedAt: string;
  data: RestaurantState;
}

function normalizeLocalState(raw: RestaurantState): RestaurantState {
  if (!raw || !Array.isArray(raw.products)) return raw;
  const products = raw.products.map((p) => {
    if (p.id === 'prd-main-grilled-dory' && (p.base_price <= 0 || p.price_type === 'N/A')) {
      return {
        ...p,
        base_price: 680,
        price_type: 'Fixed' as const,
        description:
          'Pan-seared dory fillet with herb lemon butter, mashed potato & sauteed veggies',
        is_available: true,
      };
    }
    return p;
  });
  return { ...raw, products };
}

function readLocalState(): RestaurantState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredEnvelope | RestaurantState;
    const candidate =
      parsed && typeof parsed === 'object' && 'data' in parsed
        ? (parsed as StoredEnvelope).data
        : (parsed as RestaurantState);
    if (!candidate || !Array.isArray(candidate.branches) || !Array.isArray(candidate.products)) {
      return null;
    }
    return normalizeLocalState(candidate);
  } catch {
    return null;
  }
}

function writeLocalState(nextState: RestaurantState, actorRole: string): void {
  try {
    let stateToSave = nextState;
    if (actorRole !== 'Super Admin') {
      const prev = readLocalState();
      if (prev?.staff?.length) {
        const prevStaffMap = new Map(prev.staff.map((s) => [s.id, s]));
        stateToSave = {
          ...nextState,
          staff: nextState.staff.map((s) => {
            const existing = prevStaffMap.get(s.id);
            if (s.salary_redacted && existing && !existing.salary_redacted) {
              return {
                ...s,
                basic_salary: existing.basic_salary,
                house_allowance: existing.house_allowance,
                medical_allowance: existing.medical_allowance,
                overtime_pay: existing.overtime_pay,
                bonus: existing.bonus,
                deduction: existing.deduction,
                advance_taken: existing.advance_taken,
                nid_number: existing.nid_number,
                emergency_contact: existing.emergency_contact,
                bank_account: existing.bank_account,
                salary_redacted: false,
              };
            }
            return s;
          }),
        };
      }
    }
    const envelope: StoredEnvelope = {
      savedAt: new Date().toISOString(),
      data: stateToSave,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore localStorage quota errors
  }
}

function readLocalEvents(): LiveSocketEvent[] {
  try {
    const raw = window.localStorage.getItem(EVENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LiveSocketEvent[]) : [];
  } catch {
    return [];
  }
}

function writeLocalEvents(events: LiveSocketEvent[]): void {
  try {
    window.localStorage.setItem(EVENTS_STORAGE_KEY, JSON.stringify(events.slice(0, 25)));
  } catch {
    // Ignore localStorage quota errors
  }
}

function isJsonResponse(res: Response): boolean {
  const ct = res.headers.get('content-type') || '';
  return ct.toLowerCase().includes('application/json');
}

function sanitizeStandaloneStateForRole(
  rawState: RestaurantState,
  actorRole: string
): RestaurantState {
  if (actorRole === 'Super Admin') return rawState;
  return {
    ...rawState,
    staff: rawState.staff
      .filter((s) => !s.deleted_at)
      .map((s) => ({
        ...s,
        basic_salary: null,
        house_allowance: null,
        medical_allowance: null,
        overtime_pay: null,
        bonus: null,
        deduction: null,
        advance_taken: null,
        nid_number: null,
        emergency_contact: null,
        bank_account: null,
        salary_redacted: true,
      })),
  };
}

export function useRestaurantStore(
  actorRole: string = 'Super Admin',
  branchId: string = 'br-dhk-01'
) {
  const initialLocalRef = useRef<RestaurantState | null | undefined>(undefined);
  if (initialLocalRef.current === undefined) {
    initialLocalRef.current = typeof window !== 'undefined' ? readLocalState() : null;
  }

  const [state, setState] = useState<RestaurantState | null>(initialLocalRef.current ?? null);
  const [loading, setLoading] = useState(!initialLocalRef.current);
  const [wsConnected, setWsConnected] = useState(false);
  const [connectedClients, setConnectedClients] = useState<number>(1);
  const [liveEvents, setLiveEvents] = useState<LiveSocketEvent[]>(() =>
    typeof window !== 'undefined' ? readLocalEvents() : []
  );
  const [lastEvent, setLastEvent] = useState<LiveSocketEvent | null>(null);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const seenEventIdsRef = useRef<Set<string>>(new Set());
  const hydratedOnceRef = useRef<boolean>(false);
  const standaloneModeRef = useRef<boolean>(false);
  const stateRef = useRef<RestaurantState | null>(state);
  const roleRef = useRef(actorRole);
  const branchRef = useRef(branchId);
  stateRef.current = state;
  roleRef.current = actorRole;
  branchRef.current = branchId;

  const applyAndStoreState = useCallback((next: RestaurantState) => {
    const normalized = normalizeLocalState(next);
    setState(normalized);
    writeLocalState(normalized, roleRef.current);
    setError(null);
    setLoading(false);
  }, []);

  const activateStandaloneLocalState = useCallback(() => {
    standaloneModeRef.current = true;
    const base = readLocalState() || normalizeLocalState(createInitialSeed());
    writeLocalState(base, 'Super Admin');
    setState(sanitizeStandaloneStateForRole(base, roleRef.current));
    setError(null);
    setLoading(false);
  }, []);

  const fetchState = useCallback(async () => {
    if (standaloneModeRef.current) {
      activateStandaloneLocalState();
      return;
    }
    try {
      const localCached = readLocalState();
      const hasLocalMutations = window.localStorage.getItem(DIRTY_STORAGE_KEY) === '1';

      if (!hydratedOnceRef.current && hasLocalMutations && localCached) {
        hydratedOnceRef.current = true;
        const hydrateRes = await fetch('/api/state/hydrate', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-actor-role': roleRef.current,
          },
          body: JSON.stringify(localCached),
        });
        if (hydrateRes.ok && isJsonResponse(hydrateRes)) {
          const hydrated = (await hydrateRes.json()) as RestaurantState;
          applyAndStoreState(hydrated);
          return;
        }
      }

      hydratedOnceRef.current = true;
      const res = await fetch('/api/state', {
        headers: { 'x-actor-role': roleRef.current },
      });
      if (!res.ok || !isJsonResponse(res)) {
        activateStandaloneLocalState();
        return;
      }
      const data = (await res.json()) as RestaurantState;
      applyAndStoreState(data);
    } catch {
      activateStandaloneLocalState();
    } finally {
      setLoading(false);
    }
  }, [activateStandaloneLocalState, applyAndStoreState]);

  useEffect(() => {
    fetchState();
  }, [actorRole, fetchState]);

  // Cross-tab localStorage synchronization
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) {
        const updated = readLocalState();
        if (updated) {
          setState(updated);
          setLoading(false);
        }
      } else if (e.key === EVENTS_STORAGE_KEY) {
        setLiveEvents(readLocalEvents());
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // Notify open WebSocket immediately when actorRole or branchId changes
  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'subscribe',
          role: actorRole,
          branch_id: branchId,
        })
      );
    }
  }, [actorRole, branchId]);

  useEffect(() => {
    let unmounted = false;
    let attempt = 0;
    let everConnected = false;

    const connectWs = () => {
      if (unmounted || standaloneModeRef.current) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = `role=${encodeURIComponent(roleRef.current)}&branch_id=${encodeURIComponent(
        branchRef.current
      )}`;
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws?${qs}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted) return;
        attempt = 0;
        everConnected = true;
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'subscribe',
            role: roleRef.current,
            branch_id: branchRef.current,
          })
        );
      };

      ws.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(evt.data);

          if (parsed.event === 'state:init' || parsed.event === 'state:sync') {
            applyAndStoreState(parsed.payload as RestaurantState);
            return;
          }

          if (parsed.event === 'presence:update') {
            const count = Number(parsed.payload?.connectedClients);
            if (!Number.isNaN(count) && count > 0) {
              setConnectedClients(count);
            }
            return;
          }

          if (parsed.event === 'pong') return;

          if (parsed.eventId && parsed.domain && parsed.summary) {
            const liveEvt = parsed as LiveSocketEvent;
            if (seenEventIdsRef.current.has(liveEvt.eventId)) return;
            seenEventIdsRef.current.add(liveEvt.eventId);
            if (seenEventIdsRef.current.size > 200) {
              const first = seenEventIdsRef.current.values().next().value;
              if (first) seenEventIdsRef.current.delete(first);
            }

            setLiveEvents((prev) => {
              const next = [liveEvt, ...prev].slice(0, 25);
              writeLocalEvents(next);
              return next;
            });
            if (
              liveEvt.domain === 'order' ||
              liveEvt.domain === 'kitchen' ||
              liveEvt.domain === 'staff' ||
              liveEvt.domain === 'inventory'
            ) {
              setLastEvent(liveEvt);
              if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
              toastTimerRef.current = window.setTimeout(() => {
                setLastEvent(null);
              }, 5000);
            }
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setWsConnected(false);
        attempt += 1;
        if (!everConnected && attempt >= 2) {
          // Static host (e.g. Vercel) without WebSocket backend
          return;
        }
        const delay = Math.min(8000, 1500 * attempt);
        reconnectTimerRef.current = window.setTimeout(connectWs, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connectWs();

    const keepalive = window.setInterval(() => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }));
      }
    }, 30000);

    return () => {
      unmounted = true;
      window.clearInterval(keepalive);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      wsRef.current?.close();
    };
  }, [applyAndStoreState]);

  const dismissLastEvent = useCallback(() => {
    setLastEvent(null);
  }, []);

  const runLocalFallback = useCallback(
    <T = unknown>(
      url: string,
      method: 'POST' | 'PATCH' | 'DELETE',
      body?: unknown
    ): T => {
      standaloneModeRef.current = true;
      const fullBase = readLocalState() || stateRef.current;
      const { response, nextState, events } = executeLocalMutation(
        fullBase,
        url,
        method,
        body,
        roleRef.current
      );
      const normalized = normalizeLocalState(nextState);
      writeLocalState(normalized, 'Super Admin');
      setState(sanitizeStandaloneStateForRole(normalized, roleRef.current));
      setError(null);
      try {
        window.localStorage.setItem(DIRTY_STORAGE_KEY, '1');
      } catch {
        // ignore storage flag error
      }
      if (events.length > 0) {
        setLiveEvents((prev) => {
          const next = [...events.slice().reverse(), ...prev].slice(0, 25);
          writeLocalEvents(next);
          return next;
        });
        const highlight = events.find(
          (ev) =>
            ev.domain === 'order' ||
            ev.domain === 'kitchen' ||
            ev.domain === 'staff' ||
            ev.domain === 'inventory'
        );
        if (highlight) {
          setLastEvent(highlight);
          if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
          toastTimerRef.current = window.setTimeout(() => {
            setLastEvent(null);
          }, 5000);
        }
      }
      return response as T;
    },
    []
  );

  const mutate = useCallback(
    async <T = unknown>(
      url: string,
      method: 'POST' | 'PATCH' | 'DELETE',
      body?: unknown
    ): Promise<T> => {
      if (standaloneModeRef.current) {
        return runLocalFallback<T>(url, method, body);
      }

      let res: Response;
      try {
        res = await fetch(url, {
          method,
          headers: {
            'Content-Type': 'application/json',
            'x-actor-role': roleRef.current,
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
      } catch {
        return runLocalFallback<T>(url, method, body);
      }

      if (!isJsonResponse(res)) {
        return runLocalFallback<T>(url, method, body);
      }

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || `Request failed (${res.status})`);
      }
      try {
        window.localStorage.setItem(DIRTY_STORAGE_KEY, '1');
      } catch {
        // ignore storage flag error
      }
      // Refresh & persist latest state to localStorage cleanly
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        await fetchState();
      } else {
        // Ensure localStorage updates immediately even before WS broadcast arrives
        const stateRes = await fetch('/api/state', {
          headers: { 'x-actor-role': roleRef.current },
        });
        if (stateRes.ok && isJsonResponse(stateRes)) {
          const fresh = (await stateRes.json()) as RestaurantState;
          applyAndStoreState(fresh);
        }
      }
      return json as T;
    },
    [applyAndStoreState, fetchState, runLocalFallback]
  );

  return {
    state,
    loading,
    error,
    wsConnected,
    connectedClients,
    liveEvents,
    lastEvent,
    dismissLastEvent,
    mutate,
    refetch: fetchState,
  };
}
