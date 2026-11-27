import { useEffect, useMemo, useState } from 'react';
import { ImagePlus, LayoutGrid, List, Plus, Search, X } from 'lucide-react';
import { apiFetch, apiUpload } from '../api';

type MenuItem = { _id: string; name: string; description: string; category: string; price: number; happyHourPrice?: number | null; availableFrom?: string; availableTo?: string; isCombo?: boolean; prepMinutes?: number; dietary: string[]; allergens: string[]; spiceLevel: string; portion: string; station: string; isAvailable: boolean; imageUrl?: string };
type Draft = { name: string; description: string; category: string; price: string; happyHourPrice: string; availableFrom: string; availableTo: string; isCombo: boolean; prepMinutes: string; dietary: string; allergens: string; spiceLevel: string; portion: string; station: string; isAvailable: boolean };
const emptyDraft: Draft = { name: '', description: '', category: 'Small plates', price: '', happyHourPrice: '', availableFrom: '', availableTo: '', isCombo: false, prepMinutes: '12', dietary: '', allergens: '', spiceLevel: 'none', portion: '1 serving', station: 'hot-line', isAvailable: true };
const categories = ['All items', 'Small plates', 'Mains', 'Desserts', 'Drinks'];
const inr = (amount: number) => `₹${Number(amount || 0).toLocaleString('en-IN')}`;

