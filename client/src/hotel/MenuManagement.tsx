import { useEffect, useMemo, useState } from 'react';
import { FolderKanban, ImagePlus, LayoutGrid, List, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { apiFetch, apiUpload } from '../api';
import { PaginationBar, usePagination } from '../components/Pagination';

type MenuOptionChoice = { name: string; priceDelta: number };
type MenuOptionGroup = { name: string; choices: MenuOptionChoice[] };
type RecipeIngredient = { ingredientId: string; ingredientName: string; quantity: number; unit: string };
type InventoryIngredient = { _id: string; name: string; unit: string; costPerUnit: number };
type DishTranslations = { hi?: { name?: string; description?: string }; kn?: { name?: string; description?: string } };
type MenuItem = { _id: string; name: string; description: string; category: string; price: number; happyHourPrice?: number | null; availableFrom?: string; availableTo?: string; isCombo?: boolean; prepMinutes?: number; dietary: string[]; allergens: string[]; spiceLevel: string; portion: string; station: string; isAvailable: boolean; imageUrl?: string; options?: MenuOptionGroup[]; recipe?: RecipeIngredient[]; translations?: DishTranslations };
type Draft = { name: string; description: string; category: string; price: string; happyHourPrice: string; availableFrom: string; availableTo: string; isCombo: boolean; prepMinutes: string; dietary: string; allergens: string; spiceLevel: string; portion: string; station: string; isAvailable: boolean; options: MenuOptionGroup[]; recipe: RecipeIngredient[]; nameHi: string; descHi: string; nameKn: string; descKn: string };
const DEFAULT_CATEGORIES = ['Small plates', 'Mains', 'Desserts', 'Drinks'];
const emptyDraft: Draft = { name: '', description: '', category: 'Small plates', price: '', happyHourPrice: '', availableFrom: '', availableTo: '', isCombo: false, prepMinutes: '12', dietary: '', allergens: '', spiceLevel: 'none', portion: '1 serving', station: 'hot-line', isAvailable: true, options: [], recipe: [], nameHi: '', descHi: '', nameKn: '', descKn: '' };
const inr = (amount: number) => `₹${Number(amount || 0).toLocaleString('en-IN')}`;

export default function MenuManagement() {
  const [items, setItems] = useState<MenuItem[]>([]);
  const [ingredientsList, setIngredientsList] = useState<InventoryIngredient[]>([]);
  const [recipePickId, setRecipePickId] = useState('');
  const [recipePickQty, setRecipePickQty] = useState('50');
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [stations, setStations] = useState<string[]>(['hot-line', 'grill', 'bar', 'dessert']);
  const [category, setCategory] = useState('All items');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [renamingCategory, setRenamingCategory] = useState<{ oldName: string; newName: string } | null>(null);
  const [catError, setCatError] = useState('');
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [image, setImage] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const token = localStorage.getItem('dinecore-token') || '';
  const canManage = ['hotel-superadmin', 'hotel-admin', 'admin', 'manager'].includes(readHotelRole(token));
  const load = async () => {
    setLoading(true);
    try {
      const [data, invData] = await Promise.all([
        apiFetch<{ items: MenuItem[]; categories?: string[]; stations?: string[] }>('/menu', { token }),
        apiFetch<{ ingredients: InventoryIngredient[] }>('/inventory', { token }).catch(() => ({ ingredients: [] as InventoryIngredient[] })),
      ]);
      setItems(data.items);
      setIngredientsList(invData.ingredients || []);
      if (data.categories && data.categories.length > 0) setCategories(data.categories);
      if (data.stations && data.stations.length > 0) setStations(data.stations);
      setError('');
    }
    catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Could not load the hotel menu.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);
  const filterTabs = useMemo(() => ['All items', ...categories], [categories]);
  const visible = useMemo(() => items.filter((item) => (category === 'All items' || item.category === category) && item.name.toLowerCase().includes(search.toLowerCase())), [items, category, search]);
  const menuPagination = usePagination(visible, 10);
  const startNew = () => { setEditing(null); setDraft({ ...emptyDraft, category: categories[0] || 'Small plates' }); setImage(null); setError(''); setEditorOpen(true); };
  const addCategory = async () => {
    const name = newCategoryName.trim();
    if (!name) return setCatError('Enter a category name.');
    try {
      const res = await apiFetch<{ categories: string[] }>('/menu/categories', { method: 'POST', token, body: { name } });
      setCategories(res.categories);
      setNewCategoryName('');
      setCatError('');
      setNotice(`Category "${name}" added`);
    } catch (e) { setCatError(e instanceof Error ? e.message : 'Could not add category.'); }
  };
  const saveRenameCategory = async () => {
    if (!renamingCategory) return;
    const newName = renamingCategory.newName.trim();
    if (!newName) return setCatError('Category name cannot be empty.');
    try {
      const res = await apiFetch<{ categories: string[] }>('/menu/categories', { method: 'PATCH', token, body: { oldName: renamingCategory.oldName, newName } });
      setCategories(res.categories);
      if (category === renamingCategory.oldName) setCategory(newName);
      setRenamingCategory(null);
      setCatError('');
      setNotice(`Category renamed to "${newName}"`);
      await load();
    } catch (e) { setCatError(e instanceof Error ? e.message : 'Could not rename category.'); }
  };
  const deleteCategory = async (name: string) => {
    try {
      const res = await apiFetch<{ categories: string[] }>('/menu/categories', { method: 'DELETE', token, body: { name } });
      setCategories(res.categories);
      if (category === name) setCategory('All items');
      setCatError('');
      setNotice(`Category "${name}" removed`);
      await load();
    } catch (e) { setCatError(e instanceof Error ? e.message : 'Could not delete category.'); }
  };
  const startEdit = (item: MenuItem) => {
    setEditing(item);
    setEditorOpen(true);
    setDraft({
      name: item.name,
      description: item.description,
      category: item.category,
      price: String(item.price),
      happyHourPrice: item.happyHourPrice != null ? String(item.happyHourPrice) : '',
      availableFrom: item.availableFrom || '',
      availableTo: item.availableTo || '',
      isCombo: Boolean(item.isCombo),
      prepMinutes: String(item.prepMinutes || 12),
      dietary: item.dietary.join(', '),
      allergens: item.allergens.join(', '),
      spiceLevel: item.spiceLevel,
      portion: item.portion,
      station: item.station,
      isAvailable: item.isAvailable,
      options: (item.options || []).map((g) => ({
        name: g.name,
        choices: (g.choices || []).map((c) => ({ name: c.name, priceDelta: Number(c.priceDelta || 0) })),
      })),
      recipe: (item.recipe || []).map((r) => ({ ...r })),
      nameHi: item.translations?.hi?.name || '',
      descHi: item.translations?.hi?.description || '',
      nameKn: item.translations?.kn?.name || '',
      descKn: item.translations?.kn?.description || '',
    });
    setImage(null); setError('');
  };
  const deleteDish = async () => {
    if (!editing) return;
    if (!window.confirm(`Delete "${editing.name}" from the menu?`)) return;
    try {
      await apiFetch(`/menu/${editing._id}`, { method: 'DELETE', token });
      setItems((cur) => cur.filter((entry) => entry._id !== editing._id));
      setEditing(null);
      setEditorOpen(false);
      setNotice('Menu item deleted');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Menu item could not be deleted.');
    }
  };
  const save = async () => {
    const cleanedOptions = draft.options
      .map((g) => ({
        name: g.name.trim(),
        choices: g.choices
          .map((c) => ({ name: c.name.trim(), priceDelta: Math.max(0, Number(c.priceDelta) || 0) }))
          .filter((c) => c.name.length > 0),
      }))
      .filter((g) => g.name.length > 0 && g.choices.length > 0);
    const { nameHi, descHi, nameKn, descKn, ...restDraft } = draft;
    const body = {
      ...restDraft,
      price: Number(draft.price),
      happyHourPrice: draft.happyHourPrice.trim() ? Number(draft.happyHourPrice) : null,
      prepMinutes: Number(draft.prepMinutes) || 12,
      dietary: splitValues(draft.dietary),
      allergens: splitValues(draft.allergens),
      options: cleanedOptions,
      translations: {
        ...(nameHi.trim() || descHi.trim() ? { hi: { name: nameHi.trim(), description: descHi.trim() } } : {}),
        ...(nameKn.trim() || descKn.trim() ? { kn: { name: nameKn.trim(), description: descKn.trim() } } : {}),
      },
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
  const reorderDishes = async (fromId: string, toId: string) => {
    if (!canManage || !fromId || !toId || fromId === toId) return;
    const fromIdx = items.findIndex((i) => i._id === fromId);
    const toIdx = items.findIndex((i) => i._id === toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...items];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    setItems(next);
    try {
      await apiFetch('/menu/reorder', {
        method: 'PATCH',
        token,
        body: { orderedIds: next.map((i) => i._id) },
      });
      setNotice('Menu display order updated');
    } catch {
      // ignore
    }
  };
  const toggle = async (item: MenuItem) => {
    try {
      const response = await apiFetch<{ item: MenuItem }>(`/menu/${item._id}`, { method: 'PATCH', token, body: { isAvailable: !item.isAvailable } });
      setItems((current) => current.map((entry) => entry._id === item._id ? response.item : entry));
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Availability could not be changed.'); }
  };

  if (!canManage) return <div className="rounded-xl border border-ink/5 bg-white p-8 text-center shadow-panel"><h2 className="m-0 text-sm font-bold">Menu management is restricted</h2><p className="mb-0 mt-2 text-xs text-ink/55">Ask a hotel admin or manager to update the guest menu.</p></div>;

  return <div className="space-y-5"><header className="flex flex-wrap items-end justify-between gap-3"><div><p className="mb-1 text-[9px] font-bold tracking-[.16em] text-moss">HOTEL CATALOG</p><h1 className="m-0 font-display text-3xl font-extrabold">Your menu</h1><p className="mb-0 mt-1 text-sm text-ink/55">Control dishes, dietary information, stations and availability.</p></div><div className="flex items-center gap-2"><button onClick={() => { setCatError(''); setRenamingCategory(null); setCatManagerOpen(true); }} className="flex items-center gap-2 rounded-lg border border-ink/15 bg-white px-3.5 py-2.5 text-xs font-bold hover:bg-paper"><FolderKanban size={15} />Categories</button><button onClick={startNew} className="flex items-center gap-2 rounded-lg bg-ink px-4 py-2.5 text-xs font-bold text-white"><Plus size={16} />Add dish</button></div></header>
    {error && <p role="alert" className="rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}{notice && <p role="status" className="rounded-lg bg-leaf p-3 text-xs font-semibold text-moss">{notice}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex max-w-full gap-1 overflow-x-auto">{filterTabs.map((value) => <button key={value} onClick={() => setCategory(value)} className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold ${category === value ? 'bg-ink text-white' : 'text-ink/55 hover:bg-white'}`}>{value}</button>)}</div><div className="flex items-center gap-2"><div className="flex rounded-lg border border-ink/10 bg-white p-0.5"><button onClick={() => setLayout('grid')} aria-label="Grid view" className={`rounded-md p-1.5 ${layout === 'grid' ? 'bg-ink text-white' : 'text-ink/55'}`}><LayoutGrid size={15} /></button><button onClick={() => setLayout('list')} aria-label="List view" className={`rounded-md p-1.5 ${layout === 'list' ? 'bg-ink text-white' : 'text-ink/55'}`}><List size={15} /></button></div><label className="flex items-center gap-2 rounded-lg border border-ink/10 bg-white px-3 py-2 text-xs"><Search size={14} className="text-ink/45" /><input className="w-36 border-0 outline-none" placeholder="Find a dish" value={search} onChange={(event) => setSearch(event.target.value)} /></label></div></div>
    {loading ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[1, 2, 3, 4, 5, 6].map((i) => <div key={i} className="overflow-hidden rounded-xl border border-ink/10 bg-white p-4"><span className="skeleton mb-3 block h-32 w-full rounded-lg" /><span className="skeleton mb-2 block h-4 w-2/3 rounded" /><span className="skeleton block h-3 w-1/2 rounded" /></div>)}</div> : layout === 'grid' ? (
      <><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{menuPagination.pagedItems.map((item) => <article key={item._id} draggable={canManage} onDragStart={() => setDraggedId(item._id)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (draggedId) void reorderDishes(draggedId, item._id); setDraggedId(null); }} className={`overflow-hidden rounded-xl border border-ink/5 bg-white shadow-panel ${canManage ? 'cursor-grab active:cursor-grabbing' : ''}`}><div className="relative grid h-36 place-items-center overflow-hidden bg-leaf/50">{item.imageUrl ? <img src={item.imageUrl} alt={item.name} className="h-full w-full object-cover" /> : <ImagePlus size={28} className="text-moss/35" />}<span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-[9px] font-bold">{item.category}</span><button aria-label={`Edit ${item.name}`} onClick={() => startEdit(item)} className="absolute right-3 top-3 rounded-md bg-white px-2.5 py-1.5 text-[9px] font-bold">Edit</button></div><div className="p-4"><div className="flex justify-between gap-2"><div><h3 className="m-0 text-sm font-bold">{item.name}</h3><p className="mb-0 mt-1 text-[10px] text-ink/50">{item.description}</p></div><b className="text-sm">{inr(item.price)}</b></div><div className="mt-3 flex flex-wrap gap-1">{item.dietary.map((tag) => <span key={tag} className="rounded-full bg-leaf px-2 py-1 text-[8px] font-bold text-moss">{tag}</span>)}{item.allergens.map((tag) => <span key={tag} className="rounded-full bg-orange-50 px-2 py-1 text-[8px] font-semibold text-coral">Contains {tag}</span>)}{Boolean(item.options?.length) && <span className="rounded-full bg-paper px-2 py-1 text-[8px] font-bold text-ink/70">Customizable · {item.options?.length}</span>}</div><div className="mt-4 flex items-center justify-between border-t border-ink/5 pt-3"><span className="text-[10px] text-ink/50">{item.isAvailable ? `Available · ${item.station}` : 'Sold out'}</span><button role="switch" aria-checked={item.isAvailable} onClick={() => void toggle(item)} className={`h-5 w-9 rounded-full p-0.5 ${item.isAvailable ? 'bg-moss' : 'bg-ink/20'}`}><i className={`block h-4 w-4 rounded-full bg-white transition ${item.isAvailable ? 'translate-x-4' : ''}`} /></button></div></div></article>)}{visible.length === 0 && <p className="rounded-xl bg-white p-8 text-center text-xs text-ink/50 sm:col-span-2 xl:col-span-3">No menu items match this filter.</p>}</div><div className="overflow-hidden rounded-xl bg-white shadow-panel"><PaginationBar page={menuPagination.page} totalPages={menuPagination.totalPages} totalItems={menuPagination.totalItems} pageSize={menuPagination.pageSize} onPageChange={menuPagination.setPage} onPageSizeChange={menuPagination.setPageSize} /></div></>
    ) : (
      <section className="overflow-hidden rounded-xl border border-ink/5 bg-white shadow-panel"><div className="divide-y divide-ink/5">{menuPagination.pagedItems.map((item) => <div key={item._id} draggable={canManage} onDragStart={() => setDraggedId(item._id)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (draggedId) void reorderDishes(draggedId, item._id); setDraggedId(null); }} className="flex flex-wrap items-center gap-3 px-4 py-3"><div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-leaf/50">{item.imageUrl ? <img src={item.imageUrl} alt={item.name} className="h-full w-full object-cover" /> : <ImagePlus size={18} className="text-moss/40" />}</div><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><b className="truncate text-xs">{item.name}</b><span className="rounded-full bg-paper px-2 py-0.5 text-[9px] font-bold">{item.category}</span>{Boolean(item.options?.length) && <span className="rounded-full bg-leaf px-2 py-0.5 text-[9px] font-bold text-moss">Customizable</span>}<span className="text-[10px] text-ink/45">{item.station}</span></div><small className="block truncate text-[10px] text-ink/50">{item.description || 'No description'}</small></div><b className="text-xs">{inr(item.price)}</b><button onClick={() => startEdit(item)} className="rounded-md border border-ink/10 px-2.5 py-1.5 text-[10px] font-bold hover:bg-paper">Edit</button><button role="switch" aria-checked={item.isAvailable} onClick={() => void toggle(item)} className={`h-5 w-9 shrink-0 rounded-full p-0.5 ${item.isAvailable ? 'bg-moss' : 'bg-ink/20'}`}><i className={`block h-4 w-4 rounded-full bg-white transition ${item.isAvailable ? 'translate-x-4' : ''}`} /></button></div>)}{visible.length === 0 && <p className="p-8 text-center text-xs text-ink/50">No menu items match this filter.</p>}</div><PaginationBar page={menuPagination.page} totalPages={menuPagination.totalPages} totalItems={menuPagination.totalItems} pageSize={menuPagination.pageSize} onPageChange={menuPagination.setPage} onPageSizeChange={menuPagination.setPageSize} /></section>
    )}
    {editorOpen && <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-3"><section className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-5 pb-6 shadow-2xl sm:p-7 sm:pb-7"><header className="mb-5 flex items-start justify-between"><div><p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">MENU EDITOR</p><h2 className="m-0 font-display text-2xl font-extrabold">{editing ? 'Edit dish' : 'Add dish'}</h2></div><button onClick={() => { setEditorOpen(false); setEditing(null); setDraft(emptyDraft); }} aria-label="Close"><X size={18} /></button></header><div className="grid gap-3 sm:grid-cols-2"><Field label="Dish name" value={draft.name} onChange={(value) => setDraft({ ...draft, name: value })} /><Field label="Price (INR)" value={draft.price} onChange={(value) => setDraft({ ...draft, price: value })} type="number" /><label className="block text-[10px] font-bold">Category<select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} className="mt-1.5 w-full rounded-lg border border-ink/15 bg-white p-3 text-xs font-normal">{(categories.includes(draft.category) ? categories : [draft.category, ...categories]).filter(Boolean).map((cat) => <option key={cat} value={cat}>{cat}</option>)}</select></label><Field label="Portion / size" value={draft.portion} onChange={(value) => setDraft({ ...draft, portion: value })} /><Field label="Dietary tags (comma separated)" value={draft.dietary} onChange={(value) => setDraft({ ...draft, dietary: value })} placeholder="vegetarian, gluten-free" /><Field label="Allergens (comma separated)" value={draft.allergens} onChange={(value) => setDraft({ ...draft, allergens: value })} placeholder="dairy, nuts" /><label className="block text-[10px] font-bold">Spice level<select value={draft.spiceLevel} onChange={(event) => setDraft({ ...draft, spiceLevel: event.target.value })} className="mt-1.5 w-full rounded-lg border border-ink/15 bg-white p-3 text-xs"><option value="none">None</option><option value="mild">Mild</option><option value="medium">Medium</option><option value="hot">Hot</option></select></label><label className="block text-[10px] font-bold">Kitchen station<select value={draft.station} onChange={(event) => setDraft({ ...draft, station: event.target.value })} className="mt-1.5 w-full rounded-lg border border-ink/15 bg-white p-3 text-xs font-normal">{(stations.includes(draft.station) ? stations : [draft.station, ...stations]).filter(Boolean).map((st) => <option key={st} value={st}>{st}</option>)}</select></label><Field label="Prep time (min)" value={draft.prepMinutes} onChange={(value) => setDraft({ ...draft, prepMinutes: value })} type="number" /><Field label="Happy-hour price (optional)" value={draft.happyHourPrice} onChange={(value) => setDraft({ ...draft, happyHourPrice: value })} type="number" /><div className="grid grid-cols-2 gap-2"><Field label="From (HH:MM)" value={draft.availableFrom} onChange={(value) => setDraft({ ...draft, availableFrom: value })} placeholder="15:00" /><Field label="To (HH:MM)" value={draft.availableTo} onChange={(value) => setDraft({ ...draft, availableTo: value })} placeholder="19:00" /></div><label className="flex items-center gap-2 text-xs font-bold sm:col-span-2"><input type="checkbox" checked={draft.isCombo} onChange={(e) => setDraft({ ...draft, isCombo: e.target.checked })} />Mark as Combo / Special</label><label className="block text-[10px] font-bold sm:col-span-2">Description<input value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal" /></label><label className="block text-[10px] font-bold sm:col-span-2">Dish photo (JPEG, PNG or WebP, max 5 MB)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setImage(event.target.files?.[0] || null)} className="mt-1.5 block w-full rounded-lg border border-ink/15 p-2 text-[10px]" /></label>
      <div className="rounded-xl border border-ink/10 bg-paper/50 p-3.5 sm:col-span-2">
        <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-moss">Localized Dish Names &amp; Descriptions (HI / KN · Optional)</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <input value={draft.nameHi} onChange={(e) => setDraft({ ...draft, nameHi: e.target.value })} placeholder="Hindi name (हिंदी)" className="rounded-lg border border-ink/15 bg-white px-2.5 py-1.5 text-xs" />
          <input value={draft.descHi} onChange={(e) => setDraft({ ...draft, descHi: e.target.value })} placeholder="Hindi description" className="rounded-lg border border-ink/15 bg-white px-2.5 py-1.5 text-xs" />
          <input value={draft.nameKn} onChange={(e) => setDraft({ ...draft, nameKn: e.target.value })} placeholder="Kannada name (ಕನ್ನಡ)" className="rounded-lg border border-ink/15 bg-white px-2.5 py-1.5 text-xs" />
          <input value={draft.descKn} onChange={(e) => setDraft({ ...draft, descKn: e.target.value })} placeholder="Kannada description" className="rounded-lg border border-ink/15 bg-white px-2.5 py-1.5 text-xs" />
        </div>
      </div>
      <div className="rounded-xl border border-ink/10 bg-paper/50 p-3.5 sm:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-moss">Customizations &amp; Add-ons</p>
            <p className="m-0 text-[10px] text-ink/55">Add spice levels, toppings, or extras with optional price increase.</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setDraft((d) => ({ ...d, options: [...d.options, { name: 'Spice level', choices: [{ name: 'Mild', priceDelta: 0 }, { name: 'Medium', priceDelta: 0 }, { name: 'Extra Spicy', priceDelta: 15 }] }] }))} className="rounded-md border border-ink/15 bg-white px-2 py-1 text-[10px] font-bold hover:bg-leaf">+ Spice preset</button>
            <button type="button" onClick={() => setDraft((d) => ({ ...d, options: [...d.options, { name: 'Extra toppings', choices: [{ name: 'Extra Cheese', priceDelta: 40 }, { name: 'Jalapeños', priceDelta: 25 }] }] }))} className="rounded-md border border-ink/15 bg-white px-2 py-1 text-[10px] font-bold hover:bg-leaf">+ Toppings preset</button>
            <button type="button" onClick={() => setDraft((d) => ({ ...d, options: [...d.options, { name: '', choices: [{ name: '', priceDelta: 0 }] }] }))} className="rounded-md bg-ink px-2.5 py-1 text-[10px] font-bold text-white">+ Custom group</button>
          </div>
        </div>
        {draft.options.length > 0 && (
          <div className="mt-3 space-y-3">
            {draft.options.map((group, gIdx) => (
              <div key={gIdx} className="rounded-lg border border-ink/10 bg-white p-3">
                <div className="flex items-center gap-2">
                  <input
                    value={group.name}
                    onChange={(e) => setDraft((d) => ({ ...d, options: d.options.map((g, i) => i === gIdx ? { ...g, name: e.target.value } : g) }))}
                    placeholder="Group name (e.g. Extra Spice, Toppings)"
                    className="flex-1 rounded-md border border-ink/15 px-2.5 py-1.5 text-xs font-bold"
                  />
                  <button type="button" onClick={() => setDraft((d) => ({ ...d, options: d.options.filter((_, i) => i !== gIdx) }))} className="rounded-md border border-ink/15 px-2 py-1 text-[10px] font-bold text-coral">Remove group</button>
                </div>
                <div className="mt-2 space-y-1.5">
                  {group.choices.map((choice, cIdx) => (
                    <div key={cIdx} className="flex items-center gap-2">
                      <input
                        value={choice.name}
                        onChange={(e) => setDraft((d) => ({ ...d, options: d.options.map((g, i) => i === gIdx ? { ...g, choices: g.choices.map((c, j) => j === cIdx ? { ...c, name: e.target.value } : c) } : g) }))}
                        placeholder="Option label (e.g. Extra Cheese)"
                        className="flex-1 rounded-md border border-ink/15 px-2.5 py-1.5 text-xs"
                      />
                      <div className="flex items-center gap-1">
                        <span className="text-[10px] font-bold text-ink/50">+₹</span>
                        <input
                          type="number"
                          min={0}
                          value={choice.priceDelta}
                          onChange={(e) => setDraft((d) => ({ ...d, options: d.options.map((g, i) => i === gIdx ? { ...g, choices: g.choices.map((c, j) => j === cIdx ? { ...c, priceDelta: Math.max(0, Number(e.target.value) || 0) } : c) } : g) }))}
                          className="w-20 rounded-md border border-ink/15 px-2 py-1.5 text-xs"
                        />
                      </div>
                      <button type="button" onClick={() => setDraft((d) => ({ ...d, options: d.options.map((g, i) => i === gIdx ? { ...g, choices: g.choices.filter((_, j) => j !== cIdx) } : g) }))} aria-label="Remove choice" className="rounded-md p-1 text-ink/45 hover:text-coral"><X size={14} /></button>
                    </div>
                  ))}
                  <button type="button" onClick={() => setDraft((d) => ({ ...d, options: d.options.map((g, i) => i === gIdx ? { ...g, choices: [...g.choices, { name: '', priceDelta: 0 }] } : g) }))} className="text-[10px] font-bold text-moss">+ Add option</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="rounded-xl border border-ink/10 bg-paper/50 p-3.5 sm:col-span-2">
        <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-moss">Localized Dish Names &amp; Descriptions (HI / KN · Optional)</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <input value={draft.nameHi} onChange={(e) => setDraft({ ...draft, nameHi: e.target.value })} placeholder="Hindi name (हिंदी)" className="rounded-lg border border-ink/15 bg-white px-2.5 py-1.5 text-xs" />
          <input value={draft.descHi} onChange={(e) => setDraft({ ...draft, descHi: e.target.value })} placeholder="Hindi description" className="rounded-lg border border-ink/15 bg-white px-2.5 py-1.5 text-xs" />
          <input value={draft.nameKn} onChange={(e) => setDraft({ ...draft, nameKn: e.target.value })} placeholder="Kannada name (ಕನ್ನಡ)" className="rounded-lg border border-ink/15 bg-white px-2.5 py-1.5 text-xs" />
          <input value={draft.descKn} onChange={(e) => setDraft({ ...draft, descKn: e.target.value })} placeholder="Kannada description" className="rounded-lg border border-ink/15 bg-white px-2.5 py-1.5 text-xs" />
        </div>
      </div>
      <div className="rounded-xl border border-ink/10 bg-paper/50 p-3.5 sm:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-moss">Recipe &amp; Food Costing</p>
            <p className="m-0 text-[10px] text-ink/55">Link inventory ingredients so Reports calculates profit automatically.</p>
          </div>
          {draft.recipe.length > 0 && (
            <span className="rounded-full bg-leaf px-2.5 py-1 text-[10px] font-bold text-moss">
              Est. cost: {inr(draft.recipe.reduce((sum, r) => {
                const ing = ingredientsList.find((i) => i._id === r.ingredientId);
                return sum + (ing ? ing.costPerUnit * r.quantity : 0);
              }, 0))}
            </span>
          )}
        </div>
        {ingredientsList.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <select value={recipePickId} onChange={(e) => setRecipePickId(e.target.value)} className="flex-1 rounded-lg border border-ink/15 bg-white px-2.5 py-1.5 text-xs">
              <option value="">Choose ingredient…</option>
              {ingredientsList.map((ing) => (
                <option key={ing._id} value={ing._id}>{ing.name} ({ing.unit} · ₹{ing.costPerUnit}/{ing.unit})</option>
              ))}
            </select>
            <input type="number" min={0.01} step="0.1" value={recipePickQty} onChange={(e) => setRecipePickQty(e.target.value)} className="w-24 rounded-lg border border-ink/15 bg-white px-2.5 py-1.5 text-xs" placeholder="Qty" />
            <button
              type="button"
              onClick={() => {
                const ing = ingredientsList.find((i) => i._id === recipePickId);
                const qty = Number(recipePickQty);
                if (!ing || !Number.isFinite(qty) || qty <= 0) return;
                setDraft((d) => ({
                  ...d,
                  recipe: [...d.recipe.filter((r) => r.ingredientId !== ing._id), { ingredientId: ing._id, ingredientName: ing.name, quantity: qty, unit: ing.unit }],
                }));
                setRecipePickId('');
              }}
              className="rounded-lg bg-ink px-3 py-1.5 text-[10px] font-bold text-white"
            >
              + Add
            </button>
          </div>
        ) : (
          <p className="mb-0 mt-2 text-[10px] text-ink/50">Add ingredients in Inventory &amp; costing first to link recipes.</p>
        )}
        {draft.recipe.length > 0 && (
          <div className="mt-2.5 space-y-1.5">
            {draft.recipe.map((r) => (
              <div key={r.ingredientId} className="flex items-center justify-between rounded-lg border border-ink/10 bg-white px-3 py-1.5 text-xs">
                <span><b>{r.ingredientName}</b> · {r.quantity} {r.unit}</span>
                <button type="button" onClick={() => setDraft((d) => ({ ...d, recipe: d.recipe.filter((x) => x.ingredientId !== r.ingredientId) }))} aria-label="Remove ingredient" className="text-ink/45 hover:text-coral"><X size={14} /></button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>{error && <p role="alert" className="mt-3 rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}<footer className="mt-5 flex flex-wrap items-center justify-between gap-2">{editing ? <button type="button" onClick={() => void deleteDish()} className="flex items-center gap-1.5 rounded-lg border border-coral/30 px-3.5 py-2.5 text-xs font-bold text-coral hover:bg-orange-50"><Trash2 size={14} />Delete dish</button> : <span />}<div className="flex gap-2"><button onClick={() => { setEditorOpen(false); setEditing(null); setDraft(emptyDraft); }} className="rounded-lg border border-ink/15 px-4 py-2.5 text-xs font-bold">Cancel</button><button onClick={() => void save()} className="rounded-lg bg-ink px-4 py-2.5 text-xs font-bold text-white">Save dish</button></div></footer></section></div>}
    {catManagerOpen && (
      <div className="fixed inset-0 z-50 grid place-items-center bg-ink/55 p-3">
        <section className="w-full max-w-md rounded-xl bg-white p-5 shadow-2xl sm:p-6">
          <header className="mb-4 flex items-start justify-between">
            <div>
              <p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">MENU CATEGORIES</p>
              <h2 className="m-0 font-display text-xl font-extrabold">Manage categories</h2>
            </div>
            <button onClick={() => setCatManagerOpen(false)} aria-label="Close"><X size={18} /></button>
          </header>
          <div className="flex gap-2">
            <input
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void addCategory(); }}
              placeholder="New category (e.g. Starters, South Indian)"
              className="flex-1 rounded-lg border border-ink/15 px-3 py-2 text-xs"
            />
            <button onClick={() => void addCategory()} className="rounded-lg bg-ink px-3.5 py-2 text-xs font-bold text-white">Add</button>
          </div>
          {catError && <p role="alert" className="mt-2 rounded-lg bg-orange-50 p-2.5 text-xs text-coral">{catError}</p>}
          <div className="mt-4 max-h-64 space-y-2 overflow-y-auto">
            {categories.map((cat) => (
              <div key={cat} className="flex items-center justify-between gap-2 rounded-lg border border-ink/10 px-3 py-2">
                {renamingCategory?.oldName === cat ? (
                  <div className="flex flex-1 items-center gap-2">
                    <input
                      value={renamingCategory.newName}
                      onChange={(e) => setRenamingCategory({ ...renamingCategory, newName: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter') void saveRenameCategory(); }}
                      className="flex-1 rounded-md border border-ink/20 px-2 py-1 text-xs"
                      autoFocus
                    />
                    <button onClick={() => void saveRenameCategory()} className="rounded-md bg-moss px-2.5 py-1 text-[10px] font-bold text-white">Save</button>
                    <button onClick={() => setRenamingCategory(null)} className="rounded-md border border-ink/15 px-2 py-1 text-[10px] font-bold">Cancel</button>
                  </div>
                ) : (
                  <>
                    <span className="text-xs font-semibold">{cat}</span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setRenamingCategory({ oldName: cat, newName: cat })}
                        aria-label={`Rename ${cat}`}
                        className="rounded-md p-1.5 text-ink/55 hover:bg-paper hover:text-ink"
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        onClick={() => void deleteCategory(cat)}
                        disabled={categories.length <= 1}
                        aria-label={`Delete ${cat}`}
                        className="rounded-md p-1.5 text-ink/55 hover:bg-orange-50 hover:text-coral disabled:opacity-30"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
          <p className="mb-0 mt-3 text-[10px] text-ink/50">Renaming or deleting a category automatically updates dishes in that category.</p>
        </section>
      </div>
    )}
  </div>;
}

function Field({ label, value, onChange, type = 'text', placeholder = '' }: { label: string; value: string; onChange: (value: string) => void; type?: string; placeholder?: string }) {
  return <label className="block text-[10px] font-bold">{label}<input type={type} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="mt-1.5 w-full rounded-lg border border-ink/15 p-3 text-xs font-normal" /></label>;
}

function splitValues(value: string) { return value.split(',').map((entry) => entry.trim().toLowerCase()).filter(Boolean); }

function readHotelRole(_token: string) {
  return localStorage.getItem('dinecore-role') || 'staff';
}