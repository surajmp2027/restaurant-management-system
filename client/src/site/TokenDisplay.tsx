import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { API_BASE_URL, apiFetch } from '../api';

type TokenOrder = {
  id: string;
  orderNumber: string;
  guestName: string;
  status: string;
  estimatedMinutes: number;
};

export default function TokenDisplay() {
  const slug = window.location.pathname.split('/').filter(Boolean).pop() || '';
  const [restaurantName, setRestaurantName] = useState('Pickup Counter');
  const [ready, setReady] = useState<TokenOrder[]>([]);
  const [preparing, setPreparing] = useState<TokenOrder[]>([]);

  const load = () => {
    apiFetch<{ restaurantName: string; ready: TokenOrder[]; preparing: TokenOrder[] }>(
      `/public/site/${encodeURIComponent(slug)}/display`,
    )
      .then((res) => {
        setRestaurantName(res.restaurantName || 'Pickup Counter');
        setReady(res.ready || []);
        setPreparing(res.preparing || []);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 8000);
    const socketOrigin = API_BASE_URL.replace(/\/api\/?$/, '');
    const socket = io(socketOrigin, { transports: ['websocket', 'polling'] });
    socket.on('takeaway:updated', load);
    return () => {
      window.clearInterval(timer);
      socket.disconnect();
    };
  }, [slug]);

  return (
    <div className="min-h-screen bg-ink p-6 text-white sm:p-10">
      <header className="mb-8 flex items-center justify-between border-b border-white/15 pb-4">
        <div>
          <p className="m-0 text-xs font-bold uppercase tracking-[0.2em] text-citrus">Live Order Queue</p>
          <h1 className="m-0 mt-1 font-display text-3xl font-extrabold sm:text-4xl">{restaurantName}</h1>
        </div>
        <span className="rounded-full bg-white/10 px-4 py-1.5 text-xs font-bold text-citrus">
          Auto-refreshing live
        </span>
      </header>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-citrus/40 bg-white/5 p-6">
          <h2 className="m-0 mb-4 font-display text-2xl font-extrabold text-citrus">Now Serving / Ready</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {ready.map((o) => (
              <div key={o.id} className="rounded-xl bg-citrus p-4 text-center text-ink shadow-lg">
                <b className="block font-mono text-2xl font-extrabold">{o.orderNumber}</b>
                <small className="block truncate text-xs font-semibold">{o.guestName}</small>
              </div>
            ))}
            {ready.length === 0 && <p className="col-span-full text-sm text-white/50">No tokens ready at the counter yet.</p>}
          </div>
        </section>
        <section className="rounded-2xl border border-white/15 bg-white/5 p-6">
          <h2 className="m-0 mb-4 font-display text-2xl font-extrabold text-white">Preparing in Kitchen</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {preparing.map((o) => (
              <div key={o.id} className="rounded-xl border border-white/15 bg-white/10 p-4 text-center">
                <b className="block font-mono text-2xl font-extrabold">{o.orderNumber}</b>
                <small className="block text-xs text-white/70">~{o.estimatedMinutes || 12} min</small>
              </div>
            ))}
            {preparing.length === 0 && <p className="col-span-full text-sm text-white/50">Kitchen queue is clear.</p>}
          </div>
        </section>
      </div>
    </div>
  );
}
