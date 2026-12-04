import { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import {
  CalendarCheck,
  Clock,
  ExternalLink,
  Mail,
  MapPin,
  Menu,
  Phone,
  Search,
  Sparkles,
  Star,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import { API_BASE_URL, apiFetch } from '../api';
import {
  BackToTopButton,
  CopyButton,
  DraggableMarquee,
  FloatingContactButton,
  PageLoader,
  Reveal,
  ScrollProgressBar,
  SkipToContentLink,
} from '../components/SiteUtilities';
import { captureUtmParams } from '../lib/utm';
import { smartSearchMenu } from '../lib/smart-search';
import { WEBSITE_PATTERNS, type WebsitePattern } from '../websitePatterns';

export type CustomSectionLayout = 'banner' | 'split' | 'cards';

export type CustomWebsiteSection = {
  id: string;
  enabled: boolean;
  layout: CustomSectionLayout;
  eyebrow: string;
  title: string;
  body: string;
  ctaLabel: string;
  ctaUrl: string;
  items: string[];
};

export const DEFAULT_SECTION_ORDER = [
  'highlights',
  'about',
  'menu',
  'booking',
  'gallery',
  'reviews',
] as const;

export type WebsiteConfig = {
  enabled: boolean;
  pattern: WebsitePattern;
  googleLink: string;
  tagline?: string;
  cuisineType?: string;
  priceRange?: string;
  highlights?: string[];
  sectionOrder?: string[];
  customSections?: CustomWebsiteSection[];
  heroTitle: string;
  heroSubtitle: string;
  heroImageUrl: string;
  aboutTitle: string;
  aboutText: string;
  showMenuSection: boolean;
  featuredCategories: string[];
  showBookingSection?: boolean;
  showGallerySection: boolean;
  galleryImages: { id: string; url: string; caption: string }[];
  showReviewsSection: boolean;
  footerAddress: string;
  footerPhone: string;
  footerEmail: string;
  footerHours: string;
  footerNote: string;
  instagramUrl: string;
  facebookUrl: string;
};

export type SiteMenuItem = {
  _id: string;
  name: string;
  description: string;
  category: string;
  price: number;
  effectivePrice?: number;
  isHappyHour?: boolean;
  isCombo?: boolean;
  prepMinutes?: number;
  dietary: string[];
  spiceLevel?: string;
  portion?: string;
  imageUrl?: string;
  isAvailable: boolean;
};

export type SiteReview = {
  id?: string;
  _id?: string;
  rating: number;
  comment: string;
  createdAt: string;
};

export type SiteResponse = {
  restaurant: { id: string; name: string; slug: string; city?: string; country?: string };
  website: WebsiteConfig;
  menu: SiteMenuItem[];
  reviews: SiteReview[];
  liveOccupancy?: { availableTables: number; totalTables: number; estimatedWaitMinutes: number };
};

const inr = (value: number) => `₹${Number(value || 0).toLocaleString('en-IN')}`;
const DIETARY_QUICK_FILTERS = ['Veg', 'Vegan', 'Gluten-free', 'Combos'] as const;

export function HotelWebsiteView({
  restaurant,
  website,
  menu,
  reviews,
  liveOccupancy,
  previewMode = false,
  compactPreview = false,
}: {
  restaurant: { id: string; name: string; slug: string; city?: string; country?: string };
  website: WebsiteConfig;
  menu: SiteMenuItem[];
  reviews: SiteReview[];
  liveOccupancy?: { availableTables: number; totalTables: number; estimatedWaitMinutes: number };
  previewMode?: boolean;
  compactPreview?: boolean;
}) {
  const theme = WEBSITE_PATTERNS.find((p) => p.id === website.pattern) || WEBSITE_PATTERNS[0];
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [activeFilters, setActiveFilters] = useState<string[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [bookingForm, setBookingForm] = useState({
    guestName: '',
    phone: '',
    partySize: '2',
    reservedFrom: '19:30',
    reservedTo: '',
    preferredZone: 'Main Hall',
    notes: '',
  });
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [bookingSuccess, setBookingSuccess] = useState<{
    guestName: string;
    partySize: number;
    tableLabel: string;
    reservedFrom: string;
    reservedTo: string;
  } | null>(null);
  const [takeawayOpen, setTakeawayOpen] = useState(false);
  const [takeawayName, setTakeawayName] = useState('');
  const [takeawayPhone, setTakeawayPhone] = useState('');
  const [takeawayQty, setTakeawayQty] = useState<Record<string, number>>({});
  const [takeawayToken, setTakeawayToken] = useState('');
  const [takeawayBusy, setTakeawayBusy] = useState(false);

  const baseMenu = useMemo(() => {
    const allowed = website.featuredCategories || [];
    return allowed.length ? menu.filter((item) => allowed.includes(item.category)) : menu;
  }, [menu, website.featuredCategories]);

  const categories = useMemo(
    () => ['All', ...new Set(baseMenu.map((item) => item.category).filter(Boolean))],
    [baseMenu],
  );

  const { filteredMenuByCategory, smartSuggestions } = useMemo(() => {
    const preFiltered = baseMenu.filter((item) => {
      if (selectedCategory !== 'All' && item.category !== selectedCategory) return false;
      for (const f of activeFilters) {
        if (f === 'Combos') {
          if (!item.isCombo) return false;
        } else {
          const tags = (item.dietary || []).map((d) => d.toLowerCase());
          const target = f.toLowerCase();
          const matched =
            target === 'veg'
              ? tags.some((t) => t === 'veg' || t === 'vegetarian' || t === 'vegan')
              : tags.some((t) => t.includes(target));
          if (!matched) return false;
        }
      }
      return true;
    });
    const { exactMatches, suggestions } = smartSearchMenu(preFiltered, searchQuery);
    const groups = new Map<string, SiteMenuItem[]>();
    for (const item of exactMatches) {
      const list = groups.get(item.category) || [];
      list.push(item);
      groups.set(item.category, list);
    }
    return { filteredMenuByCategory: [...groups.entries()], smartSuggestions: suggestions };
  }, [baseMenu, selectedCategory, searchQuery, activeFilters]);

  const avgRating = useMemo(() => {
    if (!reviews.length) return null;
    const sum = reviews.reduce((s, r) => s + r.rating, 0);
    return (sum / reviews.length).toFixed(1);
  }, [reviews]);

  const highlights = (website.highlights && website.highlights.length > 0
    ? website.highlights
    : [
        'Freshly prepared to order',
        'Warm table-side hospitality',
        'Instant online table booking',
        'Live kitchen-to-table service',
      ]
  ).slice(0, 4);

  const toggleFilter = (tag: string) => {
    setActiveFilters((cur) => (cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag]));
  };

  const submitBooking = async (event: React.FormEvent) => {
    event.preventDefault();
    setBookingError('');
    setBookingSuccess(null);
    if (previewMode) {
      setBookingSuccess({
        guestName: bookingForm.guestName || 'Guest',
        partySize: Number(bookingForm.partySize) || 2,
        tableLabel: 'Table 4 (Preview)',
        reservedFrom: bookingForm.reservedFrom || '19:30',
        reservedTo: bookingForm.reservedTo || '21:00',
      });
      return;
    }
    setBookingBusy(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        reservation: {
          guestName: string;
          partySize: number;
          tableLabel: string;
          reservedFrom: string;
          reservedTo: string;
        };
      }>(`/public/site/${encodeURIComponent(restaurant.slug)}/reservations`, {
        method: 'POST',
        body: {
          guestName: bookingForm.guestName,
          phone: bookingForm.phone,
          partySize: Number(bookingForm.partySize),
          reservedFrom: bookingForm.reservedFrom,
          reservedTo: bookingForm.reservedTo || undefined,
          preferredZone: bookingForm.preferredZone,
          notes: bookingForm.notes ? `[${bookingForm.preferredZone}] ${bookingForm.notes}` : `Zone: ${bookingForm.preferredZone}`,
        },
      });
      setBookingSuccess(res.reservation);
      setBookingForm({ guestName: '', phone: '', partySize: '2', reservedFrom: '19:30', reservedTo: '', preferredZone: 'Main Hall', notes: '' });
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Could not complete table booking.');
    } finally {
      setBookingBusy(false);
    }
  };

  const showBooking = website.showBookingSection !== false;
  const customMap = useMemo(
    () => new Map((website.customSections || []).map((s) => [`custom:${s.id}`, s])),
    [website.customSections],
  );
  const resolvedOrder = useMemo(() => {
    const base = Array.isArray(website.sectionOrder) && website.sectionOrder.length
      ? [...website.sectionOrder]
      : [...DEFAULT_SECTION_ORDER];
    for (const key of DEFAULT_SECTION_ORDER) {
      if (!base.includes(key)) base.push(key);
    }
    for (const s of website.customSections || []) {
      const k = `custom:${s.id}`;
      if (!base.includes(k)) base.push(k);
    }
    return base;
  }, [website.sectionOrder, website.customSections]);

  const renderSection = (sectionKey: string) => {
    if (sectionKey === 'highlights') {
      return (
        <section key="highlights" className="mx-auto max-w-6xl px-5 pt-10">
          <div className={`grid gap-3 ${compactPreview ? 'grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
            {highlights.map((item, idx) => (
              <div key={idx} className={`flex items-center gap-3 rounded-xl border px-4 py-3.5 shadow-sm ${theme.cardBg}`}>
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-xs font-extrabold ${theme.accent}`}>
                  0{idx + 1}
                </span>
                <p className="m-0 text-xs font-bold leading-4">{item}</p>
              </div>
            ))}
          </div>
        </section>
      );
    }
    if (sectionKey === 'about') {
      return (
        <section key="about" id="about" className="mx-auto max-w-5xl px-5 py-14 text-center">
          <p className="mb-1 text-[10px] font-bold uppercase tracking-[.2em] opacity-60">OUR STORY</p>
          <h2 className="m-0 font-display text-3xl font-extrabold">{website.aboutTitle}</h2>
          <p className="mx-auto mt-3 max-w-2xl text-sm leading-7 opacity-80">{website.aboutText}</p>
        </section>
      );
    }
    if (sectionKey === 'menu' && website.showMenuSection) {
      return (
        <section key="menu" id="menu" className="mx-auto max-w-6xl px-5 py-8">
          <div className="mb-6 text-center">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-[.2em] opacity-60">FRESH FROM THE KITCHEN</p>
            <h2 className="m-0 font-display text-3xl font-extrabold">Our Menu</h2>
          </div>

          {/* Search, Category Tabs & Dietary Quick Filters */}
          <div className={`mb-8 space-y-3 rounded-2xl border p-4 shadow-sm ${theme.cardBg}`}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-45" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search dishes, flavors, or ingredients…"
                  className="w-full rounded-xl border border-current/15 bg-transparent py-2.5 pl-9 pr-3 text-xs outline-none focus:border-current/40"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DIETARY_QUICK_FILTERS.map((tag) => {
                  const active = activeFilters.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleFilter(tag)}
                      className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                        active ? theme.accent : 'border border-current/15 opacity-75 hover:opacity-100'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>
            {categories.length > 1 && (
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {categories.map((cat) => {
                  const active = selectedCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                        active ? theme.accent : 'bg-current/5 opacity-75 hover:opacity-100'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {filteredMenuByCategory.length === 0 ? (
            <div className={`rounded-2xl border p-6 text-center text-sm opacity-90 ${theme.cardBg}`}>
              <p className="m-0 font-semibold">
                {baseMenu.length === 0
                  ? 'Menu items will appear here soon.'
                  : searchQuery.trim()
                    ? `No exact match for “${searchQuery}” — are you looking for this?`
                    : 'No dishes match your dietary filters.'}
              </p>
              {smartSuggestions.length > 0 && (
                <div className={`mt-4 grid gap-3 text-left ${compactPreview ? 'grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
                  {smartSuggestions.map((item) => (
                    <article key={item._id} className="rounded-xl border border-current/15 p-3 text-xs">
                      <b className="block truncate">{item.name}</b>
                      <small className="block opacity-65">{item.category} · {inr(item.effectivePrice ?? item.price)}</small>
                    </article>
                  ))}
                </div>
              )}
              {(searchQuery || selectedCategory !== 'All' || activeFilters.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('All');
                    setActiveFilters([]);
                  }}
                  className={`mt-4 rounded-lg px-4 py-2 text-xs font-bold ${theme.accent}`}
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-10">
              {filteredMenuByCategory.map(([cat, items]) => (
                <div key={cat}>
                  <div className="mb-4 flex items-center justify-between border-b border-current/10 pb-2">
                    <h3 className="m-0 font-display text-xl font-bold">{cat}</h3>
                    <span className="text-[11px] font-semibold opacity-55">{items.length} dishes</span>
                  </div>
                  <div className={`grid gap-4 ${compactPreview ? 'grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
                    {items.map((item) => {
                      const shownPrice = item.effectivePrice ?? item.price;
                      return (
                        <article key={item._id} className={`flex flex-col overflow-hidden rounded-2xl border p-4 shadow-sm transition hover:shadow-md ${theme.cardBg}`}>
                          {item.imageUrl && (
                            <img
                              src={item.imageUrl}
                              alt={item.name}
                              loading="lazy"
                              className="mb-3 h-44 w-full rounded-xl object-cover"
                            />
                          )}
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <h4 className="m-0 text-sm font-bold">{item.name}</h4>
                              {item.description && (
                                <p className="mb-0 mt-1 text-xs leading-relaxed opacity-70">{item.description}</p>
                              )}
                            </div>
                            <div className="shrink-0 text-right tabular-nums">
                              <b className="block text-sm">{inr(shownPrice)}</b>
                              {item.isHappyHour && shownPrice < item.price && (
                                <small className="text-[10px] line-through opacity-50">{inr(item.price)}</small>
                              )}
                            </div>
                          </div>
                          {(item.dietary?.length > 0 || item.isCombo || item.portion || item.isHappyHour) && (
                            <div className="mt-auto flex flex-wrap gap-1 pt-3">
                              {item.isHappyHour && (
                                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${theme.accent}`}>
                                  Happy Hour
                                </span>
                              )}
                              {item.isCombo && (
                                <span className="rounded-full bg-current/10 px-2 py-0.5 text-[10px] font-semibold">
                                  Combo
                                </span>
                              )}
                              {item.portion && (
                                <span className="rounded-full bg-current/10 px-2 py-0.5 text-[10px] font-semibold">
                                  {item.portion}
                                </span>
                              )}
                              {item.dietary?.map((tag) => (
                                <span key={tag} className="rounded-full bg-current/10 px-2 py-0.5 text-[10px] font-semibold">
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      );
    }
    if (sectionKey === 'booking' && showBooking) {
      return (
        <section key="booking" id="reserve" className="mx-auto max-w-6xl px-5 py-12">
          <div className={`grid gap-6 overflow-hidden rounded-3xl border p-6 shadow-sm sm:p-8 ${compactPreview ? 'grid-cols-1' : 'md:grid-cols-5'} ${theme.cardBg}`}>
            <div className={compactPreview ? 'space-y-4' : 'space-y-4 md:col-span-2'}>
              <p className="m-0 text-[10px] font-bold uppercase tracking-[.2em] opacity-60">RESERVATIONS</p>
              <h2 className="m-0 font-display text-3xl font-extrabold">Book your table</h2>
              <p className="m-0 text-xs leading-6 opacity-75">
                Reserve a table ahead of time. Your booking goes straight to our host desk and reserves an open table for your chosen slot.
              </p>
              <div className="space-y-2 pt-2 text-xs opacity-85">
                {website.footerHours && <p className="m-0 flex items-center gap-2"><Clock size={14} /> {website.footerHours}</p>}
                {website.footerPhone && <p className="m-0 flex items-center gap-2"><Phone size={14} /> {website.footerPhone}</p>}
                {website.footerAddress && <p className="m-0 flex items-center gap-2"><MapPin size={14} /> {website.footerAddress}</p>}
              </div>
              <p className="m-0 pt-2 text-[11px] font-semibold opacity-65">
                Instant table confirmation · Zero booking fees · Direct with {restaurant.name}
              </p>
              {!previewMode && (
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => { setTakeawayOpen(true); setTakeawayToken(''); }}
                    className={`rounded-xl px-3.5 py-2 text-xs font-bold ${theme.accent}`}
                  >
                    Order Takeaway / Pickup
                  </button>
                  <a
                    href={`/display/${encodeURIComponent(restaurant.slug)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-xl border border-current/20 px-3.5 py-2 text-xs font-bold no-underline opacity-85 hover:opacity-100"
                  >
                    Live Pickup Queue
                  </a>
                </div>
              )}
            </div>
            <form onSubmit={(e) => void submitBooking(e)} className={compactPreview ? 'space-y-3' : 'space-y-3 md:col-span-3'}>
              {bookingSuccess && (
                <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs">
                  <div>
                    <b className="block text-sm">Table reserved: {bookingSuccess.tableLabel}</b>
                    <span>
                      Confirmed for {bookingSuccess.guestName} ({bookingSuccess.partySize} guests) from{' '}
                      {bookingSuccess.reservedFrom} to {bookingSuccess.reservedTo}.
                    </span>
                  </div>
                  <CopyButton
                    label="Copy details"
                    value={`${restaurant.name} — ${bookingSuccess.tableLabel} for ${bookingSuccess.guestName} (${bookingSuccess.partySize} guests), ${bookingSuccess.reservedFrom}–${bookingSuccess.reservedTo}`}
                  />
                </div>
              )}
              {bookingError && (
                <p role="alert" className="rounded-xl bg-rose-500/10 p-3 text-xs font-semibold text-rose-500">
                  {bookingError}
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-[11px] font-bold">
                  Your name
                  <input
                    required
                    value={bookingForm.guestName}
                    onChange={(e) => setBookingForm({ ...bookingForm, guestName: e.target.value })}
                    placeholder="Full name"
                    className="mt-1 w-full rounded-xl border border-current/15 bg-transparent px-3 py-2.5 text-xs font-normal"
                  />
                </label>
                <label className="block text-[11px] font-bold">
                  Phone number
                  <input
                    required
                    value={bookingForm.phone}
                    onChange={(e) => setBookingForm({ ...bookingForm, phone: e.target.value })}
                    placeholder="+91 98..."
                    className="mt-1 w-full rounded-xl border border-current/15 bg-transparent px-3 py-2.5 text-xs font-normal"
                  />
                </label>
                <label className="block text-[11px] font-bold">
                  Party size
                  <div className="relative mt-1">
                    <Users size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                    <input
                      type="number"
                      min={1}
                      max={20}
                      required
                      value={bookingForm.partySize}
                      onChange={(e) => setBookingForm({ ...bookingForm, partySize: e.target.value })}
                      className="w-full rounded-xl border border-current/15 bg-transparent py-2.5 pl-8 pr-3 text-xs font-normal"
                    />
                  </div>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-[11px] font-bold">
                    From
                    <input
                      type="time"
                      required
                      value={bookingForm.reservedFrom}
                      onChange={(e) => setBookingForm({ ...bookingForm, reservedFrom: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-current/15 bg-transparent px-2.5 py-2.5 text-xs font-normal"
                    />
                  </label>
                  <label className="block text-[11px] font-bold">
                    To (optional)
                    <input
                      type="time"
                      value={bookingForm.reservedTo}
                      onChange={(e) => setBookingForm({ ...bookingForm, reservedTo: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-current/15 bg-transparent px-2.5 py-2.5 text-xs font-normal"
                    />
                  </label>
                </div>
              </div>
              <div>
                <p className="m-0 mb-1.5 text-[11px] font-bold">Preferred seating zone (floor preview)</p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    { id: 'Window', hint: 'Natural light' },
                    { id: 'Patio', hint: 'Open air' },
                    { id: 'Quiet Corner', hint: 'Private booth' },
                    { id: 'Main Hall', hint: 'Lively dining' },
                  ].map((zone) => {
                    const active = bookingForm.preferredZone === zone.id;
                    return (
                      <button
                        key={zone.id}
                        type="button"
                        onClick={() => setBookingForm({ ...bookingForm, preferredZone: zone.id })}
                        className={`rounded-xl border px-3 py-2 text-left text-xs transition ${active ? 'border-emerald-600 bg-emerald-500/15 font-bold' : 'border-current/15 opacity-75 hover:opacity-100'}`}
                      >
                        <span className="block">{zone.id}</span>
                        <small className="text-[10px] opacity-70">{zone.hint}</small>
                      </button>
                    );
                  })}
                </div>
              </div>
              <label className="block text-[11px] font-bold">
                Special requests (optional)
                <input
                  value={bookingForm.notes}
                  onChange={(e) => setBookingForm({ ...bookingForm, notes: e.target.value })}
                  placeholder="Window seat, birthday celebration, high chair…"
                  className="mt-1 w-full rounded-xl border border-current/15 bg-transparent px-3 py-2.5 text-xs font-normal"
                />
              </label>
              <button
                type="submit"
                disabled={bookingBusy}
                className={`inline-flex items-center gap-2 rounded-xl px-5 py-3 text-xs font-bold shadow-sm disabled:opacity-50 ${theme.accent}`}
              >
                <CalendarCheck size={14} />
                {bookingBusy ? 'Checking availability…' : 'Confirm table booking'}
              </button>
            </form>
          </div>
        </section>
      );
    }
    if (sectionKey === 'gallery' && website.showGallerySection && website.galleryImages.length > 0) {
      return (
        <section key="gallery" id="gallery" className="mx-auto max-w-6xl px-5 py-12">
          <div className="mb-6 text-center">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-[.2em] opacity-60">GALLERY</p>
            <h2 className="m-0 font-display text-3xl font-extrabold">Inside {restaurant.name}</h2>
          </div>
          <div className={`grid gap-4 ${compactPreview ? 'grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
            {website.galleryImages.map((img) => (
              <figure key={img.id} className={`group m-0 overflow-hidden rounded-2xl border ${theme.cardBg}`}>
                <img
                  src={img.url}
                  alt={img.caption || restaurant.name}
                  loading="lazy"
                  className="h-52 w-full object-cover transition duration-300 group-hover:scale-105"
                />
                {img.caption && <figcaption className="px-4 py-2.5 text-xs font-semibold opacity-80">{img.caption}</figcaption>}
              </figure>
            ))}
          </div>
        </section>
      );
    }
    if (sectionKey === 'reviews' && website.showReviewsSection) {
      return (
        <section key="reviews" id="reviews" className="mx-auto max-w-6xl px-5 py-12">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="mb-1 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] opacity-70">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> VERIFIED GUEST FEEDBACK
              </p>
              <h2 className="m-0 font-display text-3xl font-extrabold">
                What guests are saying {avgRating ? `· ${avgRating} ★` : ''}
              </h2>
            </div>
            {website.googleLink && (
              <a
                href={website.googleLink}
                target="_blank"
                rel="noreferrer"
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-xs font-bold ${theme.accent}`}
              >
                <Star size={14} /> Review us on Google <ExternalLink size={12} />
              </a>
            )}
          </div>
          {reviews.length === 0 ? (
            <p className={`rounded-2xl border p-8 text-center text-sm opacity-70 ${theme.cardBg}`}>
              Guest reviews submitted from dining tables appear here live.
            </p>
          ) : (
            <DraggableMarquee speedPxPerSec={30}>
              {reviews.map((r, idx) => (
                <article key={r.id || r._id || idx} className={`w-[280px] shrink-0 rounded-2xl border p-4 shadow-sm sm:w-[330px] ${theme.cardBg}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-amber-500">
                      {'★'.repeat(r.rating)}{'☆'.repeat(Math.max(0, 5 - r.rating))}
                    </span>
                    <small className="text-[10px] opacity-55">
                      {new Date(r.createdAt).toLocaleDateString()}
                    </small>
                  </div>
                  <p className="mb-0 mt-2 text-xs leading-5 opacity-85">
                    {r.comment || 'Rated their dining experience!'}
                  </p>
                </article>
              ))}
            </DraggableMarquee>
          )}
        </section>
      );
    }
    const custom = customMap.get(sectionKey);
    if (!custom || !custom.enabled || (!custom.title && !custom.body && custom.items.length === 0)) {
      return null;
    }
    if (custom.layout === 'banner') {
      return (
        <section key={sectionKey} id={`section-${custom.id}`} className="mx-auto max-w-6xl px-5 py-8">
          <div className={`flex flex-wrap items-center justify-between gap-6 rounded-2xl border p-6 shadow-sm sm:p-8 ${theme.cardBg}`}>
            <div className="max-w-2xl">
              {custom.eyebrow && (
                <p className="mb-1 text-[10px] font-bold uppercase tracking-[.2em] opacity-60">{custom.eyebrow}</p>
              )}
              <h2 className="m-0 font-display text-2xl font-extrabold">{custom.title}</h2>
              {custom.body && <p className="mb-0 mt-2 text-xs leading-6 opacity-80 sm:text-sm">{custom.body}</p>}
            </div>
            {custom.ctaLabel && custom.ctaUrl && (
              <a
                href={custom.ctaUrl}
                target="_blank"
                rel="noreferrer"
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-5 py-2.5 text-xs font-bold ${theme.accent}`}
              >
                {custom.ctaLabel} <ExternalLink size={13} />
              </a>
            )}
          </div>
        </section>
      );
    }
    if (custom.layout === 'split') {
      return (
        <section key={sectionKey} id={`section-${custom.id}`} className="mx-auto max-w-6xl px-5 py-10">
          <div className={`grid items-start gap-8 rounded-2xl border p-6 shadow-sm sm:p-8 ${compactPreview ? 'grid-cols-1' : 'md:grid-cols-2'} ${theme.cardBg}`}>
            <div>
              {custom.eyebrow && (
                <p className="mb-1 text-[10px] font-bold uppercase tracking-[.2em] opacity-60">{custom.eyebrow}</p>
              )}
              <h2 className="m-0 font-display text-2xl font-extrabold sm:text-3xl">{custom.title}</h2>
              {custom.body && <p className="mb-0 mt-3 text-sm leading-7 opacity-80">{custom.body}</p>}
              {custom.ctaLabel && custom.ctaUrl && (
                <a
                  href={custom.ctaUrl}
                  target="_blank"
                  rel="noreferrer"
                  className={`mt-5 inline-flex items-center gap-1.5 rounded-lg px-4 py-2.5 text-xs font-bold ${theme.accent}`}
                >
                  {custom.ctaLabel} <ExternalLink size={13} />
                </a>
              )}
            </div>
            {custom.items.length > 0 && (
              <ul className="m-0 list-none space-y-2.5 p-0">
                {custom.items.map((item, idx) => (
                  <li key={idx} className="flex items-baseline gap-3 rounded-xl border border-current/10 px-4 py-3 text-xs font-semibold">
                    <span className="font-mono text-[11px] opacity-45">0{idx + 1}</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      );
    }
    return (
      <section key={sectionKey} id={`section-${custom.id}`} className="mx-auto max-w-6xl px-5 py-10">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            {custom.eyebrow && (
              <p className="mb-1 text-[10px] font-bold uppercase tracking-[.2em] opacity-60">{custom.eyebrow}</p>
            )}
            <h2 className="m-0 font-display text-2xl font-extrabold sm:text-3xl">{custom.title}</h2>
            {custom.body && <p className="mb-0 mt-2 max-w-2xl text-xs leading-6 opacity-75">{custom.body}</p>}
          </div>
          {custom.ctaLabel && custom.ctaUrl && (
            <a
              href={custom.ctaUrl}
              target="_blank"
              rel="noreferrer"
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold ${theme.accent}`}
            >
              {custom.ctaLabel} <ExternalLink size={13} />
            </a>
          )}
        </div>
        {custom.items.length > 0 && (
          <div className={`grid gap-4 ${compactPreview ? 'grid-cols-1' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>
            {custom.items.map((item, idx) => (
              <div key={idx} className={`rounded-2xl border p-4 shadow-sm ${theme.cardBg}`}>
                <span className="font-mono text-[10px] font-bold opacity-45">0{idx + 1}</span>
                <p className="mb-0 mt-1.5 text-xs font-semibold leading-5">{item}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className={`public-site-theme min-h-screen ${theme.bg} ${theme.text}`}>
      {!previewMode && <SkipToContentLink targetId="main-content" />}
      {!previewMode && <ScrollProgressBar />}
      {/* Sticky Header */}
      <header className={`${theme.headerBg} sticky top-0 z-20 border-b border-white/10 backdrop-blur`}>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5">
          <div className="min-w-0">
            <a href="#top" className="block truncate font-display text-lg font-extrabold tracking-tight text-current no-underline">
              {restaurant.name}
            </a>
            {website.cuisineType && (
              <span className="hidden text-[10px] font-medium opacity-75 sm:block">{website.cuisineType}</span>
            )}
          </div>
          <nav className={compactPreview ? 'hidden' : 'hidden items-center gap-5 text-xs font-semibold md:flex'}>
            <a href="#about" className="opacity-85 hover:opacity-100">Story</a>
            {website.showMenuSection && <a href="#menu" className="opacity-85 hover:opacity-100">Menu</a>}
            {showBooking && <a href="#reserve" className="opacity-85 hover:opacity-100">Reserve</a>}
            {website.showGallerySection && website.galleryImages.length > 0 && (
              <a href="#gallery" className="opacity-85 hover:opacity-100">Gallery</a>
            )}
            {website.showReviewsSection && <a href="#reviews" className="opacity-85 hover:opacity-100">Reviews</a>}
          </nav>
          <div className="flex items-center gap-2">
            {showBooking && (
              <a href="#reserve" className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold ${theme.accent}`}>
                <CalendarCheck size={13} /> Reserve
              </a>
            )}
            {website.googleLink && (
              <a
                href={website.googleLink}
                target="_blank"
                rel="noreferrer"
                className="hidden items-center gap-1.5 rounded-lg border border-white/25 px-3 py-2 text-xs font-bold text-white sm:inline-flex"
              >
                Maps <ExternalLink size={12} />
              </a>
            )}
            {!compactPreview && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label="Toggle site navigation"
                className="grid h-9 w-9 place-items-center rounded-lg border border-white/25 text-white md:hidden"
              >
                {mobileMenuOpen ? <X size={16} /> : <Menu size={16} />}
              </button>
            )}
          </div>
        </div>
        {!compactPreview && mobileMenuOpen && (
          <div className="border-t border-white/15 px-5 py-3 md:hidden">
            <nav className="flex flex-col gap-2.5 text-xs font-semibold">
              <a href="#about" onClick={() => setMobileMenuOpen(false)}>Story</a>
              {website.showMenuSection && <a href="#menu" onClick={() => setMobileMenuOpen(false)}>Menu</a>}
              {showBooking && <a href="#reserve" onClick={() => setMobileMenuOpen(false)}>Reserve</a>}
              {website.showGallerySection && website.galleryImages.length > 0 && (
                <a href="#gallery" onClick={() => setMobileMenuOpen(false)}>Gallery</a>
              )}
              {website.showReviewsSection && <a href="#reviews" onClick={() => setMobileMenuOpen(false)}>Reviews</a>}
            </nav>
          </div>
        )}
      </header>
      <main id="main-content">

      {/* Hero */}
      <section id="top" className={`${theme.headerBg} relative overflow-hidden`}>
        {website.heroImageUrl && (
          <>
            <img
              src={website.heroImageUrl}
              alt={website.heroTitle || restaurant.name}
              className="absolute inset-0 h-full w-full object-cover opacity-35"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/30 to-black/65" />
          </>
        )}
        <div
          className={`relative mx-auto max-w-6xl px-5 py-16 sm:py-24 ${
            website.pattern === 'modern-bistro' ? 'grid items-center gap-8 md:grid-cols-2' : 'text-center'
          }`}
        >
          <div>
            <div className={`mb-3 inline-flex flex-wrap items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1 text-[11px] font-bold uppercase tracking-[.16em] backdrop-blur-sm ${website.pattern === 'modern-bistro' ? '' : 'mx-auto'}`}>
              <Sparkles size={12} />
              <span>{website.tagline || [restaurant.city, restaurant.country].filter(Boolean).join(' · ') || 'Welcome'}</span>
            </div>
            <h1 className="m-0 font-display text-4xl font-extrabold tracking-tight sm:text-5xl lg:text-6xl">
              {website.heroTitle || restaurant.name}
            </h1>
            <p className={`mt-4 text-sm leading-6 opacity-90 sm:text-base ${website.pattern === 'modern-bistro' ? '' : 'mx-auto max-w-2xl'}`}>
              {website.heroSubtitle}
            </p>
            <div className={`mt-7 flex flex-wrap gap-3 ${website.pattern === 'modern-bistro' ? '' : 'justify-center'}`}>
              {website.showMenuSection && (
                <a href="#menu" className={`inline-flex items-center gap-2 rounded-lg px-5 py-3 text-xs font-bold shadow-lg ${theme.accent}`}>
                  <Utensils size={14} /> Explore Menu
                </a>
              )}
              {showBooking && (
                <a
                  href="#reserve"
                  className="inline-flex items-center gap-2 rounded-lg border border-white/35 bg-white/10 px-5 py-3 text-xs font-bold text-white backdrop-blur-sm hover:bg-white/20"
                >
                  <CalendarCheck size={14} /> Book a Table
                </a>
              )}
              {website.googleLink && (
                <a
                  href={website.googleLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 px-4 py-3 text-xs font-bold text-white/90 hover:text-white"
                >
                  Directions <ExternalLink size={13} />
                </a>
              )}
            </div>
          </div>
          {website.pattern === 'modern-bistro' && website.heroImageUrl && (
            <img
              src={website.heroImageUrl}
              alt={restaurant.name}
              className="h-64 w-full rounded-2xl object-cover shadow-2xl ring-1 ring-white/20 sm:h-80"
            />
          )}
        </div>

        {/* Quick Info Bar */}
        <div className="relative border-t border-white/15 bg-black/20 backdrop-blur-sm">
          <div className="mx-auto grid max-w-6xl grid-cols-2 gap-3 px-5 py-3.5 text-xs sm:grid-cols-4">
            <div className="flex items-center gap-2 opacity-90">
              <Clock size={14} className="shrink-0 opacity-80" />
              <span className="truncate">{website.footerHours || 'Open Daily'}</span>
            </div>
            <div className="flex items-center gap-2 opacity-90">
              <MapPin size={14} className="shrink-0 opacity-80" />
              <span className="truncate">
                {website.footerAddress || [restaurant.city, restaurant.country].filter(Boolean).join(', ') || 'Dine-in & Takeaway'}
              </span>
            </div>
            <div className="flex items-center gap-2 opacity-90">
              <Utensils size={14} className="shrink-0 opacity-80" />
              <span className="truncate">{website.priceRange || website.cuisineType || 'Freshly Made'}</span>
            </div>
            <div className="flex items-center gap-2 opacity-90">
              <Star size={14} className="shrink-0 text-amber-400" />
              <span className="truncate">
                {liveOccupancy
                  ? liveOccupancy.availableTables > 0
                    ? `${liveOccupancy.availableTables} tables open · No wait`
                    : `Full · ~${liveOccupancy.estimatedWaitMinutes}m wait`
                  : avgRating
                    ? `${avgRating} ★ (${reviews.length} reviews)`
                    : 'Verified Dining'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {resolvedOrder.map((key) => {
        const node = renderSection(key);
        if (!node) return null;
        return previewMode ? node : <Reveal key={key}>{node}</Reveal>;
      })}

      {/* Footer */}
      <footer className={`${theme.headerBg} mt-10 border-t border-white/10`}>
        <div className="mx-auto grid max-w-6xl gap-6 px-5 py-12 text-xs sm:grid-cols-3">
          <div>
            <b className="font-display text-base">{restaurant.name}</b>
            {website.cuisineType && <p className="mb-0 mt-1 opacity-75">{website.cuisineType}</p>}
            {website.footerAddress && (
              <p className="mt-2 flex items-start gap-2 opacity-80">
                <MapPin size={14} className="mt-0.5 shrink-0" />
                <span>{website.footerAddress}</span>
              </p>
            )}
            {website.footerHours && (
              <p className="mt-2 flex items-center gap-2 opacity-80">
                <Clock size={14} /> {website.footerHours}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <b className="text-[11px] uppercase tracking-wider opacity-70">Contact</b>
            {website.footerPhone && (
              <div className="flex items-center gap-2 opacity-85">
                <Phone size={13} /> <span>{website.footerPhone}</span>
                {!previewMode && <CopyButton value={website.footerPhone} label="Copy" className="border-white/20 bg-white/10 text-current hover:bg-white/20" />}
              </div>
            )}
            {website.footerEmail && (
              <p className="m-0 flex items-center gap-2 opacity-85">
                <Mail size={13} /> {website.footerEmail}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <b className="text-[11px] uppercase tracking-wider opacity-70">Connect</b>
            <div className="flex flex-wrap gap-3">
              {website.instagramUrl && (
                <a href={website.instagramUrl} target="_blank" rel="noreferrer" className="underline opacity-85 hover:opacity-100">
                  Instagram
                </a>
              )}
              {website.facebookUrl && (
                <a href={website.facebookUrl} target="_blank" rel="noreferrer" className="underline opacity-85 hover:opacity-100">
                  Facebook
                </a>
              )}
              {website.googleLink && (
                <a href={website.googleLink} target="_blank" rel="noreferrer" className="underline opacity-85 hover:opacity-100">
                  Google Maps
                </a>
              )}
            </div>
            <p className="pt-3 text-[11px] opacity-60">
              {website.footerNote} · Updated {new Date().toLocaleDateString()}
            </p>
          </div>
        </div>
      </footer>
      </main>
      {!previewMode && <BackToTopButton />}
      {!previewMode && (website.footerPhone || website.footerEmail || showBooking) && (
        <FloatingContactButton
          title={`Contact ${restaurant.name}`}
          phone={website.footerPhone || undefined}
          email={website.footerEmail || undefined}
          ctaHref={showBooking ? '#reserve' : '#menu'}
          ctaLabel={showBooking ? 'Book a table' : 'Browse menu'}
        />
      )}
      {takeawayOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 text-slate-900">
          <section className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
            <header className="mb-3 flex items-start justify-between">
              <div>
                <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-emerald-700">Self-Pickup / Parcel</p>
                <h3 className="m-0 mt-0.5 font-display text-xl font-extrabold">Order Takeaway</h3>
              </div>
              <button type="button" onClick={() => setTakeawayOpen(false)} className="rounded px-2 py-1 text-xs font-bold">✕</button>
            </header>
            {takeawayToken ? (
              <div className="rounded-xl bg-emerald-50 p-4 text-center">
                <p className="m-0 text-xs font-semibold text-emerald-800">Your Pickup Token</p>
                <b className="my-2 block font-mono text-3xl font-extrabold text-emerald-900">{takeawayToken}</b>
                <a href={`/display/${encodeURIComponent(restaurant.slug)}`} target="_blank" rel="noreferrer" className="text-xs font-bold text-emerald-700 underline">
                  Watch live pickup queue →
                </a>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <input
                  value={takeawayName}
                  onChange={(e) => setTakeawayName(e.target.value)}
                  placeholder="Your name"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
                <input
                  value={takeawayPhone}
                  onChange={(e) => setTakeawayPhone(e.target.value)}
                  placeholder="Phone (optional)"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2"
                />
                <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-lg border border-slate-100 p-2">
                  {menu.slice(0, 20).map((m) => (
                    <div key={m._id} className="flex items-center justify-between gap-2">
                      <span className="truncate">{m.name} · ₹{m.effectivePrice ?? m.price}</span>
                      <div className="flex items-center gap-1.5">
                        <button type="button" onClick={() => setTakeawayQty((q) => ({ ...q, [m._id]: Math.max(0, (q[m._id] || 0) - 1) }))} className="rounded border px-2 py-0.5 font-bold">−</button>
                        <b className="w-4 text-center">{takeawayQty[m._id] || 0}</b>
                        <button type="button" onClick={() => setTakeawayQty((q) => ({ ...q, [m._id]: (q[m._id] || 0) + 1 }))} className="rounded border px-2 py-0.5 font-bold">+</button>
                      </div>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={takeawayBusy}
                  onClick={async () => {
                    const items = Object.entries(takeawayQty).filter(([, q]) => q > 0).map(([itemId, quantity]) => ({ itemId, quantity }));
                    if (!items.length) return;
                    setTakeawayBusy(true);
                    try {
                      const res = await apiFetch<{ token: string }>(`/public/site/${encodeURIComponent(restaurant.slug)}/takeaway`, {
                        method: 'POST',
                        body: { guestName: takeawayName || 'Takeaway Guest', phone: takeawayPhone, items },
                      });
                      setTakeawayToken(res.token);
                      setTakeawayQty({});
                    } finally {
                      setTakeawayBusy(false);
                    }
                  }}
                  className="w-full rounded-xl bg-slate-900 py-3 text-xs font-bold text-white disabled:opacity-50"
                >
                  {takeawayBusy ? 'Placing takeaway…' : 'Place takeaway & get token'}
                </button>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

export default function HotelWebsite() {
  const slug = window.location.pathname.replace(/^\/site\//, '').split('/')[0] || '';
  const [data, setData] = useState<SiteResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    captureUtmParams();
    if (!slug) {
      setError('Restaurant website not found.');
      setLoading(false);
      return;
    }
    apiFetch<SiteResponse>(`/public/site/${encodeURIComponent(slug)}`)
      .then((res) => {
        setData(res);
        setError('');
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Website is unavailable.'))
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => {
    if (!slug) return;
    const socket = io(API_BASE_URL.replace(/\/api$/, '') || undefined, {
      auth: { siteSlug: slug },
    });
    socket.on('review:created', (review: SiteReview) => {
      setData((cur) => (cur ? { ...cur, reviews: [review, ...cur.reviews] } : cur));
    });
    socket.on('review:moderated', (evt: { id: string; approved: boolean; review?: SiteReview }) => {
      setData((cur) => {
        if (!cur) return cur;
        if (!evt.approved) {
          return { ...cur, reviews: cur.reviews.filter((r) => (r.id || r._id) !== evt.id) };
        }
        if (evt.review && !cur.reviews.some((r) => (r.id || r._id) === evt.id)) {
          return { ...cur, reviews: [evt.review, ...cur.reviews] };
        }
        return cur;
      });
    });
    socket.on('site:updated', (website: WebsiteConfig) => {
      setData((cur) => (cur ? { ...cur, website } : cur));
    });
    socket.on('menu:updated', (updated: SiteMenuItem) => {
      setData((cur) => {
        if (!cur) return cur;
        const exists = cur.menu.some((m) => m._id === updated._id);
        const nextMenu = exists
          ? cur.menu
              .map((m) => (m._id === updated._id ? updated : m))
              .filter((m) => m.isAvailable)
          : updated.isAvailable
            ? [...cur.menu, updated]
            : cur.menu;
        return { ...cur, menu: nextMenu };
      });
    });
    return () => {
      socket.disconnect();
    };
  }, [slug]);

  if (loading) {
    return <PageLoader label="Loading restaurant website…" />;
  }

  if (error || !data) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f8f6f1] p-6 text-center">
        <div className="max-w-md rounded-2xl border border-black/10 bg-white p-8 shadow-sm">
          <h1 className="m-0 font-display text-2xl font-extrabold text-[#173026]">Website unavailable</h1>
          <p className="mt-2 text-sm text-black/60">{error || 'This hotel website is not published yet.'}</p>
        </div>
      </main>
    );
  }

  return (
    <HotelWebsiteView
      restaurant={data.restaurant}
      website={data.website}
      menu={data.menu}
      reviews={data.reviews}
      liveOccupancy={data.liveOccupancy}
    />
  );
}
