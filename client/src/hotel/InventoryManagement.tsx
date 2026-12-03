import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, Check, FileSpreadsheet, History, Package, Plus, ScanBarcode, Trash2, Upload, X } from 'lucide-react';
import { apiFetch, apiUpload } from '../api';
import { PaginationBar, usePagination } from '../components/Pagination';

type Ingredient = {
  _id: string;
  name: string;
  unit: 'g' | 'kg' | 'ml' | 'l' | 'pcs';
  stock: number;
  lowStockThreshold: number;
  costPerUnit: number;
  supplier?: string;
  barcode?: string;
  lowStock?: boolean;
};

type BatchReceiveRow = {
  key: string;
  ingredientId?: string;
  name: string;
  unit: Ingredient['unit'];
  quantity: number;
  costPerUnit: number;
  supplier: string;
  barcode: string;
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

  const [batchRows, setBatchRows] = useState<BatchReceiveRow[]>([]);
  const [savingBatch, setSavingBatch] = useState(false);
  const [scanningBill, setScanningBill] = useState(false);
  const [showBarcodeModal, setShowBarcodeModal] = useState(false);
  const [manualBarcode, setManualBarcode] = useState('');
  const [autoAddScan, setAutoAddScan] = useState(true);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraSupported] = useState(() => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia));
  const [nativeDetectorSupported] = useState(() => typeof window !== 'undefined' && 'BarcodeDetector' in window);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState('Basmati Rice, kg, 25, 95, FreshFarm\nCooking Oil, l, 15, 145, Metro Cash & Carry');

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

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => () => stopCamera(), []);

  const handleBarcodeDetected = (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    const matched = ingredients.find((i) => i.barcode && i.barcode.toLowerCase() === code.toLowerCase());
    setBatchRows((cur) => {
      const existingIdx = cur.findIndex((r) => r.barcode && r.barcode.toLowerCase() === code.toLowerCase());
      if (existingIdx >= 0) {
        return cur.map((r, idx) => (idx === existingIdx ? { ...r, quantity: r.quantity + 1 } : r));
      }
      return [
        ...cur,
        {
          key: `${Date.now()}-${Math.random()}`,
          ingredientId: matched?._id,
          name: matched?.name || `Item ${code.slice(-6)}`,
          unit: matched?.unit || 'pcs',
          quantity: 1,
          costPerUnit: matched?.costPerUnit ?? 0,
          supplier: matched?.supplier || '',
          barcode: code,
        },
      ];
    });
    setManualBarcode('');
    setNotice(matched ? `Scanned ${matched.name} (+1)` : `Scanned new barcode ${code} — name or link it in the batch table below.`);
    stopCamera();
    setShowBarcodeModal(false);
  };

  const startCameraScanner = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(async () => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const DetectorCtor = (window as unknown as {
          BarcodeDetector?: new (opts?: { formats?: string[] }) => {
            detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
          };
        }).BarcodeDetector;
        if (!DetectorCtor) return;
        const detector = new DetectorCtor({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'qr_code'] });
        const tick = async () => {
          if (!streamRef.current || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const val = codes[0]?.rawValue;
            if (val) {
              setManualBarcode(val);
              if (autoAddScan) {
                handleBarcodeDetected(val);
              } else {
                setNotice(`Captured barcode ${val}. Review and click Add.`);
                stopCamera();
              }
              return;
            }
          } catch {
            // ignore frame error
          }
          if (streamRef.current) requestAnimationFrame(() => void tick());
        };
        requestAnimationFrame(() => void tick());
      }, 100);
    } catch {
      setError('Camera access was denied or unavailable. Use a USB barcode scanner or type the barcode below.');
      stopCamera();
    }
  };

  const handleBillPhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    setScanningBill(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('bill', file);
      const res = await apiUpload<{ aiPowered: boolean; items: Array<{ name: string; quantity: number; unit: Ingredient['unit']; costPerUnit: number; supplier: string }>; notice?: string }>(
        '/inventory/parse-bill',
        fd,
        token(),
      );
      if (!res.aiPowered || res.items.length === 0) {
        setNotice(res.notice || 'No line items detected. You can paste bill items or upload a CSV instead.');
        setShowCsvModal(true);
        return;
      }
      setBatchRows((cur) => [
        ...cur,
        ...res.items.map((item) => {
          const match = ingredients.find((i) => i.name.toLowerCase() === item.name.toLowerCase());
          return {
            key: `${Date.now()}-${Math.random()}`,
            ingredientId: match?._id,
            name: match?.name || item.name,
            unit: match?.unit || item.unit,
            quantity: item.quantity,
            costPerUnit: item.costPerUnit || match?.costPerUnit || 0,
            supplier: item.supplier || match?.supplier || '',
            barcode: match?.barcode || '',
          };
        }),
      ]);
      setNotice(`Extracted ${res.items.length} item(s) from bill photo. Review and click Receive all.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse bill photo.');
    } finally {
      setScanningBill(false);
    }
  };

  const importCsvLines = (raw: string) => {
    const validUnits = new Set(['g', 'kg', 'ml', 'l', 'pcs']);
    const parsed: BatchReceiveRow[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || /^name\s*,/i.test(trimmed)) continue;
      const parts = trimmed.split(',').map((p) => p.trim());
      if (!parts[0]) continue;
      const itemName = parts[0].slice(0, 80);
      const rawUnit = (parts[1] || 'pcs').toLowerCase();
      const rowUnit = (validUnits.has(rawUnit) ? rawUnit : 'pcs') as Ingredient['unit'];
      const qty = Math.max(0.01, Number(parts[2]) || 1);
      const rowCost = Math.max(0, Number(parts[3]) || 0);
      const rowSupplier = (parts[4] || '').slice(0, 120);
      const match = ingredients.find((i) => i.name.toLowerCase() === itemName.toLowerCase());
      parsed.push({
        key: `${Date.now()}-${Math.random()}`,
        ingredientId: match?._id,
        name: match?.name || itemName,
        unit: match?.unit || rowUnit,
        quantity: qty,
        costPerUnit: rowCost || match?.costPerUnit || 0,
        supplier: rowSupplier || match?.supplier || '',
        barcode: match?.barcode || '',
      });
    }
    if (parsed.length === 0) {
      setError('No valid lines found. Format: Name, Unit (g/kg/ml/l/pcs), Qty, Cost, Supplier');
      return;
    }
    setBatchRows((cur) => [...cur, ...parsed]);
    setShowCsvModal(false);
    setNotice(`Queued ${parsed.length} item(s) for receiving.`);
  };

  const submitBatchReceive = async () => {
    if (batchRows.length === 0) return;
    setSavingBatch(true);
    setError('');
    try {
      const res = await apiFetch<{ updatedCount: number; createdCount: number; ingredients: Ingredient[] }>(
        '/inventory/batch-receive',
        {
          method: 'POST',
          token: token(),
          body: {
            items: batchRows.map((r) => ({
              ingredientId: r.ingredientId,
              name: r.name.trim(),
              unit: r.unit,
              quantity: Number(r.quantity),
              costPerUnit: Number(r.costPerUnit),
              supplier: r.supplier.trim(),
              barcode: r.barcode.trim(),
            })),
          },
        },
      );
      setIngredients(res.ingredients);
      setBatchRows([]);
      setNotice(`Received batch: ${res.updatedCount} updated, ${res.createdCount} new ingredient(s) added.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Batch receive failed.');
    } finally {
      setSavingBatch(false);
    }
  };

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
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBarcodeModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs font-bold hover:bg-paper"
          >
            <ScanBarcode size={14} className="text-moss" /> Scan barcode
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs font-bold hover:bg-paper">
            <Camera size={14} className="text-moss" />
            <span>{scanningBill ? 'Reading bill…' : 'Scan bill photo'}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              className="hidden"
              disabled={scanningBill}
              onChange={(e) => {
                void handleBillPhotoUpload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => setShowCsvModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs font-bold hover:bg-paper"
          >
            <FileSpreadsheet size={14} className="text-moss" /> Bulk / CSV
          </button>
          {lowCount > 0 && (
            <span className="flex items-center gap-2 rounded-full bg-orange-50 px-3 py-2 text-xs font-bold text-coral">
              <AlertTriangle size={14} /> {lowCount} low-stock alert{lowCount > 1 ? 's' : ''}
            </span>
          )}
        </div>
      </header>

      {error && <p role="alert" className="rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-leaf p-3 text-xs font-semibold text-moss">{notice}</p>}

      {batchRows.length > 0 && (
        <section className="rounded-xl border border-moss/25 bg-white p-4 shadow-panel sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <b className="text-sm">Receive delivery batch ({batchRows.length} item{batchRows.length > 1 ? 's' : ''})</b>
              <p className="m-0 text-[11px] text-ink/55">
                Review quantities, units, and costs before adding to stock. Matching names/barcodes increment existing stock.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBatchRows([])}
                className="rounded-lg border border-ink/15 px-3 py-2 text-xs font-bold hover:bg-paper"
              >
                Clear batch
              </button>
              <button
                type="button"
                disabled={savingBatch}
                onClick={() => void submitBatchReceive()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                <Check size={14} /> {savingBatch ? 'Receiving…' : `Receive all (${batchRows.length})`}
              </button>
            </div>
          </div>
          <div className="space-y-2">
            {batchRows.map((row) => (
              <div key={row.key} className="grid items-center gap-2 rounded-lg border border-ink/10 p-2.5 sm:grid-cols-12">
                <input
                  value={row.name}
                  onChange={(e) => setBatchRows((cur) => cur.map((r) => (r.key === row.key ? { ...r, name: e.target.value } : r)))}
                  placeholder="Ingredient name"
                  className="rounded-md border border-ink/15 px-2.5 py-1.5 text-xs sm:col-span-3"
                />
                <select
                  value={row.unit}
                  onChange={(e) => setBatchRows((cur) => cur.map((r) => (r.key === row.key ? { ...r, unit: e.target.value as Ingredient['unit'] } : r)))}
                  className="rounded-md border border-ink/15 bg-white px-2 py-1.5 text-xs sm:col-span-2"
                >
                  <option value="g">g</option>
                  <option value="kg">kg</option>
                  <option value="ml">ml</option>
                  <option value="l">l</option>
                  <option value="pcs">pcs</option>
                </select>
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  value={row.quantity}
                  onChange={(e) => setBatchRows((cur) => cur.map((r) => (r.key === row.key ? { ...r, quantity: Number(e.target.value) || 0 } : r)))}
                  aria-label="Quantity"
                  className="rounded-md border border-ink/15 px-2.5 py-1.5 text-xs sm:col-span-2"
                />
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={row.costPerUnit}
                  onChange={(e) => setBatchRows((cur) => cur.map((r) => (r.key === row.key ? { ...r, costPerUnit: Number(e.target.value) || 0 } : r)))}
                  placeholder="₹/unit"
                  aria-label="Cost per unit"
                  className="rounded-md border border-ink/15 px-2.5 py-1.5 text-xs sm:col-span-2"
                />
                <input
                  value={row.supplier}
                  onChange={(e) => setBatchRows((cur) => cur.map((r) => (r.key === row.key ? { ...r, supplier: e.target.value } : r)))}
                  placeholder="Supplier"
                  className="rounded-md border border-ink/15 px-2.5 py-1.5 text-xs sm:col-span-2"
                />
                <button
                  type="button"
                  onClick={() => setBatchRows((cur) => cur.filter((r) => r.key !== row.key))}
                  aria-label="Remove row"
                  className="grid h-8 w-8 place-items-center justify-self-end rounded-md text-coral hover:bg-orange-50"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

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

      {showBarcodeModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4" role="dialog" aria-modal="true">
          <section className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
            <header className="mb-3 flex items-center justify-between">
              <div>
                <p className="mb-0.5 text-[9px] font-bold tracking-[.15em] text-moss">BARCODE RECEIVING</p>
                <h2 className="m-0 font-display text-lg font-extrabold">Scan item barcode</h2>
              </div>
              <button type="button" onClick={() => { stopCamera(); setShowBarcodeModal(false); }} aria-label="Close"><X size={18} /></button>
            </header>
            {cameraActive ? (
              <div className="mb-3 overflow-hidden rounded-xl border border-ink/15 bg-black">
                <video ref={videoRef} playsInline muted className="h-52 w-full object-cover" />
                <div className="flex items-center justify-between bg-ink px-3 py-2 text-xs font-bold text-white">
                  <span>{nativeDetectorSupported ? 'Point camera at barcode…' : 'Read code from camera and enter below'}</span>
                  <button type="button" onClick={stopCamera} className="rounded bg-white/15 px-2.5 py-1 text-[11px] hover:bg-white/25">Stop camera</button>
                </div>
              </div>
            ) : (
              cameraSupported && (
                <button
                  type="button"
                  onClick={() => void startCameraScanner()}
                  className="mb-3 flex w-full items-center justify-center gap-2 rounded-lg bg-leaf py-2.5 text-xs font-bold text-moss hover:opacity-90"
                >
                  <Camera size={14} /> Open camera barcode scanner
                </button>
              )
            )}
            <label className="mb-2.5 flex items-center gap-2 text-[11px] font-semibold text-ink/70">
              <input
                type="checkbox"
                checked={autoAddScan}
                onChange={(e) => setAutoAddScan(e.target.checked)}
              />
              Auto-add directly when camera captures barcode
            </label>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleBarcodeDetected(manualBarcode);
              }}
              className="flex gap-2"
            >
              <input
                autoFocus
                value={manualBarcode}
                onChange={(e) => setManualBarcode(e.target.value)}
                placeholder="Scan with USB scanner or type barcode…"
                className="flex-1 rounded-lg border border-ink/15 px-3 py-2 text-xs"
              />
              <button type="submit" className="rounded-lg bg-ink px-4 py-2 text-xs font-bold text-white">
                Add
              </button>
            </form>
          </section>
        </div>
      )}

      {showCsvModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4" role="dialog" aria-modal="true">
          <section className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl">
            <header className="mb-3 flex items-center justify-between">
              <div>
                <p className="mb-0.5 text-[9px] font-bold tracking-[.15em] text-moss">BULK RECEIVE</p>
                <h2 className="m-0 font-display text-lg font-extrabold">Import CSV or paste delivery lines</h2>
              </div>
              <button type="button" onClick={() => setShowCsvModal(false)} aria-label="Close"><X size={18} /></button>
            </header>
            <p className="mb-2 text-[11px] text-ink/60">Format: <code>Name, Unit (g/kg/ml/l/pcs), Quantity, Cost/unit, Supplier</code></p>
            <label className="mb-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-ink/15 px-3 py-1.5 text-xs font-bold hover:bg-paper">
              <Upload size={13} /> Upload .csv file
              <input
                type="file"
                accept=".csv,text/csv,text/plain"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  void f.text().then((txt) => setCsvText(txt));
                }}
              />
            </label>
            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full rounded-lg border border-ink/15 p-3 font-mono text-xs"
            />
            <footer className="mt-3 flex justify-end gap-2">
              <button type="button" onClick={() => setShowCsvModal(false)} className="rounded-lg border border-ink/15 px-4 py-2 text-xs font-bold">Cancel</button>
              <button type="button" onClick={() => importCsvLines(csvText)} className="rounded-lg bg-ink px-4 py-2 text-xs font-bold text-white">Load into batch</button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
