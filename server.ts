import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { createInitialSeed } from './server/seed';
import {
  Customer,
  EmailAlertLog,
  Ingredient,
  KotTicket,
  LiveSocketEvent,
  Order,
  OrderItem,
  OrderType,
  PaymentMethod,
  RestaurantState,
  StaffUser,
  TableStatus,
} from './src/types/restaurant';

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_FILE = path.join(DATA_DIR, 'restaurant-os-db.json');

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const uid = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function defaultStationPrepMins(station: KotTicket['station']): number {
  if (station === 'Beverage') return 6;
  if (station === 'Dessert') return 8;
  if (station === 'Grill') return 18;
  return 15;
}

function normalizeMobile(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('880') && digits.length >= 13) {
    return '0' + digits.slice(3);
  }
  if (digits.startsWith('88') && digits.length >= 12) {
    return '0' + digits.slice(2);
  }
  return digits;
}

function findOrCreateCustomerByPhone(
  customers: Customer[],
  branch_id: string,
  phone: string,
  name?: string | null,
  email?: string | null
): { customer: Customer; created: boolean } | null {
  const cleanPhone = String(phone || '').trim();
  const norm = normalizeMobile(cleanPhone);
  if (norm.length < 6) return null;

  const existing = customers.find((c) => normalizeMobile(c.phone) === norm);
  if (existing) {
    const cleanName = String(name || '').trim();
    if (
      cleanName &&
      normalizeMobile(existing.name) === norm &&
      normalizeMobile(cleanName) !== norm
    ) {
      existing.name = cleanName;
    }
    return { customer: existing, created: false };
  }

  const cleanName = String(name || '').trim();
  const createdCustomer: Customer = {
    id: uid('cust'),
    branch_id: branch_id || 'br-dhk-01',
    name: cleanName || cleanPhone,
    phone: cleanPhone,
    email: String(email || '').trim(),
    loyalty_points: 0,
    membership_level: 'Bronze',
    total_orders: 0,
    lifetime_value: 0,
    last_visit: 'Today',
  };
  customers.unshift(createdCustomer);
  return { customer: createdCustomer, created: true };
}

function loadState(): RestaurantState {
  const seed = createInitialSeed();
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<RestaurantState>;
      const mergedStaff: StaffUser[] = (parsed.staff || seed.staff).map((member, idx) => {
        const fallback = seed.staff.find((s) => s.id === member.id) || seed.staff[idx] || seed.staff[0];
        return {
          ...fallback,
          ...member,
          employee_code: member.employee_code || fallback.employee_code || `EMP-00${idx + 1}`,
          biometric_id: member.biometric_id || fallback.biometric_id || `BIO-100${idx + 1}`,
          house_allowance: member.house_allowance ?? fallback.house_allowance ?? 0,
          medical_allowance: member.medical_allowance ?? fallback.medical_allowance ?? 0,
          overtime_pay: member.overtime_pay ?? fallback.overtime_pay ?? 0,
          bonus: member.bonus ?? fallback.bonus ?? 0,
          deduction: member.deduction ?? fallback.deduction ?? 0,
          advance_taken: member.advance_taken ?? fallback.advance_taken ?? 0,
          nid_number: member.nid_number ?? fallback.nid_number ?? null,
          emergency_contact: member.emergency_contact ?? fallback.emergency_contact ?? null,
          bank_account: member.bank_account ?? fallback.bank_account ?? null,
          late_minutes: member.late_minutes ?? 0,
          overtime_minutes: member.overtime_minutes ?? 0,
          attendance_method: member.attendance_method || 'biometric',
          deleted_at: member.deleted_at ?? null,
        };
      });
      const existingStaffIds = new Set(mergedStaff.map((s) => s.id));
      for (const seedMember of seed.staff) {
        if (!existingStaffIds.has(seedMember.id)) {
          mergedStaff.push(seedMember);
        }
      }
      if (!mergedStaff.some((s) => s.role_name === 'Super Admin')) {
        mergedStaff.unshift(seed.staff[0]);
      }
      const upgradedNotifications = (parsed.notifications?.length ? parsed.notifications : seed.notifications).map((n) => {
        if (n.target_nav && n.entity_id) return n;
        const seedMatch = seed.notifications.find((sn) => sn.id === n.id);
        if (seedMatch) return { ...n, target_nav: seedMatch.target_nav, entity_id: seedMatch.entity_id };
        const fallbackNav =
          n.type === 'new_order'
            ? 'orders'
            : n.type === 'kot_ready'
            ? 'kds'
            : n.type === 'low_stock'
            ? 'inventory'
            : n.type === 'leave_request'
            ? 'hr'
            : 'dashboard';
        return { ...n, target_nav: n.target_nav || fallbackNav };
      });
      const existingCategories = parsed.categories?.length ? parsed.categories : seed.categories;
      const mergedCategories = [
        ...seed.categories.filter((sc) => !existingCategories.some((ec) => ec.id === sc.id)),
        ...existingCategories,
      ].sort((a, b) => a.sort_order - b.sort_order);

      const existingIngredients = parsed.ingredients?.length ? parsed.ingredients : seed.ingredients;
      const mergedIngredients = [
        ...existingIngredients,
        ...seed.ingredients.filter((si) => !existingIngredients.some((ei) => ei.id === si.id)),
      ];

      const existingProducts = (parsed.products?.length ? parsed.products : seed.products).map((ep) => {
        const seedMatch = seed.products.find((sp) => sp.id === ep.id);
        if (
          ep.id === 'prd-main-grilled-dory' &&
          seedMatch &&
          (ep.base_price <= 0 || ep.price_type === 'N/A')
        ) {
          return {
            ...ep,
            base_price: seedMatch.base_price,
            price_type: seedMatch.price_type,
            description: seedMatch.description,
            is_available: seedMatch.is_available,
          };
        }
        return {
          ...ep,
          price_type: ep.price_type || seedMatch?.price_type || (ep.variants?.length ? 'From' : 'Fixed'),
        };
      });
      const mergedProducts = [
        ...seed.products.filter((sp) => !existingProducts.some((ep) => ep.id === sp.id)),
        ...existingProducts,
      ];

      const scrubbedRaw = JSON.stringify({
        ...seed,
        ...parsed,
        categories: mergedCategories,
        ingredients: mergedIngredients,
        products: mergedProducts,
        staff: mergedStaff,
        biometric_devices: parsed.biometric_devices?.length ? parsed.biometric_devices : seed.biometric_devices,
        attendance_logs: parsed.attendance_logs?.length ? parsed.attendance_logs : seed.attendance_logs,
        notifications: upgradedNotifications,
        email_alerts: parsed.email_alerts?.length ? parsed.email_alerts : seed.email_alerts,
        coupons: parsed.coupons?.length ? parsed.coupons : seed.coupons,
      })
        .replace(/Nasir Uddin/gi, 'Arif Rahman')
        .replace(/nasiruddin\.an4@gmail\.com/gi, 'admin@restaurantos.bd')
        .replace(/nasir\.admin@restaurantos\.bd/gi, 'admin@restaurantos.bd');
      const upgraded = JSON.parse(scrubbedRaw) as RestaurantState;
      saveState(upgraded);
      return upgraded;
    }
  } catch (err) {
    console.error('Failed to read persisted DB, re-seeding:', err);
  }
  saveState(seed);
  return seed;
}

function saveState(state: RestaurantState): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
}

let db: RestaurantState = loadState();

function sanitizeStaffMemberForRole(member: StaffUser, actorRole: string): StaffUser {
  if (actorRole === 'Super Admin') {
    return { ...member, salary_redacted: false };
  }
  return {
    ...member,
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
  };
}

function sanitizeStateForRole(state: RestaurantState, actorRole: string): RestaurantState {
  const activeStaff = state.staff
    .filter((s) => !s.deleted_at)
    .map((s) => sanitizeStaffMemberForRole(s, actorRole));

  return {
    ...state,
    staff: activeStaff,
  };
}

interface WsClientMeta {
  clientId: string;
  role: string;
  branchId: string;
  isAlive: boolean;
}

