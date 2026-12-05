import React, { useMemo, useState } from 'react';
import { Check, Pencil, Plus, Search, ToggleLeft, ToggleRight, X } from 'lucide-react';
import { Branch, Product, RestaurantState } from '../types/restaurant';
import { formatMoney } from '../utils/format';

interface MenuRecipeViewProps {
  state: RestaurantState;
  branch: Branch;
  onMutate: (url: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => Promise<unknown>;
}

export const MenuRecipeView: React.FC<MenuRecipeViewProps> = ({ state, branch, onMutate }) => {
  const [selectedCat, setSelectedCat] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState(state.categories[0]?.id || '');
  const [price, setPrice] = useState('320');
  const [priceType, setPriceType] = useState<'Fixed' | 'From'>('Fixed');
  const [station, setStation] = useState<'Main Kitchen' | 'Grill' | 'Beverage' | 'Dessert'>(
    'Main Kitchen'
  );
  const [ingId, setIngId] = useState(state.ingredients[0]?.id || '');
  const [ingQty, setIngQty] = useState('120');

  // Inline price editing state (for Grilled Dory N/A or updating prices)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPriceVal, setEditPriceVal] = useState<string>('');
  const [editPriceType, setEditPriceType] = useState<'Fixed' | 'From' | 'N/A'>('Fixed');

  const filteredProducts = useMemo(() => {
    return state.products.filter((p) => {
      if (selectedCat !== 'all' && p.category_id !== selectedCat) return false;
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
  }, [state.products, selectedCat, search]);

  const startEditPrice = (prod: Product) => {
    setEditingId(prod.id);
    setEditPriceVal(prod.base_price > 0 ? String(prod.base_price) : '');
    setEditPriceType(prod.price_type || 'Fixed');
  };

  const saveEditPrice = async (prod: Product) => {
    const parsedPrice = Math.max(0, Number(editPriceVal) || 0);
    await onMutate(`/api/products/${prod.id}`, 'PATCH', {
      base_price: parsedPrice,
      price_type: parsedPrice > 0 && editPriceType === 'N/A' ? 'Fixed' : editPriceType,
      is_available: parsedPrice > 0 ? true : prod.is_available,
    });
    setEditingId(null);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onMutate('/api/products', 'POST', {
      branch_id: branch.id,
      category_id: categoryId,
      name: name.trim(),
      base_price: Number(price),
      price_type: priceType,
      kitchen_station: station,
      recipe_items: ingId ? [{ ingredient_id: ingId, qty: Number(ingQty) || 0 }] : [],
    });
    setName('');
    setShowAdd(false);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Menu Catalog &amp; Recipe BOM ({state.products.length} items)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Includes Mains, Sweet Tooth, Coffee &amp; Signature dishes linked to raw ingredients for live BOM deduction.
            </p>
          </div>
          <button
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Menu Item
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dish, SKU, or description..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md"
            />
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setSelectedCat('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                selectedCat === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All ({state.products.length})
            </button>
            {state.categories.map((cat) => {
              const count = state.products.filter((p) => p.category_id === cat.id).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCat(cat.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                    selectedCat === cat.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat.name} ({count})
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {showAdd && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-slate-200 rounded-lg p-4 grid grid-cols-1 sm:grid-cols-6 gap-3 items-end"
        >
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-600 mb-1">Dish Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Peri-Peri Grilled Chicken"
              className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-md"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-md"
            >
              {state.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Price ({branch.currency})
            </label>
            <div className="flex gap-1">
              <select
                value={priceType}
                onChange={(e) => setPriceType(e.target.value as 'Fixed' | 'From')}
                className="px-2 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
              >
                <option value="Fixed">Fixed</option>
                <option value="From">From</option>
              </select>
              <input
                type="number"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-200 rounded-md"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Station</label>
            <select
              value={station}
              onChange={(e) => setStation(e.target.value as typeof station)}
              className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded-md"
            >
              <option value="Main Kitchen">Main Kitchen</option>
              <option value="Grill">Grill</option>
              <option value="Beverage">Beverage</option>
              <option value="Dessert">Dessert</option>
            </select>
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="block text-xs font-medium text-slate-600 mb-1">BOM Qty</label>
              <input
                type="number"
                value={ingQty}
                onChange={(e) => setIngQty(e.target.value)}
                className="w-full px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md cursor-pointer h-[34px]"
            >
              Save
            </button>
          </div>
          <div className="sm:col-span-6">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Primary BOM Ingredient
            </label>
            <select
              value={ingId}
              onChange={(e) => setIngId(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-200 rounded-md"
            >
              {state.ingredients.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.unit})
                </option>
              ))}
            </select>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
              <th className="text-left px-4 py-3 font-medium">Category &amp; Item</th>
              <th className="text-left px-4 py-3 font-medium">Station</th>
              <th className="text-left px-4 py-3 font-medium">Recipe BOM Ingredients</th>
              <th className="text-right px-4 py-3 font-medium">BOM Cost</th>
              <th className="text-right px-4 py-3 font-medium">Price Type &amp; Rate</th>
              <th className="text-right px-4 py-3 font-medium">Margin</th>
              <th className="text-right px-4 py-3 font-medium">Availability</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filteredProducts.map((prod) => {
              const cat = state.categories.find((c) => c.id === prod.category_id);
              const bomCost = prod.recipe_items.reduce((sum, rec) => {
                const ing = state.ingredients.find((i) => i.id === rec.ingredient_id);
                return sum + (ing ? ing.cost_price * rec.qty : 0);
              }, 0);
              const marginPct =
                prod.base_price > 0
                  ? Math.round(((prod.base_price - bomCost) / prod.base_price) * 100)
                  : 0;
              const isEditing = editingId === prod.id;

              return (
                <tr key={prod.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 max-w-sm">
                    <div className="text-[11px] font-medium text-slate-500">
                      {cat?.name || 'Menu'} · <span className="font-mono">{prod.sku}</span>
                    </div>
                    <div className="font-medium text-slate-900">{prod.name}</div>
                    {prod.description && (
                      <div className="text-xs text-slate-500 mt-0.5 line-clamp-2">
                        {prod.description}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">
                    {prod.kitchen_station}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {prod.recipe_items.length === 0 ? (
                      <span className="text-slate-400">No recipe linked</span>
                    ) : (
                      prod.recipe_items
                        .map((rec) => {
                          const ing = state.ingredients.find((i) => i.id === rec.ingredient_id);
                          return ing ? `${ing.name} (${rec.qty}${ing.unit})` : '';
                        })
                        .filter(Boolean)
                        .join(' · ')
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                    {formatMoney(bomCost, branch.currency)}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {isEditing ? (
                      <div className="inline-flex items-center gap-1 justify-end">
                        <select
                          value={editPriceType}
                          onChange={(e) =>
                            setEditPriceType(e.target.value as 'Fixed' | 'From' | 'N/A')
                          }
                          className="px-1.5 py-1 text-xs border border-slate-200 rounded"
                        >
                          <option value="Fixed">Fixed</option>
                          <option value="From">From</option>
                          <option value="N/A">N/A</option>
                        </select>
                        <input
                          type="number"
                          value={editPriceVal}
                          onChange={(e) => setEditPriceVal(e.target.value)}
                          placeholder="Tk"
                          className="w-20 px-2 py-1 text-xs font-mono border border-slate-300 rounded"
                        />
                        <button
                          type="button"
                          onClick={() => saveEditPrice(prod)}
                          className="p-1 bg-emerald-600 text-white rounded cursor-pointer"
                          title="Save price"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="p-1 border border-slate-200 text-slate-500 rounded cursor-pointer"
                          title="Cancel"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-2 justify-end">
                        <div>
                          {prod.base_price <= 0 || prod.price_type === 'N/A' ? (
                            <span className="font-mono text-xs font-semibold text-amber-700">
                              N/A
                            </span>
                          ) : (
                            <span className="font-mono tabular-nums font-semibold text-slate-900">
                              {prod.price_type === 'From' && (
                                <span className="text-[11px] font-normal text-slate-500 mr-1">
                                  From
                                </span>
                              )}
                              {formatMoney(prod.base_price, branch.currency)}
                            </span>
                          )}
                          <div className="text-[10px] text-slate-400">
                            {prod.price_type || 'Fixed'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => startEditPrice(prod)}
                          className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                          title="Edit Price"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-emerald-700 font-medium whitespace-nowrap">
                    {prod.base_price > 0 ? `${marginPct}%` : '—'}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      onClick={() => onMutate(`/api/products/${prod.id}/toggle`, 'PATCH')}
                      className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer"
                    >
                      {prod.is_available ? (
                        <>
                          <ToggleRight className="w-5 h-5 text-emerald-600" />
                          <span className="text-emerald-700">In Stock</span>
                        </>
                      ) : (
                        <>
                          <ToggleLeft className="w-5 h-5 text-slate-400" />
                          <span className="text-slate-500">
                            {prod.base_price <= 0 ? 'Unpriced' : "86'd"}
                          </span>
                        </>
                      )}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

