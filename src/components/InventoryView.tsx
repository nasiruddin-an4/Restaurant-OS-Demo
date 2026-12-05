import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Check,
  Mail,
  PackagePlus,
  ShoppingCart,
  Trash,
} from 'lucide-react';
import { Branch, Ingredient, RestaurantState } from '../types/restaurant';
import { formatMoney, formatTimeAgo } from '../utils/format';

interface InventoryViewProps {
  state: RestaurantState;
  branch: Branch;
  onMutate: (url: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<unknown>;
  focusedIngredientId?: string | null;
  onClearFocus?: () => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  state,
  branch,
  onMutate,
  focusedIngredientId = null,
  onClearFocus,
}) => {
  const [subTab, setSubTab] = useState<'stock' | 'ledger' | 'suppliers' | 'emails'>('stock');
  const [notice, setNotice] = useState<string | null>(null);

  // Manager Direct Purchase Stock-In (+)
  const [buyIngId, setBuyIngId] = useState(state.ingredients[0]?.id || '__new__');
  const [newIngName, setNewIngName] = useState('');
  const [newIngUnit, setNewIngUnit] = useState<Ingredient['unit']>('g');
  const [newIngMin, setNewIngMin] = useState('200');
  const [buySupplierId, setBuySupplierId] = useState(state.suppliers[0]?.id || '');
  const [buyQty, setBuyQty] = useState('500');
  const [buyUnitCost, setBuyUnitCost] = useState(
    String(state.ingredients[0]?.cost_price ?? 0.5)
  );
  const [buyPayMode, setBuyPayMode] = useState<'credit' | 'cash_drawer' | 'bank'>('credit');
  const [buyNote, setBuyNote] = useState('');

  // Adjustment / Wastage form (+/-)
  const [adjIngId, setAdjIngId] = useState(state.ingredients[0]?.id || '');
  const [adjType, setAdjType] = useState<'adjustment' | 'wastage'>('wastage');
  const [adjQty, setAdjQty] = useState('-10');
  const [adjNote, setAdjNote] = useState('');

  // Purchase Order form
  const [poSupplierId, setPoSupplierId] = useState(state.suppliers[0]?.id || '');
  const [poIngId, setPoIngId] = useState(state.ingredients[0]?.id || '');
  const [poQty, setPoQty] = useState('1000');

  useEffect(() => {
    if (!focusedIngredientId) return;
    const ing = state.ingredients.find((i) => i.id === focusedIngredientId);
    if (ing) {
      setSubTab('stock');
      setBuyIngId(ing.id);
      setBuyUnitCost(String(ing.cost_price));
      setAdjIngId(ing.id);
      setPoIngId(ing.id);
    }
  }, [focusedIngredientId, state.ingredients]);

  const focusedIng = focusedIngredientId
    ? state.ingredients.find((i) => i.id === focusedIngredientId) || null
    : null;

  const selectedBuyIng =
    buyIngId !== '__new__'
      ? state.ingredients.find((i) => i.id === buyIngId) || null
      : null;
  const buyPrevStock = selectedBuyIng ? selectedBuyIng.current_stock : 0;
  const buyQtyNum = Math.max(0, Number(buyQty) || 0);
  const buyNewStock = Math.round((buyPrevStock + buyQtyNum) * 100) / 100;
  const buyTotalCost = Math.round(buyQtyNum * (Number(buyUnitCost) || 0) * 100) / 100;

  const selectedAdjIng = state.ingredients.find((i) => i.id === adjIngId) || null;
  const adjRawNum = Number(adjQty) || 0;
  const adjEffectiveDelta = adjType === 'wastage' ? -Math.abs(adjRawNum) : adjRawNum;
  const adjPrevStock = selectedAdjIng ? selectedAdjIng.current_stock : 0;
  const adjNewStock = Math.max(0, Math.round((adjPrevStock + adjEffectiveDelta) * 100) / 100);

  const handlePurchaseIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (buyQtyNum <= 0) return;
    const res = (await onMutate('/api/inventory/purchase-in', 'POST', {
      branch_id: branch.id,
      ingredient_id: buyIngId,
      new_ingredient_name: buyIngId === '__new__' ? newIngName : undefined,
      unit: newIngUnit,
      min_stock: Number(newIngMin) || 100,
      supplier_id: buySupplierId,
      qty_bought: buyQtyNum,
      unit_cost: Number(buyUnitCost) || 0,
      payment_mode: buyPayMode,
      note: buyNote,
    })) as { ingredient: Ingredient; previousStock: number; newStock: number };

    setNotice(
      `Purchased +${buyQtyNum} ${res.ingredient.unit} ${res.ingredient.name} (${res.previousStock} → ${res.newStock} ${res.ingredient.unit}).`
    );
    setNewIngName('');
    setBuyNote('');
    if (buyIngId === '__new__') {
      setBuyIngId(res.ingredient.id);
    }
    window.setTimeout(() => setNotice(null), 4000);
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = Number(adjQty);
    if (!q || !adjIngId) return;
    await onMutate('/api/inventory/adjust', 'POST', {
      ingredient_id: adjIngId,
      type: adjType,
      qty_change: adjType === 'wastage' ? -Math.abs(q) : q,
      note: adjNote || (adjType === 'wastage' ? 'Kitchen wastage' : 'Manual stock count audit'),
    });
    setAdjNote('');
    setNotice('Stock adjustment posted to inventory ledger.');
    window.setTimeout(() => setNotice(null), 3500);
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    await onMutate('/api/purchases', 'POST', {
      branch_id: branch.id,
      supplier_id: poSupplierId,
      ingredient_id: poIngId,
      qty: Number(poQty) || 100,
    });
  };

  const handleTestLowStockEmail = async (ingredientId?: string) => {
    await onMutate('/api/inventory/test-low-stock-email', 'POST', {
      ingredient_id: ingredientId,
    });
    setSubTab('emails');
    setNotice('Low-stock alert email dispatched to Branch Manager & Super Admin.');
    window.setTimeout(() => setNotice(null), 4000);
  };

  const totalValuation = state.ingredients.reduce(
    (s, i) => s + i.current_stock * i.cost_price,
    0
  );

  const lowStockCount = state.ingredients.filter((i) => i.current_stock <= i.min_stock).length;

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {(
            [
              { id: 'stock', label: `Stock & Manager Purchase (${state.ingredients.length})` },
              { id: 'ledger', label: `Inventory Ledger (${state.inventory_ledger.length})` },
              { id: 'suppliers', label: 'Suppliers & POs' },
              { id: 'emails', label: `Low-Stock Emails (${state.email_alerts.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                subTab === t.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-4 text-xs">
          {lowStockCount > 0 && (
            <span className="font-mono font-semibold text-red-600">
              {lowStockCount} Low-Stock Item{lowStockCount === 1 ? '' : 's'}
            </span>
          )}
          <div className="text-slate-500">
            Stock Valuation:{' '}
            <span className="font-mono font-bold text-slate-900 tabular-nums">
              {formatMoney(totalValuation, branch.currency)}
            </span>
          </div>
        </div>
      </div>

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs px-4 py-2.5 rounded-lg">
          {notice}
        </div>
      )}

      {focusedIng && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5 flex items-center justify-between text-xs text-amber-900">
          <span>
            Showing stock details for <strong>{focusedIng.name}</strong> ({focusedIng.current_stock}{' '}
            {focusedIng.unit} on hand · min {focusedIng.min_stock} {focusedIng.unit})
          </span>
          {onClearFocus && (
            <button
              type="button"
              onClick={onClearFocus}
              className="font-semibold hover:underline cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {subTab === 'stock' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Stock On-Hand Table */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg overflow-x-auto">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  Live Ingredient &amp; Product Stock
                </div>
                <div className="text-xs text-slate-500">
                  Auto-adds on Manager purchase and auto-minuses on POS sale via Recipe BOM.
                </div>
              </div>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                  <th className="text-left px-4 py-3 font-medium">Ingredient / Product</th>
                  <th className="text-left px-4 py-3 font-medium">Supplier</th>
                  <th className="text-right px-4 py-3 font-medium">Avg Cost</th>
                  <th className="text-right px-4 py-3 font-medium">Min Level</th>
                  <th className="text-right px-4 py-3 font-medium">On Hand</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.ingredients.map((ing) => {
                  const low = ing.current_stock <= ing.min_stock;
                  const isFocused = focusedIngredientId === ing.id;
                  return (
                    <tr
                      key={ing.id}
                      onClick={() => {
                        setBuyIngId(ing.id);
                        setBuyUnitCost(String(ing.cost_price));
                        setAdjIngId(ing.id);
                      }}
                      className={`hover:bg-slate-50/70 cursor-pointer ${
                        isFocused ? 'bg-amber-50/70' : ''
                      }`}
                    >
                      <td className="px-4 py-3 font-medium text-slate-900">
                        <div className="flex items-center gap-1.5">
                          {low && <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />}
                          <span>{ing.name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">{ing.supplier_name}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-600">
                        {formatMoney(ing.cost_price, branch.currency)}/{ing.unit}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-500">
                        {ing.min_stock} {ing.unit}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                          low ? 'text-red-600' : 'text-slate-900'
                        }`}
                      >
                        {ing.current_stock} {ing.unit}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Right Column: Manager Direct Purchase (+) & Adjustment (+/-) */}
          <div className="lg:col-span-5 space-y-5">
            {/* Manager Buy & Input Stock (+) */}
            <form
              onSubmit={handlePurchaseIn}
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-3.5"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <ShoppingCart className="w-4 h-4 text-emerald-700" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Manager Purchase Stock-In (+)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Input purchased qty to auto-add with previous stock &amp; update cost.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Product / Ingredient
                </label>
                <select
                  value={buyIngId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setBuyIngId(id);
                    const found = state.ingredients.find((i) => i.id === id);
                    if (found) setBuyUnitCost(String(found.cost_price));
                  }}
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
                >
                  {state.ingredients.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} (Prev: {i.current_stock} {i.unit})
                    </option>
                  ))}
                  <option value="__new__">+ Add New Ingredient / Product</option>
                </select>
              </div>

              {buyIngId === '__new__' && (
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-3 sm:col-span-1">
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Product Name
                    </label>
                    <input
                      value={newIngName}
                      onChange={(e) => setNewIngName(e.target.value)}
                      placeholder="e.g. Mozzarella"
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Unit
                    </label>
                    <select
                      value={newIngUnit}
                      onChange={(e) => setNewIngUnit(e.target.value as Ingredient['unit'])}
                      className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-md"
                    >
                      <option value="g">g</option>
                      <option value="kg">kg</option>
                      <option value="ml">ml</option>
                      <option value="L">L</option>
                      <option value="pcs">pcs</option>
                      <option value="slice">slice</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Min Alert
                    </label>
                    <input
                      type="number"
                      value={newIngMin}
                      onChange={(e) => setNewIngMin(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Bought Qty ({selectedBuyIng?.unit || newIngUnit})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={buyQty}
                    onChange={(e) => setBuyQty(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-md"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Unit Cost ({branch.currency}/{selectedBuyIng?.unit || newIngUnit})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={buyUnitCost}
                    onChange={(e) => setBuyUnitCost(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-md"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Supplier</label>
                  <select
                    value={buySupplierId}
                    onChange={(e) => setBuySupplierId(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                  >
                    {state.suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Payment Mode
                  </label>
                  <select
                    value={buyPayMode}
                    onChange={(e) => setBuyPayMode(e.target.value as typeof buyPayMode)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md"
                  >
                    <option value="credit">Supplier Credit (Due)</option>
                    <option value="cash_drawer">Cash Drawer</option>
                    <option value="bank">Bank / Transfer</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Challan / Market Note
                </label>
                <input
                  value={buyNote}
                  onChange={(e) => setBuyNote(e.target.value)}
                  placeholder="e.g. Morning bazar invoice #402"
                  className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-md"
                />
              </div>

              {/* Live Previous + Bought Calculation Preview */}
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-xs space-y-1">
                <div className="flex justify-between text-slate-600">
                  <span>Auto Stock Calculation:</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {buyPrevStock} + {buyQtyNum} ={' '}
                    <span className="text-emerald-700">
                      {buyNewStock} {selectedBuyIng?.unit || newIngUnit}
                    </span>
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Purchase Total:</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatMoney(buyTotalCost, branch.currency)}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2 text-xs font-semibold bg-emerald-700 text-white rounded-md hover:bg-emerald-800 cursor-pointer"
              >
                Add Purchase to Inventory (+)
              </button>
            </form>

            {/* Wastage / Manual Plus-Minus Adjustment */}
            <form
              onSubmit={handleAdjust}
              className="bg-white border border-slate-200 rounded-lg p-5 space-y-3.5"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <Trash className="w-4 h-4 text-slate-500" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Wastage or Stock Adjustment (+/-)
                </h3>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Ingredient</label>
                <select
                  value={adjIngId}
                  onChange={(e) => setAdjIngId(e.target.value)}
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
                >
                  {state.ingredients.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({i.current_stock} {i.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Entry Type</label>
                  <select
                    value={adjType}
                    onChange={(e) => setAdjType(e.target.value as 'adjustment' | 'wastage')}
                    className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-md"
                  >
                    <option value="wastage">Wastage (-)</option>
                    <option value="adjustment">Audit Adjust (+/-)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Quantity</label>
                  <input
                    type="number"
                    value={adjQty}
                    onChange={(e) => setAdjQty(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-md"
                  />
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-md px-3 py-2 flex justify-between text-xs">
                <span className="text-slate-600">Resulting Balance:</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {adjPrevStock} {adjEffectiveDelta >= 0 ? '+' : ''}
                  {adjEffectiveDelta} = {adjNewStock} {selectedAdjIng?.unit || ''}
                </span>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Reason / Note</label>
                <input
                  value={adjNote}
                  onChange={(e) => setAdjNote(e.target.value)}
                  placeholder="e.g. Spoilage or chiller audit"
                  className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Post Ledger Adjustment
              </button>
            </form>
          </div>
        </div>
      )}

      {subTab === 'ledger' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                <th className="text-left px-4 py-3 font-medium">When</th>
                <th className="text-left px-4 py-3 font-medium">Ingredient</th>
                <th className="text-left px-4 py-3 font-medium">Movement</th>
                <th className="text-left px-4 py-3 font-medium">Reference</th>
                <th className="text-right px-4 py-3 font-medium">Delta (+/-)</th>
                <th className="text-right px-4 py-3 font-medium">Balance After</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {state.inventory_ledger.map((led) => (
                <tr key={led.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 text-xs text-slate-500">
                    {formatTimeAgo(led.created_at)}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-slate-900">{led.ingredient_name}</td>
                  <td className="px-4 py-2.5 text-xs uppercase font-semibold text-slate-700">
                    {led.type}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">
                    <span className="font-mono">{led.reference_id}</span> · {led.note}
                  </td>
                  <td
                    className={`px-4 py-2.5 text-right font-mono tabular-nums font-semibold ${
                      led.qty_change >= 0 ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    {led.qty_change > 0 ? `+${led.qty_change}` : led.qty_change} {led.unit}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                    {led.balance_after} {led.unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'suppliers' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-200 text-sm font-semibold text-slate-900">
                Purchase Orders &amp; Goods Receiving
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                    <th className="text-left px-4 py-2.5 font-medium">PO #</th>
                    <th className="text-left px-4 py-2.5 font-medium">Supplier</th>
                    <th className="text-left px-4 py-2.5 font-medium">Items &amp; Batch</th>
                    <th className="text-right px-4 py-2.5 font-medium">Total</th>
                    <th className="text-right px-4 py-2.5 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.purchase_orders.map((po) => (
                    <tr key={po.id}>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">
                        {po.po_no}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">{po.supplier_name}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {po.items
                          .map((i) => `${i.qty} ${i.unit} ${i.ingredient_name} (${i.batch_no})`)
                          .join(', ')}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                        {formatMoney(po.total, branch.currency)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {po.status === 'ordered' ? (
                          <button
                            onClick={() => onMutate(`/api/purchases/${po.id}/receive`, 'POST')}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-600 text-white rounded hover:bg-emerald-700 cursor-pointer"
                          >
                            <Check className="w-3 h-3" /> Receive Stock
                          </button>
                        ) : (
                          <span className="text-xs font-medium text-emerald-700 uppercase">
                            {po.status}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-200 text-sm font-semibold text-slate-900">
                Active Suppliers &amp; Payable Settlement
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                    <th className="text-left px-4 py-2.5 font-medium">Supplier</th>
                    <th className="text-left px-4 py-2.5 font-medium">Category</th>
                    <th className="text-left px-4 py-2.5 font-medium">Contact</th>
                    <th className="text-right px-4 py-2.5 font-medium">Payable Due</th>
                    <th className="text-right px-4 py-2.5 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {state.suppliers.map((sup) => (
                    <tr key={sup.id}>
                      <td className="px-4 py-2.5 font-medium text-slate-900">{sup.name}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-500">{sup.category}</td>
                      <td className="px-4 py-2.5 text-xs font-mono text-slate-600">{sup.phone}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatMoney(sup.due_amount, branch.currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {sup.due_amount > 0 ? (
                          <button
                            onClick={() =>
                              onMutate(`/api/suppliers/${sup.id}/pay`, 'POST', {
                                amount: sup.due_amount,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-slate-200 text-slate-700 rounded hover:bg-slate-50 cursor-pointer"
                          >
                            <Banknote className="w-3 h-3" />
                            Settle Due
                          </button>
                        ) : (
                          <span className="text-xs text-emerald-700 font-medium">Cleared</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form
            onSubmit={handleCreatePo}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 h-fit"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <PackagePlus className="w-4 h-4 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900">Create Purchase Order</h3>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Supplier</label>
              <select
                value={poSupplierId}
                onChange={(e) => setPoSupplierId(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
              >
                {state.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Ingredient</label>
              <select
                value={poIngId}
                onChange={(e) => setPoIngId(e.target.value)}
                className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
              >
                {state.ingredients.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({i.unit})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Order Quantity</label>
              <input
                type="number"
                value={poQty}
                onChange={(e) => setPoQty(e.target.value)}
                className="w-full px-3 py-1.5 text-sm font-mono border border-slate-200 rounded-md"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
            >
              Issue Purchase Order
            </button>
          </form>
        </div>
      )}

      {/* TAB 4: LOW-STOCK AUTOMATED EMAIL ALERTS TO MANAGER & SUPER ADMIN */}
      {subTab === 'emails' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Automated Low-Stock Email Dispatch (Branch Manager &amp; Super Admin)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Whenever POS sales or wastage drop any ingredient at or below its minimum threshold, the system emails both the Branch Manager and Super Admin.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleTestLowStockEmail(adjIngId)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5" />
              Trigger Test Low-Stock Email
            </button>
          </div>

          <div className="space-y-3">
            {state.email_alerts.map((eml) => (
              <div
                key={eml.id}
                className="bg-white border border-slate-200 rounded-lg p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-red-600 shrink-0" />
                    <span className="font-semibold text-sm text-slate-900">{eml.subject}</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs font-mono">
                    <span className="text-emerald-700 font-semibold uppercase">{eml.status}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-500">{formatTimeAgo(eml.created_at)}</span>
                  </div>
                </div>
                <p className="text-xs text-slate-600">{eml.body}</p>
                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-3 text-slate-700">
                    <span className="font-medium text-slate-500">Recipients:</span>
                    {eml.recipients.map((r) => (
                      <span key={r.email} className="font-mono text-slate-800">
                        {r.name} ({r.role}: {r.email})
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setBuyIngId(eml.ingredient_id);
                      const ing = state.ingredients.find((i) => i.id === eml.ingredient_id);
                      if (ing) setBuyUnitCost(String(ing.cost_price));
                      setSubTab('stock');
                    }}
                    className="text-xs font-semibold text-slate-900 hover:underline cursor-pointer"
                  >
                    Restock Ingredient →
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
