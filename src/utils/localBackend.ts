import { createInitialSeed } from '../../server/seed';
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
} from '../types/restaurant';
import { getDefaultStationPrepMins, normalizeMobile } from './format';

const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const uid = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function cloneState<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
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

function checkLowStockAndSendEmail(
  db: RestaurantState,
  ing: Ingredient,
  branchId: string
): LiveSocketEvent[] {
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

  const nowIso = new Date().toISOString();
  const emailLog: EmailAlertLog = {
    id: uid('eml'),
    branch_id: branchId,
    ingredient_id: ing.id,
    ingredient_name: ing.name,
    current_stock: ing.current_stock,
    min_stock: ing.min_stock,
    unit: ing.unit,
    recipients,
    subject: `[LOW STOCK ALERT] ${ing.name} dropped to ${ing.current_stock} ${ing.unit} (${branch?.name || 'Branch'})`,
    body: `Automatic Inventory Monitor detected ${ing.name} at ${ing.current_stock} ${ing.unit}, which is at or below minimum threshold (${ing.min_stock} ${ing.unit}). Recommended supplier: ${ing.supplier_name}.`,
    status: 'sent',
    created_at: nowIso,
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
    created_at: nowIso,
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
    created_at: nowIso,
  });

  return [
    {
      eventId: uid('evt'),
      event: 'inventory:low_stock',
      domain: 'inventory',
      branch_id: branchId,
      entity_id: ing.id,
      summary: `Low stock email sent to Manager & Super Admin: ${ing.name} (${ing.current_stock} ${ing.unit})`,
      payload: { ingredient: ing, emailLog },
      timestamp: nowIso,
    },
  ];
}

function deductOrderBomInventory(db: RestaurantState, order: Order): LiveSocketEvent[] {
  if (order.stock_deducted) return [];
  const emitted: LiveSocketEvent[] = [];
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

      emitted.push(...checkLowStockAndSendEmail(db, ing, order.branch_id));
    }
  }
  order.stock_deducted = true;
  return emitted;
}

function makeEvent(
  event: string,
  domain: LiveSocketEvent['domain'],
  summary: string,
  extra?: { branch_id?: string; entity_id?: string; payload?: unknown }
): LiveSocketEvent {
  return {
    eventId: uid('evt'),
    event,
    domain,
    summary,
    branch_id: extra?.branch_id,
    entity_id: extra?.entity_id,
    payload: extra?.payload,
    timestamp: new Date().toISOString(),
  };
}

