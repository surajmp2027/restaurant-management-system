import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, ChefHat, Check, ClipboardCheck, FileSpreadsheet, Flame, History, MessageCircle, Package, Plus, ScanBarcode, Search, ShoppingCart, Trash2, Upload, X } from 'lucide-react';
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
  supplierPhone?: string;
  barcode?: string;
  storageZone?: string;
  parLevel?: number;
  expiryDate?: string;
  daysLeft?: number | null;
  priceSpikePct?: number;
  expiringSoon?: boolean;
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

const token = () => localStorage.getItem('dinecore-token') || '';

export default function InventoryManagement() {
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [invSearch, setInvSearch] = useState('');
  const [zoneFilter, setZoneFilter] = useState<string>('All');
  const filteredIngredients = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return ingredients.filter((item) => {
      if (q && !`${item.name} ${item.supplier || ''} ${item.storageZone || ''}`.toLowerCase().includes(q)) return false;
      if (zoneFilter === 'Low Stock') return Boolean(item.lowStock);
      if (zoneFilter === 'Expiring Soon') return Boolean(item.expiringSoon);
      if (zoneFilter !== 'All') return (item.storageZone || 'Dry Store') === zoneFilter;
      return true;
    });
  }, [ingredients, invSearch, zoneFilter]);
  const invPagination = usePagination(filteredIngredients, 10);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<Ingredient['unit']>('g');
  const [stock, setStock] = useState('1000');
  const [threshold, setThreshold] = useState('200');
  const [cost, setCost] = useState('0.5');
  const [supplier, setSupplier] = useState('');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [storageZone, setStorageZone] = useState('Dry Store');
  const [parLevel, setParLevel] = useState('0');
  const [expiryDate, setExpiryDate] = useState('');
  const [convQty, setConvQty] = useState('');
  const [convFromUnit, setConvFromUnit] = useState<Ingredient['unit']>('kg');
  const [convPackSize, setConvPackSize] = useState('1');
  const [wasteItem, setWasteItem] = useState<Ingredient | null>(null);
  const [wasteQty, setWasteQty] = useState('1');
  const [wasteReason, setWasteReason] = useState<'Expired' | 'Spilled / Burnt' | 'Prep Trim' | 'Staff Meal' | 'Spoiled'>('Expired');
  const [wasteNotes, setWasteNotes] = useState('');
  const [wasteBusy, setWasteBusy] = useState(false);
  const [showPurchaseModal, setShowPurchaseModal] = useState(false);
  const [showBatchPrepModal, setShowBatchPrepModal] = useState(false);
  const [prepTargetId, setPrepTargetId] = useState('');
  const [prepProducedQty, setPrepProducedQty] = useState('5000');
  const [prepComponents, setPrepComponents] = useState<Array<{ ingredientId: string; quantity: string }>>([]);
  const [prepBusy, setPrepBusy] = useState(false);
  const [showBlindModal, setShowBlindModal] = useState(false);
  const [blindCounts, setBlindCounts] = useState<Record<string, string>>({});
  const [blindResult, setBlindResult] = useState<{
    totalVarianceValue: number;
    rows: Array<{ ingredientId: string; name: string; unit: string; expectedStock: number; physicalStock: number; varianceQty: number; varianceValue: number; variancePct: number }>;
  } | null>(null);
  const [blindSubmitting, setBlindSubmitting] = useState(false);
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
          supplierPhone: supplierPhone.trim(),
          storageZone,
          parLevel: Number(parLevel) || 0,
          expiryDate,
        },
      });
      setIngredients((cur) => [...cur, res.ingredient].sort((a, b) => a.name.localeCompare(b.name)));
      setName('');
      setSupplier('');
      setSupplierPhone('');
      setExpiryDate('');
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
            onClick={() => setShowPurchaseModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs font-bold hover:bg-paper"
          >
            <ShoppingCart size={14} className="text-moss" /> Purchase list
          </button>
          <button
            type="button"
            onClick={() => {
              if (!prepTargetId && ingredients.length > 0) setPrepTargetId(ingredients[0]._id);
              if (prepComponents.length === 0 && ingredients.length > 1) {
                setPrepComponents([{ ingredientId: ingredients[1]._id, quantity: '500' }]);
              }
              setShowBatchPrepModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs font-bold hover:bg-paper"
          >
            <ChefHat size={14} className="text-moss" /> Batch prep
          </button>
          <button
            type="button"
            onClick={() => { setShowBlindModal(true); setBlindResult(null); }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs font-bold hover:bg-paper"
          >
            <ClipboardCheck size={14} className="text-moss" /> Blind stock count
          </button>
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
          <label className="block text-[10px] font-bold sm:col-span-2 lg:col-span-2">
            Supplier (optional)
            <input
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              placeholder="e.g. FreshFarm Foods"
              className="mt-1 w-full rounded-lg border border-ink/15 px-3 py-2 text-xs font-normal"
            />
          </label>
          <label className="block text-[10px] font-bold sm:col-span-2 lg:col-span-2">
            Supplier WhatsApp (optional)
            <input
              value={supplierPhone}
              onChange={(e) => setSupplierPhone(e.target.value)}
              placeholder="+91 98..."
              className="mt-1 w-full rounded-lg border border-ink/15 px-3 py-2 text-xs font-normal"
            />
          </label>
          <label className="block text-[10px] font-bold">
            Storage zone
            <select
              value={storageZone}
              onChange={(e) => setStorageZone(e.target.value)}
              className="mt-1 w-full rounded-lg border border-ink/15 bg-white px-2.5 py-2 text-xs font-normal"
            >
              {['Dry Store', 'Walk-in Fridge', 'Freezer', 'Bar', 'Prep Kitchen'].map((z) => (
                <option key={z} value={z}>{z}</option>
              ))}
            </select>
          </label>
          <label className="block text-[10px] font-bold">
            Par level ({unit})
            <input
              type="number"
              min={0}
              value={parLevel}
              onChange={(e) => setParLevel(e.target.value)}
              placeholder="Ideal stock"
              className="mt-1 w-full rounded-lg border border-ink/15 px-3 py-2 text-xs font-normal"
            />
          </label>
          <label className="block text-[10px] font-bold">
            Expiry date (FEFO)
            <input
              type="date"
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-ink/15 px-2.5 py-2 text-xs font-normal"
            />
          </label>
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-paper p-2.5 text-[10px] sm:col-span-2 lg:col-span-6">
            <b className="text-moss">Unit converter:</b>
            <input
              type="number"
              min={0}
              step="any"
              value={convQty}
              onChange={(e) => setConvQty(e.target.value)}
              placeholder="Purchase qty"
              className="w-24 rounded border border-ink/15 bg-white px-2 py-1 text-xs"
            />
            <select
              value={convFromUnit}
              onChange={(e) => setConvFromUnit(e.target.value as Ingredient['unit'])}
              className="rounded border border-ink/15 bg-white px-2 py-1 text-xs"
            >
              {['kg', 'g', 'l', 'ml', 'pcs'].map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
            <span>× pack</span>
            <input
              type="number"
              min={1}
              value={convPackSize}
              onChange={(e) => setConvPackSize(e.target.value)}
              className="w-16 rounded border border-ink/15 bg-white px-2 py-1 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                const raw = (Number(convQty) || 0) * Math.max(1, Number(convPackSize) || 1);
                let out = raw;
                if (convFromUnit === 'kg' && unit === 'g') out = raw * 1000;
                else if (convFromUnit === 'g' && unit === 'kg') out = raw / 1000;
                else if (convFromUnit === 'l' && unit === 'ml') out = raw * 1000;
                else if (convFromUnit === 'ml' && unit === 'l') out = raw / 1000;
                setStock(String(Math.round(out * 1000) / 1000));
              }}
              className="rounded bg-ink px-2.5 py-1 text-[10px] font-bold text-white"
            >
              Apply to opening stock ({unit})
            </button>
          </div>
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

      {ingredients.some((i) => i.expiringSoon) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <span>
            <b>FEFO Alert:</b> {ingredients.filter((i) => i.expiringSoon).length} ingredient(s) expiring within 48 hours — use first!
          </span>
          <button
            type="button"
            onClick={() => setZoneFilter('Expiring Soon')}
            className="rounded-lg bg-amber-600 px-2.5 py-1 text-[10px] font-bold text-white"
          >
            View expiring items
          </button>
        </div>
      )}

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink/5 bg-white p-3 shadow-panel">
        <div className="relative min-w-[200px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/45" />
          <input
            value={invSearch}
            onChange={(e) => setInvSearch(e.target.value)}
            placeholder="Search ingredient, supplier, or zone…"
            className="w-full rounded-lg border border-ink/10 py-2 pl-8 pr-3 text-xs outline-none focus:border-moss"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['All', 'Low Stock', 'Expiring Soon', 'Dry Store', 'Walk-in Fridge', 'Freezer', 'Bar', 'Prep Kitchen'].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setZoneFilter(tab)}
              className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition ${zoneFilter === tab ? 'bg-ink text-white' : 'bg-paper text-ink/65 hover:text-ink'}`}
            >
              {tab}
            </button>
          ))}
        </div>
      </section>

      {loading ? (
        <div className="animate-pulse space-y-2 rounded-xl bg-white p-4">
          {[1, 2, 3, 4].map((i) => <div key={i} className="h-14 rounded-lg bg-paper" />)}
        </div>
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
                    {item.storageZone && (
                      <span className="rounded-full bg-paper px-2 py-0.5 text-[9px] font-semibold text-ink/60">
                        {item.storageZone}
                      </span>
                    )}
                    {item.expiringSoon && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-bold text-amber-800">
                        Use First (FEFO) · {item.expiryDate}
                      </span>
                    )}
                    {item.daysLeft !== null && item.daysLeft !== undefined && (
                      <span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${item.daysLeft <= 2 ? 'bg-orange-100 text-coral' : 'bg-leaf/60 text-moss'}`}>
                        ~{item.daysLeft}d left
                      </span>
                    )}
                    {(item.priceSpikePct || 0) > 10 && (
                      <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[9px] font-bold text-coral">
                        ↑ +{item.priceSpikePct}% rate hike
                      </span>
                    )}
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
                  {item.lowStock && item.supplierPhone && (
                    <a
                      href={`https://wa.me/${item.supplierPhone.replace(/[^\d]/g, '')}?text=${encodeURIComponent(`Hi${item.supplier ? ` ${item.supplier}` : ''}, please restock ${Math.max(1, Math.ceil(item.lowStockThreshold * 2 - item.stock))} ${item.unit} of ${item.name}.`)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded border border-moss/30 bg-leaf/50 px-2 py-1 text-[10px] font-bold text-moss no-underline hover:bg-leaf"
                      title="Order restock via WhatsApp"
                    >
                      <MessageCircle size={11} /> Restock
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => { setWasteItem(item); setWasteQty('1'); setWasteNotes(''); }}
                    className="flex items-center gap-1 rounded border border-coral/30 bg-orange-50/60 px-2 py-1 text-[10px] font-bold text-coral hover:bg-orange-100"
                    title="Log wastage, spoilage, or staff meal"
                  >
                    <Flame size={11} /> Waste
                  </button>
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
      {showBlindModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4">
          <section className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-2xl bg-white p-5 shadow-2xl">
            <header className="mb-3 flex items-start justify-between gap-3 border-b border-ink/10 pb-3">
              <div>
                <p className="m-0 text-[9px] font-bold uppercase tracking-[.16em] text-moss">Anti-Pilferage Audit</p>
                <h2 className="m-0 mt-1 font-display text-xl font-extrabold">Blind Stock Count</h2>
                <p className="m-0 mt-0.5 text-xs text-ink/55">Enter physical closing counts without viewing expected stock. Variance is revealed after submission.</p>
              </div>
              <button type="button" onClick={() => setShowBlindModal(false)} aria-label="Close"><X size={18} /></button>
            </header>
            {blindResult ? (
              <div className="flex-1 space-y-3 overflow-y-auto">
                <div className="rounded-xl bg-paper p-3 text-xs">
                  <span>Net stock variance value: </span>
                  <b className={blindResult.totalVarianceValue < 0 ? 'text-coral' : 'text-moss'}>
                    {blindResult.totalVarianceValue < 0 ? `-₹${Math.abs(blindResult.totalVarianceValue)}` : `+₹${blindResult.totalVarianceValue}`}
                  </b>
                </div>
                <div className="divide-y divide-ink/10 rounded-xl border border-ink/10">
                  {blindResult.rows.map((r) => (
                    <div key={r.ingredientId} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                      <div>
                        <b>{r.name}</b>
                        <small className="ml-2 text-ink/55">Expected {r.expectedStock} {r.unit} · Counted {r.physicalStock} {r.unit}</small>
                      </div>
                      <b className={r.varianceQty < 0 ? 'text-coral' : 'text-moss'}>
                        {r.varianceQty > 0 ? `+${r.varianceQty}` : r.varianceQty} {r.unit} ({r.variancePct}%) · ₹{r.varianceValue}
                      </b>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex-1 space-y-2 overflow-y-auto pr-1">
                {ingredients.map((item) => (
                  <div key={item._id} className="flex items-center justify-between gap-3 rounded-lg border border-ink/10 px-3 py-2 text-xs">
                    <span><b>{item.name}</b> <small className="text-ink/50">({item.unit})</small></span>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      placeholder={`Physical ${item.unit}`}
                      value={blindCounts[item._id] ?? ''}
                      onChange={(e) => setBlindCounts((cur) => ({ ...cur, [item._id]: e.target.value }))}
                      className="w-32 rounded-lg border border-ink/15 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                ))}
              </div>
            )}
            <footer className="mt-4 flex justify-end gap-2 border-t border-ink/10 pt-3">
              <button type="button" onClick={() => setShowBlindModal(false)} className="rounded-lg border border-ink/15 px-4 py-2 text-xs font-bold">
                Close
              </button>
              {!blindResult && (
                <button
                  type="button"
                  disabled={blindSubmitting}
                  onClick={async () => {
                    const items = Object.entries(blindCounts)
                      .filter(([, val]) => val !== '')
                      .map(([ingredientId, val]) => ({ ingredientId, physicalStock: Number(val) || 0 }));
                    if (!items.length) return setError('Enter at least one physical count.');
                    setBlindSubmitting(true);
                    try {
                      const res = await apiFetch<typeof blindResult>('/inventory/blind-count', {
                        method: 'POST',
                        token: token(),
                        body: { items, applyUpdate: true },
                      });
                      setBlindResult(res);
                      void load();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Blind count failed.');
                    } finally {
                      setBlindSubmitting(false);
                    }
                  }}
                  className="rounded-lg bg-ink px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  {blindSubmitting ? 'Calculating…' : 'Submit & view variance'}
                </button>
              )}
            </footer>
          </section>
        </div>
      )}
      {wasteItem && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4">
          <section className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
            <header className="mb-3 flex items-start justify-between">
              <div>
                <p className="m-0 text-[9px] font-bold uppercase tracking-[.16em] text-coral">Wastage &amp; Spoilage Log</p>
                <h2 className="m-0 mt-1 font-display text-xl font-extrabold">{wasteItem.name}</h2>
              </div>
              <button type="button" onClick={() => setWasteItem(null)} aria-label="Close"><X size={18} /></button>
            </header>
            <div className="space-y-3 text-xs">
              <label className="block font-bold">
                Quantity wasted ({wasteItem.unit})
                <input
                  type="number"
                  min={0.01}
                  step="any"
                  value={wasteQty}
                  onChange={(e) => setWasteQty(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-ink/15 px-3 py-2 text-xs font-normal"
                />
              </label>
              <label className="block font-bold">
                Reason
                <select
                  value={wasteReason}
                  onChange={(e) => setWasteReason(e.target.value as typeof wasteReason)}
                  className="mt-1 w-full rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs font-normal"
                >
                  {['Expired', 'Spilled / Burnt', 'Prep Trim', 'Staff Meal', 'Spoiled'].map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </label>
              <label className="block font-bold">
                Notes (optional)
                <input
                  value={wasteNotes}
                  onChange={(e) => setWasteNotes(e.target.value)}
                  placeholder="e.g. Walk-in shelf 2"
                  className="mt-1 w-full rounded-lg border border-ink/15 px-3 py-2 text-xs font-normal"
                />
              </label>
            </div>
            <footer className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setWasteItem(null)} className="rounded-lg border border-ink/15 px-4 py-2 text-xs font-bold">Cancel</button>
              <button
                type="button"
                disabled={wasteBusy}
                onClick={async () => {
                  setWasteBusy(true);
                  try {
                    const res = await apiFetch<{ lossValue: number }>(`/inventory/${wasteItem._id}/waste`, {
                      method: 'POST',
                      token: token(),
                      body: { quantity: Number(wasteQty) || 1, reason: wasteReason, notes: wasteNotes },
                    });
                    setNotice(`Logged ${wasteReason} on ${wasteItem.name} (loss ₹${res.lossValue})`);
                    setWasteItem(null);
                    void load();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Could not log wastage.');
                  } finally {
                    setWasteBusy(false);
                  }
                }}
                className="rounded-lg bg-coral px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {wasteBusy ? 'Saving…' : 'Record waste'}
              </button>
            </footer>
          </section>
        </div>
      )}
      {showPurchaseModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4">
          <section className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl bg-white p-5 shadow-2xl">
            <header className="mb-3 flex items-start justify-between border-b border-ink/10 pb-3">
              <div>
                <p className="m-0 text-[9px] font-bold uppercase tracking-[.16em] text-moss">Par-Level Auto Shopping List</p>
                <h2 className="m-0 mt-1 font-display text-xl font-extrabold">Today&apos;s Purchase Order by Supplier</h2>
              </div>
              <button type="button" onClick={() => setShowPurchaseModal(false)} aria-label="Close"><X size={18} /></button>
            </header>
            <div className="flex-1 space-y-3 overflow-y-auto">
              {(() => {
                const needOrder = ingredients.filter((i) => {
                  const target = (i.parLevel || 0) > 0 ? i.parLevel! : i.lowStockThreshold * 2;
                  return i.lowStock || i.stock < target;
                });
                if (!needOrder.length) return <p className="py-6 text-center text-xs text-ink/50">All ingredients are above par level!</p>;
                const bySup = new Map<string, { phone: string; rows: Array<{ name: string; orderQty: number; unit: string; estCost: number }> }>();
                for (const item of needOrder) {
                  const target = (item.parLevel || 0) > 0 ? item.parLevel! : item.lowStockThreshold * 2;
                  const orderQty = Math.max(1, Math.ceil(target - item.stock));
                  const sup = item.supplier || 'Unassigned Supplier';
                  const cur = bySup.get(sup) || { phone: item.supplierPhone || '', rows: [] };
                  if (!cur.phone && item.supplierPhone) cur.phone = item.supplierPhone;
                  cur.rows.push({ name: item.name, orderQty, unit: item.unit, estCost: Math.round(orderQty * item.costPerUnit) });
                  bySup.set(sup, cur);
                }
                return [...bySup.entries()].map(([sup, data]) => {
                  const totalEst = data.rows.reduce((s, r) => s + r.estCost, 0);
                  const msg = `Purchase Order for ${sup}:\n` + data.rows.map((r) => `• ${r.name}: ${r.orderQty} ${r.unit}`).join('\n');
                  return (
                    <div key={sup} className="rounded-xl border border-ink/10 bg-paper p-3 text-xs">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <b>{sup} · Est. ₹{totalEst.toLocaleString('en-IN')}</b>
                        {data.phone && (
                          <a
                            href={`https://wa.me/${data.phone.replace(/[^\d]/g, '')}?text=${encodeURIComponent(msg)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-moss px-2.5 py-1 text-[10px] font-bold text-white no-underline"
                          >
                            <MessageCircle size={11} /> Send WhatsApp PO
                          </a>
                        )}
                      </div>
                      <div className="space-y-1">
                        {data.rows.map((r) => (
                          <div key={r.name} className="flex justify-between">
                            <span>{r.name}</span>
                            <b>+{r.orderQty} {r.unit} (₹{r.estCost})</b>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </section>
        </div>
      )}
      {showBatchPrepModal && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-4">
          <section className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
            <header className="mb-3 flex items-start justify-between">
              <div>
                <p className="m-0 text-[9px] font-bold uppercase tracking-[.16em] text-moss">Sub-Recipe Production</p>
                <h2 className="m-0 mt-1 font-display text-xl font-extrabold">Batch Prep</h2>
              </div>
              <button type="button" onClick={() => setShowBatchPrepModal(false)} aria-label="Close"><X size={18} /></button>
            </header>
            <div className="space-y-3 text-xs">
              <label className="block font-bold">
                Produced prep / base item
                <select value={prepTargetId} onChange={(e) => setPrepTargetId(e.target.value)} className="mt-1 w-full rounded-lg border border-ink/15 bg-white px-3 py-2 text-xs font-normal">
                  {ingredients.map((i) => <option key={i._id} value={i._id}>{i.name} ({i.unit})</option>)}
                </select>
              </label>
              <label className="block font-bold">
                Produced quantity
                <input type="number" min={1} value={prepProducedQty} onChange={(e) => setPrepProducedQty(e.target.value)} className="mt-1 w-full rounded-lg border border-ink/15 px-3 py-2 text-xs font-normal" />
              </label>
              <div>
                <div className="mb-1.5 flex items-center justify-between font-bold">
                  <span>Raw ingredients consumed</span>
                  <button
                    type="button"
                    onClick={() => ingredients[0] && setPrepComponents((c) => [...c, { ingredientId: ingredients[0]._id, quantity: '250' }])}
                    className="rounded border border-ink/15 px-2 py-0.5 text-[10px]"
                  >
                    + Add raw item
                  </button>
                </div>
                <div className="max-h-40 space-y-1.5 overflow-y-auto">
                  {prepComponents.map((comp, idx) => (
                    <div key={idx} className="flex gap-2">
                      <select
                        value={comp.ingredientId}
                        onChange={(e) => setPrepComponents((cur) => cur.map((r, i) => (i === idx ? { ...r, ingredientId: e.target.value } : r)))}
                        className="flex-1 rounded border border-ink/15 bg-white px-2 py-1.5 text-xs"
                      >
                        {ingredients.map((i) => <option key={i._id} value={i._id}>{i.name} ({i.unit})</option>)}
                      </select>
                      <input
                        type="number"
                        min={0.01}
                        step="any"
                        value={comp.quantity}
                        onChange={(e) => setPrepComponents((cur) => cur.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))}
                        className="w-24 rounded border border-ink/15 px-2 py-1.5 text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <footer className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setShowBatchPrepModal(false)} className="rounded-lg border border-ink/15 px-4 py-2 text-xs font-bold">Cancel</button>
              <button
                type="button"
                disabled={prepBusy}
                onClick={async () => {
                  if (!prepTargetId || !prepComponents.length) return setError('Select a target and at least one raw component.');
                  setPrepBusy(true);
                  try {
                    await apiFetch('/inventory/batch-prep', {
                      method: 'POST',
                      token: token(),
                      body: {
                        targetIngredientId: prepTargetId,
                        producedQuantity: Number(prepProducedQty) || 1,
                        components: prepComponents.map((c) => ({ ingredientId: c.ingredientId, quantity: Number(c.quantity) || 0 })).filter((c) => c.quantity > 0),
                      },
                    });
                    setShowBatchPrepModal(false);
                    setNotice('Batch prep stock updated!');
                    void load();
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Batch prep failed.');
                  } finally {
                    setPrepBusy(false);
                  }
                }}
                className="rounded-lg bg-ink px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {prepBusy ? 'Updating…' : 'Complete batch prep'}
              </button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
