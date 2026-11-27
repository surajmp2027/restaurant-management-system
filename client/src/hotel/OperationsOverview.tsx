import { ArrowRight, Bell, Clock3, Flame, Grid2X2, ShoppingBag, Users } from 'lucide-react';
import { useLanguage } from '../i18n';

type Order = { id: string; table: string; items: string; amount: number; status: string; minutes: number };
type Table = { id: number; apiId?: string; seats: number; state: 'Available' | 'Seated' | 'Needs help' | 'Ready' };
type View = 'Overview' | 'Floor' | 'Kitchen' | 'Orders' | 'Menu' | 'Inventory' | 'Billing' | 'Team' | 'Reports';

export default function OperationsOverview({ orders, tables, setView }: { orders: Order[]; tables: Table[]; setView: (view: View) => void }) {
  const { t } = useLanguage();
  const activeOrders = orders.filter((order) => order.status !== 'Served');
  const occupied = tables.filter((table) => table.state === 'Seated' || table.state === 'Ready').length;
  const available = tables.filter((table) => table.state === 'Available').length;
  const needsHelp = tables.filter((table) => table.state === 'Needs help').length;
  const guests = tables.filter((table) => table.state !== 'Available').reduce((total, table) => total + table.seats, 0);
  const cards = [
    { label: t('overview.orders'), value: activeOrders.length, helper: 'Tickets not yet served', icon: ShoppingBag, tone: 'bg-orange-100' },
    { label: t('overview.occupied'), value: occupied, helper: `${tables.length} configured tables`, icon: Users, tone: 'bg-leaf' },
    { label: t('overview.available'), value: available, helper: 'Ready to seat', icon: Grid2X2, tone: 'bg-lime-100' },
    { label: t('overview.requests'), value: needsHelp, helper: 'Waiting for staff', icon: Bell, tone: 'bg-rose-100' },
  ];

  return <>
    <section className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
      {cards.map(({ label, value, helper, icon: Icon, tone }) => <article key={label} className="rounded-xl border border-ink/5 bg-white p-4 shadow-panel sm:p-5"><div className="flex items-center justify-between text-xs font-semibold text-ink/55"><span>{label}</span><span className={`grid h-8 w-8 place-items-center rounded-lg ${tone}`}><Icon size={16} /></span></div><b className="mt-3 block font-display text-[26px] font-extrabold">{value}</b><small className="mt-1 block text-[10px] text-ink/50">{helper}</small></article>)}
    </section>
    <div className="grid gap-4 xl:grid-cols-2">
      <section className="rounded-xl border border-ink/5 bg-white p-5 shadow-panel">
        <header className="flex items-start justify-between"><div><h2 className="m-0 text-sm font-bold">Live orders</h2><p className="mb-0 mt-1 text-xs text-ink/50">Updates arrive as guests and staff place orders.</p></div><button onClick={() => setView('Orders')} className="flex items-center gap-1 text-xs font-bold text-moss">All orders <ArrowRight size={14} /></button></header>
        {activeOrders.length ? <div className="mt-3 divide-y divide-ink/5">{activeOrders.slice(0, 5).map((order) => <div key={order.id} className="flex items-center gap-3 py-3"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${order.status === 'New' ? 'bg-coral' : order.status === 'Ready' ? 'bg-citrus' : 'bg-moss'}`} /><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><b className="text-xs">{order.table}</b><span className="rounded-full bg-paper px-2 py-0.5 text-[9px] font-bold">{order.status}</span></div><small className="mt-1 block truncate text-[10px] text-ink/50">{order.id} · {order.items}</small></div><div className="text-right"><b className="text-xs">₹{order.amount.toLocaleString('en-IN')}</b><small className="mt-1 flex items-center justify-end gap-1 text-[10px] text-ink/45"><Clock3 size={11} />{order.minutes} min</small></div></div>)}</div> : <EmptyState icon={ShoppingBag} title={t('overview.tickets')} detail="Orders placed from a valid table QR will appear here." />}
        <button onClick={() => setView('Kitchen')} className="mt-2 w-full border-t border-ink/5 pt-3 text-left text-xs font-bold text-moss">{t('overview.openKitchen')} <ArrowRight className="ml-1 inline" size={14} /></button>
      </section>
      <section className="rounded-xl border border-ink/5 bg-white p-5 shadow-panel">
        <header className="flex items-start justify-between"><div><h2 className="m-0 text-sm font-bold">{t('overview.floorStatus')}</h2><p className="mb-0 mt-1 text-xs text-ink/50">{tables.length} configured tables · live state</p></div><button onClick={() => setView('Floor')} className="flex items-center gap-1 text-xs font-bold text-moss">{t('floor.title')} <ArrowRight size={14} /></button></header>
        {tables.length ? <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-6">{tables.map((table) => <button key={table.apiId || table.id} onClick={() => setView('Floor')} className={`relative aspect-square rounded-lg border text-center ${tableColor(table.state)}`}><b className="block text-xs">{String(table.id).padStart(2, '0')}</b><small className="text-[9px]">{table.seats} seats</small>{table.state === 'Needs help' && <i className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-white bg-coral" />}</button>)}</div> : <EmptyState icon={Grid2X2} title={t('overview.noFloor')} detail={t('overview.addTables')} action={() => setView('Floor')} />}
        {tables.length > 0 && <div className="mt-4 flex flex-wrap gap-4 border-t border-ink/5 pt-3 text-[10px] font-semibold text-ink/55"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-moss" />Occupied</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-ink/15" />Available</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-coral" />Needs help</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-citrus" />Ready</span></div>}
      </section>
      <section className="rounded-xl border border-ink/5 bg-white p-5 shadow-panel xl:col-span-2"><header className="flex items-center gap-2"><Flame size={17} className="text-coral" /><h2 className="m-0 text-sm font-bold">{t('overview.kitchen')}</h2></header><div className="mt-4 grid gap-2 sm:grid-cols-3">{['Hot line', 'Grill', 'Bar'].map((station) => { const count = activeOrders.filter((order) => order.items.toLowerCase().includes(station.toLowerCase())).length; return <div key={station} className="flex items-center justify-between rounded-lg bg-paper p-3"><span className="text-xs font-semibold">{station}</span><span className="text-[10px] text-ink/50">{count} active</span></div>; })}</div><p className="mb-0 mt-3 text-[10px] text-ink/45">Preparation estimates and ticket stations update from current orders.</p></section>
      <div className="sr-only" aria-label={`${guests} seats currently occupied`} />
    </div>
  </>;
}

function EmptyState({ icon: Icon, title, detail, action }: { icon: typeof ShoppingBag; title: string; detail: string; action?: () => void }) {
  return <div className="grid min-h-36 place-items-center py-7 text-center"><div><span className="mx-auto grid h-9 w-9 place-items-center rounded-lg bg-leaf text-moss"><Icon size={17} /></span><b className="mt-2 block text-xs">{title}</b><p className="mx-auto mb-0 mt-1 max-w-xs text-[10px] leading-4 text-ink/50">{detail}</p>{action && <button onClick={action} className="mt-3 rounded-md bg-ink px-3 py-2 text-[10px] font-bold text-white">Configure floor</button>}</div></div>;
}

function tableColor(state: Table['state']) { return state === 'Seated' ? 'border-moss/20 bg-leaf/60 text-moss' : state === 'Needs help' ? 'border-coral/30 bg-orange-50 text-coral' : state === 'Ready' ? 'border-citrus bg-lime-50 text-ink' : 'border-ink/10 bg-paper text-ink/55'; }