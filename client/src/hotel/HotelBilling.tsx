import { useEffect, useMemo, useState } from 'react';
import { Check, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../api';

type OpenOrder = { _id: string; orderNumber: string; subtotal: number; tax: number; tip: number; total: number; status: string; paymentStatus: string; paymentMethod: string; createdAt: string; tableId: { _id: string; label: string } };
type OrderMargin = { orderId: string; revenueExTax: number; recipeCost: number; grossProfit: number; marginPct: number };
type MarginSummary = {
  openOrders: OrderMargin[];
  today: {
    paidOrderCount: number;
    collectionsTotal: number;
    cashCollections: number;
    digitalCollections: number;
    revenueExTax: number;
    recipeCogsToday: number;
    grossProfitToday: number;
    marginPctToday: number;
    inventoryStockValue: number;
    inventoryPurchasesToday: number;
    lowStockCount: number;
  };
};
const inr = (amount: number) => `₹${Number(amount || 0).toLocaleString('en-IN')}`;

export default function HotelBilling() {
  const [orders, setOrders] = useState<OpenOrder[]>([]);
  const [marginSummary, setMarginSummary] = useState<MarginSummary | null>(null);
  const [showMarginLedger, setShowMarginLedger] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [settling, setSettling] = useState('');
  const [rotateQr, setRotateQr] = useState(false);
  const [splitTableId, setSplitTableId] = useState<string | null>(null);
  const [splitCash, setSplitCash] = useState('');
  const [splitUpi, setSplitUpi] = useState('');
  const [splitCard, setSplitCard] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const [openRes, marginRes] = await Promise.all([
        apiFetch<{ orders: OpenOrder[] }>('/billing/open'),
        apiFetch<MarginSummary>('/billing/margin-summary').catch(() => null),
      ]);
      setOrders(openRes.orders);
      setMarginSummary(marginRes);
      setError('');
    }
    catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Could not load open checks.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const marginMap = useMemo(() => new Map((marginSummary?.openOrders || []).map((m) => [m.orderId, m])), [marginSummary]);
  const totals = useMemo(() => orders.reduce((sum, order) => ({ subtotal: sum.subtotal + order.subtotal, tax: sum.tax + order.tax, tips: sum.tips + order.tip, total: sum.total + order.total }), { subtotal: 0, tax: 0, tips: 0, total: 0 }), [orders]);
  const cashSettle = async (order: OpenOrder) => {
    setSettling(order._id);
    try {
      await apiFetch(`/billing/${order._id}/cash`, { method: 'POST', body: { rotateQr } });
      setOrders((current) => current.filter((item) => item._id !== order._id));
      setNotice(`${order.orderNumber} recorded as cash paid${rotateQr ? ' · Table QR rotated' : ''}`);
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Cash settlement failed.'); }
    finally { setSettling(''); }
  };
  const settleTableAll = async (
    tableId: string,
    label: string,
    method: 'cash' | 'upi' | 'card' | 'split',
    splits: { method: string; amount: number }[] = [],
  ) => {
    setSettling(`table:${tableId}`);
    try {
      const res = await apiFetch<{ settledCount: number; total: number }>(`/billing/table/${tableId}/settle`, {
        method: 'POST',
        body: { method, splits, rotateQr },
      });
      setOrders((cur) => cur.filter((o) => (o.tableId?._id || o._id) !== tableId));
      setSplitTableId(null);
      setNotice(`${label}: settled ${res.settledCount} order(s) (${inr(res.total)}) via ${method.toUpperCase()}${rotateQr ? ' · QR rotated' : ''}`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Table settlement failed.');
    } finally {
      setSettling('');
    }
  };
  const grouped = useMemo(() => {
    const groups = new Map<string, { tableId: string; label: string; orders: OpenOrder[]; total: number }>();
    for (const order of orders) {
      const key = order.tableId?._id || order._id;
      const group = groups.get(key) || { tableId: key, label: order.tableId?.label || 'Table', orders: [], total: 0 };
      group.orders.push(order); group.total += order.total; groups.set(key, group);
    }
    return [...groups.values()];
  }, [orders]);

  return <div className="space-y-5"><header className="flex flex-wrap items-end justify-between gap-3"><div><p className="mb-1 text-[9px] font-bold tracking-[.16em] text-moss">PAYMENTS & SETTLEMENT</p><h1 className="m-0 font-display text-3xl font-extrabold">Billing</h1><p className="mb-0 mt-1 text-sm text-ink/55">Open checks, combined table settlement, and split payments.</p></div><button onClick={() => void load()} className="grid h-10 w-10 place-items-center rounded-lg border border-ink/10 bg-white" aria-label="Refresh billing"><RefreshCw size={16} /></button></header>
    {error && <p role="alert" className="rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}{notice && <p role="status" className="rounded-lg bg-leaf p-3 text-xs font-semibold text-moss">{notice}</p>}
    <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[['Open checks', inr(totals.total), `${grouped.length} tables`], ['Food subtotal', inr(totals.subtotal), 'Before tax'], ['Tax', inr(totals.tax), 'Calculated on order'], ['Tips', inr(totals.tips), 'Included in total']].map(([label, amount, hint]) => <article key={label} className="rounded-xl border border-ink/5 bg-white p-4 shadow-panel"><small className="text-xs font-semibold text-ink/55">{label}</small><b className="mt-2 block font-display text-2xl font-extrabold">{amount}</b><small className="mt-1 block text-[10px] text-moss">{hint}</small></article>)}</section>
    {marginSummary && (
      <section className="rounded-xl border border-ink/10 bg-white p-4 shadow-panel">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="m-0 text-[9px] font-bold uppercase tracking-[.16em] text-moss">Internal Ledger · Admin &amp; Manager Only</p>
            <h2 className="m-0 mt-0.5 text-sm font-bold">Ground collections vs. Recipe COGS &amp; Inventory</h2>
          </div>
          <button
            type="button"
            onClick={() => setShowMarginLedger((v) => !v)}
            className="rounded-lg border border-ink/10 px-2.5 py-1 text-[10px] font-bold text-ink/70 hover:bg-paper"
          >
            {showMarginLedger ? 'Hide ledger' : 'Show ledger'}
          </button>
        </div>
        {showMarginLedger && (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <article className="rounded-lg bg-paper p-3">
              <small className="text-[10px] font-semibold text-ink/55">Today collections ({marginSummary.today.paidOrderCount} bills)</small>
              <b className="mt-1 block font-display text-lg font-extrabold">{inr(marginSummary.today.collectionsTotal)}</b>
              <small className="text-[10px] text-ink/55">Cash {inr(marginSummary.today.cashCollections)} · Digital {inr(marginSummary.today.digitalCollections)}</small>
            </article>
            <article className="rounded-lg bg-paper p-3">
              <small className="text-[10px] font-semibold text-ink/55">Recipe COGS (settled today)</small>
              <b className="mt-1 block font-display text-lg font-extrabold">{inr(marginSummary.today.recipeCogsToday)}</b>
              <small className="text-[10px] text-ink/55">Ex-tax revenue {inr(marginSummary.today.revenueExTax)}</small>
            </article>
            <article className="rounded-lg bg-leaf/40 p-3">
              <small className="text-[10px] font-semibold text-moss">Gross profit &amp; margin</small>
              <b className="mt-1 block font-display text-lg font-extrabold text-moss">{inr(marginSummary.today.grossProfitToday)}</b>
              <small className="text-[10px] font-semibold text-moss">{marginSummary.today.marginPctToday}% food margin</small>
            </article>
            <article className="rounded-lg bg-paper p-3">
              <small className="text-[10px] font-semibold text-ink/55">Inventory on hand</small>
              <b className="mt-1 block font-display text-lg font-extrabold">{inr(marginSummary.today.inventoryStockValue)}</b>
              <small className="text-[10px] text-ink/55">
                {marginSummary.today.inventoryPurchasesToday > 0 ? `Received today ${inr(marginSummary.today.inventoryPurchasesToday)} · ` : ''}
                {marginSummary.today.lowStockCount} low-stock alerts
              </small>
            </article>
          </div>
        )}
      </section>
    )}
    <section className="overflow-hidden rounded-xl border border-ink/5 bg-white shadow-panel"><header className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/5 p-4"><div><h2 className="m-0 text-sm font-bold">Open checks</h2><p className="mb-0 mt-1 text-[10px] text-ink/50">Settle individual orders or combine all open orders for a table in one click.</p></div><label className="flex cursor-pointer items-center gap-2 rounded-lg bg-paper px-3 py-2 text-[11px] font-semibold"><input type="checkbox" checked={rotateQr} onChange={(e) => setRotateQr(e.target.checked)} />Rotate table QR after payment (optional)</label></header>{loading ? <div className="animate-pulse space-y-3 p-4">{[1, 2, 3].map((i) => <div key={i} className="h-20 rounded-xl bg-paper" />)}</div> : grouped.length ? <div className="divide-y divide-ink/5">{grouped.map((group) => (
      <article key={group.tableId} className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <span><b className="text-xs">{group.label}</b><small className="ml-2 text-[10px] text-ink/45">{group.orders.length} orders</small></span>
          <div className="flex flex-wrap items-center gap-1.5">
            <b className="mr-1 text-sm">{inr(group.total)}</b>
            <button disabled={settling === `table:${group.tableId}`} onClick={() => void settleTableAll(group.tableId, group.label, 'cash')} className="rounded-md bg-ink px-2.5 py-1.5 text-[10px] font-bold text-white disabled:opacity-50">Settle all Cash</button>
            <button disabled={settling === `table:${group.tableId}`} onClick={() => void settleTableAll(group.tableId, group.label, 'upi')} className="rounded-md bg-moss px-2.5 py-1.5 text-[10px] font-bold text-white disabled:opacity-50">UPI</button>
            <button disabled={settling === `table:${group.tableId}`} onClick={() => void settleTableAll(group.tableId, group.label, 'card')} className="rounded-md border border-ink/15 px-2.5 py-1.5 text-[10px] font-bold hover:bg-paper disabled:opacity-50">Card</button>
            <button onClick={() => { setSplitTableId(splitTableId === group.tableId ? null : group.tableId); setSplitCash(String(Math.ceil(group.total / 2))); setSplitUpi(String(Math.floor(group.total / 2))); setSplitCard('0'); }} className="rounded-md border border-ink/15 px-2.5 py-1.5 text-[10px] font-bold hover:bg-paper">Split</button>
          </div>
        </div>
        {splitTableId === group.tableId && (
          <div className="mb-3 flex flex-wrap items-end gap-2 rounded-lg border border-ink/10 bg-paper p-3 text-xs">
            <label className="text-[10px] font-bold">Cash (₹)<input type="number" min={0} value={splitCash} onChange={(e) => setSplitCash(e.target.value)} className="mt-1 block w-24 rounded border border-ink/15 bg-white px-2 py-1 text-xs font-normal" /></label>
            <label className="text-[10px] font-bold">UPI (₹)<input type="number" min={0} value={splitUpi} onChange={(e) => setSplitUpi(e.target.value)} className="mt-1 block w-24 rounded border border-ink/15 bg-white px-2 py-1 text-xs font-normal" /></label>
            <label className="text-[10px] font-bold">Card (₹)<input type="number" min={0} value={splitCard} onChange={(e) => setSplitCard(e.target.value)} className="mt-1 block w-24 rounded border border-ink/15 bg-white px-2 py-1 text-xs font-normal" /></label>
            <button
              disabled={settling === `table:${group.tableId}`}
              onClick={() => {
                const splits = [
                  { method: 'cash', amount: Number(splitCash) || 0 },
                  { method: 'upi', amount: Number(splitUpi) || 0 },
                  { method: 'card', amount: Number(splitCard) || 0 },
                ].filter((s) => s.amount > 0);
                const sum = splits.reduce((a, b) => a + b.amount, 0);
                if (sum < group.total) return setError(`Split total (${inr(sum)}) must be at least ${inr(group.total)}.`);
                void settleTableAll(group.tableId, group.label, 'split', splits);
              }}
              className="rounded-md bg-ink px-3 py-1.5 text-[10px] font-bold text-white"
            >
              Confirm split ({inr(group.total)})
            </button>
          </div>
        )}
        <div className="space-y-2">{group.orders.map((order) => {
          const margin = showMarginLedger ? marginMap.get(order._id) : undefined;
          return <div key={order._id} className="flex flex-wrap items-center gap-3 rounded-lg bg-paper px-3 py-2"><span className="min-w-0 flex-1"><b className="block text-[10px]">{order.orderNumber} · {order.status}</b><small className="text-[9px] text-ink/45">Food {inr(order.subtotal)} + tax {inr(order.tax)} + tip {inr(order.tip)}</small>{margin && <small className="ml-2 inline-block rounded bg-white px-1.5 py-0.5 text-[9px] font-semibold text-moss">Internal COGS {inr(margin.recipeCost)} · Profit {inr(margin.grossProfit)} ({margin.marginPct}%)</small>}</span><b className="text-xs">{inr(order.total)}</b>{order.paymentStatus === 'cash-pending' ? <span className="rounded-full bg-orange-50 px-2 py-1 text-[9px] font-bold text-coral">Cash requested</span> : <button disabled={settling === order._id} onClick={() => void cashSettle(order)} className="rounded-md bg-ink px-3 py-2 text-[9px] font-bold text-white disabled:opacity-50">{settling === order._id ? 'Saving…' : 'Record cash'}</button>}</div>;
        })}</div>
      </article>
    ))}</div> : <div className="p-10 text-center"><span className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-leaf text-moss"><Check size={18} /></span><h3 className="mb-1 mt-3 text-sm font-bold">All checks are settled</h3><p className="m-0 text-xs text-ink/50">New table orders appear here automatically.</p></div>}</section>
    <p className="flex items-center gap-2 text-[10px] text-ink/50"><ShieldCheck size={14} />Card and wallet payments require a provider integration. No card details are stored here.</p>
  </div>;
}