type BroadcastDomainInput = Omit<LiveSocketEvent, 'eventId' | 'timestamp'>;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  const clientMeta = new WeakMap<WebSocket, WsClientMeta>();

  function getConnectedClientCount(): number {
    let count = 0;
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) count += 1;
    });
    return count;
  }

  function broadcastPresence() {
    const payload = {
      connectedClients: getConnectedClientCount(),
      channels: ['order', 'kitchen', 'staff', 'table'],
    };
    const msg = JSON.stringify({
      event: 'presence:update',
      payload,
      timestamp: new Date().toISOString(),
    });
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    });
  }

  function sanitizeEventPayloadForRole(ev: BroadcastDomainInput, role: string): unknown {
    if (!ev.payload || typeof ev.payload !== 'object') return ev.payload;
    if (ev.domain === 'staff') {
      const p = ev.payload as Record<string, unknown>;
      if (p.staff && typeof p.staff === 'object') {
        return {
          ...p,
          staff: sanitizeStaffMemberForRole(p.staff as StaffUser, role),
        };
      }
    }
    return ev.payload;
  }

  function broadcastUpdate(domainEvents?: BroadcastDomainInput | BroadcastDomainInput[]) {
    saveState(db);
    const now = new Date().toISOString();
    const eventsList = domainEvents
      ? Array.isArray(domainEvents)
        ? domainEvents
        : [domainEvents]
      : [];
    const preparedEvents: LiveSocketEvent[] = eventsList.map((ev) => ({
      ...ev,
      eventId: uid('evt'),
      timestamp: now,
    }));

    const cachedByRole = new Map<string, string>();
    wss.clients.forEach((client) => {
      if (client.readyState !== WebSocket.OPEN) return;
      const meta = clientMeta.get(client);
      const role = meta?.role || 'Restricted';

      for (const ev of preparedEvents) {
        client.send(
          JSON.stringify({
            ...ev,
            payload: sanitizeEventPayloadForRole(ev, role),
          })
        );
      }

      let syncFrame = cachedByRole.get(role);
      if (!syncFrame) {
        syncFrame = JSON.stringify({
          event: 'state:sync',
          payload: sanitizeStateForRole(db, role),
          timestamp: now,
        });
        cachedByRole.set(role, syncFrame);
      }
      client.send(syncFrame);
    });
  }

  // Compatibility wrapper when only state sync is needed
  function broadcast(_event: string, _payload: unknown) {
    broadcastUpdate();
  }

  const heartbeatInterval = setInterval(() => {
    wss.clients.forEach((ws) => {
      const meta = clientMeta.get(ws);
      if (meta && !meta.isAlive) {
        ws.terminate();
        return;
      }
      if (meta) meta.isAlive = false;
      ws.ping();
    });
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  wss.on('connection', (ws, req) => {
    const reqUrl = new URL(req.url || '/ws', 'http://localhost');
    const initialRole = reqUrl.searchParams.get('role') || 'Restricted';
    const initialBranchId = reqUrl.searchParams.get('branch_id') || 'br-dhk-01';

    clientMeta.set(ws, {
      clientId: uid('ws'),
      role: initialRole,
      branchId: initialBranchId,
      isAlive: true,
    });

    ws.on('pong', () => {
      const meta = clientMeta.get(ws);
      if (meta) meta.isAlive = true;
    });

    ws.send(
      JSON.stringify({
        event: 'state:init',
        payload: sanitizeStateForRole(db, initialRole),
        timestamp: new Date().toISOString(),
      })
    );
    broadcastPresence();

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as {
          type?: string;
          role?: string;
          branch_id?: string;
        };
        const meta = clientMeta.get(ws);
        if (!meta) return;

        if (msg.type === 'subscribe') {
          const nextRole = msg.role || meta.role;
          const nextBranch = msg.branch_id || meta.branchId;
          const roleChanged = nextRole !== meta.role;
          meta.role = nextRole;
          meta.branchId = nextBranch;
          if (roleChanged) {
            ws.send(
              JSON.stringify({
                event: 'state:init',
                payload: sanitizeStateForRole(db, meta.role),
                timestamp: new Date().toISOString(),
              })
            );
          }
          broadcastPresence();
        } else if (msg.type === 'ping') {
          meta.isAlive = true;
          ws.send(JSON.stringify({ event: 'pong', timestamp: new Date().toISOString() }));
        }
      } catch {
        // ignore malformed WS frames
      }
    });

    ws.on('close', () => {
      broadcastPresence();
    });
  });

  function checkLowStockAndSendEmail(
    ing: Ingredient,
    branchId: string
  ): BroadcastDomainInput[] {
    if (ing.current_stock > ing.min_stock) return [];
    const branch = db.branches.find((b) => b.id === branchId);
    const recipients = db.staff
      .filter(
        (s) =>
          !s.deleted_at &&
          (s.role_name === 'Super Admin' ||
            (s.role_name === 'Branch Manager' && s.branch_id === branchId))
      )
      .map((s) => ({
        name: s.name,
        role: s.role_name,
        email: s.email,
      }));

    if (recipients.length === 0) {
      recipients.push(
        { name: 'Arif Rahman', role: 'Super Admin', email: 'admin@restaurantos.bd' },
        { name: 'Tariq Mahmud', role: 'Branch Manager', email: 'tariq.dhk1@restaurantos.bd' }
      );
    }

    const subject = `[LOW STOCK ALERT] ${ing.name} dropped to ${ing.current_stock} ${ing.unit} (${branch?.name || 'Branch'})`;
    const body = `Automatic Inventory Monitor detected ${ing.name} at ${ing.current_stock} ${ing.unit}, which is at or below minimum threshold (${ing.min_stock} ${ing.unit}). Recommended supplier: ${ing.supplier_name}.`;

    const emailLog: EmailAlertLog = {
      id: uid('eml'),
      branch_id: branchId,
      ingredient_id: ing.id,
      ingredient_name: ing.name,
      current_stock: ing.current_stock,
      min_stock: ing.min_stock,
      unit: ing.unit,
      recipients,
      subject,
      body,
      status: 'sent',
      created_at: new Date().toISOString(),
    };
    db.email_alerts.unshift(emailLog);

    db.notifications.unshift({
      id: uid('ntf'),
      branch_id: branchId,
      type: 'low_stock',
      title: `Low Stock Alert: ${ing.name}`,
      message: `${ing.current_stock} ${ing.unit} left (min ${ing.min_stock} ${ing.unit}). Email sent to Manager & Super Admin.`,
      target_nav: 'inventory',
      entity_id: ing.id,
      is_read: false,
      created_at: new Date().toISOString(),
    });

    db.audit_logs.unshift({
      id: uid('aud'),
      branch_id: branchId,
      user_name: 'Inventory Monitor',
      role_name: 'System',
      action: 'LOW_STOCK_EMAIL_SENT',
      entity: 'email_alerts',
      entity_id: emailLog.id,
      summary: `Sent low-stock email for ${ing.name} (${ing.current_stock} ${ing.unit}) to ${recipients.map((r) => r.email).join(', ')}`,
      created_at: new Date().toISOString(),
    });

    return [
      {
        event: 'inventory:low_stock',
        domain: 'inventory',
        branch_id: branchId,
        entity_id: ing.id,
        summary: `Low stock email sent to Manager & Super Admin: ${ing.name} (${ing.current_stock} ${ing.unit})`,
        payload: { ingredient: ing, emailLog },
      },
    ];
  }

  function deductOrderBomInventory(order: Order): BroadcastDomainInput[] {
    if (order.stock_deducted) return [];
    const emitted: BroadcastDomainInput[] = [];
    for (const item of order.items) {
      const prod = db.products.find((p) => p.id === item.product_id);
      if (!prod || !prod.recipe_items.length) continue;

      for (const rec of prod.recipe_items) {
        const ing = db.ingredients.find((i) => i.id === rec.ingredient_id);
        if (!ing) continue;
        const deductQty = r2(rec.qty * item.qty);
        ing.current_stock = Math.max(0, r2(ing.current_stock - deductQty));

        db.inventory_ledger.unshift({
          id: uid('led'),
          branch_id: order.branch_id,
          ingredient_id: ing.id,
          ingredient_name: ing.name,
          unit: ing.unit,
          type: 'sale',
          qty_change: -deductQty,
          balance_after: ing.current_stock,
          unit_cost: ing.cost_price,
          reference_type: 'ORDER',
          reference_id: order.order_no,
          note: `Auto BOM deduction on sale (${item.qty}x ${item.product_name})`,
          created_at: new Date().toISOString(),
        });

        emitted.push(...checkLowStockAndSendEmail(ing, order.branch_id));
      }
    }
    order.stock_deducted = true;
    return emitted;
  }

  // ── Read Full State (Role-Aware Salary Masking) ──────────────────────────────
  app.get('/api/state', (req, res) => {
    const actorRole = String(req.header('x-actor-role') || 'Super Admin');
    res.json(sanitizeStateForRole(db, actorRole));
  });

  app.post('/api/state/hydrate', (req, res) => {
    const actorRole = String(req.header('x-actor-role') || 'Super Admin');
    const incoming = req.body as Partial<RestaurantState> | undefined;
    if (!incoming || !Array.isArray(incoming.branches) || !Array.isArray(incoming.products)) {
      return res.status(400).json({ error: 'Invalid local storage state payload' });
    }
    const existingStaffById = new Map(db.staff.map((s) => [s.id, s]));
    const restoredStaff = Array.isArray(incoming.staff)
      ? incoming.staff.map((st) => {
          const prev = existingStaffById.get(st.id);
          if (st.salary_redacted && prev) {
            return {
              ...st,
              basic_salary: prev.basic_salary,
              house_allowance: prev.house_allowance,
              medical_allowance: prev.medical_allowance,
              overtime_pay: prev.overtime_pay,
              bonus: prev.bonus,
              deduction: prev.deduction,
              advance_taken: prev.advance_taken,
              nid_number: prev.nid_number,
              emergency_contact: prev.emergency_contact,
              bank_account: prev.bank_account,
              salary_redacted: false,
            };
          }
          return st;
        })
      : db.staff;
    db = {
      ...db,
      ...incoming,
      staff: restoredStaff,
    };
    saveState(db);
    res.json(sanitizeStateForRole(db, actorRole));
  });

  app.post('/api/reset-demo', (req, res) => {
    const actorRole = String(req.header('x-actor-role') || 'Super Admin');
    db = createInitialSeed();
    broadcastUpdate({
      event: 'system:reset',
      domain: 'system',
      summary: 'System state reinitialized',
    });
    res.json(sanitizeStateForRole(db, actorRole));
  });

  // ── Branch Settings ──────────────────────────────────────────────────────────
  app.post('/api/branches/settings', (req, res) => {
    const { branch_id, vat_rate, service_charge_rate, vat_inclusive } = req.body;
    const branch = db.branches.find((b) => b.id === branch_id);
    if (!branch) return res.status(404).json({ error: 'Branch not found' });

    branch.vat_rate = Number(vat_rate ?? branch.vat_rate);
    branch.service_charge_rate = Number(service_charge_rate ?? branch.service_charge_rate);
    branch.vat_inclusive = Boolean(vat_inclusive);

    db.audit_logs.unshift({
      id: uid('aud'),
      branch_id: branch.id,
      user_name: 'Tariq Mahmud',
      role_name: 'Branch Manager',
      action: 'SETTINGS_UPDATE',
      entity: 'branches',
      entity_id: branch.id,
      summary: `Updated tax config: VAT ${branch.vat_rate}% (${branch.vat_inclusive ? 'Inclusive' : 'Exclusive'}), Service ${branch.service_charge_rate}%`,
      created_at: new Date().toISOString(),
    });

    broadcast('state:sync', db);
    res.json(branch);
  });

  // ── Floor & Tables ───────────────────────────────────────────────────────────
  app.post('/api/tables', (req, res) => {
    const { branch_id, floor_id, number, capacity, shape } = req.body;
    if (!branch_id || !floor_id || !number) {
      return res.status(400).json({ error: 'Missing required table fields' });
    }
    const existing = db.tables.find((t) => t.branch_id === branch_id && t.number === number);
    if (existing) return res.status(409).json({ error: 'Table number already exists in branch' });

    const newTable = {
      id: uid('tbl'),
      branch_id,
      floor_id,
      number,
      capacity: Number(capacity) || 4,
      status: 'available' as TableStatus,
      assigned_waiter_id: 'st-3',
      current_order_id: null,
      pos_x: 60 + (db.tables.filter((t) => t.floor_id === floor_id).length % 4) * 160,
      pos_y: 60 + Math.floor(db.tables.filter((t) => t.floor_id === floor_id).length / 4) * 150,
      width: Number(capacity) >= 6 ? 160 : 124,
      height: 112,
      shape: shape || 'square',
      version: 1,
    };
    db.tables.push(newTable);
    broadcastUpdate({
      event: 'table:updated',
      domain: 'table',
      branch_id,
      summary: `Added table ${newTable.number} (${newTable.capacity} seats)`,
      payload: { table: newTable },
    });
    res.status(201).json(newTable);
  });

  app.patch('/api/tables/:id', (req, res) => {
    const table = db.tables.find((t) => t.id === req.params.id);
    if (!table) return res.status(404).json({ error: 'Table not found' });

    const { status, pos_x, pos_y, assigned_waiter_id, expected_version } = req.body;
    if (expected_version !== undefined && table.version !== expected_version) {
      return res.status(409).json({
        error: 'Optimistic lock conflict: another staff member updated this table.',
        current_version: table.version,
      });
    }

    if (status) {
      table.status = status;
      if (status === 'available') {
        table.current_order_id = null;
      }
      table.version += 1;
    }
    if (typeof pos_x === 'number') table.pos_x = Math.max(12, Math.round(pos_x));
    if (typeof pos_y === 'number') table.pos_y = Math.max(12, Math.round(pos_y));
    if (assigned_waiter_id !== undefined) table.assigned_waiter_id = assigned_waiter_id;

    broadcastUpdate({
      event: 'table:updated',
      domain: 'table',
      branch_id: table.branch_id,
      summary: `Table ${table.number} updated (${table.status.replace('_', ' ')})`,
      payload: { table },
    });
    res.json(table);
  });

  app.post('/api/tables/transfer', (req, res) => {
    const { from_table_id, to_table_id } = req.body;
    const fromTable = db.tables.find((t) => t.id === from_table_id);
    const toTable = db.tables.find((t) => t.id === to_table_id);
    if (!fromTable || !toTable) return res.status(404).json({ error: 'Table not found' });
    if (!fromTable.current_order_id) return res.status(400).json({ error: 'Source table has no active order' });
    if (toTable.status !== 'available') return res.status(400).json({ error: 'Target table must be available' });

    const order = db.orders.find((o) => o.id === fromTable.current_order_id);
    if (order) {
      order.table_id = toTable.id;
      order.table_number = toTable.number;
      order.updated_at = new Date().toISOString();
      db.kot_tickets
        .filter((k) => k.order_id === order.id)
        .forEach((k) => {
          k.table_number = toTable.number;
        });
    }

    toTable.status = fromTable.status;
    toTable.current_order_id = fromTable.current_order_id;
    toTable.version += 1;

    fromTable.status = 'available';
    fromTable.current_order_id = null;
    fromTable.version += 1;

    db.audit_logs.unshift({
      id: uid('aud'),
      branch_id: fromTable.branch_id,
      user_name: 'Tariq Mahmud',
      role_name: 'Branch Manager',
      action: 'TABLE_TRANSFER',
      entity: 'tables',
      entity_id: toTable.id,
      summary: `Transferred order from ${fromTable.number} to ${toTable.number}`,
      created_at: new Date().toISOString(),
    });

    broadcastUpdate([
      {
        event: 'table:updated',
        domain: 'table',
        branch_id: fromTable.branch_id,
        summary: `Transferred order ${fromTable.number} → ${toTable.number}`,
        payload: { fromTable, toTable },
      },
      ...(order
        ? [
            {
              event: 'order:updated',
              domain: 'order' as const,
              branch_id: order.branch_id,
              summary: `Order ${order.order_no} moved to Table ${toTable.number}`,
              payload: { order_id: order.id, order_no: order.order_no, table_number: toTable.number },
            },
          ]
        : []),
    ]);
    res.json({ fromTable, toTable });
  });

  // ── POS Orders & KOT Routing ─────────────────────────────────────────────────
  app.post('/api/orders', (req, res) => {
    const {
      branch_id,
      type,
      table_id,
      customer_id,
      customer_name,
      customer_phone,
      waiter_id,
      discount = 0,
      note = '',
      priority = 'normal',
      items,
      status = 'placed',
    } = req.body as {
      branch_id: string;
      type: OrderType;
      table_id?: string | null;
      customer_id?: string | null;
      customer_name?: string | null;
      customer_phone?: string | null;
      waiter_id?: string | null;
      discount?: number;
      note?: string;
      priority?: 'normal' | 'rush';
      status?: 'draft' | 'placed';
      items: {
        product_id: string;
        variant_id?: string | null;
        qty: number;
        addon_ids?: string[];
        note?: string;
      }[];
    };

    const branch = db.branches.find((b) => b.id === branch_id);
    if (!branch) return res.status(404).json({ error: 'Branch not found' });
    if (!items || items.length === 0) return res.status(400).json({ error: 'Order must include items' });

    const table = table_id ? db.tables.find((t) => t.id === table_id) : null;
    if (type === 'dine_in' && table_id && !table) {
      return res.status(404).json({ error: 'Selected table not found' });
    }

    const waiter = waiter_id ? db.staff.find((s) => s.id === waiter_id) : db.staff[2];
    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const seq = db.orders.filter((o) => o.order_no.startsWith(`${branch.code}-${dateStamp}`)).length + 1;
    const order_no = `${branch.code}-${dateStamp}-${String(seq).padStart(4, '0')}`;

    const orderItems: OrderItem[] = [];
    for (const reqItem of items) {
      const prod = db.products.find((p) => p.id === reqItem.product_id);
      if (!prod) continue;
      const variant = reqItem.variant_id
        ? prod.variants.find((v) => v.id === reqItem.variant_id)
        : null;
      const unit_price = variant ? variant.price : prod.base_price;
      if (unit_price <= 0) {
        return res.status(400).json({ error: `${prod.name} does not have a valid selling price set yet.` });
      }
      const chosenAddons = (reqItem.addon_ids || [])
        .map((aid) => prod.addons.find((a) => a.id === aid))
        .filter((a): a is NonNullable<typeof a> => Boolean(a))
        .map((a) => ({ addon_id: a.id, name: a.name, price: a.price }));
      const addonSum = chosenAddons.reduce((s, a) => s + a.price, 0);
      const lineTotal = r2((unit_price + addonSum) * reqItem.qty);

      orderItems.push({
        id: uid('oi'),
        product_id: prod.id,
        product_name: prod.name,
        variant_id: variant ? variant.id : null,
        variant_name: variant ? variant.name : null,
        kitchen_station: prod.kitchen_station,
        qty: reqItem.qty,
        unit_price: r2(unit_price),
        discount: 0,
        total: lineTotal,
        note: reqItem.note || '',
        status: 'pending',
        addons: chosenAddons,
      });
    }

    const subtotal = r2(orderItems.reduce((s, i) => s + i.total, 0));
    const safeDiscount = r2(Math.min(subtotal, Math.max(0, Number(discount) || 0)));
    const netAmount = r2(subtotal - safeDiscount);
    const serviceRate = type === 'dine_in' ? branch.service_charge_rate : 0;
    const vat = branch.vat_inclusive
      ? r2(netAmount - netAmount / (1 + branch.vat_rate / 100))
      : r2((netAmount * branch.vat_rate) / 100);
    const service_charge = r2((netAmount * serviceRate) / 100);
    const total = branch.vat_inclusive
      ? r2(netAmount + service_charge)
      : r2(netAmount + vat + service_charge);

    let resolvedCustomerId = customer_id || null;
    let resolvedCustomerName = customer_name || null;
    if (!resolvedCustomerId && customer_phone) {
      const upserted = findOrCreateCustomerByPhone(
        db.customers,
        branch.id,
        customer_phone,
        customer_name
      );
      if (upserted) {
        resolvedCustomerId = upserted.customer.id;
        resolvedCustomerName = upserted.customer.name;
      }
    } else if (resolvedCustomerId && !resolvedCustomerName) {
      resolvedCustomerName =
        db.customers.find((c) => c.id === resolvedCustomerId)?.name || null;
    }

    const newOrder: Order = {
      id: uid('ord'),
      branch_id: branch.id,
      order_no,
      type,
      table_id: table ? table.id : null,
      table_number: table ? table.number : null,
      customer_id: resolvedCustomerId,
      customer_name: resolvedCustomerName || (type === 'dine_in' ? 'Walk-in Guest' : 'Counter Guest'),
      waiter_id: waiter?.id || null,
      waiter_name: waiter?.name || 'Cashier',
      status: status === 'draft' ? 'draft' : 'preparing',
      subtotal,
      discount: safeDiscount,
      vat,
      service_charge,
      total,
      paid_amount: 0,
      note,
      items: orderItems,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      deleted_at: null,
    };

    db.orders.unshift(newOrder);

    const createdKots: KotTicket[] = [];
    if (status !== 'draft') {
      if (table) {
        table.status = 'preparing';
        table.current_order_id = newOrder.id;
        table.version += 1;
      }

      // Auto-route KOT tickets by Kitchen Station
      const byStation = new Map<KotTicket['station'], OrderItem[]>();
      for (const item of orderItems) {
        const list = byStation.get(item.kitchen_station) || [];
        list.push(item);
        byStation.set(item.kitchen_station, list);
      }

      byStation.forEach((stationItems, station) => {
        const kot: KotTicket = {
          id: uid('kot'),
          branch_id: branch.id,
          order_id: newOrder.id,
          order_no: newOrder.order_no,
          order_type: newOrder.type,
          table_number: newOrder.table_number,
          station,
          status: 'pending',
          priority,
          items: stationItems.map((si) => ({
            order_item_id: si.id,
            name: si.product_name,
            variant_name: si.variant_name,
            qty: si.qty,
            addons: si.addons.map((a) => a.name),
            note: si.note,
            status: 'pending',
          })),
          created_at: new Date().toISOString(),
          estimated_prep_mins: defaultStationPrepMins(station),
          started_at: null,
          ready_at: null,
        };
        db.kot_tickets.unshift(kot);
        createdKots.push(kot);
      });

      db.notifications.unshift({
        id: uid('ntf'),
        branch_id: branch.id,
        type: 'new_order',
        title: `New ${type.replace('_', ' ')} Order ${newOrder.order_no}`,
        message: `${orderItems.length} items dispatched to ${byStation.size} kitchen station(s). Total ৳${total.toFixed(2)}.`,
        target_nav: 'orders',
        entity_id: newOrder.id,
        is_read: false,
        created_at: new Date().toISOString(),
      });
    }

    if (safeDiscount > 0) {
      db.audit_logs.unshift({
        id: uid('aud'),
        branch_id: branch.id,
        user_name: waiter?.name || 'Cashier',
        role_name: waiter?.role_name || 'Staff',
        action: 'ORDER_DISCOUNT',
        entity: 'orders',
        entity_id: newOrder.id,
        summary: `Applied ৳${safeDiscount.toFixed(2)} discount on ${newOrder.order_no}`,
        created_at: new Date().toISOString(),
      });
    }

    let lowStockEvents: BroadcastDomainInput[] = [];
    if (status !== 'draft') {
      lowStockEvents = deductOrderBomInventory(newOrder);
    }

    broadcastUpdate([
      {
        event: 'order:created',
        domain: 'order',
        branch_id: branch.id,
        entity_id: newOrder.id,
        summary: `New ${newOrder.type.replace('_', ' ')} order ${newOrder.order_no}${newOrder.table_number ? ` (${newOrder.table_number})` : ''} · ৳${newOrder.total.toFixed(2)}`,
        payload: { order: newOrder },
      },
      ...createdKots.map((kot) => ({
        event: 'kot:created',
        domain: 'kitchen' as const,
        branch_id: kot.branch_id,
        entity_id: kot.id,
        summary: `KOT ${kot.station} for ${kot.order_no} (${kot.items.length} items${kot.priority === 'rush' ? ' · RUSH' : ''})`,
        payload: { kot },
      })),
      ...lowStockEvents,
    ]);
    res.status(201).json(newOrder);
  });

  app.post('/api/orders/:id/resume', (req, res) => {
    const order = db.orders.find((o) => o.id === req.params.id && !o.deleted_at);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    if (order.status !== 'draft') return res.status(400).json({ error: 'Only draft orders can be resumed' });

    order.status = 'preparing';
    order.updated_at = new Date().toISOString();
    if (order.table_id) {
      const tbl = db.tables.find((t) => t.id === order.table_id);
      if (tbl) {
        tbl.status = 'preparing';
        tbl.current_order_id = order.id;
        tbl.version += 1;
      }
    }

    const byStation = new Map<KotTicket['station'], OrderItem[]>();
    for (const item of order.items) {
      const list = byStation.get(item.kitchen_station) || [];
      list.push(item);
      byStation.set(item.kitchen_station, list);
    }

    const createdKots: KotTicket[] = [];
    byStation.forEach((stationItems, station) => {
      const kot: KotTicket = {
        id: uid('kot'),
        branch_id: order.branch_id,
        order_id: order.id,
        order_no: order.order_no,
        order_type: order.type,
        table_number: order.table_number,
        station,
        status: 'pending',
        priority: 'normal',
        items: stationItems.map((si) => ({
          order_item_id: si.id,
          name: si.product_name,
          variant_name: si.variant_name,
          qty: si.qty,
          addons: si.addons.map((a) => a.name),
          note: si.note,
          status: 'pending',
        })),
        created_at: new Date().toISOString(),
        estimated_prep_mins: defaultStationPrepMins(station),
        started_at: null,
        ready_at: null,
      };
      db.kot_tickets.unshift(kot);
      createdKots.push(kot);
    });

    const lowStockEvents = deductOrderBomInventory(order);

    broadcastUpdate([
      {
        event: 'order:resumed',
        domain: 'order',
        branch_id: order.branch_id,
        entity_id: order.id,
        summary: `Resumed held order ${order.order_no} to kitchen`,
        payload: { order },
      },
      ...createdKots.map((kot) => ({
        event: 'kot:created',
        domain: 'kitchen' as const,
        branch_id: kot.branch_id,
        entity_id: kot.id,
        summary: `KOT ${kot.station} dispatched for resumed ${kot.order_no}`,
        payload: { kot },
      })),
      ...lowStockEvents,
    ]);
    res.json(order);
  });

  app.post('/api/orders/:id/void', (req, res) => {
    const order = db.orders.find((o) => o.id === req.params.id && !o.deleted_at);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    const { reason = 'Customer cancelled', actor = 'Tariq Mahmud' } = req.body;

    order.status = 'void';
    order.updated_at = new Date().toISOString();

    const cancelledKots = db.kot_tickets.filter(
      (k) => k.order_id === order.id && k.status !== 'served'
    );
    cancelledKots.forEach((k) => {
      k.status = 'cancelled';
      k.items.forEach((i) => {
        i.status = 'cancelled';
      });
    });

    if (order.table_id) {
      const table = db.tables.find((t) => t.id === order.table_id);
      if (table && table.current_order_id === order.id) {
        table.status = 'available';
        table.current_order_id = null;
        table.version += 1;
      }
    }

    db.audit_logs.unshift({
      id: uid('aud'),
      branch_id: order.branch_id,
      user_name: actor,
      role_name: 'Branch Manager',
      action: 'ORDER_VOID',
      entity: 'orders',
      entity_id: order.id,
      summary: `Voided ${order.order_no} (৳${order.total.toFixed(2)}): ${reason}`,
      created_at: new Date().toISOString(),
    });

    broadcastUpdate([
      {
        event: 'order:voided',
        domain: 'order',
        branch_id: order.branch_id,
        summary: `Order ${order.order_no} voided (${reason})`,
        payload: { order },
      },
      ...cancelledKots.map((kot) => ({
        event: 'kot:updated',
        domain: 'kitchen' as const,
        branch_id: kot.branch_id,
        summary: `KOT cancelled for voided ${kot.order_no} (${kot.station})`,
        payload: { kot },
      })),
    ]);
    res.json(order);
  });

  // ── Payments, Cash Register & Recipe BOM Stock Deduction ────────────────────
  app.post('/api/orders/:id/pay', (req, res) => {
    const order = db.orders.find((o) => o.id === req.params.id && !o.deleted_at);
    if (!order) return res.status(404).json({ error: 'Order not found' });

    const { payments, discount } = req.body as {
      payments: { method: PaymentMethod; amount: number; reference?: string }[];
      discount?: number;
    };

    if (typeof discount === 'number' && discount >= 0 && discount !== order.discount) {
      const branch = db.branches.find((b) => b.id === order.branch_id)!;
      const safeDiscount = r2(Math.min(order.subtotal, discount));
      const net = r2(order.subtotal - safeDiscount);
      const serviceRate = order.type === 'dine_in' ? branch.service_charge_rate : 0;
      order.discount = safeDiscount;
      order.vat = branch.vat_inclusive
        ? r2(net - net / (1 + branch.vat_rate / 100))
        : r2((net * branch.vat_rate) / 100);
      order.service_charge = r2((net * serviceRate) / 100);
      order.total = branch.vat_inclusive
        ? r2(net + order.service_charge)
        : r2(net + order.vat + order.service_charge);

      db.audit_logs.unshift({
        id: uid('aud'),
        branch_id: order.branch_id,
        user_name: 'Nusrat Jahan',
        role_name: 'Cashier',
        action: 'BILL_DISCOUNT',
        entity: 'orders',
        entity_id: order.id,
        summary: `Updated discount to ৳${safeDiscount.toFixed(2)} on ${order.order_no}`,
        created_at: new Date().toISOString(),
      });
    }

    const activeSession = db.cash_sessions.find(
      (s) => s.branch_id === order.branch_id && s.status === 'open'
    );

    let addedPaid = 0;
    for (const p of payments) {
      const amt = r2(Number(p.amount));
      if (amt <= 0) continue;
      addedPaid = r2(addedPaid + amt);

      db.payments.unshift({
        id: uid('pay'),
        branch_id: order.branch_id,
        order_id: order.id,
        order_no: order.order_no,
        method: p.method,
        amount: amt,
        reference: p.reference || p.method.toUpperCase(),
        received_by: activeSession?.cashier_name || 'Nusrat Jahan',
        cash_session_id: activeSession?.id || null,
        created_at: new Date().toISOString(),
      });

      if (p.method === 'cash' && activeSession) {
        activeSession.cash_sales = r2(activeSession.cash_sales + amt);
        activeSession.expected_cash = r2(
          activeSession.opening_cash +
            activeSession.cash_sales -
            activeSession.cash_expenses -
            activeSession.cash_refunds
        );
      }
    }

    const wasAlreadyPaid = order.status === 'paid';
    order.paid_amount = r2(order.paid_amount + addedPaid);
    order.updated_at = new Date().toISOString();

    let lowStockEvents: BroadcastDomainInput[] = [];
    if (order.paid_amount + 0.01 >= order.total) {
      order.status = 'paid';
      order.paid_amount = r2(order.total);

      if (order.table_id) {
        const tbl = db.tables.find((t) => t.id === order.table_id);
        if (tbl) {
          tbl.status = 'cleaning';
          tbl.current_order_id = null;
          tbl.version += 1;
        }
      }

      // Recipe / BOM Automatic Stock Deduction (if not already deducted on sale/place)
      if (!wasAlreadyPaid && !order.stock_deducted) {
        lowStockEvents = deductOrderBomInventory(order);
      }

      // Award Loyalty Points if customer linked
      if (!wasAlreadyPaid && order.customer_id) {
        const cust = db.customers.find((c) => c.id === order.customer_id);
        if (cust) {
          cust.total_orders += 1;
          cust.lifetime_value = r2(cust.lifetime_value + order.total);
          cust.loyalty_points += Math.floor(order.total / 25);
          cust.last_visit = 'Today';
        }
      }
    } else {
      order.status = 'billed';
      if (order.table_id) {
        const tbl = db.tables.find((t) => t.id === order.table_id);
        if (tbl) {
          tbl.status = 'billing';
          tbl.version += 1;
        }
      }
    }

    broadcastUpdate([
      {
        event: order.status === 'paid' ? 'order:paid' : 'order:billed',
        domain: 'order',
        branch_id: order.branch_id,
        entity_id: order.id,
        summary:
          order.status === 'paid'
            ? `Order ${order.order_no} settled (৳${order.total.toFixed(2)})`
            : `Partial payment on ${order.order_no} (৳${order.paid_amount.toFixed(2)} / ৳${order.total.toFixed(2)})`,
        payload: { order },
      },
      ...lowStockEvents,
    ]);
    res.json(order);
  });

  app.post('/api/orders/:id/refund', (req, res) => {
    const order = db.orders.find((o) => o.id === req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    const { amount, reason } = req.body;
    const refundAmt = r2(Math.min(order.paid_amount, Number(amount) || 0));
    if (refundAmt <= 0 || !reason) {
      return res.status(400).json({ error: 'Valid refund amount and reason required' });
    }

    const latestPayment = db.payments.find((p) => p.order_id === order.id);
    const refund = {
      id: uid('ref'),
      branch_id: order.branch_id,
      order_id: order.id,
      order_no: order.order_no,
      payment_id: latestPayment?.id || 'pay-manual',
      amount: refundAmt,
      reason,
      approved_by: 'Tariq Mahmud',
      created_at: new Date().toISOString(),
    };
    db.refunds.unshift(refund);
    order.paid_amount = r2(Math.max(0, order.paid_amount - refundAmt));

    const activeSession = db.cash_sessions.find(
      (s) => s.branch_id === order.branch_id && s.status === 'open'
    );
    if (latestPayment?.method === 'cash' && activeSession) {
      activeSession.cash_refunds = r2(activeSession.cash_refunds + refundAmt);
      activeSession.expected_cash = r2(
        activeSession.opening_cash +
          activeSession.cash_sales -
          activeSession.cash_expenses -
          activeSession.cash_refunds
      );
    }

    db.audit_logs.unshift({
      id: uid('aud'),
      branch_id: order.branch_id,
      user_name: 'Tariq Mahmud',
      role_name: 'Branch Manager',
      action: 'ORDER_REFUND',
      entity: 'refunds',
      entity_id: refund.id,
      summary: `Refunded ৳${refundAmt.toFixed(2)} on ${order.order_no}: ${reason}`,
      created_at: new Date().toISOString(),
    });

    broadcastUpdate({
      event: 'order:refunded',
      domain: 'order',
      branch_id: order.branch_id,
      summary: `Refunded ৳${refundAmt.toFixed(2)} on ${order.order_no}`,
      payload: { order, refund },
    });
    res.status(201).json(refund);
  });

  // ── Kitchen Display System (KDS / KOT) ──────────────────────────────────────
  app.patch('/api/kot/:id', (req, res) => {
    const kot = db.kot_tickets.find((k) => k.id === req.params.id);
    if (!kot) return res.status(404).json({ error: 'KOT ticket not found' });

    const { status, estimated_prep_mins } = req.body as {
      status?: KotTicket['status'];
      estimated_prep_mins?: number;
    };

    const prevStatus = kot.status;
    if (status) {
      kot.status = status;
    }

    if (
      typeof estimated_prep_mins === 'number' &&
      Number.isFinite(estimated_prep_mins) &&
      estimated_prep_mins >= 1
    ) {
      kot.estimated_prep_mins = Math.min(180, Math.round(estimated_prep_mins));
    } else if (!kot.estimated_prep_mins) {
      kot.estimated_prep_mins = defaultStationPrepMins(kot.station);
    }

    const nowIso = new Date().toISOString();
    if (kot.status === 'preparing' && !kot.started_at) {
      kot.started_at = nowIso;
    }
    if (kot.status === 'ready' && prevStatus !== 'ready') {
      kot.ready_at = nowIso;
      db.notifications.unshift({
        id: uid('ntf'),
        branch_id: kot.branch_id,
        type: 'kot_ready',
        title: `KOT Ready: ${kot.station}`,
        message: `${kot.order_no} ${kot.table_number ? `(Table ${kot.table_number})` : ''} is ready to serve.`,
        target_nav: 'kds',
        entity_id: kot.id,
        is_read: false,
        created_at: nowIso,
      });
    }

    if (status) {
      kot.items.forEach((i) => {
        i.status = status;
      });
    }

    const order = db.orders.find((o) => o.id === kot.order_id);
    if (order) {
      if (status) {
        const kotItemIds = new Set(kot.items.map((ki) => ki.order_item_id));
        order.items.forEach((oi) => {
          if (kotItemIds.has(oi.id)) oi.status = status;
        });
      }

      const orderKots = db.kot_tickets.filter(
        (k) => k.order_id === order.id && k.status !== 'cancelled'
      );
      if (orderKots.length > 0) {
        const startedTimes = orderKots
          .map((k) => k.started_at)
          .filter((s): s is string => Boolean(s))
          .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());

        if (startedTimes.length > 0) {
          order.prep_started_at = startedTimes[0];
          const startMs = new Date(startedTimes[0]).getTime();
          const latestTargetMs = Math.max(
            ...orderKots
              .filter((k) => Boolean(k.started_at))
              .map((k) => {
                const est = k.estimated_prep_mins || defaultStationPrepMins(k.station);
                return new Date(k.started_at!).getTime() + est * 60000;
              })
          );
          order.estimated_prep_mins = Math.max(1, Math.round((latestTargetMs - startMs) / 60000));
        }

        const allServed = orderKots.every((k) => k.status === 'served');
        const allReadyOrServed = orderKots.every(
          (k) => k.status === 'ready' || k.status === 'served'
        );

        if (allServed && order.status !== 'paid' && order.status !== 'billed') {
          order.status = 'served';
          order.prep_ready_at = order.prep_ready_at || nowIso;
          if (order.table_id) {
            const tbl = db.tables.find((t) => t.id === order.table_id);
            if (tbl) {
              tbl.status = 'occupied';
              tbl.version += 1;
            }
          }
        } else if (allReadyOrServed && order.status !== 'paid' && order.status !== 'billed') {
          order.status = 'ready';
          order.prep_ready_at = order.prep_ready_at || nowIso;
          if (order.table_id) {
            const tbl = db.tables.find((t) => t.id === order.table_id);
            if (tbl) {
              tbl.status = 'ready_to_serve';
              tbl.version += 1;
            }
          }
        } else if (kot.status === 'preparing' && order.status !== 'paid') {
          order.status = 'preparing';
          order.prep_ready_at = null;
          if (order.table_id) {
            const tbl = db.tables.find((t) => t.id === order.table_id);
            if (tbl) {
              tbl.status = 'preparing';
              tbl.version += 1;
            }
          }
        }
      }
      order.updated_at = nowIso;
    }

    const startLabel = kot.started_at
      ? new Date(kot.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : null;
    const kotSummary =
      status === 'preparing' && startLabel
        ? `KOT ${kot.order_no} (${kot.station}) started at ${startLabel} · Est. ${kot.estimated_prep_mins}m`
        : !status && typeof estimated_prep_mins === 'number'
        ? `KOT ${kot.order_no} (${kot.station}) prep ETA updated to ${kot.estimated_prep_mins}m`
        : `KOT ${kot.order_no} (${kot.station}) → ${kot.status.toUpperCase()}`;

    broadcastUpdate([
      {
        event: 'kot:updated',
        domain: 'kitchen',
        branch_id: kot.branch_id,
        entity_id: kot.id,
        summary: kotSummary,
        payload: { kot },
      },
      ...(order
        ? [
            {
              event: 'order:updated',
              domain: 'order' as const,
              branch_id: order.branch_id,
              entity_id: order.id,
              summary:
                status === 'preparing' && startLabel
                  ? `Order ${order.order_no} started in ${kot.station} at ${startLabel} (Est. ${order.estimated_prep_mins || kot.estimated_prep_mins}m)`
                  : `Order ${order.order_no} status synced to ${order.status.toUpperCase()} from ${kot.station}`,
              payload: { order_id: order.id, order_no: order.order_no, status: order.status },
            },
          ]
        : []),
    ]);
    res.json(kot);
  });

  // ── Menu Management ──────────────────────────────────────────────────────────
  app.patch('/api/products/:id/toggle', (req, res) => {
    const product = db.products.find((p) => p.id === req.params.id);
    if (!product) return res.status(404).json({ error: 'Product not found' });
    product.is_available = !product.is_available;
    broadcastUpdate();
    res.json(product);
  });

  app.patch('/api/products/:id', (req, res) => {
    const product = db.products.find((p) => p.id === req.params.id);
    if (!product) return res.status(404).json({ error: 'Product not found' });
    const { base_price, price_type, is_available, description } = req.body as {
      base_price?: number;
      price_type?: 'Fixed' | 'From' | 'N/A';
      is_available?: boolean;
      description?: string;
    };
    if (base_price !== undefined) {
      const numericPrice = r2(Math.max(0, Number(base_price) || 0));
      product.base_price = numericPrice;
      if (numericPrice > 0 && product.price_type === 'N/A' && !price_type) {
        product.price_type = 'Fixed';
      }
      if (numericPrice > 0 && is_available === undefined) {
        product.is_available = true;
      }
    }
    if (price_type) product.price_type = price_type;
    if (typeof is_available === 'boolean') product.is_available = is_available;
    if (typeof description === 'string') product.description = description;
    broadcastUpdate();
    res.json(product);
  });

  app.post('/api/products', (req, res) => {
    const {
      branch_id,
      category_id,
      name,
      description,
      sku,
      base_price,
      price_type,
      kitchen_station,
      recipe_items,
    } = req.body;
    if (!name || !category_id || !base_price) {
      return res.status(400).json({ error: 'Name, category, and base price are required' });
    }
    const prod = {
      id: uid('prd'),
      branch_id: branch_id || 'br-dhk-01',
      category_id,
      name,
      description: description || '',
      sku: sku || `SKU-${Date.now().toString().slice(-4)}`,
      image: null,
      base_price: r2(Number(base_price)),
      price_type: price_type || 'Fixed',
      tax_rate: 5,
      kitchen_station: kitchen_station || 'Main Kitchen',
      is_available: true,
      variants: [],
      addons: [],
      recipe_items: Array.isArray(recipe_items) ? recipe_items : [],
    };
    db.products.push(prod);
    broadcastUpdate();
    res.status(201).json(prod);
  });

  // ── Inventory Ledger, Direct Purchase Intake, Low-Stock Email & Suppliers ───
  app.post('/api/inventory/purchase-in', (req, res) => {
    const {
      branch_id,
      ingredient_id,
      new_ingredient_name,
      unit,
      min_stock,
      supplier_id,
      qty_bought,
      unit_cost,
      payment_mode = 'credit',
      note,
    } = req.body as {
      branch_id?: string;
      ingredient_id?: string;
      new_ingredient_name?: string;
      unit?: Ingredient['unit'];
      min_stock?: number;
      supplier_id?: string;
      qty_bought: number;
      unit_cost?: number;
      payment_mode?: 'credit' | 'cash_drawer' | 'bank';
      note?: string;
    };

    const qty = r2(Number(qty_bought) || 0);
    if (qty <= 0) {
      return res.status(400).json({ error: 'Purchased quantity must be greater than 0' });
    }

    const activeBranchId = branch_id || 'br-dhk-01';
    const supplier = db.suppliers.find((s) => s.id === supplier_id) || db.suppliers[0];

    let ing: Ingredient | undefined;
    let previousStock = 0;

    if (ingredient_id && ingredient_id !== '__new__') {
      ing = db.ingredients.find((i) => i.id === ingredient_id);
      if (!ing) return res.status(404).json({ error: 'Ingredient not found' });
      previousStock = ing.current_stock;
    } else {
      const cleanName = String(new_ingredient_name || '').trim();
      if (!cleanName) {
        return res.status(400).json({ error: 'Select an ingredient or enter a new product name' });
      }
      ing = {
        id: uid('ing'),
        branch_id: activeBranchId,
        name: cleanName,
        unit: unit || 'g',
        current_stock: 0,
        min_stock: Math.max(0, Number(min_stock) || 100),
        cost_price: r2(Math.max(0.01, Number(unit_cost) || 1)),
        supplier_name: supplier?.name || 'Direct Market',
      };
      db.ingredients.push(ing);
    }

    const effectiveCost = r2(
      Number(unit_cost) > 0 ? Number(unit_cost) : ing.cost_price
    );
    const totalPurchaseCost = r2(qty * effectiveCost);
    const newStock = r2(previousStock + qty);

    // Weighted average cost when adding stock to existing inventory
    if (previousStock > 0 && effectiveCost > 0) {
      ing.cost_price = r2(
        (previousStock * ing.cost_price + qty * effectiveCost) / newStock
      );
    } else {
      ing.cost_price = effectiveCost;
    }
    ing.current_stock = newStock;
    if (supplier) ing.supplier_name = supplier.name;

    const refNo = `PUR-${Date.now().toString().slice(-5)}`;
    const entry = {
      id: uid('led'),
      branch_id: ing.branch_id,
      ingredient_id: ing.id,
      ingredient_name: ing.name,
      unit: ing.unit,
      type: 'purchase' as const,
      qty_change: qty,
      balance_after: newStock,
      unit_cost: effectiveCost,
      reference_type: 'PURCHASE',
      reference_id: refNo,
      note:
        note ||
        `Manager stock purchase (${previousStock} + ${qty} = ${newStock} ${ing.unit}) from ${supplier?.name || 'Market'}`,
      created_at: new Date().toISOString(),
    };
    db.inventory_ledger.unshift(entry);

    if (payment_mode === 'credit' && supplier) {
      supplier.due_amount = r2(supplier.due_amount + totalPurchaseCost);
    } else if (payment_mode === 'cash_drawer' || payment_mode === 'bank') {
      db.expenses.unshift({
        id: uid('exp'),
        branch_id: ing.branch_id,
        category: 'Stock Purchase',
        amount: totalPurchaseCost,
        payment_source: payment_mode,
        note: `${refNo}: Bought ${qty} ${ing.unit} ${ing.name}`,
        paid_by: 'Tariq Mahmud',
        date: new Date().toISOString().slice(0, 10),
      });
      if (payment_mode === 'cash_drawer') {
        const open = db.cash_sessions.find(
          (s) => s.branch_id === ing!.branch_id && s.status === 'open'
        );
        if (open) {
          open.cash_expenses = r2(open.cash_expenses + totalPurchaseCost);
          open.expected_cash = r2(
            open.opening_cash +
              open.cash_sales -
              open.cash_expenses -
              open.cash_refunds
          );
        }
      }
    }

    db.audit_logs.unshift({
      id: uid('aud'),
      branch_id: ing.branch_id,
      user_name: 'Tariq Mahmud',
      role_name: 'Branch Manager',
      action: 'STOCK_PURCHASE_IN',
      entity: 'inventory_ledger',
      entity_id: ing.id,
      summary: `Manager bought +${qty} ${ing.unit} ${ing.name} (Prev ${previousStock} → New ${newStock}, Cost ৳${totalPurchaseCost.toFixed(2)})`,
      created_at: new Date().toISOString(),
    });

    const lowStockEvents = checkLowStockAndSendEmail(ing, ing.branch_id);

    broadcastUpdate([
      {
        event: 'inventory:purchase',
        domain: 'inventory',
        branch_id: ing.branch_id,
        entity_id: ing.id,
        summary: `Stock purchased: +${qty} ${ing.unit} ${ing.name} (New bal: ${newStock} ${ing.unit})`,
        payload: { ingredient: ing, entry, previousStock, newStock },
      },
      ...lowStockEvents,
    ]);

    res.status(201).json({ ingredient: ing, entry, previousStock, newStock });
  });

  app.post('/api/inventory/adjust', (req, res) => {
    const { ingredient_id, type, qty_change, note } = req.body as {
      ingredient_id: string;
      type: 'adjustment' | 'wastage' | 'purchase';
      qty_change: number;
      note: string;
    };
    const ing = db.ingredients.find((i) => i.id === ingredient_id);
    if (!ing) return res.status(404).json({ error: 'Ingredient not found' });

    const delta = Number(qty_change);
    if (!delta || Number.isNaN(delta)) return res.status(400).json({ error: 'Invalid qty change' });

    const previousStock = ing.current_stock;
    ing.current_stock = Math.max(0, r2(previousStock + delta));
    const entry = {
      id: uid('led'),
      branch_id: ing.branch_id,
      ingredient_id: ing.id,
      ingredient_name: ing.name,
      unit: ing.unit,
      type,
      qty_change: r2(delta),
      balance_after: ing.current_stock,
      unit_cost: ing.cost_price,
      reference_type: type.toUpperCase(),
      reference_id: uid('ref').toUpperCase(),
      note: note || `${type} (${previousStock} ${delta >= 0 ? '+' : ''}${delta} = ${ing.current_stock} ${ing.unit})`,
      created_at: new Date().toISOString(),
    };
    db.inventory_ledger.unshift(entry);

    db.audit_logs.unshift({
      id: uid('aud'),
      branch_id: ing.branch_id,
      user_name: 'Tariq Mahmud',
      role_name: 'Branch Manager',
      action: type === 'wastage' ? 'WASTAGE_LOG' : 'STOCK_ADJUST',
      entity: 'inventory_ledger',
      entity_id: ing.id,
      summary: `${type.toUpperCase()} ${delta > 0 ? '+' : ''}${delta} ${ing.unit} on ${ing.name} (Prev ${previousStock} → New ${ing.current_stock}): ${entry.note}`,
      created_at: new Date().toISOString(),
    });

    const lowStockEvents = checkLowStockAndSendEmail(ing, ing.branch_id);

    broadcastUpdate([
      {
        event: 'inventory:adjusted',
        domain: 'inventory',
        branch_id: ing.branch_id,
        entity_id: ing.id,
        summary: `${ing.name} ${delta > 0 ? '+' : ''}${delta} ${ing.unit} (Bal: ${ing.current_stock} ${ing.unit})`,
        payload: { ingredient: ing, entry },
      },
      ...lowStockEvents,
    ]);
    res.status(201).json(entry);
  });

  app.post('/api/inventory/test-low-stock-email', (req, res) => {
    const { ingredient_id } = req.body as { ingredient_id?: string };
    const target =
      (ingredient_id && db.ingredients.find((i) => i.id === ingredient_id)) ||
      db.ingredients.find((i) => i.current_stock <= i.min_stock) ||
      db.ingredients[0];
    if (!target) return res.status(404).json({ error: 'No ingredient found' });

    const originalStock = target.current_stock;
    if (target.current_stock > target.min_stock) {
      target.current_stock = Math.max(0, target.min_stock);
    }
    const events = checkLowStockAndSendEmail(target, target.branch_id);
    if (originalStock > target.min_stock) {
      db.inventory_ledger.unshift({
        id: uid('led'),
        branch_id: target.branch_id,
        ingredient_id: target.id,
        ingredient_name: target.name,
        unit: target.unit,
        type: 'adjustment',
        qty_change: r2(target.current_stock - originalStock),
        balance_after: target.current_stock,
        unit_cost: target.cost_price,
        reference_type: 'AUDIT',
        reference_id: 'LOW-STOCK-CHK',
        note: 'Threshold check triggered low-stock email alert',
        created_at: new Date().toISOString(),
      });
    }
    broadcastUpdate(events);
    res.status(201).json(db.email_alerts[0]);
  });

  app.post('/api/suppliers/:id/pay', (req, res) => {
    const supplier = db.suppliers.find((s) => s.id === req.params.id);
    if (!supplier) return res.status(404).json({ error: 'Supplier not found' });
    const payAmt = r2(Math.min(supplier.due_amount, Math.max(0, Number(req.body.amount) || 0)));
    if (payAmt <= 0) return res.status(400).json({ error: 'Valid payment amount required' });

    supplier.due_amount = r2(supplier.due_amount - payAmt);
    db.expenses.unshift({
      id: uid('exp'),
      branch_id: supplier.branch_id,
      category: 'Supplier Payment',
      amount: payAmt,
      payment_source: 'bank',
      note: `Settled payable to ${supplier.name}`,
      paid_by: 'Tariq Mahmud',
      date: new Date().toISOString().slice(0, 10),
    });
    db.audit_logs.unshift({
      id: uid('aud'),
      branch_id: supplier.branch_id,
      user_name: 'Tariq Mahmud',
      role_name: 'Branch Manager',
      action: 'SUPPLIER_PAYMENT',
      entity: 'suppliers',
      entity_id: supplier.id,
      summary: `Paid ৳${payAmt.toFixed(2)} to supplier ${supplier.name} (Remaining due ৳${supplier.due_amount.toFixed(2)})`,
      created_at: new Date().toISOString(),
    });
    broadcastUpdate({
      event: 'inventory:supplier_paid',
      domain: 'inventory',
      branch_id: supplier.branch_id,
      entity_id: supplier.id,
      summary: `Supplier payment ৳${payAmt.toFixed(2)} to ${supplier.name}`,
    });
    res.json(supplier);
  });

  app.post('/api/purchases/:id/receive', (req, res) => {
    const po = db.purchase_orders.find((p) => p.id === req.params.id);
    if (!po) return res.status(404).json({ error: 'Purchase order not found' });
    if (po.status === 'received') return res.status(400).json({ error: 'PO already received' });

    po.status = 'received';
    po.received_at = new Date().toISOString();

    for (const item of po.items) {
      const ing = db.ingredients.find((i) => i.id === item.ingredient_id);
      if (!ing) continue;
      ing.current_stock = r2(ing.current_stock + item.qty);
      db.inventory_ledger.unshift({
        id: uid('led'),
        branch_id: po.branch_id,
        ingredient_id: ing.id,
        ingredient_name: ing.name,
        unit: ing.unit,
        type: 'purchase',
        qty_change: item.qty,
        balance_after: ing.current_stock,
        unit_cost: item.unit_cost,
        reference_type: 'PO',
        reference_id: po.po_no,
        note: `Batch ${item.batch_no} received from ${po.supplier_name}`,
        created_at: new Date().toISOString(),
      });
    }

    const supplier = db.suppliers.find((s) => s.id === po.supplier_id);
    if (supplier) {
      supplier.due_amount = r2(supplier.due_amount + po.total);
    }

    broadcast('state:sync', db);
    res.json(po);
  });

  app.post('/api/purchases', (req, res) => {
    const { branch_id, supplier_id, ingredient_id, qty, unit_cost, batch_no, expiry_date } = req.body;
    const supplier = db.suppliers.find((s) => s.id === supplier_id);
    const ing = db.ingredients.find((i) => i.id === ingredient_id);
    if (!supplier || !ing) return res.status(404).json({ error: 'Supplier or ingredient not found' });

    const q = Number(qty);
    const cost = r2(Number(unit_cost) || ing.cost_price);
    const po = {
      id: uid('po'),
      branch_id: branch_id || ing.branch_id,
      po_no: `PO-2026-${106 + db.purchase_orders.length}`,
      supplier_id: supplier.id,
      supplier_name: supplier.name,
      status: 'ordered' as const,
      total: r2(q * cost),
      items: [
        {
          ingredient_id: ing.id,
          ingredient_name: ing.name,
          qty: q,
          unit: ing.unit,
          unit_cost: cost,
          batch_no: batch_no || `BCH-${Date.now().toString().slice(-4)}`,
          expiry_date: expiry_date || '2027-03-31',
        },
      ],
      ordered_at: new Date().toISOString(),
      received_at: null,
    };
    db.purchase_orders.unshift(po);
    broadcast('state:sync', db);
    res.status(201).json(po);
  });

  // ── Cash Register Open / Close & Expenses ────────────────────────────────────
  app.post('/api/cash-sessions/open', (req, res) => {
    const { branch_id, cashier_name, opening_cash } = req.body;
    const open = db.cash_sessions.find((s) => s.branch_id === branch_id && s.status === 'open');
    if (open) return res.status(400).json({ error: 'A cash register session is already open' });

    const amt = r2(Number(opening_cash) || 0);
    const session = {
      id: uid('cs'),
      branch_id,
      cashier_id: 'st-2',
      cashier_name: cashier_name || 'Nusrat Jahan',
      opening_cash: amt,
      cash_sales: 0,
      cash_expenses: 0,
      cash_refunds: 0,
      expected_cash: amt,
      actual_cash: null,
      difference: null,
      status: 'open' as const,
      opened_at: new Date().toISOString(),
      closed_at: null,
    };
    db.cash_sessions.unshift(session);
    broadcast('state:sync', db);
    res.status(201).json(session);
  });

  app.post('/api/cash-sessions/:id/close', (req, res) => {
    const session = db.cash_sessions.find((s) => s.id === req.params.id);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    const actual = r2(Number(req.body.actual_cash) || 0);
    session.actual_cash = actual;
    session.difference = r2(actual - session.expected_cash);
    session.status = 'closed';
    session.closed_at = new Date().toISOString();

    db.audit_logs.unshift({
      id: uid('aud'),
      branch_id: session.branch_id,
      user_name: session.cashier_name,
      role_name: 'Cashier',
      action: 'REGISTER_CLOSE',
      entity: 'cash_register_sessions',
      entity_id: session.id,
      summary: `Closed register: Expected ৳${session.expected_cash.toFixed(2)}, Actual ৳${actual.toFixed(2)}, Diff ৳${session.difference.toFixed(2)}`,
      created_at: new Date().toISOString(),
    });

    broadcast('state:sync', db);
    res.json(session);
  });

  app.post('/api/expenses', (req, res) => {
    const { branch_id, category, amount, payment_source, note } = req.body;
    const amt = r2(Number(amount) || 0);
    if (amt <= 0) return res.status(400).json({ error: 'Valid expense amount required' });

    const exp = {
      id: uid('exp'),
      branch_id: branch_id || 'br-dhk-01',
      category: category || 'Operations',
      amount: amt,
      payment_source: payment_source || 'cash_drawer',
      note: note || '',
      paid_by: 'Nusrat Jahan',
      date: new Date().toISOString().slice(0, 10),
    };
    db.expenses.unshift(exp);

    if (exp.payment_source === 'cash_drawer') {
      const open = db.cash_sessions.find((s) => s.branch_id === exp.branch_id && s.status === 'open');
      if (open) {
        open.cash_expenses = r2(open.cash_expenses + amt);
        open.expected_cash = r2(
          open.opening_cash + open.cash_sales - open.cash_expenses - open.cash_refunds
        );
      }
    }

    broadcast('state:sync', db);
    res.status(201).json(exp);
  });

  // ── Reservations, Staff HR & Notifications ───────────────────────────────────
  app.post('/api/reservations', (req, res) => {
    const { branch_id, customer_name, phone, table_id, guests, reserved_at, advance_amount, note } = req.body;
    const table = table_id ? db.tables.find((t) => t.id === table_id) : null;
    const floor = table ? db.floors.find((f) => f.id === table.floor_id) : null;

    const reservation = {
      id: uid('res'),
      branch_id: branch_id || 'br-dhk-01',
      customer_name,
      phone,
      table_id: table ? table.id : null,
      table_number: table ? table.number : null,
      floor_name: floor?.name || 'Ground Floor',
      guests: Number(guests) || 2,
      reserved_at: reserved_at || 'Tonight 08:00 PM',
      advance_amount: r2(Number(advance_amount) || 0),
      status: table ? ('confirmed' as const) : ('waiting' as const),
      note: note || '',
    };

    if (table && table.status === 'available') {
      table.status = 'reserved';
      table.version += 1;
    }

    if (phone && String(phone).trim()) {
      findOrCreateCustomerByPhone(
        db.customers,
        branch_id || 'br-dhk-01',
        String(phone),
        customer_name
      );
    }

    db.reservations.unshift(reservation);
    broadcast('state:sync', db);
    res.status(201).json(reservation);
  });

  app.post('/api/customers', (req, res) => {
    const { branch_id, phone, name, email } = req.body as {
      branch_id?: string;
      phone?: string;
      name?: string;
      email?: string;
    };
    const norm = normalizeMobile(phone || '');
    if (norm.length < 6) {
      return res.status(400).json({ error: 'Enter a valid mobile number (at least 6 digits).' });
    }
    const result = findOrCreateCustomerByPhone(
      db.customers,
      branch_id || 'br-dhk-01',
      String(phone),
      name,
      email
    );
    if (!result) {
      return res.status(400).json({ error: 'Invalid mobile number' });
    }
    if (result.created) {
      broadcastUpdate({
        event: 'customer:created',
        domain: 'system',
        branch_id: result.customer.branch_id,
        entity_id: result.customer.id,
        summary: `New customer saved: ${result.customer.name} (${result.customer.phone})`,
        payload: { customer: result.customer },
      });
      return res.status(201).json(result.customer);
    }
    saveState(db);
    return res.json(result.customer);
  });

  app.patch('/api/reservations/:id', (req, res) => {
    const resv = db.reservations.find((r) => r.id === req.params.id);
    if (!resv) return res.status(404).json({ error: 'Reservation not found' });
    const { status } = req.body;
    resv.status = status;

    if (resv.table_id) {
      const tbl = db.tables.find((t) => t.id === resv.table_id);
      if (tbl) {
        if (status === 'seated') tbl.status = 'occupied';
        if (status === 'cancelled' || status === 'no_show') tbl.status = 'available';
        tbl.version += 1;
      }
    }

    broadcast('state:sync', db);
    res.json(resv);
  });

  // ── Super Admin Staff Management & Biometric Attendance ──────────────────────
  const requireSuperAdmin = (req: express.Request, res: express.Response): boolean => {
    const actorRole = String(req.header('x-actor-role') || '');
    if (actorRole !== 'Super Admin') {
      res.status(403).json({
        error: 'Forbidden: Only Super Admin can view salaries or add/edit/remove staff.',
      });
      return false;
    }
    return true;
  };

  app.post('/api/staff', (req, res) => {
    if (!requireSuperAdmin(req, res)) return;
    const {
      branch_id,
      name,
      phone,
      email,
      role_id,
      designation,
      department,
      basic_salary,
      house_allowance,
      medical_allowance,
      bonus,
      shift_name,
      biometric_id,
      nid_number,
      emergency_contact,
      bank_account,
    } = req.body;

    if (!name || !phone || !role_id) {
      return res.status(400).json({ error: 'Name, phone, and role are required' });
    }

    const role = db.roles.find((r) => r.id === role_id) || db.roles[4];
    const nextNum = db.staff.length;
    const bioId =
      String(biometric_id || '').trim().toUpperCase() || `BIO-${1000 + nextNum}`;

    if (db.staff.some((s) => !s.deleted_at && s.biometric_id === bioId)) {
      return res.status(409).json({ error: `Biometric ID ${bioId} is already assigned.` });
    }

    const newStaff = {
      id: uid('st'),
      branch_id: branch_id || 'br-dhk-01',
      employee_code: `EMP-${String(nextNum).padStart(3, '0')}`,
      biometric_id: bioId,
      name: String(name).trim(),
      phone: String(phone).trim(),
      email: String(email || '').trim() || `${String(name).toLowerCase().replace(/\s+/g, '.')}@restaurantos.bd`,
      role_id: role.id,
      role_name: role.name,
      designation: String(designation || role.name).trim(),
      department: String(department || 'Operations').trim(),
      basic_salary: r2(Number(basic_salary) || 0),
      house_allowance: r2(Number(house_allowance) || 0),
      medical_allowance: r2(Number(medical_allowance) || 0),
      overtime_pay: 0,
      bonus: r2(Number(bonus) || 0),
      deduction: 0,
      advance_taken: 0,
      nid_number: nid_number ? String(nid_number).trim() : null,
      emergency_contact: emergency_contact ? String(emergency_contact).trim() : null,
      bank_account: bank_account ? String(bank_account).trim() : null,
      joining_date: new Date().toISOString().slice(0, 10),
      is_active: true,
      attendance_status: 'checked_out' as const,
      late_minutes: 0,
      overtime_minutes: 0,
      attendance_method: 'biometric' as const,
      shift_name: String(shift_name || 'Morning (10:00 - 18:00)'),
      deleted_at: null,
    };

    db.staff.push(newStaff);
    db.audit_logs.unshift({
      id: uid('aud'),
      branch_id: newStaff.branch_id,
      user_name: 'Arif Rahman',
      role_name: 'Super Admin',
      action: 'STAFF_CREATE',
      entity: 'staff',
      entity_id: newStaff.id,
      summary: `Added ${newStaff.name} (${newStaff.employee_code}, ${newStaff.role_name}, Bio ${newStaff.biometric_id})`,
      created_at: new Date().toISOString(),
    });

    broadcastUpdate({
      event: 'staff:created',
      domain: 'staff',
      branch_id: newStaff.branch_id,
      summary: `Staff added: ${newStaff.name} (${newStaff.role_name} · ${newStaff.biometric_id})`,
      payload: { staff: newStaff },
    });
    res.status(201).json(newStaff);
  });

  app.patch('/api/staff/:id', (req, res) => {
    if (!requireSuperAdmin(req, res)) return;
    const member = db.staff.find((s) => s.id === req.params.id && !s.deleted_at);
    if (!member) return res.status(404).json({ error: 'Staff member not found' });

    const {
      name,
      phone,
      email,
      role_id,
      designation,
      department,
      basic_salary,
      house_allowance,
      medical_allowance,
      overtime_pay,
      bonus,
      deduction,
      advance_taken,
      biometric_id,
      nid_number,
      emergency_contact,
      bank_account,
      shift_name,
      is_active,
    } = req.body;

    if (name !== undefined) member.name = String(name).trim();
    if (phone !== undefined) member.phone = String(phone).trim();
    if (email !== undefined) member.email = String(email).trim();
    if (role_id) {
      const role = db.roles.find((r) => r.id === role_id);
      if (role) {
        member.role_id = role.id;
        member.role_name = role.name;
      }
    }
    if (designation !== undefined) member.designation = String(designation).trim();
    if (department !== undefined) member.department = String(department).trim();
    if (basic_salary !== undefined) member.basic_salary = r2(Math.max(0, Number(basic_salary) || 0));
    if (house_allowance !== undefined) member.house_allowance = r2(Math.max(0, Number(house_allowance) || 0));
    if (medical_allowance !== undefined) member.medical_allowance = r2(Math.max(0, Number(medical_allowance) || 0));
    if (overtime_pay !== undefined) member.overtime_pay = r2(Math.max(0, Number(overtime_pay) || 0));
    if (bonus !== undefined) member.bonus = r2(Math.max(0, Number(bonus) || 0));
    if (deduction !== undefined) member.deduction = r2(Math.max(0, Number(deduction) || 0));
    if (advance_taken !== undefined) member.advance_taken = r2(Math.max(0, Number(advance_taken) || 0));
    if (biometric_id !== undefined) member.biometric_id = String(biometric_id).trim().toUpperCase();
    if (nid_number !== undefined) member.nid_number = nid_number ? String(nid_number).trim() : null;
    if (emergency_contact !== undefined) member.emergency_contact = emergency_contact ? String(emergency_contact).trim() : null;
    if (bank_account !== undefined) member.bank_account = bank_account ? String(bank_account).trim() : null;
    if (shift_name !== undefined) member.shift_name = String(shift_name);
    if (is_active !== undefined) member.is_active = Boolean(is_active);

    db.audit_logs.unshift({
      id: uid('aud'),
      branch_id: member.branch_id,
      user_name: 'Arif Rahman',
      role_name: 'Super Admin',
      action: 'STAFF_SALARY_UPDATE',
      entity: 'staff',
      entity_id: member.id,
      summary: `Updated profile/compensation for ${member.name} (${member.employee_code})`,
      created_at: new Date().toISOString(),
    });

    broadcastUpdate({
      event: 'staff:updated',
      domain: 'staff',
      branch_id: member.branch_id,
      summary: `Staff profile updated: ${member.name} (${member.employee_code})`,
      payload: { staff: member },
    });
    res.json(member);
  });

  app.delete('/api/staff/:id', (req, res) => {
    if (!requireSuperAdmin(req, res)) return;
    const member = db.staff.find((s) => s.id === req.params.id && !s.deleted_at);
    if (!member) return res.status(404).json({ error: 'Staff member not found' });
    if (member.role_name === 'Super Admin' && db.staff.filter((s) => !s.deleted_at && s.role_name === 'Super Admin').length <= 1) {
      return res.status(400).json({ error: 'Cannot remove the last active Super Admin.' });
    }

    member.deleted_at = new Date().toISOString();
    member.is_active = false;

    // Clear waiter assignments on tables
    db.tables.forEach((t) => {
      if (t.assigned_waiter_id === member.id) {
        t.assigned_waiter_id = null;
      }
    });

    db.audit_logs.unshift({
      id: uid('aud'),
      branch_id: member.branch_id,
      user_name: 'Arif Rahman',
      role_name: 'Super Admin',
      action: 'STAFF_REMOVE',
      entity: 'staff',
      entity_id: member.id,
      summary: `Removed staff member ${member.name} (${member.employee_code})`,
      created_at: new Date().toISOString(),
    });

    broadcastUpdate({
      event: 'staff:removed',
      domain: 'staff',
      branch_id: member.branch_id,
      summary: `Staff removed: ${member.name} (${member.employee_code})`,
      payload: { staff_id: member.id, name: member.name },
    });
    res.json({ ok: true, id: member.id });
  });

  function processBiometricPunch(params: {
    biometric_id?: string;
    employee_id?: string;
    device_id?: string;
    punch_type?: 'check_in' | 'check_out' | 'auto';
    punch_time_iso?: string;
    method?: 'biometric' | 'qr' | 'manual';
  }) {
    const member = db.staff.find(
      (s) =>
        !s.deleted_at &&
        ((params.biometric_id && s.biometric_id === params.biometric_id.trim().toUpperCase()) ||
          (params.employee_id && s.id === params.employee_id))
    );
    if (!member) {
      throw new Error(`No active staff matched biometric ID ${params.biometric_id || params.employee_id}`);
    }

    const device =
      db.biometric_devices.find((d) => d.id === params.device_id) ||
      db.biometric_devices[0];

    const punchDate = params.punch_time_iso ? new Date(params.punch_time_iso) : new Date();
    const validDate = Number.isNaN(punchDate.getTime()) ? new Date() : punchDate;
    const formattedTime = validDate.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });

    let punchType: 'check_in' | 'check_out';
    if (params.punch_type === 'check_in' || params.punch_type === 'check_out') {
      punchType = params.punch_type;
    } else {
      punchType =
        member.attendance_status === 'checked_in' || member.attendance_status === 'late'
          ? 'check_out'
          : 'check_in';
    }

    const method = params.method || 'biometric';
    const hour = validDate.getHours();
    const minute = validDate.getMinutes();
    const totalMins = hour * 60 + minute;
    // Standard Morning Shift 10:00 (600m) - 18:00 (1080m)
    const lateMinutes = punchType === 'check_in' && totalMins > 605 ? totalMins - 600 : 0;
    const overtimeMinutes = punchType === 'check_out' && totalMins > 1090 ? totalMins - 1080 : 0;

    let statusLabel: 'On Time' | 'Late' | 'Overtime' | 'Normal Out' = 'On Time';
    if (punchType === 'check_in') {
      member.check_in_time = formattedTime;
      member.late_minutes = lateMinutes;
      member.attendance_status = lateMinutes > 5 ? 'late' : 'checked_in';
      statusLabel = lateMinutes > 5 ? 'Late' : 'On Time';
    } else {
      member.check_out_time = formattedTime;
      member.overtime_minutes += overtimeMinutes;
      member.attendance_status = 'checked_out';
      if (overtimeMinutes > 0 && member.basic_salary) {
        const hourlyRate = member.basic_salary / (26 * 8);
        member.overtime_pay = r2((member.overtime_pay || 0) + (overtimeMinutes / 60) * hourlyRate * 1.5);
      }
      statusLabel = overtimeMinutes > 0 ? 'Overtime' : 'Normal Out';
    }
    member.attendance_method = method;

    if (device) {
      device.last_sync_at = new Date().toISOString();
      device.status = 'online';
    }

    const logEntry = {
      id: uid('att'),
      branch_id: member.branch_id,
      employee_id: member.id,
      employee_name: member.name,
      employee_code: member.employee_code,
      biometric_id: member.biometric_id,
      device_id: device?.id || 'dev-zk-1',
      device_name: device?.name || 'ZKTeco SpeedFace-V5L',
      date: validDate.toISOString().slice(0, 10),
      punch_type: punchType,
      punch_time: formattedTime,
      method,
      late_minutes: lateMinutes,
      overtime_minutes: overtimeMinutes,
      status_label: statusLabel,
      created_at: new Date().toISOString(),
    };

    db.attendance_logs.unshift(logEntry);
    return { member, logEntry };
  }

  // Real Biometric Terminal Webhook (ZKTeco / Hikvision / Bridge Agent)
  app.post('/api/attendance/biometric', (req, res) => {
    const webhookSecret = process.env.BIOMETRIC_WEBHOOK_SECRET;
    const isInternalActor = Boolean(req.header('x-actor-role'));
    if (webhookSecret && !isInternalActor && req.header('x-biometric-secret') !== webhookSecret) {
      return res.status(401).json({ error: 'Invalid biometric webhook signature' });
    }

    const { biometric_id, employee_id, device_id, punch_type, punch_time, method } = req.body;
    if (!biometric_id && !employee_id) {
      return res.status(400).json({ error: 'biometric_id or employee_id is required' });
    }

    try {
      const result = processBiometricPunch({
        biometric_id,
        employee_id,
        device_id,
        punch_type,
        punch_time_iso: punch_time,
        method: method || 'biometric',
      });
      broadcastUpdate({
        event: 'staff:attendance',
        domain: 'staff',
        branch_id: result.member.branch_id,
        summary: `Biometric ${result.logEntry.punch_type.replace('_', ' ')}: ${result.member.name} (${result.logEntry.punch_time} · ${result.logEntry.status_label})`,
        payload: { staff: result.member, logEntry: result.logEntry },
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Biometric punch failed' });
    }
  });

  app.post('/api/attendance/biometric/sync', (req, res) => {
    const { device_id } = req.body;
    const device = db.biometric_devices.find((d) => d.id === device_id) || db.biometric_devices[0];
    if (device) {
      device.last_sync_at = new Date().toISOString();
      device.status = 'online';
    }
    broadcastUpdate({
      event: 'staff:device_sync',
      domain: 'staff',
      branch_id: device?.branch_id,
      summary: `Biometric terminal synced: ${device?.name || 'ZKTeco'}`,
      payload: { device },
    });
    res.json({ synced: true, device });
  });

  app.post('/api/attendance/biometric/demo-batch', (_req, res) => {
    const candidates = db.staff.filter((s) => !s.deleted_at && s.attendance_status !== 'on_leave');
    const results = [];
    for (const member of candidates.slice(0, 3)) {
      results.push(
        processBiometricPunch({
          employee_id: member.id,
          device_id: db.biometric_devices[0]?.id,
          punch_type: 'auto',
          method: 'biometric',
        })
      );
    }
    broadcastUpdate(
      results.map((r) => ({
        event: 'staff:attendance',
        domain: 'staff' as const,
        branch_id: r.member.branch_id,
        summary: `Biometric ${r.logEntry.punch_type.replace('_', ' ')}: ${r.member.name} (${r.logEntry.punch_time})`,
        payload: { staff: r.member, logEntry: r.logEntry },
      }))
    );
    res.status(201).json({ count: results.length });
  });

  app.patch('/api/staff/:id/attendance', (req, res) => {
    const member = db.staff.find((s) => s.id === req.params.id && !s.deleted_at);
    if (!member) return res.status(404).json({ error: 'Staff member not found' });
    const status = req.body.attendance_status;
    if (status === 'checked_in' || status === 'checked_out') {
      const result = processBiometricPunch({
        employee_id: member.id,
        punch_type: status === 'checked_in' ? 'check_in' : 'check_out',
        method: 'manual',
      });
      broadcastUpdate({
        event: 'staff:attendance',
        domain: 'staff',
        branch_id: result.member.branch_id,
        summary: `Attendance ${result.logEntry.punch_type.replace('_', ' ')}: ${result.member.name}`,
        payload: { staff: result.member, logEntry: result.logEntry },
      });
      return res.json(result.member);
    }
    member.attendance_status = status;
    broadcastUpdate({
      event: 'staff:attendance',
      domain: 'staff',
      branch_id: member.branch_id,
      summary: `Staff attendance updated: ${member.name} → ${status}`,
      payload: { staff: member },
    });
    res.json(member);
  });

  app.patch('/api/leaves/:id', (req, res) => {
    const lv = db.leave_requests.find((l) => l.id === req.params.id);
    if (!lv) return res.status(404).json({ error: 'Leave request not found' });
    lv.status = req.body.status;
    if (lv.status === 'approved') {
      const staffMember = db.staff.find((s) => s.id === lv.employee_id);
      if (staffMember) staffMember.attendance_status = 'on_leave';
    }
    broadcastUpdate({
      event: 'staff:leave',
      domain: 'staff',
      branch_id: lv.branch_id,
      summary: `Leave ${lv.status}: ${lv.employee_name} (${lv.leave_type})`,
      payload: { leave: lv },
    });
    res.json(lv);
  });

  app.post('/api/notifications/:id/read', (req, res) => {
    const ntf = db.notifications.find((n) => n.id === req.params.id);
    if (!ntf) return res.status(404).json({ error: 'Notification not found' });
    ntf.is_read = true;
    broadcastUpdate();
    res.json(ntf);
  });

  app.post('/api/notifications/read-all', (_req, res) => {
    db.notifications.forEach((n) => {
      n.is_read = true;
    });
    broadcastUpdate();
    res.json({ ok: true });
  });

  // ── Vite / Static Serving ────────────────────────────────────────────────────
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Restaurant OS server listening on http://localhost:${PORT}`);
  });
}

startServer();
