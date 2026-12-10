import React, { useState } from 'react';
import { AlertTriangle, Edit3, Package, Plus, Search, Trash2, Warehouse } from 'lucide-react';
import {
  SUPPLY_CATEGORIES,
  type RescueNetState,
  type SupplyCategory,
  type SupplyItem,
  type UserAccount,
} from '../types';
import { api } from '../lib/api';
import { formatRelativeTime, StatusText } from './StatusText';

interface InventoryModuleProps {
  state: RescueNetState;
  currentUser: UserAccount;
  onRefreshState: () => Promise<void>;
}

export function InventoryModule({
  state,
  currentUser,
  onRefreshState,
}: InventoryModuleProps) {
  const canEdit = currentUser.role === 'ADMIN' || currentUser.role === 'RELIEF_ORGANIZATION';

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | SupplyCategory>('ALL');
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [editingItem, setEditingItem] = useState<SupplyItem | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<SupplyCategory>('Drinking water');
  const [quantity, setQuantity] = useState(100);
  const [unit, setUnit] = useState('bottles');
  const [minThreshold, setMinThreshold] = useState(50);
  const [warehouseId, setWarehouseId] = useState(state.warehouses[0]?.id ?? 'wh-blr');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const openAdd = () => {
    setEditingItem(null);
    setName('');
    setCategory('Drinking water');
    setQuantity(100);
    setUnit('units');
    setMinThreshold(50);
    setWarehouseId(state.warehouses[0]?.id ?? 'wh-blr');
    setShowAddForm(true);
  };

  const openEdit = (item: SupplyItem) => {
    setEditingItem(item);
    setName(item.name);
    setCategory(item.category);
    setQuantity(item.quantity);
    setUnit(item.unit);
    setMinThreshold(item.minThreshold);
    setWarehouseId(item.warehouseId);
    setShowAddForm(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setMessage(null);
    try {
      if (editingItem) {
        await api.updateSupply(editingItem.id, {
          name,
          category,
          quantity,
          unit,
          minThreshold,
          warehouseId,
        });
        setMessage(`Updated "${name}" inventory record.`);
      } else {
        await api.createSupply({
          name,
          category,
          quantity,
          unit,
          minThreshold,
          warehouseId,
        });
        setMessage(`Added "${name}" to warehouse inventory.`);
      }
      setShowAddForm(false);
      await onRefreshState();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Inventory save failed');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (item: SupplyItem) => {
    setBusy(true);
    setMessage(null);
    try {
      await api.deleteSupply(item.id);
      setMessage(`Removed "${item.name}".`);
      await onRefreshState();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickRestock = async (item: SupplyItem, addQty: number) => {
    setBusy(true);
    try {
      await api.updateSupply(item.id, { quantity: item.quantity + addQty });
      setMessage(`Added +${addQty} ${item.unit} to ${item.name}.`);
      await onRefreshState();
    } finally {
      setBusy(false);
    }
  };

  const filtered = state.inventory.filter((item) => {
    const matchesSearch =
      !search.trim() ||
      item.name.toLowerCase().includes(search.toLowerCase()) ||
      item.category.toLowerCase().includes(search.toLowerCase()) ||
      item.warehouseName.toLowerCase().includes(search.toLowerCase());
    const matchesCat = categoryFilter === 'ALL' || item.category === categoryFilter;
    const matchesWh = warehouseFilter === 'ALL' || item.warehouseId === warehouseFilter;
    const matchesLow = !lowStockOnly || item.quantity <= item.minThreshold;
    return matchesSearch && matchesCat && matchesWh && matchesLow;
  });

  // Category totals
  const categoryTotals = SUPPLY_CATEGORIES.map((cat) => {
    const items = state.inventory.filter((i) => i.category === cat);
    const total = items.reduce((s, i) => s + i.quantity, 0);
    const hasLow = items.some((i) => i.quantity <= i.minThreshold);
    return { cat, total, lines: items.length, hasLow };
  });

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Essential Supply Management</h2>
          <p className="text-xs text-slate-500">
            Track warehouse quantities, low-stock thresholds, and automatic dispatch deductions
          </p>
        </div>
        {canEdit ? (
          <button
            type="button"
            onClick={openAdd}
            className="px-4 py-2 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Supply Item</span>
          </button>
        ) : (
          <span className="text-xs text-slate-500">
            Read-only view for Volunteer role
          </span>
        )}
      </div>

      {message && (
        <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
          {message}
        </div>
      )}

      {/* 8 Category Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        {categoryTotals.map((c) => {
          const active = categoryFilter === c.cat;
          return (
            <button
              key={c.cat}
              type="button"
              onClick={() => setCategoryFilter(active ? 'ALL' : c.cat)}
              className={`text-left rounded-xl border p-4 transition-colors cursor-pointer ${
                active
                  ? 'bg-blue-50 border-blue-500'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between text-xs text-slate-500 mb-1.5">
                <span className="font-semibold text-slate-700 truncate">{c.cat}</span>
                {c.hasLow ? (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                ) : (
                  <Package className="w-4 h-4 text-blue-600 shrink-0" />
                )}
              </div>
              <div className="text-2xl font-bold text-slate-900 tabular-nums">
                {c.total.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {c.lines} warehouse {c.lines === 1 ? 'lot' : 'lots'}
                {c.hasLow ? ' · Low stock alert' : ''}
              </div>
            </button>
          );
        })}
      </div>

      {/* Add / Edit Form */}
      {showAddForm && canEdit && (
        <form
          onSubmit={handleSave}
          className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
        >
          <h3 className="text-sm font-bold text-slate-900">
            {editingItem ? `Edit Supply: ${editingItem.name}` : 'Add New Supply Lot'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Item Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Oral Rehydration Salts (ORS)"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as SupplyCategory)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {SUPPLY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Warehouse</label>
              <select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
              >
                {state.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Qty & Unit
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  min={0}
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(Number(e.target.value))}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  required
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Min Threshold
              </label>
              <input
                type="number"
                min={1}
                required
                value={minThreshold}
                onChange={(e) => setMinThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3 py-2 text-xs font-semibold text-slate-600 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 bg-[#0F172A] text-white text-xs font-semibold rounded-lg cursor-pointer"
            >
              {busy ? 'Saving...' : editingItem ? 'Update Inventory' : 'Save Supply'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search supplies or warehouses..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={warehouseFilter}
            onChange={(e) => setWarehouseFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">All Warehouses</option>
            {state.warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={lowStockOnly}
              onChange={(e) => setLowStockOnly(e.target.checked)}
              className="rounded border-slate-300 text-amber-600"
            />
            <span>Low-stock alerts only</span>
          </label>
        </div>
      </div>

      {/* Inventory Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-3 px-4">Item & Category</th>
                <th className="py-3 px-4">Warehouse Location</th>
                <th className="py-3 px-4 text-right">Available Qty</th>
                <th className="py-3 px-4 text-right">Min Threshold</th>
                <th className="py-3 px-4">Stock Status</th>
                {canEdit && <th className="py-3 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((item) => {
                const isLow = item.quantity <= item.minThreshold;
                return (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{item.name}</div>
                      <div className="text-slate-500 mt-0.5">
                        {item.category} · Updated {formatRelativeTime(item.lastUpdated)}
                        {item.isDemo ? ' · Demo' : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      <span className="inline-flex items-center gap-1.5">
                        <Warehouse className="w-3.5 h-3.5 text-slate-400" />
                        <span>{item.warehouseName}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {item.quantity} {item.unit}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-500 tabular-nums">
                      {item.minThreshold} {item.unit}
                    </td>
                    <td className="py-3 px-4">
                      <StatusText
                        label={isLow ? 'Low Stock' : 'Sufficient'}
                        tone={isLow ? 'warning' : 'success'}
                      />
                    </td>
                    {canEdit && (
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleQuickRestock(item, 50)}
                            className="px-2 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded cursor-pointer"
                          >
                            +50
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            title="Edit item"
                            className="p-1.5 text-slate-600 hover:text-blue-700 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(item)}
                            title="Delete item"
                            className="p-1.5 text-slate-600 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={canEdit ? 6 : 5} className="py-8 text-center text-slate-500">
                    No supplies found matching current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
