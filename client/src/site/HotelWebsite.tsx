import { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { Clock, ExternalLink, Mail, MapPin, Phone, Star } from 'lucide-react';
import { API_BASE_URL, apiFetch } from '../api';
import { WEBSITE_PATTERNS, type WebsitePattern } from '../websitePatterns';

type WebsiteConfig = {
  enabled: boolean;
  pattern: WebsitePattern;
  googleLink: string;
  heroTitle: string;
  heroSubtitle: string;
  heroImageUrl: string;
  aboutTitle: string;
  aboutText: string;
  showMenuSection: boolean;
  featuredCategories: string[];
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

type SiteMenuItem = {
  _id: string;
  name: string;
  description: string;
  category: string;
  price: number;
  effectivePrice?: number;
  dietary: string[];
  imageUrl?: string;
  isAvailable: boolean;
};

type SiteReview = {
  id?: string;
  _id?: string;
  rating: number;
  comment: string;
  createdAt: string;
};

type SiteResponse = {
  restaurant: { id: string; name: string; slug: string; city?: string; country?: string };
  website: WebsiteConfig;
  menu: SiteMenuItem[];
  reviews: SiteReview[];
};

const inr = (value: number) => `₹${Number(value || 0).toLocaleString('en-IN')}`;

export default function HotelWebsite() {
  const slug = window.location.pathname.replace(/^\/site\//, '').split('/')[0] || '';
  const [data, setData] = useState<SiteResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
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

  const menuByCategory = useMemo(() => {
    if (!data) return [];
    const allowed = data.website.featuredCategories;
    const filtered = allowed.length
      ? data.menu.filter((item) => allowed.includes(item.category))
      : data.menu;
    const groups = new Map<string, SiteMenuItem[]>();
    for (const item of filtered) {
      const list = groups.get(item.category) || [];
      list.push(item);
      groups.set(item.category, list);
    }
    return [...groups.entries()];
  }, [data]);

  const avgRating = useMemo(() => {
    if (!data?.reviews.length) return null;
    const sum = data.reviews.reduce((s, r) => s + r.rating, 0);
    return (sum / data.reviews.length).toFixed(1);
  }, [data]);

  if (loading) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f8f6f1] p-6 text-sm font-semibold text-[#173026]">
        Loading restaurant website…
      </main>
    );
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

  const { restaurant, website, reviews } = data;
  const theme = WEBSITE_PATTERNS.find((p) => p.id === website.pattern) || WEBSITE_PATTERNS[0];
  const isVibrant = website.pattern === 'vibrant-spice';

  return (
    <div className={`min-h-screen ${theme.bg} ${theme.text}`}>
      {/* Header / Nav */}
      <header className={`${theme.headerBg} sticky top-0 z-20 border-b border-white/10 backdrop-blur`}>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5">
          <a href="#top" className="font-display text-lg font-extrabold tracking-tight text-current no-underline">
            {restaurant.name}
          </a>
          <nav className="hidden items-center gap-6 text-xs font-semibold sm:flex">
            <a href="#about" className="opacity-85 hover:opacity-100">About</a>
            {website.showMenuSection && <a href="#menu" className="opacity-85 hover:opacity-100">Menu</a>}
            {website.showGallerySection && website.galleryImages.length > 0 && (
              <a href="#gallery" className="opacity-85 hover:opacity-100">Gallery</a>
            )}
            {website.showReviewsSection && <a href="#reviews" className="opacity-85 hover:opacity-100">Reviews</a>}
          </nav>
          {website.googleLink && (
            <a
              href={website.googleLink}
              target="_blank"
              rel="noreferrer"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold ${theme.accent}`}
            >
              Google Maps <ExternalLink size={12} />
            </a>
          )}
        </div>
      </header>

      {/* Hero */}
      <section id="top" className={`${theme.headerBg} relative overflow-hidden`}>
        {website.heroImageUrl && (
          <img
            src={website.heroImageUrl}
            alt={website.heroTitle || restaurant.name}
            className="absolute inset-0 h-full w-full object-cover opacity-30"
          />
        )}
        <div
          className={`relative mx-auto max-w-6xl px-5 py-16 sm:py-24 ${
            website.pattern === 'modern-bistro' ? 'grid items-center gap-8 md:grid-cols-2' : 'text-center'
          }`}
        >
          <div>
            <p className="mb-2 text-[11px] font-bold uppercase tracking-[.2em] opacity-80">
              {[restaurant.city, restaurant.country].filter(Boolean).join(' · ') || 'Welcome'}
            </p>
            <h1 className="m-0 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
              {website.heroTitle || restaurant.name}
            </h1>
            <p className={`mt-4 text-sm leading-6 opacity-90 sm:text-base ${website.pattern === 'modern-bistro' ? '' : 'mx-auto max-w-2xl'}`}>
              {website.heroSubtitle}
            </p>
            <div className={`mt-6 flex flex-wrap gap-3 ${website.pattern === 'modern-bistro' ? '' : 'justify-center'}`}>
              {website.showMenuSection && (
                <a href="#menu" className={`rounded-lg px-5 py-3 text-xs font-bold ${theme.accent}`}>
                  Explore our menu
                </a>
              )}
              {website.googleLink && (
                <a
                  href={website.googleLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/30 px-5 py-3 text-xs font-bold text-white"
                >
                  Find us on Google <ExternalLink size={13} />
                </a>
              )}
            </div>
          </div>
          {website.pattern === 'modern-bistro' && website.heroImageUrl && (
            <img
              src={website.heroImageUrl}
              alt={restaurant.name}
              className="h-64 w-full rounded-2xl object-cover shadow-2xl sm:h-80"
            />
          )}
        </div>
      </section>

      {/* About */}
      <section id="about" className="mx-auto max-w-5xl px-5 py-14 text-center">
        <p className="mb-1 text-[10px] font-bold uppercase tracking-[.2em] opacity-60">ABOUT US</p>
        <h2 className="m-0 font-display text-3xl font-extrabold">{website.aboutTitle}</h2>
        <p className="mx-auto mt-3 max-w-2xl text-sm leading-7 opacity-80">{website.aboutText}</p>
      </section>

      {/* Menu */}
      {website.showMenuSection && (
        <section id="menu" className="mx-auto max-w-6xl px-5 py-10">
          <div className="mb-8 text-center">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-[.2em] opacity-60">FRESH FROM THE KITCHEN</p>
            <h2 className="m-0 font-display text-3xl font-extrabold">Our Menu</h2>
          </div>
          {menuByCategory.length === 0 ? (
            <p className="text-center text-sm opacity-60">Menu items will appear here soon.</p>
          ) : (
            <div className="space-y-10">
              {menuByCategory.map(([cat, items]) => (
                <div key={cat}>
                  <h3 className="mb-4 border-b border-current/10 pb-2 font-display text-xl font-bold">{cat}</h3>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {items.map((item) => (
                      <article key={item._id} className={`overflow-hidden rounded-2xl border p-4 shadow-sm ${theme.cardBg}`}>
                        {item.imageUrl && (
                          <img
                            src={item.imageUrl}
                            alt={item.name}
                            className="mb-3 h-40 w-full rounded-xl object-cover"
                          />
                        )}
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <h4 className="m-0 text-sm font-bold">{item.name}</h4>
                            {item.description && (
                              <p className="mb-0 mt-1 text-xs opacity-70">{item.description}</p>
                            )}
                          </div>
                          <b className="shrink-0 text-sm">{inr(item.effectivePrice ?? item.price)}</b>
                        </div>
                        {item.dietary?.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1">
                            {item.dietary.map((tag) => (
                              <span
                                key={tag}
                                className="rounded-full bg-current/10 px-2 py-0.5 text-[10px] font-semibold"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Gallery */}
      {website.showGallerySection && website.galleryImages.length > 0 && (
        <section id="gallery" className="mx-auto max-w-6xl px-5 py-12">
          <div className="mb-6 text-center">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-[.2em] opacity-60">GALLERY</p>
            <h2 className="m-0 font-display text-3xl font-extrabold">Inside {restaurant.name}</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {website.galleryImages.map((img) => (
              <figure key={img.id} className={`m-0 overflow-hidden rounded-2xl border ${theme.cardBg}`}>
                <img src={img.url} alt={img.caption || restaurant.name} className="h-52 w-full object-cover" />
                {img.caption && <figcaption className="px-4 py-2.5 text-xs font-semibold opacity-80">{img.caption}</figcaption>}
              </figure>
            ))}
          </div>
        </section>
      )}

      {/* Real-time Guest Reviews */}
      {website.showReviewsSection && (
        <section id="reviews" className="mx-auto max-w-6xl px-5 py-12">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="mb-1 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] opacity-70">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> LIVE GUEST REVIEWS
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
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {reviews.map((r, idx) => (
                <article key={r.id || r._id || idx} className={`rounded-2xl border p-4 shadow-sm ${theme.cardBg}`}>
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
            </div>
          )}
        </section>
      )}

      {/* Footer */}
      <footer className={`${isVibrant ? 'bg-black/60 text-white' : theme.headerBg} mt-12 border-t border-white/10`}>
        <div className="mx-auto grid max-w-6xl gap-6 px-5 py-10 sm:grid-cols-3">
          <div>
            <b className="font-display text-base">{restaurant.name}</b>
            <p className="mt-2 text-xs opacity-75">{website.footerNote}</p>
          </div>
          <div className="space-y-2 text-xs opacity-85">
            {website.footerAddress && (
              <p className="m-0 flex items-start gap-2"><MapPin size={14} className="mt-0.5 shrink-0" /> {website.footerAddress}</p>
            )}
            {website.footerHours && (
              <p className="m-0 flex items-center gap-2"><Clock size={14} className="shrink-0" /> {website.footerHours}</p>
            )}
          </div>
          <div className="space-y-2 text-xs opacity-85">
            {website.footerPhone && (
              <p className="m-0 flex items-center gap-2"><Phone size={14} className="shrink-0" /> {website.footerPhone}</p>
            )}
            {website.footerEmail && (
              <p className="m-0 flex items-center gap-2"><Mail size={14} className="shrink-0" /> {website.footerEmail}</p>
            )}
            <div className="flex flex-wrap gap-3 pt-1 font-bold">
              {website.googleLink && <a href={website.googleLink} target="_blank" rel="noreferrer" className="underline">Google</a>}
              {website.instagramUrl && <a href={website.instagramUrl} target="_blank" rel="noreferrer" className="underline">Instagram</a>}
              {website.facebookUrl && <a href={website.facebookUrl} target="_blank" rel="noreferrer" className="underline">Facebook</a>}
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
