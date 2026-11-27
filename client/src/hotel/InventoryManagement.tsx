import { useEffect, useState } from 'react';
import { AlertTriangle, Package, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../api';

type Ingredient = {
  _id: string;
  name: string;
  unit: 'g' | 'kg' | 'ml' | 'l' | 'pcs';
  stock: number;
  lowStockThreshold: number;
  costPerUnit: number;
  lowStock?: boolean;
};

const token = () => localStorage.getItem('websone-token') || '';

export default function InventoryManagement() {
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<Ingredient['unit']>('g');
  const [stock, setStock] = useState('1000');
  const [threshold, setThreshold] = useState('200');
  const [cost, setCost] = useState('0.5');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ ingredients: Ingredient[] }>('/inventory', { token: token() });
      setIngredients(res.ingredients);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load inventory.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const addIngredient = async () => {
    if (!name.trim()) return setError('Enter an ingredient name.');
    try {
      const res = await apiFetch<{ ingredient: Ingredient }>('/inventory', {
        method: 'POST',
        token: token(),
        body: {
          name: name.trim(),
          unit,
          stock: Number(stock) || 0,
          lowStockThreshold: Number(threshold) || 0,
          costPerUnit: Number(cost) || 0,
        },
      });
      setIngredients((cur) => [...cur, res.ingredient].sort((a, b) => a.name.localeCompare(b.name)));
      setName('');
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add ingredient.');
    }
  };

  const adjustStock = async (item: Ingredient, delta: number) => {
    try {
      const nextStock = Math.max(0, item.stock + delta);
      const res = await apiFetch<{ ingredient: Ingredient }>(`/inventory/${item._id}`, {
        method: 'PATCH',
        token: token(),
        body: { stock: nextStock },
      });
      setIngredients((cur) => cur.map((entry) => (entry._id === item._id ? res.ingredient : entry)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update stock.');
    }
  };

  const remove = async (id: string) => {
    try {
      await apiFetch(`/inventory/${id}`, { method: 'DELETE', token: token() });
      setIngredients((cur) => cur.filter((entry) => entry._id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete ingredient.');
    }
  };

  const lowCount = ingredients.filter((i) => i.lowStock).length;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1 text-[9px] font-bold tracking-[.16em] text-moss">RECIPE & STOCK</p>
          <h1 className="m-0 font-display text-3xl font-extrabold">Inventory & costing</h1>
          <p className="mb-0 mt-1 text-sm text-ink/55">Track raw ingredients, unit costs, and low-stock alerts.</p>
        </div>
        {lowCount > 0 && (
          <span className="flex items-center gap-2 rounded-full bg-orange-50 px-3 py-2 text-xs font-bold text-coral">
            <AlertTriangle size={14} /> {lowCount} low-stock alert{lowCount > 1 ? 's' : ''}
          </span>
        )}
      </header>

      {error && <p role="alert" className="rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}

      <section className="grid gap-3 rounded-xl border border-ink/5 bg-white p-4 shadow-panel sm:grid-cols-6">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ingredient name" className="rounded-lg border border-ink/10 px-3 py-2 text-xs sm:col-span-2" />
        <select value={unit} onChange={(e) => setUnit(e.target.value as Ingredient['unit'])} className="rounded-lg border border-ink/10 bg-white px-3 py-2 text-xs">
          <option value="g">grams (g)</option>
          <option value="kg">kg</option>
          <option value="ml">ml</option>
          <option value="l">liters (l)</option>
          <option value="pcs">pcs</option>
        </select>
        <input type="number" value={stock} onChange={(e) => setStock(e.target.value)} placeholder="Stock" className="rounded-lg border border-ink/10 px-3 py-2 text-xs" />
        <input type="number" value={threshold} onChange={(e) => setThreshold(e.target.value)} placeholder="Alert threshold" className="rounded-lg border border-ink/10 px-3 py-2 text-xs" />
        <div className="flex gap-2">
          <input type="number" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="₹/unit" className="w-20 rounded-lg border border-ink/10 px-2 py-2 text-xs" />
          <button onClick={() => void addIngredient()} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-ink px-3 py-2 text-xs font-bold text-white">
            <Plus size={14} /> Add
          </button>
        </div>
      </section>

      {loading ? (
        <p className="rounded-xl bg-white p-8 text-center text-xs text-ink/50">Loading inventory…</p>
      ) : (
        <section className="overflow-hidden rounded-xl border border-ink/5 bg-white shadow-panel">
          <div className="divide-y divide-ink/5">
            {ingredients.map((item) => (
              <div key={item._id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className={`grid h-8 w-8 place-items-center rounded-lg ${item.lowStock ? 'bg-orange-50 text-coral' : 'bg-leaf text-moss'}`}>
                  <Package size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <b className="text-xs">{item.name}</b>
                  <small className="block text-[10px] text-ink/50">
                    Alert below {item.lowStockThreshold} {item.unit} · ₹{item.costPerUnit}/{item.unit}
                  </small>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => void adjustStock(item, -10)} className="rounded border border-ink/15 px-2 py-1 text-xs font-bold">-10</button>
                  <b className={`min-w-[80px] text-center text-xs ${item.lowStock ? 'text-coral' : ''}`}>
                    {item.stock} {item.unit}
                  </b>
                  <button onClick={() => void adjustStock(item, 50)} className="rounded border border-ink/15 px-2 py-1 text-xs font-bold">+50</button>
                  <button onClick={() => void remove(item._id)} aria-label={`Delete ${item.name}`} className="ml-2 text-ink/40 hover:text-coral">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
            {ingredients.length === 0 && (
              <p className="p-6 text-center text-xs text-ink/50">No ingredients tracked yet. Add your first ingredient above.</p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
