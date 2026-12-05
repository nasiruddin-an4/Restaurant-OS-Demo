export type TableStatus =
  | 'available'
  | 'occupied'
  | 'reserved'
  | 'preparing'
  | 'ready_to_serve'
  | 'billing'
  | 'cleaning';

export type OrderType = 'dine_in' | 'takeaway' | 'delivery' | 'online';

export type OrderStatus =
  | 'draft'
  | 'placed'
  | 'preparing'
  | 'ready'
  | 'served'
  | 'billed'
  | 'paid'
  | 'cancelled'
  | 'void';

export type PaymentMethod =
  | 'cash'
  | 'card'
  | 'bkash'
  | 'nagad'
  | 'rocket'
  | 'bank_transfer'
  | 'sslcommerz';

export type KotStatus = 'pending' | 'preparing' | 'ready' | 'served' | 'cancelled';

export interface Branch {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
  vat_no: string;
  vat_rate: number;
  service_charge_rate: number;
  vat_inclusive: boolean;
  currency: string;
  is_active: boolean;
}

export interface Role {
  id: string;
  name: string;
  description: string;
  permissions: string[];
}

export interface StaffUser {
  id: string;
  branch_id: string;
  employee_code: string;
  biometric_id: string;
  name: string;
  phone: string;
  email: string;
  role_id: string;
  role_name: string;
  designation: string;
  department: string;
  basic_salary: number | null;
  house_allowance: number | null;
  medical_allowance: number | null;
  overtime_pay: number | null;
  bonus: number | null;
  deduction: number | null;
  advance_taken: number | null;
  nid_number?: string | null;
  emergency_contact?: string | null;
  bank_account?: string | null;
  salary_redacted?: boolean;
  joining_date: string;
  is_active: boolean;
  attendance_status: 'checked_in' | 'checked_out' | 'late' | 'on_leave';
  check_in_time?: string;
  check_out_time?: string;
  late_minutes: number;
  overtime_minutes: number;
  attendance_method: 'biometric' | 'qr' | 'manual';
  shift_name: string;
  deleted_at?: string | null;
}

export interface BiometricDevice {
  id: string;
  branch_id: string;
  name: string;
  model: string;
  ip_address: string;
  location: string;
  status: 'online' | 'offline';
  last_sync_at: string;
}

export interface AttendanceLog {
  id: string;
  branch_id: string;
  employee_id: string;
  employee_name: string;
  employee_code: string;
  biometric_id: string;
  device_id: string;
  device_name: string;
  date: string;
  punch_type: 'check_in' | 'check_out';
  punch_time: string;
  method: 'biometric' | 'qr' | 'manual';
  late_minutes: number;
  overtime_minutes: number;
  status_label: 'On Time' | 'Late' | 'Overtime' | 'Normal Out';
  created_at: string;
}

export interface Floor {
  id: string;
  branch_id: string;
  name: string;
  section: 'indoor' | 'outdoor' | 'rooftop' | 'vip';
  sort_order: number;
}

export interface RestaurantTable {
  id: string;
  branch_id: string;
  floor_id: string;
  number: string;
  capacity: number;
  status: TableStatus;
  assigned_waiter_id: string | null;
  current_order_id: string | null;
  pos_x: number;
  pos_y: number;
  width: number;
  height: number;
  shape: 'square' | 'round' | 'rectangle';
  version: number;
}

export interface Category {
  id: string;
  branch_id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
}

export interface ProductVariant {
  id: string;
  name: string;
  price: number;
}

export interface AddonItem {
  id: string;
  group_name: string;
  name: string;
  price: number;
}

export interface RecipeIngredientUsage {
  ingredient_id: string;
  qty: number;
}

export interface Product {
  id: string;
  branch_id: string;
  category_id: string;
  name: string;
  description: string;
  sku: string;
  image: string | null;
  base_price: number;
  price_type?: 'Fixed' | 'From' | 'N/A';
  tax_rate: number;
  kitchen_station: 'Main Kitchen' | 'Grill' | 'Beverage' | 'Dessert';
  is_available: boolean;
  variants: ProductVariant[];
  addons: AddonItem[];
  recipe_items: RecipeIngredientUsage[];
}

export interface OrderItemAddon {
  addon_id: string;
  name: string;
  price: number;
}

export interface OrderItem {
  id: string;
  product_id: string;
  product_name: string;
  variant_id: string | null;
  variant_name: string | null;
  kitchen_station: 'Main Kitchen' | 'Grill' | 'Beverage' | 'Dessert';
  qty: number;
  unit_price: number;
  discount: number;
  total: number;
  note: string;
  status: KotStatus;
  addons: OrderItemAddon[];
}

