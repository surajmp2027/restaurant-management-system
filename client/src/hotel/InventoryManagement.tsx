import { useEffect, useState } from 'react';
import { AlertTriangle, History, Package, Plus, Trash2, X } from 'lucide-react';
import { apiFetch } from '../api';
import { PaginationBar, usePagination } from '../components/Pagination';

type Ingredient = {
  _id: string;
  name: string;
  unit: 'g' | 'kg' | 'ml' | 'l' | 'pcs';
  stock: number;
  lowStockThreshold: number;
  costPerUnit: number;
  supplier?: string;
  lowStock?: boolean;
};

type StockAudit = {
  _id: string;
  action: string;
  actorName: string;
  actorRole: string;
  details: string;
  createdAt: string;
};

const token = () => localStorage.getItem('websone-token') || '';

export default function InventoryManagement() {
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const invPagination = usePagination(ingredients, 10);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<Ingredient['unit']>('g');
  const [stock, setStock] = useState('1000');
  const [threshold, setThreshold] = useState('200');
  const [cost, setCost] = useState('0.5');
  const [supplier, setSupplier] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);

  const [detailItem, setDetailItem] = useState<Ingredient | null>(null);
  const [audits, setAudits] = useState<StockAudit[]>([]);
  const [auditsLoading, setAuditsLoading] = useState(false);
  const [customStockInput, setCustomStockInput] = useState('');
  const [detailSupplier, setDetailSupplier] = useState('');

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

  useEffect(() => {
    void load();
  }, []);

  const validateForm = () => {
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = 'Ingredient name is required.';
    const stockNum = Number(stock);
    if (stock.trim() === '' || !Number.isFinite(stockNum) || stockNum < 0) {
      errs.stock = 'Enter a valid non-negative stock.';
    }
    const threshNum = Number(threshold);
    if (threshold.trim() === '' || !Number.isFinite(threshNum) || threshNum < 0) {
      errs.threshold = 'Enter a valid non-negative threshold.';
    }
    const costNum = Number(cost);
    if (cost.trim() === '' || !Number.isFinite(costNum) || costNum < 0) {
      errs.cost = 'Enter a valid non-negative cost.';
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const addIngredient = async () => {
    if (!validateForm()) return;
    try {
      const res = await apiFetch<{ ingredient: Ingredient }>('/inventory', {
        method: 'POST',
        token: token(),
        body: {
          name: name.trim(),
          unit,
          stock: Number(stock),
          lowStockThreshold: Number(threshold),
          costPerUnit: Number(cost),
          supplier: supplier.trim(),
        },
      });
      setIngredients((cur) => [...cur, res.ingredient].sort((a, b) => a.name.localeCompare(b.name)));
      setName('');
      setSupplier('');
      setFieldErrors({});
      setError('');
      setNotice(`${res.ingredient.name} added to inventory`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add ingredient.');
    }
  };

  const openDetails = async (item: Ingredient) => {
    setDetailItem(item);
    setDetailSupplier(item.supplier || '');
    setCustomStockInput('');
    setAuditsLoading(true);
    try {
      const res = await apiFetch<{ audits: StockAudit[] }>(`/inventory/${item._id}/audits`, { token: token() });
      setAudits(res.audits || []);
    } catch {
      setAudits([]);
    } finally {
      setAuditsLoading(false);
    }
  };

  const adjustStock = async (item: Ingredient, delta: number) => {
    try {
      const nextStock = Math.max(0, Number((item.stock + delta).toFixed(3)));
      const res = await apiFetch<{ ingredient: Ingredient }>(`/inventory/${item._id}`, {
        method: 'PATCH',
        token: token(),
        body: { stock: nextStock },
      });
      setIngredients((cur) => cur.map((entry) => (entry._id === item._id ? res.ingredient : entry)));
      if (detailItem?._id === item._id) {
        setDetailItem(res.ingredient);
        void openDetails(res.ingredient);
      }
      setNotice(`${item.name} stock updated to ${res.ingredient.stock} ${item.unit}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update stock.');
    }
  };

  const saveDetailSupplier = async () => {
    if (!detailItem) return;
    try {
      const res = await apiFetch<{ ingredient: Ingredient }>(`/inventory/${detailItem._id}`, {
        method: 'PATCH',
        token: token(),
        body: { supplier: detailSupplier.trim() },
      });
      setIngredients((cur) => cur.map((entry) => (entry._id === detailItem._id ? res.ingredient : entry)));
      setDetailItem(res.ingredient);
      setNotice(`Supplier updated for ${detailItem.name}`);
      void openDetails(res.ingredient);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update supplier.');
    }
  };

  const remove = async (id: string) => {
    try {
      await apiFetch(`/inventory/${id}`, { method: 'DELETE', token: token() });
      setIngredients((cur) => cur.filter((entry) => entry._id !== id));
      if (detailItem?._id === id) setDetailItem(null);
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
          <p className="mb-0 mt-1 text-sm text-ink/55">
            Track raw ingredients, suppliers, unit costs, low-stock alerts, and stock audits.
          </p>
        </div>
        {lowCount > 0 && (
          <span className="flex items-center gap-2 rounded-full bg-orange-50 px-3 py-2 text-xs font-bold text-coral">
            <AlertTriangle size={14} /> {lowCount} low-stock alert{lowCount > 1 ? 's' : ''}
          </span>
        )}
      </header>

      {error && <p role="alert" className="rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-leaf p-3 text-xs font-semibold text-moss">{notice}</p>}

      <section className="rounded-xl border border-ink/5 bg-white p-4 shadow-panel sm:p-5">
        <div className="mb-3 flex items-center justify-between">
          <b className="text-xs">Add new ingredient</b>
          <span className="text-[10px] text-ink/50">Fields marked * are required</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <label className="block text-[10px] font-bold lg:col-span-2">
            Ingredient name *
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (fieldErrors.name) setFieldErrors((f) => ({ ...f, name: '' }));
              }}
              placeholder="e.g. Basmati Rice, Cooking Oil"
              className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs font-normal ${fieldErrors.name ? 'border-coral' : 'border-ink/15'}`}
            />
            {fieldErrors.name && <span className="mt-0.5 block text-[10px] font-normal text-coral">{fieldErrors.name}</span>}
          </label>
          <label className="block text-[10px] font-bold">
            Unit *
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value as Ingredient['unit'])}
              className="mt-1 w-full rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs font-normal"
            >
              <option value="g">grams (g)</option>
              <option value="kg">kilograms (kg)</option>
              <option value="ml">milliliters (ml)</option>
              <option value="l">liters (l)</option>
              <option value="pcs">pieces (pcs)</option>
            </select>
          </label>
          <label className="block text-[10px] font-bold">
            Opening stock *
            <input
              type="number"
              min={0}
              value={stock}
              onChange={(e) => {
                setStock(e.target.value);
                if (fieldErrors.stock) setFieldErrors((f) => ({ ...f, stock: '' }));
              }}
              placeholder="1000"
              className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs font-normal ${fieldErrors.stock ? 'border-coral' : 'border-ink/15'}`}
            />
            {fieldErrors.stock && <span className="mt-0.5 block text-[10px] font-normal text-coral">{fieldErrors.stock}</span>}
          </label>
          <label className="block text-[10px] font-bold">
            Alert threshold *
            <input
              type="number"
              min={0}
              value={threshold}
              onChange={(e) => {
                setThreshold(e.target.value);
                if (fieldErrors.threshold) setFieldErrors((f) => ({ ...f, threshold: '' }));
              }}
              placeholder="200"
              className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs font-normal ${fieldErrors.threshold ? 'border-coral' : 'border-ink/15'}`}
            />
            {fieldErrors.threshold && <span className="mt-0.5 block text-[10px] font-normal text-coral">{fieldErrors.threshold}</span>}
          </label>
          <label className="block text-[10px] font-bold">
            Cost (₹ / unit) *
            <input
              type="number"
              min={0}
              step="0.01"
              value={cost}
              onChange={(e) => {
                setCost(e.target.value);
                if (fieldErrors.cost) setFieldErrors((f) => ({ ...f, cost: '' }));
              }}
              placeholder="0.50"
              className={`mt-1 w-full rounded-lg border px-3 py-2 text-xs font-normal ${fieldErrors.cost ? 'border-coral' : 'border-ink/15'}`}
            />
            {fieldErrors.cost && <span className="mt-0.5 block text-[10px] font-normal text-coral">{fieldErrors.cost}</span>}
          </label>
          <label className="block text-[10px] font-bold sm:col-span-2 lg:col-span-4">
            Supplier (optional)
            <input
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              placeholder="e.g. Metro Cash & Carry, FreshFarm Foods"
              className="mt-1 w-full rounded-lg border border-ink/15 px-3 py-2 text-xs font-normal"
            />
          </label>
          <div className="flex items-end lg:col-span-2">
            <button
              onClick={() => void addIngredient()}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-ink px-4 py-2.5 text-xs font-bold text-white"
            >
              <Plus size={14} /> Add ingredient
            </button>
          </div>
        </div>
      </section>

      {loading ? (
        <p className="rounded-xl bg-white p-8 text-center text-xs text-ink/50">Loading inventory…</p>
      ) : (
        <section className="overflow-hidden rounded-xl border border-ink/5 bg-white shadow-panel">
          <div className="divide-y divide-ink/5">
            {invPagination.pagedItems.map((item) => (
              <div
                key={item._id}
                onClick={() => void openDetails(item)}
                className="flex cursor-pointer flex-wrap items-center gap-3 px-4 py-3 transition hover:bg-paper/60"
              >
                <span className={`grid h-8 w-8 place-items-center rounded-lg ${item.lowStock ? 'bg-orange-50 text-coral' : 'bg-leaf text-moss'}`}>
                  <Package size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-xs">{item.name}</b>
                    {item.supplier && (
                      <span className="rounded-full bg-paper px-2 py-0.5 text-[9px] font-semibold text-ink/70">
                        Supplier: {item.supplier}
                      </span>
                    )}
                  </div>
                  <small className="block text-[10px] text-ink/50">
                    Alert below {item.lowStockThreshold} {item.unit} · ₹{item.costPerUnit}/{item.unit}
                  </small>
                </div>
                <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={() => void openDetails(item)}
                    className="flex items-center gap-1 rounded border border-ink/15 px-2 py-1 text-[10px] font-bold hover:bg-paper"
                  >
                    <History size={12} /> Details
                  </button>
                  <button onClick={() => void adjustStock(item, -10)} className="rounded border border-ink/15 px-2 py-1 text-xs font-bold">-10</button>
                  <b className={`min-w-[80px] text-center text-xs ${item.lowStock ? 'text-coral' : ''}`}>
                    {item.stock} {item.unit}
                  </b>
                  <button onClick={() => void adjustStock(item, 50)} className="rounded border border-ink/15 px-2 py-1 text-xs font-bold">+50</button>
                  <button onClick={() => void remove(item._id)} aria-label={`Delete ${item.name}`} className="ml-1 text-ink/40 hover:text-coral">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
            {ingredients.length === 0 && (
              <p className="p-6 text-center text-xs text-ink/50">No ingredients tracked yet. Add your first ingredient above.</p>
            )}
          </div>
          <PaginationBar
            page={invPagination.page}
            totalPages={invPagination.totalPages}
            totalItems={invPagination.totalItems}
            pageSize={invPagination.pageSize}
            onPageChange={invPagination.setPage}
            onPageSizeChange={invPagination.setPageSize}
          />
        </section>
      )}

      {detailItem && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4">
          <section className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
            <header className="flex items-start justify-between gap-3 border-b border-ink/10 pb-3">
              <div>
                <p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">INGREDIENT DETAILS &amp; AUDITS</p>
                <h2 className="m-0 font-display text-xl font-extrabold">{detailItem.name}</h2>
                <p className="mb-0 mt-0.5 text-xs text-ink/55">
                  Current stock: <b>{detailItem.stock} {detailItem.unit}</b> · ₹{detailItem.costPerUnit}/{detailItem.unit}
                </p>
              </div>
              <button onClick={() => setDetailItem(null)} aria-label="Close"><X size={18} /></button>
            </header>

            <div className="mt-4 space-y-3">
              <div className="rounded-xl bg-paper p-3">
                <label className="block text-[10px] font-bold">
                  Supplier (optional)
                  <div className="mt-1.5 flex gap-2">
                    <input
                      value={detailSupplier}
                      onChange={(e) => setDetailSupplier(e.target.value)}
                      placeholder="Supplier name or contact"
                      className="flex-1 rounded-lg border border-ink/15 bg-white px-3 py-1.5 text-xs font-normal"
                    />
                    <button onClick={() => void saveDetailSupplier()} className="rounded-lg bg-ink px-3 py-1.5 text-xs font-bold text-white">
                      Save
                    </button>
                  </div>
                </label>
              </div>

              <div className="rounded-xl border border-ink/10 p-3">
                <p className="m-0 text-[10px] font-bold">Add or deduct stock ({detailItem.unit})</p>
                <div className="mt-2 flex gap-2">
                  <input
                    type="number"
                    min={0}
                    value={customStockInput}
                    onChange={(e) => setCustomStockInput(e.target.value)}
                    placeholder={`Amount in ${detailItem.unit}`}
                    className="flex-1 rounded-lg border border-ink/15 px-3 py-1.5 text-xs"
                  />
                  <button
                    disabled={!Number(customStockInput) || Number(customStockInput) <= 0}
                    onClick={() => void adjustStock(detailItem, Number(customStockInput))}
                    className="rounded-lg bg-moss px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
                  >
                    + Add stock
                  </button>
                  <button
                    disabled={!Number(customStockInput) || Number(customStockInput) <= 0}
                    onClick={() => void adjustStock(detailItem, -Number(customStockInput))}
                    className="rounded-lg border border-ink/15 px-3 py-1.5 text-xs font-bold disabled:opacity-40"
                  >
                    − Deduct
                  </button>
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-xs font-bold">Stock audit history (last added &amp; updated)</h3>
                {auditsLoading ? (
                  <p className="text-xs text-ink/50">Loading audit history…</p>
                ) : audits.length === 0 ? (
                  <p className="rounded-lg bg-paper p-4 text-center text-xs text-ink/50">
                    No stock audit entries recorded yet for this item.
                  </p>
                ) : (
                  <div className="max-h-56 space-y-2 overflow-y-auto">
                    {audits.map((a) => (
                      <div key={a._id} className="rounded-lg border border-ink/10 p-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-moss">
                            {a.action === 'inventory.created' ? 'Stock created' : 'Stock updated'}
                          </span>
                          <small className="text-[10px] text-ink/45">
                            {new Date(a.createdAt).toLocaleString()}
                          </small>
                        </div>
                        <p className="mb-0 mt-1 text-[11px] text-ink/75">{a.details}</p>
                        <small className="block text-[10px] text-ink/50">
                          By {a.actorName} ({a.actorRole})
                        </small>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
