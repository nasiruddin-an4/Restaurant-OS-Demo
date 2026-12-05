import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Minus, PauseCircle, Phone, Plus, Search, Send, Trash2, UserPlus, X } from 'lucide-react';
import { Branch, Customer, OrderType, Product, RestaurantState } from '../types/restaurant';
import { formatMoney, normalizeMobile } from '../utils/format';

interface CartItem {
  key: string;
  product: Product;
  variant_id: string | null;
  variant_name: string | null;
  unit_price: number;
  qty: number;
  addon_ids: string[];
  addon_names: string[];
  addon_sum: number;
  note: string;
}

interface PosTerminalViewProps {
  state: RestaurantState;
  branch: Branch;
  preselectedTableId: string | null;
  onMutate: (url: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<unknown>;
  onOrderPlaced: (orderId: string) => void;
}

function getSpecialInstructionPlaceholder(prod: Product): string {
  const n = prod.name.toLowerCase();
  if (n.includes('espresso') || n.includes('coffee') || prod.category_id === 'cat-coffee') {
    return 'e.g. extra hot, less water, sugar on side';
  }
  if (n.includes('lassi') || prod.kitchen_station === 'Beverage') {
    return 'e.g. less ice, low sugar, extra mint';
  }
  if (n.includes('brownie') || n.includes('lava')) {
    return 'e.g. warm up before serving, ice cream on side';
  }
  if (n.includes('cookie') || n.includes('bar')) {
    return 'e.g. pack individually, warm slightly';
  }
  if (n.includes('cake') || n.includes('cupcake') || n.includes('muffin') || prod.category_id === 'cat-sweet') {
    return 'e.g. add birthday candle, pack in separate box';
  }
  if (n.includes('teriyaki')) {
    return 'e.g. extra teriyaki glaze, dressing on side';
  }
  if (n.includes('tom yum')) {
    return 'e.g. mild spice, no coriander, extra lime';
  }
  if (n.includes('prawn')) {
    return 'e.g. less dry chili, extra spring onion, mild spice';
  }
  if (n.includes('steak') || n.includes('harissa') || n.includes('sriracha') || n.includes('korean')) {
    return 'e.g. mild spice, sauce on side, well cooked veggies';
  }
  if (n.includes('katsu') || n.includes('scaloppine')) {
    return 'e.g. extra crispy, katsu/lemon sauce on side';
  }
  if (n.includes('bbq') || n.includes('mexican')) {
    return 'e.g. light sauce, crispy fries, no salad dressing';
  }
  if (n.includes('dory') || n.includes('fish')) {
    return 'e.g. well seared, extra lemon, garlic butter on side';
  }
  if (n.includes('burger')) {
    return 'e.g. no onion, extra crispy, light chipotle';
  }
  if (n.includes('biryani') || n.includes('tehari')) {
    return 'e.g. chest piece, less oil, extra green chili';
  }
  if (prod.kitchen_station === 'Grill') {
    return 'e.g. well done, sauce on side, mild spice';
  }
  if (prod.kitchen_station === 'Dessert') {
    return 'e.g. serve chilled or pack separately';
  }
  return 'e.g. mild spice, no garlic, sauce on side';
}

export const PosTerminalView: React.FC<PosTerminalViewProps> = ({
  state,
  branch,
  preselectedTableId,
  onMutate,
  onOrderPlaced,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [orderType, setOrderType] = useState<OrderType>(preselectedTableId ? 'dine_in' : 'dine_in');
  const [tableId, setTableId] = useState<string>(
    preselectedTableId || state.tables.find((t) => t.branch_id === branch.id && t.status === 'available')?.id || ''
  );
  const [customerId, setCustomerId] = useState<string>('');
  const [customerQuery, setCustomerQuery] = useState<string>('');
  const [newCustomerName, setNewCustomerName] = useState<string>('');
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState<boolean>(false);
  const [savingCustomer, setSavingCustomer] = useState<boolean>(false);
  const customerBoxRef = useRef<HTMLDivElement | null>(null);
  const [couponCode, setCouponCode] = useState<string>('');
  const [discountInput, setDiscountInput] = useState<string>('0');
  const [orderNote, setOrderNote] = useState('');
  const [priority, setPriority] = useState<'normal' | 'rush'>('normal');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Customizer modal state
  const [customizingProduct, setCustomizingProduct] = useState<Product | null>(null);
  const [chosenVariantId, setChosenVariantId] = useState<string | null>(null);
  const [chosenAddonIds, setChosenAddonIds] = useState<string[]>([]);
  const [itemNote, setItemNote] = useState('');

  useEffect(() => {
    if (!customerDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (customerBoxRef.current && !customerBoxRef.current.contains(e.target as Node)) {
        setCustomerDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [customerDropdownOpen]);

  const selectedCustomer = state.customers.find((c) => c.id === customerId) || null;
  const normalizedCustomerQuery = normalizeMobile(customerQuery);
  const rawCustomerDigits = customerQuery.replace(/\D/g, '');
  const trimmedCustomerQuery = customerQuery.trim().toLowerCase();

  const matchedCustomers = useMemo(() => {
    if (!trimmedCustomerQuery) return state.customers.slice(0, 6);
    return state.customers.filter((c) => {
      const cNorm = normalizeMobile(c.phone);
      const cDigits = c.phone.replace(/\D/g, '');
      return (
        (normalizedCustomerQuery.length > 0 && cNorm.includes(normalizedCustomerQuery)) ||
        (rawCustomerDigits.length > 0 && cDigits.includes(rawCustomerDigits)) ||
        c.name.toLowerCase().includes(trimmedCustomerQuery)
      );
    });
  }, [state.customers, trimmedCustomerQuery, normalizedCustomerQuery, rawCustomerDigits]);

  const exactPhoneMatch = useMemo(() => {
    if (normalizedCustomerQuery.length < 6) return null;
    return state.customers.find((c) => normalizeMobile(c.phone) === normalizedCustomerQuery) || null;
  }, [state.customers, normalizedCustomerQuery]);

  const isNewMobileQuery = normalizedCustomerQuery.length >= 6 && !exactPhoneMatch;

  const handleSelectCustomer = (c: Customer) => {
    setCustomerId(c.id);
    setCustomerQuery('');
    setNewCustomerName('');
    setCustomerDropdownOpen(false);
  };

  const handleSaveNewCustomer = async () => {
    if (!isNewMobileQuery || savingCustomer) return;
    setSavingCustomer(true);
    try {
      const saved = (await onMutate('/api/customers', 'POST', {
        branch_id: branch.id,
        phone: customerQuery.trim(),
        name: newCustomerName.trim() || undefined,
      })) as Customer;
      setCustomerId(saved.id);
      setCustomerQuery('');
      setNewCustomerName('');
      setCustomerDropdownOpen(false);
      setFeedback(`Customer saved: ${saved.name} (${saved.phone})`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to save customer');
    } finally {
      setSavingCustomer(false);
    }
  };

  const branchTables = state.tables.filter((t) => t.branch_id === branch.id);
  const draftOrders = state.orders.filter(
    (o) => o.branch_id === branch.id && o.status === 'draft' && !o.deleted_at
  );

  const filteredProducts = useMemo(() => {
    return state.products.filter((p) => {
      if (selectedCategory !== 'all' && p.category_id !== selectedCategory) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [state.products, selectedCategory, search]);

  const openProductModal = (prod: Product) => {
    const unpriced = prod.base_price <= 0 && prod.variants.length === 0;
    if (!prod.is_available || unpriced) return;
    if (prod.variants.length === 0 && prod.addons.length === 0) {
      addToCart(prod, null, null, prod.base_price, [], '');
      return;
    }
    setCustomizingProduct(prod);
    setChosenVariantId(prod.variants[0]?.id || null);
    setChosenAddonIds([]);
    setItemNote('');
  };

  const addToCart = (
    product: Product,
    variant_id: string | null,
    variant_name: string | null,
    unit_price: number,
    addon_ids: string[],
    note: string
  ) => {
    const selectedAddons = product.addons.filter((a) => addon_ids.includes(a.id));
    const addon_sum = selectedAddons.reduce((s, a) => s + a.price, 0);
    const addon_names = selectedAddons.map((a) => a.name);
    const key = `${product.id}__${variant_id || 'base'}__${addon_ids.slice().sort().join(',')}__${note.trim()}`;

    setCart((prev) => {
      const idx = prev.findIndex((c) => c.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + 1 };
        return next;
      }
      return [
        ...prev,
        {
          key,
          product,
          variant_id,
          variant_name,
          unit_price,
          qty: 1,
          addon_ids,
          addon_names,
          addon_sum,
          note: note.trim(),
        },
      ];
    });
  };

  const confirmCustomize = () => {
    if (!customizingProduct) return;
    const variant = customizingProduct.variants.find((v) => v.id === chosenVariantId) || null;
    addToCart(
      customizingProduct,
      variant ? variant.id : null,
      variant ? variant.name : null,
      variant ? variant.price : customizingProduct.base_price,
      chosenAddonIds,
      itemNote
    );
    setCustomizingProduct(null);
  };

  const updateQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.key === key ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0)
    );
  };

  const updateItemNote = (key: string, note: string) => {
    setCart((prev) => prev.map((c) => (c.key === key ? { ...c, note } : c)));
  };

  const subtotal = cart.reduce((s, c) => s + (c.unit_price + c.addon_sum) * c.qty, 0);
  const matchedCoupon = state.coupons?.find(
    (c) => c.is_active && c.code.toUpperCase() === couponCode.trim().toUpperCase() && subtotal >= c.min_order
  );
  const couponDiscount = matchedCoupon
    ? matchedCoupon.discount_type === 'percent'
      ? Math.round((subtotal * matchedCoupon.discount_value) / 100)
      : matchedCoupon.discount_value
    : 0;
  const discount = Math.min(subtotal, Math.max(0, (Number(discountInput) || 0) + couponDiscount));
  const net = Math.max(0, subtotal - discount);
  const serviceRate = orderType === 'dine_in' ? branch.service_charge_rate : 0;
  const vat = branch.vat_inclusive
    ? net - net / (1 + branch.vat_rate / 100)
    : (net * branch.vat_rate) / 100;
  const serviceCharge = (net * serviceRate) / 100;
  const total = branch.vat_inclusive ? net + serviceCharge : net + vat + serviceCharge;

  // Preview BOM ingredients that will auto-minus upon sale
  const bomDeductions = useMemo(() => {
    const map = new Map<string, { name: string; unit: string; qty: number }>();
    for (const c of cart) {
      for (const rec of c.product.recipe_items) {
        const ing = state.ingredients.find((i) => i.id === rec.ingredient_id);
        if (!ing) continue;
        const prev = map.get(ing.id) || { name: ing.name, unit: ing.unit, qty: 0 };
        prev.qty = Math.round((prev.qty + rec.qty * c.qty) * 100) / 100;
        map.set(ing.id, prev);
      }
    }
    return Array.from(map.values());
  }, [cart, state.ingredients]);

  const submitOrder = async (mode: 'placed' | 'draft') => {
    if (cart.length === 0) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const cust =
        state.customers.find((c) => c.id === customerId) || exactPhoneMatch || null;
      const shouldAutoSavePhone = !cust && isNewMobileQuery;
      const created = (await onMutate('/api/orders', 'POST', {
        branch_id: branch.id,
        type: orderType,
        table_id: orderType === 'dine_in' ? tableId || null : null,
        customer_id: cust?.id || null,
        customer_name: cust?.name || (shouldAutoSavePhone ? newCustomerName.trim() || null : null),
        customer_phone: shouldAutoSavePhone ? customerQuery.trim() : null,
        discount,
        note: matchedCoupon ? `${orderNote ? orderNote + ' · ' : ''}Coupon: ${matchedCoupon.code}` : orderNote,
        priority,
        status: mode,
        items: cart.map((c) => ({
          product_id: c.product.id,
          variant_id: c.variant_id,
          qty: c.qty,
          addon_ids: c.addon_ids,
          note: c.note,
        })),
      })) as { id: string; order_no: string };

      setCart([]);
      setCouponCode('');
      setDiscountInput('0');
      setOrderNote('');
      if (shouldAutoSavePhone) {
        setCustomerQuery('');
        setNewCustomerName('');
        setCustomerDropdownOpen(false);
      }
      setFeedback(
        mode === 'draft'
          ? `Order ${created.order_no} held as draft.`
          : shouldAutoSavePhone
          ? `Order ${created.order_no} placed · New customer saved & BOM stock deducted.`
          : `Order ${created.order_no} placed · KOT dispatched & BOM stock deducted.`
      );
      if (mode === 'placed') {
        onOrderPlaced(created.id);
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to submit order');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Menu Catalog */}
      <div className="xl:col-span-8 space-y-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search dishes, SKU, or ingredients..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-md focus:outline-none focus:border-slate-400"
              />
            </div>

            {draftOrders.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Held Drafts:</span>
                {draftOrders.slice(0, 2).map((d) => (
                  <button
                    key={d.id}
                    onClick={() => onMutate(`/api/orders/${d.id}/resume`, 'POST')}
                    className="text-xs font-mono font-medium px-2.5 py-1.5 border border-amber-300 bg-amber-50 text-amber-800 rounded-md hover:bg-amber-100 cursor-pointer"
                  >
                    Resume {d.order_no.slice(-4)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Category Filter Tabs */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            <button
              onClick={() => setSelectedCategory('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Items
            </button>
            {state.categories.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  selectedCategory === cat.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </div>

        {/* Product Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredProducts.map((prod) => {
            const unpriced = prod.base_price <= 0 && prod.variants.length === 0;
            const disabled = !prod.is_available || unpriced;
            return (
              <button
                key={prod.id}
                onClick={() => openProductModal(prod)}
                disabled={disabled}
                className={`text-left bg-white border border-slate-200 rounded-lg overflow-hidden transition-colors flex flex-col justify-between ${
                  !disabled
                    ? 'hover:border-slate-400 cursor-pointer'
                    : 'opacity-55 cursor-not-allowed'
                }`}
              >
                <div className="p-4">
                  <div className="text-[11px] font-mono text-slate-400">
                    {prod.kitchen_station} · {prod.sku}
                  </div>
                  <h3 className="font-semibold text-sm text-slate-900 mt-1 leading-snug">
                    {prod.name}
                  </h3>
                  <p className="text-xs text-slate-500 mt-1 line-clamp-2">{prod.description}</p>
                </div>
                <div className="px-4 py-2.5 flex items-center justify-between border-t border-slate-100 bg-slate-50/40">
                  <span className="font-mono font-bold text-sm tabular-nums text-slate-900">
                    {unpriced || prod.price_type === 'N/A' ? (
                      <span className="text-amber-700">Price N/A</span>
                    ) : prod.price_type === 'From' ? (
                      <>
                        <span className="text-[11px] font-normal text-slate-500 mr-1">From</span>
                        {formatMoney(prod.base_price, branch.currency)}
                      </>
                    ) : (
                      formatMoney(prod.base_price, branch.currency)
                    )}
                  </span>
                  <span className="text-xs font-medium text-slate-600">
                    {unpriced
                      ? 'Set Price in Menu'
                      : !prod.is_available
                      ? 'Unavailable'
                      : prod.variants.length > 0
                      ? `${prod.variants.length} options`
                      : 'Add +'}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right: Ticket Builder */}
      <div className="xl:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4 sticky top-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 className="text-base font-semibold text-slate-900">Active Ticket</h2>
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
            {(['normal', 'rush'] as const).map((p) => (
              <button
                key={p}
                onClick={() => setPriority(p)}
                className={`px-2.5 py-1 text-xs font-medium rounded capitalize cursor-pointer ${
                  priority === p
                    ? p === 'rush'
                      ? 'bg-red-600 text-white'
                      : 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        {/* Order Type Selector */}
        <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
          {(
            [
              { id: 'dine_in', label: 'Dine-In' },
              { id: 'takeaway', label: 'Takeaway' },
              { id: 'delivery', label: 'Delivery' },
              { id: 'online', label: 'Online' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setOrderType(t.id)}
              className={`py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                orderType === t.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          {orderType === 'dine_in' && (
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Table</label>
              <select
                value={tableId}
                onChange={(e) => setTableId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
              >
                <option value="">Select Table</option>
                {branchTables.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.number} ({t.status.replace('_', ' ')})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div ref={customerBoxRef} className={`relative ${orderType === 'dine_in' ? '' : 'col-span-2'}`}>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Customer (Mobile Search)
            </label>
            {selectedCustomer ? (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs border border-slate-300 bg-slate-50 rounded-md">
                <div className="min-w-0 truncate">
                  <div className="font-semibold text-slate-900 truncate">{selectedCustomer.name}</div>
                  <div className="text-[10px] font-mono text-slate-500 truncate">
                    {selectedCustomer.phone} · {selectedCustomer.membership_level}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCustomerId('');
                    setCustomerQuery('');
                    setNewCustomerName('');
                  }}
                  className="p-0.5 text-slate-400 hover:text-slate-800 cursor-pointer shrink-0"
                  title="Change customer"
                  aria-label="Clear selected customer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div>
                <div className="relative">
                  <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={customerQuery}
                    onFocus={() => setCustomerDropdownOpen(true)}
                    onChange={(e) => {
                      setCustomerQuery(e.target.value);
                      setCustomerDropdownOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setCustomerDropdownOpen(false);
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        if (exactPhoneMatch) {
                          handleSelectCustomer(exactPhoneMatch);
                        } else if (matchedCustomers.length === 1 && trimmedCustomerQuery) {
                          handleSelectCustomer(matchedCustomers[0]);
                        } else if (isNewMobileQuery) {
                          handleSaveNewCustomer();
                        }
                      }
                    }}
                    placeholder="Mobile # or name (Walk-in)"
                    className="w-full pl-8 pr-7 py-1.5 text-xs border border-slate-200 rounded-md focus:outline-none focus:border-slate-400"
                  />
                  {customerQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerQuery('');
                        setNewCustomerName('');
                      }}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      aria-label="Clear mobile search"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {customerDropdownOpen && (
                  <div className="absolute right-0 left-0 mt-1 bg-white border border-slate-200 rounded-md shadow-lg z-30 max-h-64 overflow-y-auto min-w-[230px]">
                    {matchedCustomers.length > 0 && (
                      <div className="divide-y divide-slate-100">
                        {matchedCustomers.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => handleSelectCustomer(c)}
                            className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 truncate">{c.name}</div>
                              <div className="font-mono text-[11px] text-slate-500">{c.phone}</div>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="inline-block px-1.5 py-0.5 text-[10px] font-semibold border border-slate-200 rounded text-slate-700">
                                {c.membership_level}
                              </span>
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                {c.total_orders} orders
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    {isNewMobileQuery && (
                      <div className="p-2.5 bg-slate-50 border-t border-slate-200 space-y-2">
                        <div className="text-[11px] font-medium text-slate-700">
                          New number: <span className="font-mono font-semibold">{customerQuery.trim()}</span>
                        </div>
                        <input
                          type="text"
                          value={newCustomerName}
                          onChange={(e) => setNewCustomerName(e.target.value)}
                          placeholder="Guest name (optional)"
                          className="w-full px-2 py-1 text-xs border border-slate-200 rounded bg-white"
                        />
                        <button
                          type="button"
                          onClick={handleSaveNewCustomer}
                          disabled={savingCustomer}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          {savingCustomer ? 'Saving...' : 'Save & Select Customer'}
                        </button>
                      </div>
                    )}

                    {matchedCustomers.length === 0 && !isNewMobileQuery && (
                      <div className="px-3 py-2.5 text-[11px] text-slate-400">
                        {trimmedCustomerQuery
                          ? 'Type at least 6 digits to save a new mobile number.'
                          : 'No saved customers yet.'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Cart Items */}
        <div className="border-t border-b border-slate-100 py-3 max-h-64 overflow-y-auto space-y-3">
          {cart.length === 0 ? (
            <div className="text-xs text-slate-400 text-center py-8">
              Select dishes from the menu to build a KOT order.
            </div>
          ) : (
            cart.map((item) => (
              <div key={item.key} className="flex items-start justify-between gap-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-slate-900 leading-tight">
                    {item.product.name}
                  </div>
                  {(item.variant_name || item.addon_names.length > 0 || item.note) && (
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {[
                        item.variant_name,
                        ...item.addon_names,
                        item.note ? `"${item.note}"` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                  <div className="flex items-center gap-2 mt-1.5">
                    <button
                      onClick={() => updateQty(item.key, -1)}
                      className="w-6 h-6 inline-flex items-center justify-center border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="font-mono text-xs font-semibold tabular-nums w-5 text-center">
                      {item.qty}
                    </span>
                    <button
                      onClick={() => updateQty(item.key, 1)}
                      className="w-6 h-6 inline-flex items-center justify-center border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => updateQty(item.key, -item.qty)}
                      className="text-slate-400 hover:text-red-600 ml-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <input
                    value={item.note}
                    onChange={(e) => updateItemNote(item.key, e.target.value)}
                    placeholder={getSpecialInstructionPlaceholder(item.product)}
                    aria-label={`Special instruction for ${item.product.name}`}
                    className="mt-1.5 w-full px-2 py-1 text-[11px] border border-slate-200 rounded bg-slate-50/70 focus:bg-white focus:outline-none focus:border-slate-400"
                  />
                </div>
                <div className="font-mono text-xs font-semibold tabular-nums text-slate-900 shrink-0">
                  {formatMoney((item.unit_price + item.addon_sum) * item.qty, branch.currency)}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Discount, Promo Coupon & Note */}
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Discount ({branch.currency})
            </label>
            <input
              type="number"
              min="0"
              value={discountInput}
              onChange={(e) => setDiscountInput(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Promo Code</label>
            <input
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              placeholder="WELCOME10"
              className="w-full px-2.5 py-1.5 text-xs font-mono uppercase border border-slate-200 rounded-md"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">Kitchen Note</label>
            <input
              value={orderNote}
              onChange={(e) => setOrderNote(e.target.value)}
              placeholder={
                cart.length > 0
                  ? getSpecialInstructionPlaceholder(cart[0].product)
                  : orderType === 'takeaway' || orderType === 'delivery'
                  ? 'e.g. pack cutlery separately'
                  : 'e.g. serve starters first'
              }
              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
            />
          </div>
        </div>

        {bomDeductions.length > 0 && (
          <div className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2 text-[11px] text-slate-600">
            <span className="font-semibold text-slate-800">Auto-BOM Stock Minus: </span>
            {bomDeductions.map((d) => `${d.name} (-${d.qty}${d.unit})`).join(', ')}
          </div>
        )}

        {/* Totals */}
        <div className="space-y-1.5 text-xs border-t border-slate-100 pt-3">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal</span>
            <span className="font-mono tabular-nums">{formatMoney(subtotal, branch.currency)}</span>
          </div>
          {discount > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>Discount</span>
              <span className="font-mono tabular-nums">-{formatMoney(discount, branch.currency)}</span>
            </div>
          )}
          <div className="flex justify-between text-slate-600">
            <span>VAT ({branch.vat_rate}% {branch.vat_inclusive ? 'Incl.' : 'Excl.'})</span>
            <span className="font-mono tabular-nums">{formatMoney(vat, branch.currency)}</span>
          </div>
          {serviceRate > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Service Charge ({serviceRate}%)</span>
              <span className="font-mono tabular-nums">
                {formatMoney(serviceCharge, branch.currency)}
              </span>
            </div>
          )}
          <div className="flex justify-between text-sm font-bold text-slate-900 pt-2 border-t border-slate-200">
            <span>Payable Total</span>
            <span className="font-mono tabular-nums">{formatMoney(total, branch.currency)}</span>
          </div>
        </div>

        {feedback && (
          <div className="text-xs px-3 py-2 rounded bg-slate-100 text-slate-800">{feedback}</div>
        )}

        <div className="grid grid-cols-3 gap-2">
          <button
            onClick={() => submitOrder('draft')}
            disabled={cart.length === 0 || submitting}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium border border-slate-300 text-slate-700 rounded-md hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            <PauseCircle className="w-3.5 h-3.5" />
            Hold
          </button>
          <button
            onClick={() => submitOrder('placed')}
            disabled={cart.length === 0 || submitting}
            className="col-span-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            {submitting ? 'Dispatching...' : 'Place Order & Send KOT'}
          </button>
        </div>
      </div>

      {/* Product Variant / Add-on Modal */}
      {customizingProduct && (
        <div
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setCustomizingProduct(null);
            }
          }}
          className="fixed inset-0 z-50 bg-slate-950/40 flex items-center justify-center p-4"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">{customizingProduct.name}</h3>
                <p className="text-xs text-slate-500 mt-0.5">{customizingProduct.description}</p>
              </div>
              <button
                onClick={() => setCustomizingProduct(null)}
                className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            {customizingProduct.variants.length > 0 && (
              <div>
                <div className="text-xs font-medium text-slate-700 mb-2">Select Portion / Variant</div>
                <div className="grid grid-cols-2 gap-2">
                  {customizingProduct.variants.map((v) => (
                    <button
                      key={v.id}
                      onClick={() => setChosenVariantId(v.id)}
                      className={`p-2.5 text-left rounded-md border text-xs cursor-pointer ${
                        chosenVariantId === v.id
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-medium">{v.name}</div>
                      <div className="font-mono mt-0.5 opacity-85">
                        {formatMoney(v.price, branch.currency)}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {customizingProduct.addons.length > 0 && (
              <div>
                <div className="text-xs font-medium text-slate-700 mb-2">Optional Add-ons</div>
                <div className="space-y-1.5">
                  {customizingProduct.addons.map((a) => {
                    const active = chosenAddonIds.includes(a.id);
                    return (
                      <label
                        key={a.id}
                        className="flex items-center justify-between p-2 border border-slate-200 rounded-md text-xs cursor-pointer hover:bg-slate-50"
                      >
                        <span className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={() =>
                              setChosenAddonIds((prev) =>
                                active ? prev.filter((id) => id !== a.id) : [...prev, a.id]
                              )
                            }
                          />
                          <span className="font-medium text-slate-800">{a.name}</span>
                        </span>
                        <span className="font-mono text-slate-600">
                          +{formatMoney(a.price, branch.currency)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Special Instruction
              </label>
              <input
                value={itemNote}
                onChange={(e) => setItemNote(e.target.value)}
                placeholder={getSpecialInstructionPlaceholder(customizingProduct)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-md"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setCustomizingProduct(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-200 rounded-md text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={confirmCustomize}
                className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Add to Ticket
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
