import { useEffect, useMemo, useState } from 'react';
import { Check, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../api';

type OpenOrder = { _id: string; orderNumber: string; subtotal: number; tax: number; tip: number; total: number; status: string; paymentStatus: string; paymentMethod: string; createdAt: string; tableId: { _id: string; label: string } };
const inr = (amount: number) => `₹${Number(amount || 0).toLocaleString('en-IN')}`;

export default function HotelBilling() {
  const [orders, setOrders] = useState<OpenOrder[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [settling, setSettling] = useState('');
  const [rotateQr, setRotateQr] = useState(false);
  const token = localStorage.getItem('websone-token') || '';
  const load = async () => {
    setLoading(true);
    try { setOrders((await apiFetch<{ orders: OpenOrder[] }>('/billing/open', { token })).orders); setError(''); }
    catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Could not load open checks.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const totals = useMemo(() => orders.reduce((sum, order) => ({ subtotal: sum.subtotal + order.subtotal, tax: sum.tax + order.tax, tips: sum.tips + order.tip, total: sum.total + order.total }), { subtotal: 0, tax: 0, tips: 0, total: 0 }), [orders]);
  const cashSettle = async (order: OpenOrder) => {
    setSettling(order._id);
    try {
      await apiFetch(`/billing/${order._id}/cash`, { method: 'POST', token, body: { rotateQr } });
      setOrders((current) => current.filter((item) => item._id !== order._id));
      setNotice(`${order.orderNumber} recorded as cash paid${rotateQr ? ' · Table QR rotated' : ''}`);
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Cash settlement failed.'); }
    finally { setSettling(''); }
  };
  const grouped = useMemo(() => {
    const groups = new Map<string, { label: string; orders: OpenOrder[]; total: number }>();
    for (const order of orders) {
      const key = order.tableId?._id || order._id;
      const group = groups.get(key) || { label: order.tableId?.label || 'Table', orders: [], total: 0 };
      group.orders.push(order); group.total += order.total; groups.set(key, group);
    }
    return [...groups.values()];
  }, [orders]);

  return <div className="space-y-5"><header className="flex flex-wrap items-end justify-between gap-3"><div><p className="mb-1 text-[9px] font-bold tracking-[.16em] text-moss">PAYMENTS & SETTLEMENT</p><h1 className="m-0 font-display text-3xl font-extrabold">Billing</h1><p className="mb-0 mt-1 text-sm text-ink/55">Open checks and confirmed settlements for this hotel.</p></div><button onClick={() => void load()} className="grid h-10 w-10 place-items-center rounded-lg border border-ink/10 bg-white" aria-label="Refresh billing"><RefreshCw size={16} /></button></header>
    {error && <p role="alert" className="rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}{notice && <p role="status" className="rounded-lg bg-leaf p-3 text-xs font-semibold text-moss">{notice}</p>}
    <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">{[['Open checks', inr(totals.total), `${grouped.length} tables`], ['Food subtotal', inr(totals.subtotal), 'Before tax'], ['Tax', inr(totals.tax), 'Calculated on order'], ['Tips', inr(totals.tips), 'Included in total']].map(([label, amount, hint]) => <article key={label} className="rounded-xl border border-ink/5 bg-white p-4 shadow-panel"><small className="text-xs font-semibold text-ink/55">{label}</small><b className="mt-2 block font-display text-2xl font-extrabold">{amount}</b><small className="mt-1 block text-[10px] text-moss">{hint}</small></article>)}</section>
    <section className="overflow-hidden rounded-xl border border-ink/5 bg-white shadow-panel"><header className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/5 p-4"><div><h2 className="m-0 text-sm font-bold">Open checks</h2><p className="mb-0 mt-1 text-[10px] text-ink/50">Each order is listed separately; cash is marked paid only after staff confirms receipt.</p></div><label className="flex cursor-pointer items-center gap-2 rounded-lg bg-paper px-3 py-2 text-[11px] font-semibold"><input type="checkbox" checked={rotateQr} onChange={(e) => setRotateQr(e.target.checked)} />Rotate table QR after payment (optional)</label></header>{loading ? <p className="p-6 text-xs text-ink/50">Loading bills…</p> : grouped.length ? <div className="divide-y divide-ink/5">{grouped.map((group) => <article key={group.label} className="p-4"><div className="mb-3 flex items-center justify-between"><span><b className="text-xs">{group.label}</b><small className="ml-2 text-[10px] text-ink/45">{group.orders.length} orders</small></span><b className="text-sm">{inr(group.total)}</b></div><div className="space-y-2">{group.orders.map((order) => <div key={order._id} className="flex flex-wrap items-center gap-3 rounded-lg bg-paper px-3 py-2"><span className="min-w-0 flex-1"><b className="block text-[10px]">{order.orderNumber} · {order.status}</b><small className="text-[9px] text-ink/45">Food {inr(order.subtotal)} + tax {inr(order.tax)} + tip {inr(order.tip)}</small></span><b className="text-xs">{inr(order.total)}</b>{order.paymentStatus === 'cash-pending' ? <span className="rounded-full bg-orange-50 px-2 py-1 text-[9px] font-bold text-coral">Cash requested</span> : <button disabled={settling === order._id} onClick={() => void cashSettle(order)} className="rounded-md bg-ink px-3 py-2 text-[9px] font-bold text-white disabled:opacity-50">{settling === order._id ? 'Saving…' : 'Record cash'}</button>}</div>)}</div></article>)}</div> : <div className="p-10 text-center"><span className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-leaf text-moss"><Check size={18} /></span><h3 className="mb-1 mt-3 text-sm font-bold">All checks are settled</h3><p className="m-0 text-xs text-ink/50">New table orders appear here automatically.</p></div>}</section>
    <p className="flex items-center gap-2 text-[10px] text-ink/50"><ShieldCheck size={14} />Card and wallet payments require a provider integration. No card details are stored here.</p>
  </div>;
}