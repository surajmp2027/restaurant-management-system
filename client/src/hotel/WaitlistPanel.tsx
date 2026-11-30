import { useEffect, useState } from 'react';
import { Bell, CalendarClock, Check, Plus, Users, X } from 'lucide-react';
import { apiFetch } from '../api';
import { PaginationBar, usePagination } from '../components/Pagination';

type WaitlistEntry = {
  _id: string;
  guestName: string;
  phone: string;
  partySize: number;
  status: 'waiting' | 'notified' | 'seated' | 'cancelled';
  notes: string;
  tableId?: string;
  tableLabel?: string;
  reservedFrom?: string;
  reservedTo?: string;
  isReservation?: boolean;
  createdAt: string;
};

type TableOption = { _id: string; label: string; floor: string; seats: number };

const token = () => localStorage.getItem('websone-token') || '';

export default function WaitlistPanel({ notify }: { notify: (msg: string) => void }) {
  const [entries, setEntries] = useState<WaitlistEntry[]>([]);
  const [tables, setTables] = useState<TableOption[]>([]);
  const waitlistPagination = usePagination(entries, 10);
  const [guestName, setGuestName] = useState('');
  const [phone, setPhone] = useState('');
  const [partySize, setPartySize] = useState('2');
  const [tableId, setTableId] = useState('');
  const [reservedFrom, setReservedFrom] = useState('');
  const [reservedTo, setReservedTo] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [waitlistRes, tablesRes] = await Promise.all([
        apiFetch<{ entries: WaitlistEntry[] }>('/waitlist', { token: token() }),
        apiFetch<{ tables: TableOption[] }>('/tables', { token: token() }),
      ]);
      setEntries(waitlistRes.entries);
      setTables(tablesRes.tables || []);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const addGuest = async () => {
    if (!guestName.trim()) return notify('Enter guest name.');
    if ((reservedFrom && !reservedTo) || (!reservedFrom && reservedTo)) {
      return notify('Enter both start and end booking times.');
    }
    if (reservedFrom && reservedTo && !tableId) {
      return notify('Select a table for timed pre-booking.');
    }
    try {
      const res = await apiFetch<{ entry: WaitlistEntry }>('/waitlist', {
        method: 'POST',
        token: token(),
        body: {
          guestName: guestName.trim(),
          phone: phone.trim(),
          partySize: Number(partySize) || 2,
          tableId,
          reservedFrom,
          reservedTo,
        },
      });
      setEntries((cur) => [...cur, res.entry]);
      setGuestName('');
      setPhone('');
      setTableId('');
      setReservedFrom('');
      setReservedTo('');
      notify(res.entry.isReservation ? `Pre-booked ${res.entry.tableLabel} (${res.entry.reservedFrom}–${res.entry.reservedTo})` : 'Guest added to waitlist');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not add to waitlist.');
    }
  };

  const setStatus = async (id: string, status: WaitlistEntry['status']) => {
    try {
      const res = await apiFetch<{ entry: WaitlistEntry }>(`/waitlist/${id}`, {
        method: 'PATCH',
        token: token(),
        body: { status },
      });
      if (status === 'seated' || status === 'cancelled') {
        setEntries((cur) => cur.filter((e) => e._id !== id));
      } else {
        setEntries((cur) => cur.map((e) => (e._id === id ? res.entry : e)));
      }
      notify(status === 'notified' ? 'Guest notified that table is ready' : `Waitlist updated: ${status}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update waitlist.');
    }
  };

  return (
    <section className="rounded-xl border border-ink/5 bg-white p-4 shadow-panel">
      <header className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Users size={16} className="text-moss" />
          <h3 className="m-0 text-sm font-bold">Walk-in waitlist &amp; table pre-bookings</h3>
        </div>
        <span className="rounded-full bg-paper px-2.5 py-1 text-[10px] font-bold">{entries.length} waiting</span>
      </header>

      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
        <input value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Guest name *" className="rounded-lg border border-ink/10 px-3 py-2 text-xs lg:col-span-2" />
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (optional)" className="rounded-lg border border-ink/10 px-3 py-2 text-xs" />
        <input type="number" min={1} max={30} value={partySize} onChange={(e) => setPartySize(e.target.value)} placeholder="Seats" className="rounded-lg border border-ink/10 px-2.5 py-2 text-xs" />
        <select value={tableId} onChange={(e) => setTableId(e.target.value)} className="rounded-lg border border-ink/10 bg-white px-2.5 py-2 text-xs lg:col-span-2">
          <option value="">Any table (walk-in)</option>
          {tables.map((t) => (
            <option key={t._id} value={t._id}>{t.label} ({t.floor} · {t.seats}s)</option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 rounded-lg border border-ink/10 px-2.5 py-1.5 text-[10px] font-bold text-ink/65 lg:col-span-2">
          <span>From</span>
          <input type="time" value={reservedFrom} onChange={(e) => setReservedFrom(e.target.value)} className="flex-1 border-0 bg-transparent text-xs font-normal outline-none" />
        </label>
        <label className="flex items-center gap-1.5 rounded-lg border border-ink/10 px-2.5 py-1.5 text-[10px] font-bold text-ink/65 lg:col-span-2">
          <span>To</span>
          <input type="time" value={reservedTo} onChange={(e) => setReservedTo(e.target.value)} className="flex-1 border-0 bg-transparent text-xs font-normal outline-none" />
        </label>
        <button onClick={() => void addGuest()} className="flex items-center justify-center gap-1 rounded-lg bg-ink px-3 py-2 text-xs font-bold text-white lg:col-span-2">
          <Plus size={14} /> {tableId && reservedFrom && reservedTo ? 'Pre-book table' : 'Add to waitlist'}
        </button>
      </div>

      {loading ? (
        <p className="py-3 text-center text-xs text-ink/45">Loading waitlist…</p>
      ) : (
        <>
          <div className="divide-y divide-ink/5">
            {waitlistPagination.pagedItems.map((entry) => (
              <div key={entry._id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <b>{entry.guestName}</b> · <span className="text-ink/55">{entry.partySize} guests</span>
                  {entry.phone && <small className="text-ink/45">· {entry.phone}</small>}
                  {entry.tableLabel && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-leaf px-2 py-0.5 text-[9px] font-bold text-moss">
                      <CalendarClock size={10} /> {entry.tableLabel}
                      {entry.reservedFrom && entry.reservedTo ? ` (${entry.reservedFrom}–${entry.reservedTo})` : ''}
                    </span>
                  )}
                  {entry.status === 'notified' && <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[9px] font-bold text-coral">Notified</span>}
                </div>
                <div className="flex gap-1.5">
                  <button onClick={() => void setStatus(entry._id, 'notified')} className="flex items-center gap-1 rounded border border-ink/15 px-2 py-1 text-[10px] font-bold">
                    <Bell size={11} /> Notify
                  </button>
                  <button onClick={() => void setStatus(entry._id, 'seated')} className="flex items-center gap-1 rounded bg-moss px-2 py-1 text-[10px] font-bold text-white">
                    <Check size={11} /> Seat
                  </button>
                  <button onClick={() => void setStatus(entry._id, 'cancelled')} aria-label="Cancel waitlist" className="rounded border border-ink/15 px-1.5 py-1 text-ink/50 hover:text-coral">
                    <X size={11} />
                  </button>
                </div>
              </div>
            ))}
            {entries.length === 0 && <p className="py-3 text-center text-xs text-ink/45">No walk-in parties or pre-bookings waiting.</p>}
          </div>
          <PaginationBar
            page={waitlistPagination.page}
            totalPages={waitlistPagination.totalPages}
            totalItems={waitlistPagination.totalItems}
            pageSize={waitlistPagination.pageSize}
            onPageChange={waitlistPagination.setPage}
            onPageSizeChange={waitlistPagination.setPageSize}
          />
        </>
      )}
    </section>
  );
}