export function executeLocalMutation(
  currentState: RestaurantState | null,
  url: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  rawBody: unknown,
  actorRole: string
): { response: unknown; nextState: RestaurantState; events: LiveSocketEvent[] } {
  const db = cloneState(currentState || createInitialSeed());
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, any>;
  const path = url.split('?')[0];
  const events: LiveSocketEvent[] = [];

  if (path === '/api/reset-demo' && method === 'POST') {
    const fresh = createInitialSeed();
    events.push(makeEvent('system:reset', 'system', 'Demo state reinitialized in browser storage'));
    return { response: fresh, nextState: fresh, events };
  }

  if (path === '/api/branches/settings' && method === 'POST') {
    const branch = db.branches.find((b) => b.id === body.branch_id);
    if (!branch) throw new Error('Branch not found');
    branch.vat_rate = Number(body.vat_rate ?? branch.vat_rate);
    branch.service_charge_rate = Number(body.service_charge_rate ?? branch.service_charge_rate);
    branch.vat_inclusive = Boolean(body.vat_inclusive);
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
    return { response: branch, nextState: db, events };
  }

  if (path === '/api/tables' && method === 'POST') {
    const { branch_id, floor_id, number, capacity, shape } = body;
    if (!branch_id || !floor_id || !number) throw new Error('Missing required table fields');
    if (db.tables.some((t) => t.branch_id === branch_id && t.number === number)) {
      throw new Error('Table number already exists in branch');
    }
    const countOnFloor = db.tables.filter((t) => t.floor_id === floor_id).length;
    const newTable = {
      id: uid('tbl'),
      branch_id,
      floor_id,
      number,
      capacity: Number(capacity) || 4,
      status: 'available' as TableStatus,
      assigned_waiter_id: 'st-3',
      current_order_id: null,
      pos_x: 60 + (countOnFloor % 4) * 160,
      pos_y: 60 + Math.floor(countOnFloor / 4) * 150,
      width: Number(capacity) >= 6 ? 160 : 124,
      height: 112,
      shape: (shape || 'square') as 'square' | 'round' | 'rectangle',
      version: 1,
    };
    db.tables.push(newTable);
    events.push(
      makeEvent('table:updated', 'table', `Added table ${newTable.number} (${newTable.capacity} seats)`, {
        branch_id,
        payload: { table: newTable },
      })
    );
    return { response: newTable, nextState: db, events };
  }

  if (path === '/api/tables/transfer' && method === 'POST') {
    const fromTable = db.tables.find((t) => t.id === body.from_table_id);
    const toTable = db.tables.find((t) => t.id === body.to_table_id);
    if (!fromTable || !toTable) throw new Error('Table not found');
    if (!fromTable.current_order_id) throw new Error('Source table has no active order');
    if (toTable.status !== 'available') throw new Error('Target table must be available');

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
    events.push(
      makeEvent('table:updated', 'table', `Transferred order ${fromTable.number} → ${toTable.number}`, {
        branch_id: fromTable.branch_id,
      })
    );
    return { response: { fromTable, toTable }, nextState: db, events };
  }

  const tablePatch = path.match(/^\/api\/tables\/([^/]+)$/);
  if (tablePatch && method === 'PATCH') {
    const table = db.tables.find((t) => t.id === tablePatch[1]);
    if (!table) throw new Error('Table not found');
    if (body.status) {
      table.status = body.status;
      if (body.status === 'available') table.current_order_id = null;
      table.version += 1;
    }
    if (typeof body.pos_x === 'number') table.pos_x = Math.max(12, Math.round(body.pos_x));
    if (typeof body.pos_y === 'number') table.pos_y = Math.max(12, Math.round(body.pos_y));
    if (body.assigned_waiter_id !== undefined) table.assigned_waiter_id = body.assigned_waiter_id;
    events.push(
      makeEvent('table:updated', 'table', `Table ${table.number} updated (${table.status.replace('_', ' ')})`, {
        branch_id: table.branch_id,
      })
    );
    return { response: table, nextState: db, events };
  }

  if (path === '/api/orders' && method === 'POST') {
    const branch = db.branches.find((b) => b.id === body.branch_id);
    if (!branch) throw new Error('Branch not found');
    const itemsInput = Array.isArray(body.items) ? body.items : [];
    if (itemsInput.length === 0) throw new Error('Order must include items');

    const type = (body.type || 'dine_in') as OrderType;
    const table = body.table_id ? db.tables.find((t) => t.id === body.table_id) : null;
    if (type === 'dine_in' && body.table_id && !table) throw new Error('Selected table not found');

    const waiter = body.waiter_id ? db.staff.find((s) => s.id === body.waiter_id) : db.staff[2];
    const dateStamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const seq = db.orders.filter((o) => o.order_no.startsWith(`${branch.code}-${dateStamp}`)).length + 1;
    const order_no = `${branch.code}-${dateStamp}-${String(seq).padStart(4, '0')}`;

    const orderItems: OrderItem[] = [];
    for (const reqItem of itemsInput) {
      const prod = db.products.find((p) => p.id === reqItem.product_id);
      if (!prod) continue;
      const variant = reqItem.variant_id ? prod.variants.find((v) => v.id === reqItem.variant_id) : null;
      const unit_price = variant ? variant.price : prod.base_price;
      if (unit_price <= 0) {
        throw new Error(`${prod.name} does not have a valid selling price set yet.`);
      }
      const addonIds: string[] = Array.isArray(reqItem.addon_ids) ? reqItem.addon_ids : [];
      const chosenAddons = addonIds
        .map((aid) => prod.addons.find((a) => a.id === aid))
        .filter((a): a is NonNullable<typeof a> => Boolean(a))
        .map((a) => ({ addon_id: a.id, name: a.name, price: a.price }));
      const addonSum = chosenAddons.reduce((s, a) => s + a.price, 0);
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
        total: r2((unit_price + addonSum) * reqItem.qty),
        note: reqItem.note || '',
        status: 'pending',
        addons: chosenAddons,
      });
    }

    const subtotal = r2(orderItems.reduce((s, i) => s + i.total, 0));
    const safeDiscount = r2(Math.min(subtotal, Math.max(0, Number(body.discount) || 0)));
    const netAmount = r2(subtotal - safeDiscount);
    const serviceRate = type === 'dine_in' ? branch.service_charge_rate : 0;
    const vat = branch.vat_inclusive
      ? r2(netAmount - netAmount / (1 + branch.vat_rate / 100))
      : r2((netAmount * branch.vat_rate) / 100);
    const service_charge = r2((netAmount * serviceRate) / 100);
    const total = branch.vat_inclusive
      ? r2(netAmount + service_charge)
      : r2(netAmount + vat + service_charge);

    let resolvedCustomerId = body.customer_id || null;
    let resolvedCustomerName = body.customer_name || null;
    if (!resolvedCustomerId && body.customer_phone) {
      const upserted = findOrCreateCustomerByPhone(
        db.customers,
        branch.id,
        body.customer_phone,
        body.customer_name
      );
      if (upserted) {
        resolvedCustomerId = upserted.customer.id;
        resolvedCustomerName = upserted.customer.name;
      }
    } else if (resolvedCustomerId && !resolvedCustomerName) {
      resolvedCustomerName = db.customers.find((c) => c.id === resolvedCustomerId)?.name || null;
    }

    const nowIso = new Date().toISOString();
    const isDraft = body.status === 'draft';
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
      status: isDraft ? 'draft' : 'preparing',
      subtotal,
      discount: safeDiscount,
      vat,
      service_charge,
      total,
      paid_amount: 0,
      note: body.note || '',
      items: orderItems,
      created_at: nowIso,
      updated_at: nowIso,
      deleted_at: null,
    };
    db.orders.unshift(newOrder);

    if (!isDraft) {
      if (table) {
        table.status = 'preparing';
        table.current_order_id = newOrder.id;
        table.version += 1;
      }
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
          priority: body.priority === 'rush' ? 'rush' : 'normal',
          items: stationItems.map((si) => ({
            order_item_id: si.id,
            name: si.product_name,
            variant_name: si.variant_name,
            qty: si.qty,
            addons: si.addons.map((a) => a.name),
            note: si.note,
            status: 'pending',
          })),
          created_at: nowIso,
          estimated_prep_mins: getDefaultStationPrepMins(station),
          started_at: null,
          ready_at: null,
        };
        db.kot_tickets.unshift(kot);
        events.push(
          makeEvent('kot:created', 'kitchen', `KOT ${kot.station} for ${kot.order_no}`, {
            branch_id: kot.branch_id,
            entity_id: kot.id,
          })
        );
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
        created_at: nowIso,
      });
      events.push(...deductOrderBomInventory(db, newOrder));
    }

    events.unshift(
      makeEvent(
        'order:created',
        'order',
        `New ${newOrder.type.replace('_', ' ')} order ${newOrder.order_no}${newOrder.table_number ? ` (${newOrder.table_number})` : ''} · ৳${newOrder.total.toFixed(2)}`,
        { branch_id: branch.id, entity_id: newOrder.id }
      )
    );
    return { response: newOrder, nextState: db, events };
  }

  const orderResume = path.match(/^\/api\/orders\/([^/]+)\/resume$/);
  if (orderResume && method === 'POST') {
    const order = db.orders.find((o) => o.id === orderResume[1] && !o.deleted_at);
    if (!order) throw new Error('Order not found');
    if (order.status !== 'draft') throw new Error('Only draft orders can be resumed');
    const nowIso = new Date().toISOString();
    order.status = 'preparing';
    order.updated_at = nowIso;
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
    byStation.forEach((stationItems, station) => {
      db.kot_tickets.unshift({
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
        created_at: nowIso,
        estimated_prep_mins: getDefaultStationPrepMins(station),
        started_at: null,
        ready_at: null,
      });
    });
    events.push(...deductOrderBomInventory(db, order));
    events.push(
      makeEvent('order:resumed', 'order', `Resumed held order ${order.order_no} to kitchen`, {
        branch_id: order.branch_id,
        entity_id: order.id,
      })
    );
    return { response: order, nextState: db, events };
  }

  const orderVoid = path.match(/^\/api\/orders\/([^/]+)\/void$/);
  if (orderVoid && method === 'POST') {
    const order = db.orders.find((o) => o.id === orderVoid[1] && !o.deleted_at);
    if (!order) throw new Error('Order not found');
    const reason = body.reason || 'Customer cancelled';
    order.status = 'void';
    order.updated_at = new Date().toISOString();
    db.kot_tickets
      .filter((k) => k.order_id === order.id && k.status !== 'served')
      .forEach((k) => {
        k.status = 'cancelled';
        k.items.forEach((i) => {
          i.status = 'cancelled';
        });
      });
    if (order.table_id) {
      const tbl = db.tables.find((t) => t.id === order.table_id);
      if (tbl && tbl.current_order_id === order.id) {
        tbl.status = 'available';
        tbl.current_order_id = null;
        tbl.version += 1;
      }
    }
    events.push(
      makeEvent('order:voided', 'order', `Order ${order.order_no} voided (${reason})`, {
        branch_id: order.branch_id,
      })
    );
    return { response: order, nextState: db, events };
  }

  const orderPay = path.match(/^\/api\/orders\/([^/]+)\/pay$/);
  if (orderPay && method === 'POST') {
    const order = db.orders.find((o) => o.id === orderPay[1] && !o.deleted_at);
    if (!order) throw new Error('Order not found');
    const payments = (body.payments || []) as { method: PaymentMethod; amount: number; reference?: string }[];
    if (typeof body.discount === 'number' && body.discount >= 0 && body.discount !== order.discount) {
      const branch = db.branches.find((b) => b.id === order.branch_id)!;
      const safeDiscount = r2(Math.min(order.subtotal, body.discount));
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
      if (!wasAlreadyPaid && !order.stock_deducted) {
        events.push(...deductOrderBomInventory(db, order));
      }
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
    events.push(
      makeEvent(
        order.status === 'paid' ? 'order:paid' : 'order:billed',
        'order',
        order.status === 'paid'
          ? `Order ${order.order_no} settled (৳${order.total.toFixed(2)})`
          : `Partial payment on ${order.order_no}`,
        { branch_id: order.branch_id, entity_id: order.id }
      )
    );
    return { response: order, nextState: db, events };
  }

  const orderRefund = path.match(/^\/api\/orders\/([^/]+)\/refund$/);
  if (orderRefund && method === 'POST') {
    const order = db.orders.find((o) => o.id === orderRefund[1]);
    if (!order) throw new Error('Order not found');
    const refundAmt = r2(Math.min(order.paid_amount, Number(body.amount) || 0));
    if (refundAmt <= 0 || !body.reason) throw new Error('Valid refund amount and reason required');
    const latestPayment = db.payments.find((p) => p.order_id === order.id);
    const refund = {
      id: uid('ref'),
      branch_id: order.branch_id,
      order_id: order.id,
      order_no: order.order_no,
      payment_id: latestPayment?.id || 'pay-manual',
      amount: refundAmt,
      reason: body.reason,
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
    events.push(
      makeEvent('order:refunded', 'order', `Refunded ৳${refundAmt.toFixed(2)} on ${order.order_no}`, {
        branch_id: order.branch_id,
      })
    );
    return { response: refund, nextState: db, events };
  }

  const kotPatch = path.match(/^\/api\/kot\/([^/]+)$/);
  if (kotPatch && method === 'PATCH') {
    const kot = db.kot_tickets.find((k) => k.id === kotPatch[1]);
    if (!kot) throw new Error('KOT ticket not found');
    const status = body.status as KotTicket['status'] | undefined;
    const estimated_prep_mins = body.estimated_prep_mins as number | undefined;
    const prevStatus = kot.status;
    if (status) kot.status = status;

    if (
      typeof estimated_prep_mins === 'number' &&
      Number.isFinite(estimated_prep_mins) &&
      estimated_prep_mins >= 1
    ) {
      kot.estimated_prep_mins = Math.min(180, Math.round(estimated_prep_mins));
    } else if (!kot.estimated_prep_mins) {
      kot.estimated_prep_mins = getDefaultStationPrepMins(kot.station);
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
                const est = k.estimated_prep_mins || getDefaultStationPrepMins(k.station);
                return new Date(k.started_at!).getTime() + est * 60000;
              })
          );
          order.estimated_prep_mins = Math.max(1, Math.round((latestTargetMs - startMs) / 60000));
        }

        const allServed = orderKots.every((k) => k.status === 'served');
        const allReadyOrServed = orderKots.every((k) => k.status === 'ready' || k.status === 'served');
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
    events.push(
      makeEvent(
        'kot:updated',
        'kitchen',
        status === 'preparing' && startLabel
          ? `KOT ${kot.order_no} (${kot.station}) started at ${startLabel} · Est. ${kot.estimated_prep_mins}m`
          : `KOT ${kot.order_no} (${kot.station}) → ${kot.status.toUpperCase()}`,
        { branch_id: kot.branch_id, entity_id: kot.id }
      )
    );
    return { response: kot, nextState: db, events };
  }

  const prodToggle = path.match(/^\/api\/products\/([^/]+)\/toggle$/);
  if (prodToggle && method === 'PATCH') {
    const product = db.products.find((p) => p.id === prodToggle[1]);
    if (!product) throw new Error('Product not found');
    product.is_available = !product.is_available;
    return { response: product, nextState: db, events };
  }

  const prodPatch = path.match(/^\/api\/products\/([^/]+)$/);
  if (prodPatch && method === 'PATCH') {
    const product = db.products.find((p) => p.id === prodPatch[1]);
    if (!product) throw new Error('Product not found');
    if (body.base_price !== undefined) {
      const numericPrice = r2(Math.max(0, Number(body.base_price) || 0));
      product.base_price = numericPrice;
      if (numericPrice > 0 && product.price_type === 'N/A' && !body.price_type) {
        product.price_type = 'Fixed';
      }
      if (numericPrice > 0 && body.is_available === undefined) product.is_available = true;
    }
    if (body.price_type) product.price_type = body.price_type;
    if (typeof body.is_available === 'boolean') product.is_available = body.is_available;
    if (typeof body.description === 'string') product.description = body.description;
    return { response: product, nextState: db, events };
  }

  if (path === '/api/products' && method === 'POST') {
    if (!body.name || !body.category_id || !body.base_price) {
      throw new Error('Name, category, and base price are required');
    }
    const prod = {
      id: uid('prd'),
      branch_id: body.branch_id || 'br-dhk-01',
      category_id: body.category_id,
      name: body.name,
      description: body.description || '',
      sku: body.sku || `SKU-${Date.now().toString().slice(-4)}`,
      image: null,
      base_price: r2(Number(body.base_price)),
      price_type: (body.price_type || 'Fixed') as 'Fixed' | 'From' | 'N/A',
      tax_rate: 5,
      kitchen_station: body.kitchen_station || 'Main Kitchen',
      is_available: true,
      variants: [],
      addons: [],
      recipe_items: Array.isArray(body.recipe_items) ? body.recipe_items : [],
    };
    db.products.push(prod);
    return { response: prod, nextState: db, events };
  }

  if (path === '/api/inventory/purchase-in' && method === 'POST') {
    const qty = r2(Number(body.qty_bought) || 0);
    if (qty <= 0) throw new Error('Purchased quantity must be greater than 0');
    const activeBranchId = body.branch_id || 'br-dhk-01';
    const supplier = db.suppliers.find((s) => s.id === body.supplier_id) || db.suppliers[0];
    let ing: Ingredient | undefined;
    let previousStock = 0;

    if (body.ingredient_id && body.ingredient_id !== '__new__') {
      ing = db.ingredients.find((i) => i.id === body.ingredient_id);
      if (!ing) throw new Error('Ingredient not found');
      previousStock = ing.current_stock;
    } else {
      const cleanName = String(body.new_ingredient_name || '').trim();
      if (!cleanName) throw new Error('Select an ingredient or enter a new product name');
      ing = {
        id: uid('ing'),
        branch_id: activeBranchId,
        name: cleanName,
        unit: body.unit || 'g',
        current_stock: 0,
        min_stock: Math.max(0, Number(body.min_stock) || 100),
        cost_price: r2(Math.max(0.01, Number(body.unit_cost) || 1)),
        supplier_name: supplier?.name || 'Direct Market',
      };
      db.ingredients.push(ing);
    }

    const effectiveCost = r2(Number(body.unit_cost) > 0 ? Number(body.unit_cost) : ing.cost_price);
    const totalPurchaseCost = r2(qty * effectiveCost);
    const newStock = r2(previousStock + qty);
    ing.cost_price =
      previousStock > 0 && effectiveCost > 0
        ? r2((previousStock * ing.cost_price + qty * effectiveCost) / newStock)
        : effectiveCost;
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
        body.note ||
        `Manager stock purchase (${previousStock} + ${qty} = ${newStock} ${ing.unit}) from ${supplier?.name || 'Market'}`,
      created_at: new Date().toISOString(),
    };
    db.inventory_ledger.unshift(entry);
    const paymentMode = body.payment_mode || 'credit';
    if (paymentMode === 'credit' && supplier) {
      supplier.due_amount = r2(supplier.due_amount + totalPurchaseCost);
    } else if (paymentMode === 'cash_drawer' || paymentMode === 'bank') {
      db.expenses.unshift({
        id: uid('exp'),
        branch_id: ing.branch_id,
        category: 'Stock Purchase',
        amount: totalPurchaseCost,
        payment_source: paymentMode,
        note: `${refNo}: Bought ${qty} ${ing.unit} ${ing.name}`,
        paid_by: 'Tariq Mahmud',
        date: new Date().toISOString().slice(0, 10),
      });
    }
    events.push(
      makeEvent('inventory:purchase', 'inventory', `Stock purchased: +${qty} ${ing.unit} ${ing.name}`, {
        branch_id: ing.branch_id,
        entity_id: ing.id,
      }),
      ...checkLowStockAndSendEmail(db, ing, ing.branch_id)
    );
    return { response: { ingredient: ing, entry, previousStock, newStock }, nextState: db, events };
  }

  if (path === '/api/inventory/adjust' && method === 'POST') {
    const ing = db.ingredients.find((i) => i.id === body.ingredient_id);
    if (!ing) throw new Error('Ingredient not found');
    const delta = Number(body.qty_change);
    if (!delta || Number.isNaN(delta)) throw new Error('Invalid qty change');
    const previousStock = ing.current_stock;
    ing.current_stock = Math.max(0, r2(previousStock + delta));
    const type = body.type || 'adjustment';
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
      reference_type: String(type).toUpperCase(),
      reference_id: uid('ref').toUpperCase(),
      note: body.note || `${type} (${previousStock} → ${ing.current_stock} ${ing.unit})`,
      created_at: new Date().toISOString(),
    };
    db.inventory_ledger.unshift(entry);
    events.push(
      makeEvent('inventory:adjusted', 'inventory', `${ing.name} ${delta > 0 ? '+' : ''}${delta} ${ing.unit}`, {
        branch_id: ing.branch_id,
        entity_id: ing.id,
      }),
      ...checkLowStockAndSendEmail(db, ing, ing.branch_id)
    );
    return { response: entry, nextState: db, events };
  }

  if (path === '/api/inventory/test-low-stock-email' && method === 'POST') {
    const target =
      (body.ingredient_id && db.ingredients.find((i) => i.id === body.ingredient_id)) ||
      db.ingredients.find((i) => i.current_stock <= i.min_stock) ||
      db.ingredients[0];
    if (!target) throw new Error('No ingredient found');
    if (target.current_stock > target.min_stock) target.current_stock = Math.max(0, target.min_stock);
    events.push(...checkLowStockAndSendEmail(db, target, target.branch_id));
    return { response: db.email_alerts[0], nextState: db, events };
  }

  const supPay = path.match(/^\/api\/suppliers\/([^/]+)\/pay$/);
  if (supPay && method === 'POST') {
    const supplier = db.suppliers.find((s) => s.id === supPay[1]);
    if (!supplier) throw new Error('Supplier not found');
    const payAmt = r2(Math.min(supplier.due_amount, Math.max(0, Number(body.amount) || 0)));
    if (payAmt <= 0) throw new Error('Valid payment amount required');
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
    return { response: supplier, nextState: db, events };
  }

  const poReceive = path.match(/^\/api\/purchases\/([^/]+)\/receive$/);
  if (poReceive && method === 'POST') {
    const po = db.purchase_orders.find((p) => p.id === poReceive[1]);
    if (!po) throw new Error('Purchase order not found');
    if (po.status === 'received') throw new Error('PO already received');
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
    if (supplier) supplier.due_amount = r2(supplier.due_amount + po.total);
    return { response: po, nextState: db, events };
  }

  if (path === '/api/purchases' && method === 'POST') {
    const supplier = db.suppliers.find((s) => s.id === body.supplier_id);
    const ing = db.ingredients.find((i) => i.id === body.ingredient_id);
    if (!supplier || !ing) throw new Error('Supplier or ingredient not found');
    const q = Number(body.qty);
    const cost = r2(Number(body.unit_cost) || ing.cost_price);
    const po = {
      id: uid('po'),
      branch_id: body.branch_id || ing.branch_id,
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
          batch_no: body.batch_no || `BCH-${Date.now().toString().slice(-4)}`,
          expiry_date: body.expiry_date || '2027-03-31',
        },
      ],
      ordered_at: new Date().toISOString(),
      received_at: null,
    };
    db.purchase_orders.unshift(po);
    return { response: po, nextState: db, events };
  }

  if (path === '/api/cash-sessions/open' && method === 'POST') {
    const open = db.cash_sessions.find((s) => s.branch_id === body.branch_id && s.status === 'open');
    if (open) throw new Error('A cash register session is already open');
    const amt = r2(Number(body.opening_cash) || 0);
    const session = {
      id: uid('cs'),
      branch_id: body.branch_id,
      cashier_id: 'st-2',
      cashier_name: body.cashier_name || 'Nusrat Jahan',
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
    return { response: session, nextState: db, events };
  }

  const csClose = path.match(/^\/api\/cash-sessions\/([^/]+)\/close$/);
  if (csClose && method === 'POST') {
    const session = db.cash_sessions.find((s) => s.id === csClose[1]);
    if (!session) throw new Error('Session not found');
    const actual = r2(Number(body.actual_cash) || 0);
    session.actual_cash = actual;
    session.difference = r2(actual - session.expected_cash);
    session.status = 'closed';
    session.closed_at = new Date().toISOString();
    return { response: session, nextState: db, events };
  }

  if (path === '/api/expenses' && method === 'POST') {
    const amt = r2(Number(body.amount) || 0);
    if (amt <= 0) throw new Error('Valid expense amount required');
    const exp = {
      id: uid('exp'),
      branch_id: body.branch_id || 'br-dhk-01',
      category: body.category || 'Operations',
      amount: amt,
      payment_source: body.payment_source || 'cash_drawer',
      note: body.note || '',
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
    return { response: exp, nextState: db, events };
  }

  if (path === '/api/customers' && method === 'POST') {
    const norm = normalizeMobile(body.phone || '');
    if (norm.length < 6) throw new Error('Enter a valid mobile number (at least 6 digits).');
    const resCust = findOrCreateCustomerByPhone(
      db.customers,
      body.branch_id || 'br-dhk-01',
      String(body.phone),
      body.name,
      body.email
    );
    if (!resCust) throw new Error('Invalid mobile number');
    if (resCust.created) {
      events.push(
        makeEvent(
          'customer:created',
          'system',
          `New customer saved: ${resCust.customer.name} (${resCust.customer.phone})`,
          { branch_id: resCust.customer.branch_id, entity_id: resCust.customer.id }
        )
      );
    }
    return { response: resCust.customer, nextState: db, events };
  }

  if (path === '/api/reservations' && method === 'POST') {
    const table = body.table_id ? db.tables.find((t) => t.id === body.table_id) : null;
    const floor = table ? db.floors.find((f) => f.id === table.floor_id) : null;
    const reservation = {
      id: uid('res'),
      branch_id: body.branch_id || 'br-dhk-01',
      customer_name: body.customer_name,
      phone: body.phone,
      table_id: table ? table.id : null,
      table_number: table ? table.number : null,
      floor_name: floor?.name || 'Ground Floor',
      guests: Number(body.guests) || 2,
      reserved_at: body.reserved_at || 'Tonight 08:00 PM',
      advance_amount: r2(Number(body.advance_amount) || 0),
      status: table ? ('confirmed' as const) : ('waiting' as const),
      note: body.note || '',
    };
    if (table && table.status === 'available') {
      table.status = 'reserved';
      table.version += 1;
    }
    if (body.phone && String(body.phone).trim()) {
      findOrCreateCustomerByPhone(
        db.customers,
        body.branch_id || 'br-dhk-01',
        String(body.phone),
        body.customer_name
      );
    }
    db.reservations.unshift(reservation);
    return { response: reservation, nextState: db, events };
  }

  const resPatch = path.match(/^\/api\/reservations\/([^/]+)$/);
  if (resPatch && method === 'PATCH') {
    const resv = db.reservations.find((r) => r.id === resPatch[1]);
    if (!resv) throw new Error('Reservation not found');
    resv.status = body.status;
    if (resv.table_id) {
      const tbl = db.tables.find((t) => t.id === resv.table_id);
      if (tbl) {
        if (body.status === 'seated') tbl.status = 'occupied';
        if (body.status === 'cancelled' || body.status === 'no_show') tbl.status = 'available';
        tbl.version += 1;
      }
    }
    return { response: resv, nextState: db, events };
  }

  if (path === '/api/staff' && method === 'POST') {
    if (actorRole !== 'Super Admin') throw new Error('Forbidden: Super Admin required.');
    if (!body.name || !body.phone || !body.role_id) throw new Error('Name, phone, and role are required');
    const role = db.roles.find((r) => r.id === body.role_id) || db.roles[4];
    const nextNum = db.staff.length;
    const bioId = String(body.biometric_id || '').trim().toUpperCase() || `BIO-${1000 + nextNum}`;
    const newStaff: StaffUser = {
      id: uid('st'),
      branch_id: body.branch_id || 'br-dhk-01',
      employee_code: `EMP-${String(nextNum).padStart(3, '0')}`,
      biometric_id: bioId,
      name: String(body.name).trim(),
      phone: String(body.phone).trim(),
      email:
        String(body.email || '').trim() ||
        `${String(body.name).toLowerCase().replace(/\s+/g, '.')}@restaurantos.bd`,
      role_id: role.id,
      role_name: role.name,
      designation: String(body.designation || role.name).trim(),
      department: String(body.department || 'Operations').trim(),
      basic_salary: r2(Number(body.basic_salary) || 0),
      house_allowance: r2(Number(body.house_allowance) || 0),
      medical_allowance: r2(Number(body.medical_allowance) || 0),
      overtime_pay: 0,
      bonus: r2(Number(body.bonus) || 0),
      deduction: 0,
      advance_taken: 0,
      nid_number: body.nid_number ? String(body.nid_number).trim() : null,
      emergency_contact: body.emergency_contact ? String(body.emergency_contact).trim() : null,
      bank_account: body.bank_account ? String(body.bank_account).trim() : null,
      joining_date: new Date().toISOString().slice(0, 10),
      is_active: true,
      attendance_status: 'checked_out',
      late_minutes: 0,
      overtime_minutes: 0,
      attendance_method: 'biometric',
      shift_name: String(body.shift_name || 'Morning (10:00 - 18:00)'),
      deleted_at: null,
    };
    db.staff.push(newStaff);
    events.push(
      makeEvent('staff:created', 'staff', `Staff added: ${newStaff.name} (${newStaff.role_name})`, {
        branch_id: newStaff.branch_id,
      })
    );
    return { response: newStaff, nextState: db, events };
  }

  const staffAttendance = path.match(/^\/api\/staff\/([^/]+)\/attendance$/);
  if (staffAttendance && method === 'PATCH') {
    const member = db.staff.find((s) => s.id === staffAttendance[1] && !s.deleted_at);
    if (!member) throw new Error('Staff member not found');
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    member.attendance_status = body.attendance_status;
    if (body.attendance_status === 'checked_in') member.check_in_time = nowTime;
    if (body.attendance_status === 'checked_out') member.check_out_time = nowTime;
    events.push(
      makeEvent('staff:attendance', 'staff', `Attendance updated: ${member.name} → ${member.attendance_status}`, {
        branch_id: member.branch_id,
      })
    );
    return { response: member, nextState: db, events };
  }

  const staffUpdate = path.match(/^\/api\/staff\/([^/]+)$/);
  if (staffUpdate && method === 'PATCH') {
    if (actorRole !== 'Super Admin') throw new Error('Forbidden: Super Admin required.');
    const member = db.staff.find((s) => s.id === staffUpdate[1] && !s.deleted_at);
    if (!member) throw new Error('Staff member not found');
    if (body.name !== undefined) member.name = String(body.name).trim();
    if (body.phone !== undefined) member.phone = String(body.phone).trim();
    if (body.email !== undefined) member.email = String(body.email).trim();
    if (body.role_id) {
      const role = db.roles.find((r) => r.id === body.role_id);
      if (role) {
        member.role_id = role.id;
        member.role_name = role.name;
      }
    }
    if (body.designation !== undefined) member.designation = String(body.designation).trim();
    if (body.department !== undefined) member.department = String(body.department).trim();
    if (body.basic_salary !== undefined) member.basic_salary = r2(Math.max(0, Number(body.basic_salary) || 0));
    if (body.house_allowance !== undefined) member.house_allowance = r2(Math.max(0, Number(body.house_allowance) || 0));
    if (body.medical_allowance !== undefined) member.medical_allowance = r2(Math.max(0, Number(body.medical_allowance) || 0));
    if (body.overtime_pay !== undefined) member.overtime_pay = r2(Math.max(0, Number(body.overtime_pay) || 0));
    if (body.bonus !== undefined) member.bonus = r2(Math.max(0, Number(body.bonus) || 0));
    if (body.deduction !== undefined) member.deduction = r2(Math.max(0, Number(body.deduction) || 0));
    if (body.advance_taken !== undefined) member.advance_taken = r2(Math.max(0, Number(body.advance_taken) || 0));
    if (body.biometric_id !== undefined) member.biometric_id = String(body.biometric_id).trim().toUpperCase();
    if (body.shift_name !== undefined) member.shift_name = String(body.shift_name);
    if (body.is_active !== undefined) member.is_active = Boolean(body.is_active);
    events.push(
      makeEvent('staff:updated', 'staff', `Staff profile updated: ${member.name}`, {
        branch_id: member.branch_id,
      })
    );
    return { response: member, nextState: db, events };
  }

  if (staffUpdate && method === 'DELETE') {
    if (actorRole !== 'Super Admin') throw new Error('Forbidden: Super Admin required.');
    const member = db.staff.find((s) => s.id === staffUpdate[1] && !s.deleted_at);
    if (!member) throw new Error('Staff member not found');
    member.deleted_at = new Date().toISOString();
    member.is_active = false;
    return { response: { ok: true, id: member.id }, nextState: db, events };
  }

  if (path === '/api/attendance/biometric' && method === 'POST') {
    const member = db.staff.find(
      (s) =>
        !s.deleted_at &&
        ((body.biometric_id && s.biometric_id === String(body.biometric_id).trim().toUpperCase()) ||
          (body.employee_id && s.id === body.employee_id))
    );
    if (!member) throw new Error('No active staff matched biometric ID');
    const punchTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const punchType: 'check_in' | 'check_out' =
      body.punch_type === 'check_in' || body.punch_type === 'check_out'
        ? body.punch_type
        : member.attendance_status === 'checked_in' || member.attendance_status === 'late'
        ? 'check_out'
        : 'check_in';
    if (punchType === 'check_in') {
      member.check_in_time = punchTime;
      member.attendance_status = 'checked_in';
    } else {
      member.check_out_time = punchTime;
      member.attendance_status = 'checked_out';
    }
    const logEntry = {
      id: uid('att'),
      branch_id: member.branch_id,
      employee_id: member.id,
      employee_name: member.name,
      employee_code: member.employee_code,
      biometric_id: member.biometric_id,
      device_id: db.biometric_devices[0]?.id || 'dev-zk-1',
      device_name: db.biometric_devices[0]?.name || 'ZKTeco SpeedFace-V5L',
      date: new Date().toISOString().slice(0, 10),
      punch_type: punchType,
      punch_time: punchTime,
      method: (body.method || 'biometric') as 'biometric' | 'qr' | 'manual',
      late_minutes: 0,
      overtime_minutes: 0,
      status_label: (punchType === 'check_in' ? 'On Time' : 'Normal Out') as
        | 'On Time'
        | 'Late'
        | 'Overtime'
        | 'Normal Out',
      created_at: new Date().toISOString(),
    };
    db.attendance_logs.unshift(logEntry);
    events.push(
      makeEvent('staff:attendance', 'staff', `Biometric ${punchType.replace('_', ' ')}: ${member.name}`, {
        branch_id: member.branch_id,
      })
    );
    return { response: { member, logEntry }, nextState: db, events };
  }

  if (path === '/api/attendance/biometric/sync' && method === 'POST') {
    const device = db.biometric_devices.find((d) => d.id === body.device_id) || db.biometric_devices[0];
    if (device) {
      device.last_sync_at = new Date().toISOString();
      device.status = 'online';
    }
    return { response: { synced: true, device }, nextState: db, events };
  }

  if (path === '/api/attendance/biometric/demo-batch' && method === 'POST') {
    const candidates = db.staff.filter((s) => !s.deleted_at && s.attendance_status !== 'on_leave').slice(0, 3);
    const punchTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    candidates.forEach((member) => {
      const punchType: 'check_in' | 'check_out' =
        member.attendance_status === 'checked_in' ? 'check_out' : 'check_in';
      member.attendance_status = punchType === 'check_in' ? 'checked_in' : 'checked_out';
      if (punchType === 'check_in') member.check_in_time = punchTime;
      else member.check_out_time = punchTime;
    });
    return { response: { count: candidates.length }, nextState: db, events };
  }

  const leavePatch = path.match(/^\/api\/leaves\/([^/]+)$/);
  if (leavePatch && method === 'PATCH') {
    const lv = db.leave_requests.find((l) => l.id === leavePatch[1]);
    if (!lv) throw new Error('Leave request not found');
    lv.status = body.status;
    if (lv.status === 'approved') {
      const staffMember = db.staff.find((s) => s.id === lv.employee_id);
      if (staffMember) staffMember.attendance_status = 'on_leave';
    }
    return { response: lv, nextState: db, events };
  }

  const notifRead = path.match(/^\/api\/notifications\/([^/]+)\/read$/);
  if (notifRead && method === 'POST') {
    const ntf = db.notifications.find((n) => n.id === notifRead[1]);
    if (ntf) ntf.is_read = true;
    return { response: ntf || { ok: true }, nextState: db, events };
  }

  if (path === '/api/notifications/read-all' && method === 'POST') {
    db.notifications.forEach((n) => {
      n.is_read = true;
    });
    return { response: { ok: true }, nextState: db, events };
  }

  throw new Error(`Unsupported local endpoint: ${method} ${path}`);
}
