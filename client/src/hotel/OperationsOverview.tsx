import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, Bell, Check, Clock3, Flame, Grid2X2, ShoppingBag, Users } from 'lucide-react';
import { apiFetch } from '../api';
import { formatElapsedMinutes } from '../format';
import { useLanguage } from '../i18n';

type Order = { id: string; table: string; items: string; amount: number; status: string; station?: string; minutes: number };
type Table = { id: number; apiId?: string; label?: string; seats: number; state: 'Available' | 'Seated' | 'Needs help' | 'Ready' | 'Cleaning' };
type View = 'Overview' | 'Floor' | 'Kitchen' | 'Orders' | 'Menu' | 'Inventory' | 'Billing' | 'Team' | 'Reports';

export default function OperationsOverview({ orders, tables, setView, openQrs }: { orders: Order[]; tables: Table[]; setView: (view: View) => void; openQrs?: () => void }) {
  const { t } = useLanguage();
  const [lowStockItems, setLowStockItems] = useState<{ _id: string; name: string; stock: number; unit: string }[]>([]);
  const [cashRequests, setCashRequests] = useState<{ _id: string; orderNumber: string }[]>([]);
  const [stations, setStations] = useState<string[]>(['hot-line', 'grill', 'bar', 'dessert']);
  const [menuCount, setMenuCount] = useState(0);
  const [hasSettings, setHasSettings] = useState(false);
  const [sitePublished, setSitePublished] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(() => localStorage.getItem('dinecore-onboarding-dismissed') === '1');

  useEffect(() => {
    apiFetch<{ ingredients: { _id: string; name: string; stock: number; unit: string; lowStock?: boolean }[] }>('/inventory')
      .then((res) => setLowStockItems((res.ingredients || []).filter((i) => i.lowStock)))
      .catch(() => undefined);
    apiFetch<{ requests: { _id: string; orderNumber: string }[] }>('/payments/cash-requests')
      .then((res) => setCashRequests(res.requests || []))
      .catch(() => undefined);
    apiFetch<{ items?: unknown[]; stations?: string[] }>('/menu')
      .then((res) => {
        if (res.stations?.length) setStations(res.stations);
        setMenuCount((res.items || []).length);
      })
      .catch(() => undefined);
    apiFetch<{ settings?: { wifiSsid?: string; gstin?: string } }>('/hotel/settings')
      .then((res) => setHasSettings(Boolean(res.settings?.wifiSsid || res.settings?.gstin)))
      .catch(() => undefined);
    apiFetch<{ website?: { enabled?: boolean; published?: boolean } }>('/hotel/website')
      .then((res) => setSitePublished(Boolean(res.website?.enabled || res.website?.published)))
      .catch(() => undefined);
  }, []);

  const activeOrders = orders.filter((order) => order.status !== 'Served');
  const overdueOrders = activeOrders.filter((order) => order.minutes >= 20);
  const occupied = tables.filter((table) => table.state === 'Seated' || table.state === 'Ready').length;
  const available = tables.filter((table) => table.state === 'Available').length;
  const needsHelp = tables.filter((table) => table.state === 'Needs help').length;
  const guests = tables.filter((table) => table.state !== 'Available').reduce((total, table) => total + table.seats, 0);

  const alerts: { id: string; title: string; detail: string; target: View; tone: string }[] = [];
  if (lowStockItems.length > 0) {
    alerts.push({
      id: 'low-stock',
      title: `${lowStockItems.length} low-stock alert${lowStockItems.length > 1 ? 's' : ''}`,
      detail: lowStockItems.slice(0, 3).map((i) => `${i.name} (${i.stock} ${i.unit})`).join(', '),
      target: 'Inventory',
      tone: 'bg-orange-50 text-coral border-coral/25',
    });
  }
  if (needsHelp > 0) {
    alerts.push({
      id: 'table-help',
      title: `${needsHelp} table${needsHelp > 1 ? 's' : ''} requesting staff`,
      detail: 'Guests tapped Call staff from their table QR.',
      target: 'Team',
      tone: 'bg-rose-50 text-coral border-coral/25',
    });
  }
  if (cashRequests.length > 0) {
    alerts.push({
      id: 'cash-req',
      title: `${cashRequests.length} cash collection request${cashRequests.length > 1 ? 's' : ''}`,
      detail: 'Guests are ready to pay in cash.',
      target: 'Team',
      tone: 'bg-amber-50 text-amber-800 border-amber-300/60',
    });
  }
  if (overdueOrders.length > 0) {
    alerts.push({
      id: 'overdue',
      title: `${overdueOrders.length} overdue kitchen ticket${overdueOrders.length > 1 ? 's' : ''} (20+ min)`,
      detail: overdueOrders.slice(0, 3).map((o) => `${o.id} (${o.table})`).join(', '),
      target: 'Kitchen',
      tone: 'bg-orange-50 text-coral border-coral/25',
    });
  }

  const cards = [
    { label: t('overview.orders'), value: activeOrders.length, helper: 'Tickets not yet served', icon: ShoppingBag, tone: 'bg-orange-100', target: 'Orders' as View },
    { label: t('overview.occupied'), value: occupied, helper: `${tables.length} configured tables`, icon: Users, tone: 'bg-leaf', target: 'Floor' as View },
    { label: t('overview.available'), value: available, helper: 'Ready to seat', icon: Grid2X2, tone: 'bg-lime-100', target: 'Floor' as View },
    { label: t('overview.requests'), value: alerts.length, helper: alerts.length ? 'Action needed now' : 'All clear', icon: Bell, tone: 'bg-rose-100', target: (alerts[0]?.target || 'Team') as View },
  ];

  const onboardingSteps = [
    { id: 'menu', label: '1. Add 3+ dishes', done: menuCount >= 3, action: () => setView('Menu') },
    { id: 'qr', label: '2. Print Table QRs', done: tables.length > 0, action: () => (openQrs ? openQrs() : setView('Floor')) },
    { id: 'settings', label: '3. Set Wi-Fi & GSTIN', done: hasSettings, action: () => setView('Reports') },
    { id: 'site', label: '4. Publish Website', done: sitePublished, action: () => setView('Overview') },
  ];
  const completedSteps = onboardingSteps.filter((s) => s.done).length;

  return <>
    {!onboardingDismissed && completedSteps < onboardingSteps.length && (
      <section className="mb-5 rounded-xl border border-moss/25 bg-white p-4 shadow-panel">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="m-0 text-[9px] font-bold uppercase tracking-[.16em] text-moss">Quick Launch Checklist · {completedSteps}/4 Complete</p>
            <h2 className="m-0 mt-0.5 text-sm font-bold">Go live in 10 minutes</h2>
          </div>
          <button
            type="button"
            onClick={() => { localStorage.setItem('dinecore-onboarding-dismissed', '1'); setOnboardingDismissed(true); }}
            className="rounded-lg border border-ink/10 px-2.5 py-1 text-[10px] font-bold text-ink/60 hover:bg-paper"
          >
            Dismiss
          </button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {onboardingSteps.map((step) => (
            <button
              key={step.id}
              type="button"
              onClick={step.action}
              className={`flex items-center justify-between rounded-lg border px-3 py-2.5 text-left text-xs font-bold transition ${step.done ? 'border-moss/30 bg-leaf/60 text-moss' : 'border-ink/10 bg-paper text-ink hover:border-moss'}`}
            >
              <span>{step.label}</span>
              {step.done ? <Check size={14} /> : <ArrowRight size={13} />}
            </button>
          ))}
        </div>
      </section>
    )}
    <section className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
      {cards.map(({ label, value, helper, icon: Icon, tone, target }) => (
        <button
          key={label}
          type="button"
          onClick={() => setView(target)}
          className="rounded-xl border border-ink/5 bg-white p-4 text-left shadow-panel transition hover:border-moss/30 sm:p-5"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-ink/55">
            <span>{label}</span>
            <span className={`grid h-8 w-8 place-items-center rounded-lg text-ink ${tone}`}><Icon size={16} /></span>
          </div>
          <b className="mt-3 block font-display text-[26px] font-extrabold">{value}</b>
          <small className="mt-1 block text-[10px] text-ink/50">{helper}</small>
        </button>
      ))}
    </section>

    <section className="mb-5 rounded-xl border border-ink/5 bg-white p-5 shadow-panel">
      <header className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <AlertTriangle size={16} className={alerts.length ? 'text-coral' : 'text-moss'} />
          <h2 className="m-0 text-sm font-bold">Response required</h2>
        </div>
        <span className="rounded-full bg-paper px-2.5 py-0.5 text-[10px] font-bold">
          {alerts.length} alert{alerts.length === 1 ? '' : 's'}
        </span>
      </header>
      {alerts.length === 0 ? (
        <div className="flex items-center gap-2 rounded-lg bg-paper px-3.5 py-3 text-xs text-ink/60">
          <Check size={15} className="text-moss" /> All clear — no low-stock alerts, overdue tickets, or pending calls.
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {alerts.map((alert) => (
            <div key={alert.id} className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${alert.tone}`}>
              <div className="min-w-0">
                <b className="block text-xs">{alert.title}</b>
                <small className="block truncate text-[10px] opacity-80">{alert.detail}</small>
              </div>
              <button
                type="button"
                onClick={() => setView(alert.target)}
                className="flex shrink-0 items-center gap-1 rounded-lg bg-ink px-3 py-1.5 text-[11px] font-bold text-white"
              >
                Go <ArrowRight size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>

    <div className="grid gap-4 xl:grid-cols-2">
      <section className="rounded-xl border border-ink/5 bg-white p-5 shadow-panel">
        <header className="flex items-start justify-between"><div><h2 className="m-0 text-sm font-bold">Live orders</h2><p className="mb-0 mt-1 text-xs text-ink/50">Updates arrive as guests and staff place orders.</p></div><button onClick={() => setView('Orders')} className="flex items-center gap-1 text-xs font-bold text-moss">All orders <ArrowRight size={14} /></button></header>
        {activeOrders.length ? <div className="mt-3 divide-y divide-ink/5">{activeOrders.slice(0, 5).map((order) => <div key={order.id} className="flex items-center gap-3 py-3"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${order.status === 'New' ? 'bg-coral' : order.status === 'Ready' ? 'bg-citrus' : 'bg-moss'}`} /><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><b className="text-xs">{order.table}</b><span className="rounded-full bg-paper px-2 py-0.5 text-[9px] font-bold">{order.status}</span></div><small className="mt-1 block truncate text-[10px] text-ink/50">{order.id} · {order.items}</small></div><div className="text-right"><b className="text-xs">₹{order.amount.toLocaleString('en-IN')}</b><small className="mt-1 flex items-center justify-end gap-1 text-[10px] text-ink/45"><Clock3 size={11} />{formatElapsedMinutes(order.minutes)}</small></div></div>)}</div> : <EmptyState icon={ShoppingBag} title={t('overview.tickets')} detail="Orders placed from a valid table QR will appear here." />}
        <button onClick={() => setView('Kitchen')} className="mt-2 w-full border-t border-ink/5 pt-3 text-left text-xs font-bold text-moss">{t('overview.openKitchen')} <ArrowRight className="ml-1 inline" size={14} /></button>
      </section>
      <section className="rounded-xl border border-ink/5 bg-white p-5 shadow-panel">
        <header className="flex items-start justify-between"><div><h2 className="m-0 text-sm font-bold">{t('overview.floorStatus')}</h2><p className="mb-0 mt-1 text-xs text-ink/50">{tables.length} configured tables · live state</p></div><button onClick={() => setView('Floor')} className="flex items-center gap-1 text-xs font-bold text-moss">{t('floor.title')} <ArrowRight size={14} /></button></header>
        {tables.length ? <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6">{tables.map((table) => <button key={table.apiId || table.id} onClick={() => setView('Floor')} className={`relative aspect-square rounded-lg border text-center ${tableColor(table.state)}`}><b className="block text-xs">{String(table.id).padStart(2, '0')}</b><small className="text-[9px]">{table.seats} seats</small>{table.state === 'Needs help' && <i className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-white bg-coral" />}</button>)}</div> : <EmptyState icon={Grid2X2} title={t('overview.noFloor')} detail={t('overview.addTables')} action={() => setView('Floor')} />}
        {tables.length > 0 && <div className="mt-4 flex flex-wrap gap-4 border-t border-ink/5 pt-3 text-[10px] font-semibold text-ink/55"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-moss" />Occupied</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-ink/15" />Available</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-coral" />Needs help</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-citrus" />Ready</span></div>}
      </section>
      <section className="rounded-xl border border-ink/5 bg-white p-5 shadow-panel xl:col-span-2">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2"><Flame size={17} className="text-coral" /><h2 className="m-0 text-sm font-bold">{t('overview.kitchen')}</h2></div>
          <button onClick={() => setView('Kitchen')} className="flex items-center gap-1 text-xs font-bold text-moss">Pass &amp; stations <ArrowRight size={14} /></button>
        </header>
        <div className="mt-4 grid gap-2 sm:grid-cols-4">
          {stations.map((station) => {
            const count = activeOrders.filter((order) => (order.station || 'hot-line').toLowerCase() === station.toLowerCase()).length;
            return (
              <div key={station} className="flex items-center justify-between rounded-lg bg-paper p-3">
                <span className="text-xs font-semibold capitalize">{station}</span>
                <span className="text-[10px] text-ink/50">{count} active</span>
              </div>
            );
          })}
        </div>
        <p className="mb-0 mt-3 text-[10px] text-ink/45">Preparation estimates and ticket stations update from your configured Pass &amp; stations.</p>
      </section>
      <div className="sr-only" aria-label={`${guests} seats currently occupied`} />
    </div>
  </>;
}

function EmptyState({ icon: Icon, title, detail, action }: { icon: typeof ShoppingBag; title: string; detail: string; action?: () => void }) {
  return <div className="grid min-h-36 place-items-center py-7 text-center"><div><span className="mx-auto grid h-9 w-9 place-items-center rounded-lg bg-leaf text-moss"><Icon size={17} /></span><b className="mt-2 block text-xs">{title}</b><p className="mx-auto mb-0 mt-1 max-w-xs text-[10px] leading-4 text-ink/50">{detail}</p>{action && <button onClick={action} className="mt-3 rounded-md bg-ink px-3 py-2 text-[10px] font-bold text-white">Configure floor</button>}</div></div>;
}

function tableColor(state: Table['state']) { return state === 'Seated' ? 'border-moss/20 bg-leaf/60 text-moss' : state === 'Needs help' ? 'border-coral/30 bg-orange-50 text-coral' : state === 'Ready' ? 'border-citrus bg-lime-50 text-ink' : 'border-ink/10 bg-paper text-ink/55'; }
