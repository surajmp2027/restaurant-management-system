import { useEffect, useState } from 'react';
import { Copy, Printer, QrCode, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { apiFetch } from '../api';

type RestaurantTable = { _id: string; label: string; seats: number; floor: string; publicCode: string };

export default function TableQrCodes({ close }: { close: () => void }) {
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [selected, setSelected] = useState<RestaurantTable | null>(null);
  const [error, setError] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [label, setLabel] = useState('');
  const [seats, setSeats] = useState('2');
  const [floor, setFloor] = useState('Main dining room');
  useEffect(() => {
    apiFetch<{ tables: RestaurantTable[] }>('/tables', { token: localStorage.getItem('websone-token') || '' })
      .then(({ tables: loaded }) => { setTables(loaded); setSelected(loaded[0] || null); })
      .catch((requestError) => setError(requestError instanceof Error ? requestError.message : 'Could not load tables.'));
  }, []);
  const link = selected ? `${window.location.origin}/t/${selected.publicCode}` : '';
  const copy = async () => {
    if (!link) return;
    await navigator.clipboard.writeText(link);
  };
  const addTable = async () => {
    setError('');
    try {
      const result = await apiFetch<{ table: RestaurantTable }>('/tables', { method: 'POST', token: localStorage.getItem('websone-token') || '', body: { label, seats: Number(seats), floor } });
      setTables((current) => [...current, result.table]); setSelected(result.table); setShowAdd(false); setLabel('');
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Table could not be created.'); }
  };
  return <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-3 print:bg-white"><section className="qr-print-area grid max-h-[92vh] w-full max-w-3xl overflow-hidden rounded-xl bg-white shadow-2xl md:grid-cols-[1fr_300px] print:max-h-none print:max-w-none print:grid-cols-1 print:rounded-none print:shadow-none"><div className="overflow-y-auto p-5 sm:p-7 print:hidden"><header className="flex items-start justify-between"><div><p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">GUEST ACCESS</p><h2 className="m-0 font-display text-2xl font-extrabold">Table QR codes</h2><p className="mb-0 mt-1 text-xs text-ink/50">Each code opens only its assigned table menu.</p></div><div className="flex gap-2"><button onClick={() => setShowAdd(true)} className="flex items-center gap-1 rounded-lg bg-ink px-3 py-2 text-[10px] font-bold text-white"><QrCode size={14} />Add table</button><button onClick={close} aria-label="Close"><X size={18} /></button></div></header>{error && <p role="alert" className="mt-4 rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}<div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">{tables.map((table) => <button key={table._id} onClick={() => setSelected(table)} className={`rounded-lg border p-3 text-left ${selected?._id === table._id ? 'border-moss bg-leaf/50' : 'border-ink/10 hover:bg-paper'}`}><b className="block text-xs">{table.label}</b><small className="text-[10px] text-ink/50">{table.seats} seats · {table.floor}</small></button>)}</div></div><div className="flex flex-col items-center justify-center bg-paper p-6 text-center print:bg-white"><div className="qr-card rounded-xl bg-white p-5 shadow-panel print:shadow-none"><div className="mb-4 text-left"><small className="text-[9px] font-bold tracking-[.15em] text-moss">FIG & OLIVE</small><b className="mt-1 block font-display text-lg">{selected?.label || 'Choose a table'}</b></div>{selected ? <QRCodeSVG value={link} size={188} level="H" includeMargin /> : <div className="grid h-[188px] w-[188px] place-items-center rounded-lg bg-paper text-ink/30"><QrCode size={38} /></div>}<p className="mb-0 mt-4 text-[9px] text-ink/50">Scan for menu & table service</p></div>{selected && <p className="mt-4 max-w-[240px] break-all text-[9px] text-ink/50 print:hidden">{link}</p>}<div className="mt-4 flex gap-2 print:hidden"><button onClick={() => void copy()} className="flex items-center gap-2 rounded-lg border border-ink/15 bg-white px-3 py-2 text-[10px] font-bold"><Copy size={14} />Copy link</button><button onClick={() => window.print()} className="flex items-center gap-2 rounded-lg bg-ink px-3 py-2 text-[10px] font-bold text-white"><Printer size={14} />Print card</button></div></div></section>{showAdd && <div className="fixed inset-0 z-[60] grid place-items-center bg-ink/55 p-4"><section className="w-full max-w-sm rounded-xl bg-white p-5 shadow-2xl"><header className="mb-4 flex justify-between"><div><p className="m-0 text-[9px] font-bold tracking-[.15em] text-moss">FLOOR SETUP</p><h3 className="mb-0 mt-1 font-display text-xl font-extrabold">Add table</h3></div><button onClick={() => setShowAdd(false)} aria-label="Close"><X size={17} /></button></header><label className="mb-3 block text-[10px] font-bold">Table name<input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Table 13" className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal" /></label><label className="mb-3 block text-[10px] font-bold">Seats<input type="number" min="1" max="50" value={seats} onChange={(event) => setSeats(event.target.value)} className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal" /></label><label className="mb-4 block text-[10px] font-bold">Floor / section<input value={floor} onChange={(event) => setFloor(event.target.value)} className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal" /></label><button onClick={() => void addTable()} className="w-full rounded-lg bg-ink py-3 text-xs font-bold text-white">Create table QR</button></section></div>}</div>;
}