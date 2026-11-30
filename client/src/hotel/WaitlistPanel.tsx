import { useEffect, useState } from 'react';
import { Bell, Check, Plus, Users, X } from 'lucide-react';
import { apiFetch } from '../api';
import { PaginationBar, usePagination } from '../components/Pagination';

type WaitlistEntry = {
  _id: string;
  guestName: string;
  phone: string;
  partySize: number;
  notes: string;
  status: 'waiting' | 'notified' | 'seated' | 'cancelled';
  createdAt: string;
};

const token = () => localStorage.getItem('websone-token') || '';

export default function WaitlistPanel({ notify }: { notify: (msg: string) => void }) {
  const [entries, setEntries] = useState<WaitlistEntry[]>([]);
  const waitlistPagination = usePagination(entries, 10);
  const [guestName, setGuestName] = useState('');
  const [phone, setPhone] = useState('');
  const [partySize, setPartySize] = useState('2');

  const load = async () => {
    try {
      const res = await apiFetch<{ entries: WaitlistEntry[] }>('/waitlist', { token: token() });
      setEntries(res.entries);
    } catch { /* ignore */ }
  };

  useEffect(() => { void load(); }, []);

  const addGuest = async () => {
    if (!guestName.trim()) return;
    try {
      const res = await apiFetch<{ entry: WaitlistEntry }>('/waitlist', {
        method: 'POST',
        token: token(),
        body: { guestName: guestName.trim(), phone: phone.trim(), partySize: Number(partySize) || 2 },
      });
      setEntries((cur) => [...cur, res.entry]);
      setGuestName('');
      setPhone('');
      notify('Added guest to waitlist');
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
          <h3 className="m-0 text-sm font-bold">Walk-in waitlist</h3>
        </div>
        <span className="rounded-full bg-paper px-2.5 py-1 text-[10px] font-bold">{entries.length} waiting</span>
      </header>

      <div className="mb-3 flex flex-wrap gap-2">
        <input value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Guest name" className="min-w-[130px] flex-1 rounded-lg border border-ink/10 px-3 py-2 text-xs" />
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone (optional)" className="w-32 rounded-lg border border-ink/10 px-3 py-2 text-xs" />
        <input type="number" min={1} max={30} value={partySize} onChange={(e) => setPartySize(e.target.value)} className="w-16 rounded-lg border border-ink/10 px-2 py-2 text-xs" />
        <button onClick={() => void addGuest()} className="flex items-center gap-1 rounded-lg bg-ink px-3 py-2 text-xs font-bold text-white">
          <Plus size={14} /> Add
        </button>
      </div>

      <div className="divide-y divide-ink/5">
        {waitlistPagination.pagedItems.map((entry) => (
          <div key={entry._id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
            <div>
              <b>{entry.guestName}</b> · <span className="text-ink/55">{entry.partySize} guests</span>
              {entry.phone && <small className="ml-2 text-ink/45">{entry.phone}</small>}
              {entry.status === 'notified' && <span className="ml-2 rounded-full bg-leaf px-2 py-0.5 text-[9px] font-bold text-moss">Notified</span>}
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
        {entries.length === 0 && <p className="py-3 text-center text-xs text-ink/45">No walk-in parties waiting.</p>}
      </div>
      <PaginationBar
        page={waitlistPagination.page}
        totalPages={waitlistPagination.totalPages}
        totalItems={waitlistPagination.totalItems}
        pageSize={waitlistPagination.pageSize}
        onPageChange={waitlistPagination.setPage}
        onPageSizeChange={waitlistPagination.setPageSize}
      />
    </section>
  );
}