export default function MenuManagement() {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [category, setCategory] = useState('All items');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [image, setImage] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const token = localStorage.getItem('websone-token') || '';
  const canManage = ['hotel-superadmin', 'hotel-admin', 'admin', 'manager'].includes(readHotelRole(token));
  const load = async () => {
    setLoading(true);
    try { setItems((await apiFetch<{ items: MenuItem[] }>('/menu', { token })).items); setError(''); }
    catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Could not load the hotel menu.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const visible = useMemo(() => items.filter((item) => (category === 'All items' || item.category === category) && item.name.toLowerCase().includes(search.toLowerCase())), [items, category, search]);
  const startNew = () => { setEditing(null); setDraft(emptyDraft); setImage(null); setError(''); setEditorOpen(true); };
  const startEdit = (item: MenuItem) => {
    setEditing(item);
    setEditorOpen(true);
    setDraft({ name: item.name, description: item.description, category: item.category, price: String(item.price), happyHourPrice: item.happyHourPrice != null ? String(item.happyHourPrice) : '', availableFrom: item.availableFrom || '', availableTo: item.availableTo || '', isCombo: Boolean(item.isCombo), prepMinutes: String(item.prepMinutes || 12), dietary: item.dietary.join(', '), allergens: item.allergens.join(', '), spiceLevel: item.spiceLevel, portion: item.portion, station: item.station, isAvailable: item.isAvailable });
    setImage(null); setError('');
  };
  const save = async () => {
    const body = {
      ...draft,
      price: Number(draft.price),
      happyHourPrice: draft.happyHourPrice.trim() ? Number(draft.happyHourPrice) : null,
      prepMinutes: Number(draft.prepMinutes) || 12,
      dietary: splitValues(draft.dietary),
      allergens: splitValues(draft.allergens),
    };
    if (!draft.name.trim() || !Number.isFinite(body.price) || body.price < 0) return setError('Add a dish name and valid price.');
    try {
      const result = editing
        ? await apiFetch<{ item: MenuItem }>(`/menu/${editing._id}`, { method: 'PATCH', token, body })
        : await apiFetch<{ item: MenuItem }>('/menu', { method: 'POST', token, body });
      if (image) {
        const formData = new FormData(); formData.append('image', image);
        await apiUpload(`/menu/${result.item._id}/image`, formData, token);
      }
      setEditing(null); setEditorOpen(false); setImage(null); setNotice(editing ? 'Menu item updated' : 'Menu item added');
      await load();
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Menu item could not be saved.'); }
  };
  const toggle = async (item: MenuItem) => {
    try {
      const response = await apiFetch<{ item: MenuItem }>(`/menu/${item._id}`, { method: 'PATCH', token, body: { isAvailable: !item.isAvailable } });
      setItems((current) => current.map((entry) => entry._id === item._id ? response.item : entry));
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Availability could not be changed.'); }
  };

  if (!canManage) return <div className="rounded-xl border border-ink/5 bg-white p-8 text-center shadow-panel"><h2 className="m-0 text-sm font-bold">Menu management is restricted</h2><p className="mb-0 mt-2 text-xs text-ink/55">Ask a hotel admin or manager to update the guest menu.</p></div>;

  return <div className="space-y-5"><header className="flex flex-wrap items-end justify-between gap-3"><div><p className="mb-1 text-[9px] font-bold tracking-[.16em] text-moss">HOTEL CATALOG</p><h1 className="m-0 font-display text-3xl font-extrabold">Your menu</h1><p className="mb-0 mt-1 text-sm text-ink/55">Control dishes, dietary information, stations and availability.</p></div><button onClick={startNew} className="flex items-center gap-2 rounded-lg bg-ink px-4 py-2.5 text-xs font-bold text-white"><Plus size={16} />Add dish</button></header>
    {error && <p role="alert" className="rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}{notice && <p role="status" className="rounded-lg bg-leaf p-3 text-xs font-semibold text-moss">{notice}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex max-w-full gap-1 overflow-x-auto">{categories.map((value) => <button key={value} onClick={() => setCategory(value)} className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold ${category === value ? 'bg-ink text-white' : 'text-ink/55 hover:bg-white'}`}>{value}</button>)}</div><div className="flex items-center gap-2"><div className="flex rounded-lg border border-ink/10 bg-white p-0.5"><button onClick={() => setLayout('grid')} aria-label="Grid view" className={`rounded-md p-1.5 ${layout === 'grid' ? 'bg-ink text-white' : 'text-ink/55'}`}><LayoutGrid size={15} /></button><button onClick={() => setLayout('list')} aria-label="List view" className={`rounded-md p-1.5 ${layout === 'list' ? 'bg-ink text-white' : 'text-ink/55'}`}><List size={15} /></button></div><label className="flex items-center gap-2 rounded-lg border border-ink/10 bg-white px-3 py-2 text-xs"><Search size={14} className="text-ink/45" /><input className="w-36 border-0 outline-none" placeholder="Find a dish" value={search} onChange={(event) => setSearch(event.target.value)} /></label></div></div>
    {loading ? <p className="rounded-xl bg-white p-8 text-center text-xs text-ink/50">Loading hotel menu…</p> : layout === 'grid' ? (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{visible.map((item) => <article key={item._id} className="overflow-hidden rounded-xl border border-ink/5 bg-white shadow-panel"><div className="relative grid h-36 place-items-center overflow-hidden bg-leaf/50">{item.imageUrl ? <img src={item.imageUrl} alt={item.name} className="h-full w-full object-cover" /> : <ImagePlus size={28} className="text-moss/35" />}<span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-[9px] font-bold">{item.category}</span><button aria-label={`Edit ${item.name}`} onClick={() => startEdit(item)} className="absolute right-3 top-3 rounded-md bg-white px-2.5 py-1.5 text-[9px] font-bold">Edit</button></div><div className="p-4"><div className="flex justify-between gap-2"><div><h3 className="m-0 text-sm font-bold">{item.name}</h3><p className="mb-0 mt-1 text-[10px] text-ink/50">{item.description}</p></div><b className="text-sm">{inr(item.price)}</b></div><div className="mt-3 flex flex-wrap gap-1">{item.dietary.map((tag) => <span key={tag} className="rounded-full bg-leaf px-2 py-1 text-[8px] font-bold text-moss">{tag}</span>)}{item.allergens.map((tag) => <span key={tag} className="rounded-full bg-orange-50 px-2 py-1 text-[8px] font-semibold text-coral">Contains {tag}</span>)}</div><div className="mt-4 flex items-center justify-between border-t border-ink/5 pt-3"><span className="text-[10px] text-ink/50">{item.isAvailable ? `Available · ${item.station}` : 'Sold out'}</span><button role="switch" aria-checked={item.isAvailable} onClick={() => void toggle(item)} className={`h-5 w-9 rounded-full p-0.5 ${item.isAvailable ? 'bg-moss' : 'bg-ink/20'}`}><i className={`block h-4 w-4 rounded-full bg-white transition ${item.isAvailable ? 'translate-x-4' : ''}`} /></button></div></div></article>)}{visible.length === 0 && <p className="rounded-xl bg-white p-8 text-center text-xs text-ink/50 sm:col-span-2 xl:col-span-3">No menu items match this filter.</p>}</div>
    ) : (
      <section className="overflow-hidden rounded-xl border border-ink/5 bg-white shadow-panel"><div className="divide-y divide-ink/5">{visible.map((item) => <div key={item._id} className="flex flex-wrap items-center gap-3 px-4 py-3"><div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-leaf/50">{item.imageUrl ? <img src={item.imageUrl} alt={item.name} className="h-full w-full object-cover" /> : <ImagePlus size={18} className="text-moss/40" />}</div><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><b className="truncate text-xs">{item.name}</b><span className="rounded-full bg-paper px-2 py-0.5 text-[9px] font-bold">{item.category}</span><span className="text-[10px] text-ink/45">{item.station}</span></div><small className="block truncate text-[10px] text-ink/50">{item.description || 'No description'}</small></div><b className="text-xs">{inr(item.price)}</b><button onClick={() => startEdit(item)} className="rounded-md border border-ink/10 px-2.5 py-1.5 text-[10px] font-bold hover:bg-paper">Edit</button><button role="switch" aria-checked={item.isAvailable} onClick={() => void toggle(item)} className={`h-5 w-9 shrink-0 rounded-full p-0.5 ${item.isAvailable ? 'bg-moss' : 'bg-ink/20'}`}><i className={`block h-4 w-4 rounded-full bg-white transition ${item.isAvailable ? 'translate-x-4' : ''}`} /></button></div>)}{visible.length === 0 && <p className="p-8 text-center text-xs text-ink/50">No menu items match this filter.</p>}</div></section>
    )}
    {editorOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-3"><section className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-5 shadow-2xl sm:p-7"><header className="mb-5 flex items-start justify-between"><div><p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">MENU EDITOR</p><h2 className="m-0 font-display text-2xl font-extrabold">{editing ? 'Edit dish' : 'Add dish'}</h2></div><button onClick={() => { setEditorOpen(false); setEditing(null); setDraft(emptyDraft); }} aria-label="Close"><X size={18} /></button></header><div className="grid gap-3 sm:grid-cols-2"><Field label="Dish name" value={draft.name} onChange={(value) => setDraft({ ...draft, name: value })} /><Field label="Price (INR)" value={draft.price} onChange={(value) => setDraft({ ...draft, price: value })} type="number" /><Field label="Category" value={draft.category} onChange={(value) => setDraft({ ...draft, category: value })} /><Field label="Portion / size" value={draft.portion} onChange={(value) => setDraft({ ...draft, portion: value })} /><Field label="Dietary tags (comma separated)" value={draft.dietary} onChange={(value) => setDraft({ ...draft, dietary: value })} placeholder="vegetarian, gluten-free" /><Field label="Allergens (comma separated)" value={draft.allergens} onChange={(value) => setDraft({ ...draft, allergens: value })} placeholder="dairy, nuts" /><label className="block text-[10px] font-bold">Spice level<select value={draft.spiceLevel} onChange={(event) => setDraft({ ...draft, spiceLevel: event.target.value })} className="mt-1.5 w-full rounded-lg border border-ink/15 bg-white p-3 text-xs"><option value="none">None</option><option value="mild">Mild</option><option value="medium">Medium</option><option value="hot">Hot</option></select></label><Field label="Kitchen station" value={draft.station} onChange={(value) => setDraft({ ...draft, station: value })} placeholder="hot-line" /><Field label="Prep time (min)" value={draft.prepMinutes} onChange={(value) => setDraft({ ...draft, prepMinutes: value })} type="number" /><Field label="Happy-hour price (optional)" value={draft.happyHourPrice} onChange={(value) => setDraft({ ...draft, happyHourPrice: value })} type="number" /><div className="grid grid-cols-2 gap-2"><Field label="From (HH:MM)" value={draft.availableFrom} onChange={(value) => setDraft({ ...draft, availableFrom: value })} placeholder="15:00" /><Field label="To (HH:MM)" value={draft.availableTo} onChange={(value) => setDraft({ ...draft, availableTo: value })} placeholder="19:00" /></div><label className="flex items-center gap-2 text-xs font-bold sm:col-span-2"><input type="checkbox" checked={draft.isCombo} onChange={(e) => setDraft({ ...draft, isCombo: e.target.checked })} />Mark as Combo / Special</label><label className="block text-[10px] font-bold sm:col-span-2">Description<input value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal" /></label><label className="block text-[10px] font-bold sm:col-span-2">Dish photo (JPEG, PNG or WebP, max 5 MB)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setImage(event.target.files?.[0] || null)} className="mt-1.5 block w-full rounded-lg border border-ink/15 p-2 text-[10px]" /></label></div>{error && <p role="alert" className="mt-3 rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}<footer className="mt-5 flex justify-end gap-2"><button onClick={() => { setEditorOpen(false); setEditing(null); setDraft(emptyDraft); }} className="rounded-lg border border-ink/15 px-4 py-2.5 text-xs font-bold">Cancel</button><button onClick={() => void save()} className="rounded-lg bg-ink px-4 py-2.5 text-xs font-bold text-white">Save dish</button></footer></section></div>}
  </div>;
}

function Field({ label, value, onChange, type = 'text', placeholder = '' }: { label: string; value: string; onChange: (value: string) => void; type?: string; placeholder?: string }) {
  return <label className="block text-[10px] font-bold">{label}<input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal" /></label>;
}

function splitValues(value: string) { return value.split(',').map((entry) => entry.trim().toLowerCase()).filter(Boolean); }

function readHotelRole(token: string) {
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role as string; }
  catch { return 'staff'; }
}