export interface Order {
  id: string;
  branch_id: string;
  order_no: string;
  type: OrderType;
  table_id: string | null;
  table_number: string | null;
  customer_id: string | null;
  customer_name: string | null;
  waiter_id: string | null;
  waiter_name: string | null;
  status: OrderStatus;
  subtotal: number;
  discount: number;
  vat: number;
  service_charge: number;
  total: number;
  paid_amount: number;
  note: string;
  items: OrderItem[];
  stock_deducted?: boolean;
  prep_started_at?: string | null;
  estimated_prep_mins?: number | null;
  prep_ready_at?: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface Payment {
  id: string;
  branch_id: string;
  order_id: string;
  order_no: string;
  method: PaymentMethod;
  amount: number;
  reference: string;
  received_by: string;
  cash_session_id: string | null;
  created_at: string;
}

export interface Refund {
  id: string;
  branch_id: string;
  order_id: string;
  order_no: string;
  payment_id: string;
  amount: number;
  reason: string;
  approved_by: string;
  created_at: string;
}

export interface CashRegisterSession {
  id: string;
  branch_id: string;
  cashier_id: string;
  cashier_name: string;
  opening_cash: number;
  cash_sales: number;
  cash_expenses: number;
  cash_refunds: number;
  expected_cash: number;
  actual_cash: number | null;
  difference: number | null;
  status: 'open' | 'closed';
  opened_at: string;
  closed_at: string | null;
}

export interface KotTicket {
  id: string;
  branch_id: string;
  order_id: string;
  order_no: string;
  order_type: OrderType;
  table_number: string | null;
  station: 'Main Kitchen' | 'Grill' | 'Beverage' | 'Dessert';
  status: KotStatus;
  priority: 'normal' | 'rush';
  items: {
    order_item_id: string;
    name: string;
    variant_name: string | null;
    qty: number;
    addons: string[];
    note: string;
    status: KotStatus;
  }[];
  estimated_prep_mins?: number;
  created_at: string;
  started_at: string | null;
  ready_at: string | null;
}

export interface Ingredient {
  id: string;
  branch_id: string;
  name: string;
  unit: 'g' | 'kg' | 'ml' | 'L' | 'pcs' | 'slice';
  current_stock: number;
  min_stock: number;
  cost_price: number;
  supplier_name: string;
}

export interface InventoryLedgerEntry {
  id: string;
  branch_id: string;
  ingredient_id: string;
  ingredient_name: string;
  unit: string;
  type: 'purchase' | 'sale' | 'wastage' | 'adjustment' | 'transfer';
  qty_change: number;
  balance_after: number;
  unit_cost: number;
  reference_type: string;
  reference_id: string;
  note: string;
  created_at: string;
}

export interface Supplier {
  id: string;
  branch_id: string;
  name: string;
  phone: string;
  address: string;
  category: string;
  due_amount: number;
}

export interface PurchaseOrder {
  id: string;
  branch_id: string;
  po_no: string;
  supplier_id: string;
  supplier_name: string;
  status: 'ordered' | 'received' | 'cancelled';
  total: number;
  items: {
    ingredient_id: string;
    ingredient_name: string;
    qty: number;
    unit: string;
    unit_cost: number;
    batch_no: string;
    expiry_date: string;
  }[];
  ordered_at: string;
  received_at: string | null;
}

export interface Reservation {
  id: string;
  branch_id: string;
  customer_name: string;
  phone: string;
  table_id: string | null;
  table_number: string | null;
  floor_name: string;
  guests: number;
  reserved_at: string;
  advance_amount: number;
  status: 'confirmed' | 'seated' | 'waiting' | 'cancelled' | 'no_show';
  note: string;
}

export interface Customer {
  id: string;
  branch_id: string;
  name: string;
  phone: string;
  email: string;
  loyalty_points: number;
  membership_level: 'Bronze' | 'Silver' | 'Gold' | 'Platinum';
  total_orders: number;
  lifetime_value: number;
  last_visit: string;
}

export interface LeaveRequest {
  id: string;
  branch_id: string;
  employee_id: string;
  employee_name: string;
  leave_type: 'Sick' | 'Casual' | 'Annual' | 'Emergency';
  from_date: string;
  to_date: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
}

export interface Expense {
  id: string;
  branch_id: string;
  category: string;
  amount: number;
  payment_source: 'cash_drawer' | 'bank' | 'bkash';
  note: string;
  paid_by: string;
  date: string;
}

export interface AuditLog {
  id: string;
  branch_id: string;
  user_name: string;
  role_name: string;
  action: string;
  entity: string;
  entity_id: string;
  summary: string;
  created_at: string;
}

export interface AppNotification {
  id: string;
  branch_id: string;
  type: 'low_stock' | 'new_order' | 'kot_ready' | 'leave_request' | 'system';
  title: string;
  message: string;
  target_nav?: string;
  entity_id?: string;
  is_read: boolean;
  created_at: string;
}

export interface EmailAlertLog {
  id: string;
  branch_id: string;
  ingredient_id: string;
  ingredient_name: string;
  current_stock: number;
  min_stock: number;
  unit: string;
  recipients: { name: string; role: string; email: string }[];
  subject: string;
  body: string;
  status: 'sent' | 'queued';
  created_at: string;
}

export interface CouponCode {
  id: string;
  code: string;
  discount_type: 'percent' | 'fixed';
  discount_value: number;
  min_order: number;
  is_active: boolean;
}

export interface RestaurantState {
  branches: Branch[];
  roles: Role[];
  staff: StaffUser[];
  floors: Floor[];
  tables: RestaurantTable[];
  categories: Category[];
  products: Product[];
  orders: Order[];
  payments: Payment[];
  refunds: Refund[];
  cash_sessions: CashRegisterSession[];
  kot_tickets: KotTicket[];
  ingredients: Ingredient[];
  inventory_ledger: InventoryLedgerEntry[];
  suppliers: Supplier[];
  purchase_orders: PurchaseOrder[];
  reservations: Reservation[];
  customers: Customer[];
  leave_requests: LeaveRequest[];
  biometric_devices: BiometricDevice[];
  attendance_logs: AttendanceLog[];
  expenses: Expense[];
  audit_logs: AuditLog[];
  notifications: AppNotification[];
  email_alerts: EmailAlertLog[];
  coupons: CouponCode[];
}

export type LiveDomain = 'order' | 'kitchen' | 'staff' | 'table' | 'inventory' | 'system';

export interface LiveSocketEvent {
  eventId: string;
  event: string;
  domain: LiveDomain;
  branch_id?: string;
  entity_id?: string;
  summary: string;
  payload?: unknown;
  timestamp: string;
}

