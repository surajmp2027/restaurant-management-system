import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, Eye, EyeOff, Globe, ImagePlus, Monitor, Plus, Save, Smartphone, Star, Trash2 } from 'lucide-react';
import { apiFetch, apiUpload } from '../api';
import ConfirmModal from '../components/ConfirmModal';
import { CopyButton } from '../components/SiteUtilities';
import {
  DEFAULT_SECTION_ORDER,
  HotelWebsiteView,
  type CustomSectionLayout,
  type CustomWebsiteSection,
  type SiteMenuItem,
  type WebsiteConfig,
} from '../site/HotelWebsite';
import { WebsitePatternPicker } from '../websitePatterns';

type AdminReview = {
  id: string;
  rating: number;
  comment: string;
  tableLabel: string;
  approved: boolean;
  createdAt: string;
};

export default function WebsiteManagement({ notify }: { notify: (msg: string) => void }) {
  const [slug, setSlug] = useState('');
  const [restaurantName, setRestaurantName] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [config, setConfig] = useState<WebsiteConfig | null>(null);
  const [previewMenu, setPreviewMenu] = useState<SiteMenuItem[]>([]);
  const [reviews, setReviews] = useState<AdminReview[]>([]);
  const [showPreview, setShowPreview] = useState(true);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [galleryCaption, setGalleryCaption] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<{ type: 'image' | 'section'; id: string; label: string } | null>(null);
  const [error, setError] = useState('');
  const token = localStorage.getItem('dinecore-token') || '';

  const load = async () => {
    setLoading(true);
    try {
      const [res, menuRes, reviewRes] = await Promise.all([
        apiFetch<{ slug: string; restaurantName?: string; website: WebsiteConfig; categories: string[] }>(
          '/hotel/website',
          { token },
        ),
        apiFetch<{ items?: SiteMenuItem[] }>('/menu', { token }).catch(() => ({ items: [] as SiteMenuItem[] })),
        apiFetch<{ reviews?: AdminReview[] }>('/hotel/reviews', { token }).catch(() => ({ reviews: [] as AdminReview[] })),
      ]);
      setSlug(res.slug);
      setRestaurantName(res.restaurantName || res.website.heroTitle || 'Our Restaurant');
      setConfig(res.website);
      setCategories(res.categories || []);
      setPreviewMenu((menuRes.items || []).filter((m) => m.isAvailable !== false));
      setReviews(reviewRes.reviews || []);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load website settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const save = async () => {
    if (!config) return;
    setSaving(true);
    setError('');
    try {
      const { heroImageUrl: _hero, galleryImages: _gallery, ...editableFields } = config;
      const res = await apiFetch<{ website: WebsiteConfig }>('/hotel/website', {
        method: 'PATCH',
        token,
        body: editableFields,
      });
      setConfig(res.website);
      notify('Live website updated');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save website settings.');
    } finally {
      setSaving(false);
    }
  };

  const uploadImage = async (file: File | undefined, target: 'hero' | 'gallery') => {
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('image', file);
      fd.append('target', target);
      if (target === 'gallery' && galleryCaption.trim()) {
        fd.append('caption', galleryCaption.trim());
      }
      const res = await apiUpload<{ website: WebsiteConfig }>('/hotel/website/images', fd, token);
      setConfig(res.website);
      if (target === 'gallery') setGalleryCaption('');
      notify(target === 'hero' ? 'Hero banner updated' : 'Gallery image added');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const removeImage = async (imageId: string) => {
    try {
      const res = await apiFetch<{ website: WebsiteConfig }>(`/hotel/website/images/${encodeURIComponent(imageId)}`, {
        method: 'DELETE',
        token,
      });
      setConfig(res.website);
      notify('Image removed');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove image.');
    }
  };

  const toggleReviewApproval = async (review: AdminReview) => {
    try {
      const res = await apiFetch<{ id: string; approved: boolean }>(`/hotel/reviews/${review.id}`, {
        method: 'PATCH',
        token,
        body: { approved: !review.approved },
      });
      setReviews((cur) => cur.map((r) => (r.id === review.id ? { ...r, approved: res.approved } : r)));
      notify(res.approved ? 'Review published to website' : 'Review hidden from website');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update review status.');
    }
  };

  if (loading) return (
    <div className="space-y-4 rounded-xl border border-ink/10 bg-white p-6">
      <span className="skeleton block h-6 w-48 rounded" />
      <div className="grid gap-3 sm:grid-cols-2">
        {[1, 2, 3, 4].map((i) => <span key={i} className="skeleton block h-12 rounded-lg" />)}
      </div>
      <span className="skeleton block h-40 w-full rounded-xl" />
    </div>
  );
  if (!config) return <p className="rounded-xl bg-orange-50 p-6 text-xs text-coral">{error || 'Website unavailable.'}</p>;

  const customSections = config.customSections || [];
  const sectionOrder = (() => {
    const base = Array.isArray(config.sectionOrder) && config.sectionOrder.length
      ? [...config.sectionOrder]
      : [...DEFAULT_SECTION_ORDER];
    for (const k of DEFAULT_SECTION_ORDER) if (!base.includes(k)) base.push(k);
    for (const s of customSections) {
      const k = `custom:${s.id}`;
      if (!base.includes(k)) base.push(k);
    }
    return base;
  })();

  const moveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sectionOrder.length) return;
    const next = [...sectionOrder];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setConfig({ ...config, sectionOrder: next });
  };

  const addCustomSection = () => {
    if (customSections.length >= 8) return setError('Maximum 8 custom sections allowed.');
    const id = `sec-${Date.now().toString(36)}`;
    const nextSec: CustomWebsiteSection = {
      id,
      enabled: true,
      layout: 'cards',
      eyebrow: 'Specials',
      title: 'Chef’s Seasonal Highlights',
      body: 'Add your own story, catering packages, events, or tasting menu.',
      ctaLabel: '',
      ctaUrl: '',
      items: ['Weekend Tasting Menu', 'Private Dining Room', 'Custom Event Catering'],
    };
    setConfig({
      ...config,
      customSections: [...customSections, nextSec],
      sectionOrder: [...sectionOrder, `custom:${id}`],
    });
  };

  const updateCustomSection = (id: string, patch: Partial<CustomWebsiteSection>) => {
    setConfig({
      ...config,
      customSections: customSections.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  };

  const removeCustomSection = (id: string) => {
    setConfig({
      ...config,
      customSections: customSections.filter((s) => s.id !== id),
      sectionOrder: sectionOrder.filter((k) => k !== `custom:${id}`),
    });
  };

  const sectionLabel = (key: string) => {
    if (key === 'highlights') return 'Highlights strip';
    if (key === 'about') return `Story (${config.aboutTitle || 'About'})`;
    if (key === 'menu') return 'Live menu & search';
    if (key === 'booking') return 'Online table booking';
    if (key === 'gallery') return 'Photo gallery';
    if (key === 'reviews') return 'Guest reviews';
    const custom = customSections.find((s) => `custom:${s.id}` === key);
    return custom ? `Custom: ${custom.title || 'Untitled'}` : key;
  };

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink/10 bg-white p-4 shadow-panel">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-leaf text-moss">
            <Globe size={18} />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <b className="text-sm">Public website</b>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  config.enabled ? 'bg-leaf text-moss' : 'bg-paper text-ink/55'
                }`}
              >
                {config.enabled ? 'Live' : 'Disabled by platform admin'}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink/55">
              <span>URL: <code>/site/{slug}</code></span>
              {slug && <CopyButton value={`${window.location.origin}/site/${slug}`} label="Copy URL" />}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className="flex items-center gap-1.5 rounded-lg border border-ink/15 bg-white px-3.5 py-2 text-xs font-bold hover:bg-paper"
          >
            {showPreview ? <EyeOff size={13} /> : <Eye size={13} />}
            {showPreview ? 'Hide live preview' : 'Show live preview'}
          </button>
          {config.enabled && slug && (
            <a
              href={`/site/${slug}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 rounded-lg border border-ink/15 bg-white px-3.5 py-2 text-xs font-bold hover:bg-paper"
            >
              View live website <ExternalLink size={13} />
            </a>
          )}
          <button
            disabled={saving}
            onClick={() => void save()}
            className="flex items-center gap-1.5 rounded-lg bg-ink px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            <Save size={14} /> {saving ? 'Saving…' : 'Save website'}
          </button>
        </div>
      </section>

      {error && <p role="alert" className="rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}

      <div className={showPreview ? 'grid items-start gap-5 xl:grid-cols-[1fr_480px]' : 'space-y-5'}>
        <div className="space-y-5">

      <section className="rounded-xl border border-ink/10 bg-white p-5 shadow-panel">
        <h2 className="m-0 text-sm font-bold">Website pattern</h2>
        <p className="mb-3 mt-1 text-xs text-ink/55">Switch the visual theme of your public hotel website anytime.</p>
        <WebsitePatternPicker
          value={config.pattern}
          onChange={(pattern) => setConfig({ ...config, pattern })}
        />
      </section>

      <section className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-ink/10 bg-white p-5 shadow-panel">
          <h2 className="m-0 text-sm font-bold">Hero, Brand &amp; Story</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Tagline badge"
              value={config.tagline || ''}
              onChange={(v) => setConfig({ ...config, tagline: v })}
              placeholder="Crafted fresh daily"
            />
            <Field
              label="Cuisine & style"
              value={config.cuisineType || ''}
              onChange={(v) => setConfig({ ...config, cuisineType: v })}
              placeholder="Modern Indian & Grill"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Price range / dining note"
              value={config.priceRange || ''}
              onChange={(v) => setConfig({ ...config, priceRange: v })}
              placeholder="₹₹ · Dine-in & Reservations"
            />
            <Field
              label="Highlights (comma-separated, max 4)"
              value={(config.highlights || []).join(', ')}
              onChange={(v) =>
                setConfig({
                  ...config,
                  highlights: v
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .slice(0, 4),
                })
              }
              placeholder="Farm-to-table, Chef specials, Instant booking"
            />
          </div>
          <Field
            label="Hero headline"
            value={config.heroTitle}
            onChange={(v) => setConfig({ ...config, heroTitle: v })}
          />
          <label className="block text-[10px] font-bold">
            Hero subtitle
            <textarea
              rows={2}
              value={config.heroSubtitle}
              onChange={(e) => setConfig({ ...config, heroSubtitle: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-ink/15 p-2.5 text-xs font-normal"
            />
          </label>
          <div className="rounded-lg border border-ink/10 p-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold">Hero banner image</span>
              {config.heroImageUrl && (
                <button
                  type="button"
                  onClick={() => void removeImage('hero')}
                  className="text-[10px] font-bold text-coral"
                >
                  Remove
                </button>
              )}
            </div>
            {config.heroImageUrl && (
              <img
                src={config.heroImageUrl}
                alt="Hero banner"
                className="mt-2 h-28 w-full rounded-lg object-cover"
              />
            )}
            <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-ink/15 px-3 py-1.5 text-[10px] font-bold hover:bg-paper">
              <ImagePlus size={13} /> {uploading ? 'Uploading…' : 'Upload banner photo'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                disabled={uploading}
                onChange={(e) => void uploadImage(e.target.files?.[0], 'hero')}
              />
            </label>
          </div>
          <Field
            label="About section heading"
            value={config.aboutTitle}
            onChange={(v) => setConfig({ ...config, aboutTitle: v })}
          />
          <label className="block text-[10px] font-bold">
            About story
            <textarea
              rows={3}
              value={config.aboutText}
              onChange={(e) => setConfig({ ...config, aboutText: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-ink/15 p-2.5 text-xs font-normal"
            />
          </label>
        </div>

        <div className="space-y-4 rounded-xl border border-ink/10 bg-white p-5 shadow-panel">
          <h2 className="m-0 text-sm font-bold">Sections &amp; Gallery</h2>
          <div className="space-y-2">
            <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-ink/55">Section order &amp; visibility</p>
            <div className="divide-y divide-ink/10 rounded-lg border border-ink/10">
              {sectionOrder.map((key, idx) => {
                const custom = customSections.find((s) => `custom:${s.id}` === key);
                const canToggle = ['menu', 'booking', 'gallery', 'reviews'].includes(key) || Boolean(custom);
                const isVisible =
                  key === 'menu'
                    ? config.showMenuSection
                    : key === 'booking'
                      ? config.showBookingSection !== false
                      : key === 'gallery'
                        ? config.showGallerySection
                        : key === 'reviews'
                          ? config.showReviewsSection
                          : custom
                            ? custom.enabled
                            : true;
                const toggle = () => {
                  if (key === 'menu') setConfig({ ...config, showMenuSection: !config.showMenuSection });
                  else if (key === 'booking') setConfig({ ...config, showBookingSection: config.showBookingSection === false });
                  else if (key === 'gallery') setConfig({ ...config, showGallerySection: !config.showGallerySection });
                  else if (key === 'reviews') setConfig({ ...config, showReviewsSection: !config.showReviewsSection });
                  else if (custom) updateCustomSection(custom.id, { enabled: !custom.enabled });
                };
                return (
                  <div key={key} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      {canToggle && (
                        <input type="checkbox" checked={isVisible} onChange={toggle} />
                      )}
                      <span className={`truncate font-semibold ${isVisible ? '' : 'line-through opacity-45'}`}>
                        {sectionLabel(key)}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveSection(idx, -1)}
                        aria-label={`Move ${sectionLabel(key)} up`}
                        className="rounded border border-ink/10 p-1 hover:bg-paper disabled:opacity-30"
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        type="button"
                        disabled={idx === sectionOrder.length - 1}
                        onClick={() => moveSection(idx, 1)}
                        aria-label={`Move ${sectionLabel(key)} down`}
                        className="rounded border border-ink/10 p-1 hover:bg-paper disabled:opacity-30"
                      >
                        <ArrowDown size={12} />
                      </button>
                      {custom && (
                        <button
                          type="button"
                          onClick={() => setConfirmRemove({ type: 'section', id: custom.id, label: custom.title || 'this custom section' })}
                          aria-label={`Delete ${custom.title}`}
                          className="rounded border border-ink/10 p-1 text-coral hover:bg-orange-50"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-t border-ink/10 pt-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-ink/55">Custom sections ({customSections.length}/8)</p>
              <button
                type="button"
                onClick={addCustomSection}
                className="inline-flex items-center gap-1 rounded-lg bg-ink px-2.5 py-1 text-[10px] font-bold text-white"
              >
                <Plus size={12} /> Add custom section
              </button>
            </div>
            {customSections.length === 0 ? (
              <p className="m-0 rounded-lg bg-paper p-3 text-[11px] text-ink/55">
                Add custom sections like Chef’s Specials, Catering, Events, or Private Dining and reorder them above.
              </p>
            ) : (
              <div className="space-y-3">
                {customSections.map((sec) => (
                  <div key={sec.id} className="space-y-2 rounded-lg border border-ink/10 p-3">
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Field
                        label="Eyebrow"
                        value={sec.eyebrow}
                        onChange={(v) => updateCustomSection(sec.id, { eyebrow: v })}
                        placeholder="Events"
                      />
                      <label className="block text-[10px] font-bold">
                        Layout style
                        <select
                          value={sec.layout}
                          onChange={(e) => updateCustomSection(sec.id, { layout: e.target.value as CustomSectionLayout })}
                          className="mt-1.5 w-full rounded-lg border border-ink/15 bg-white p-2.5 text-xs font-normal"
                        >
                          <option value="banner">Callout banner</option>
                          <option value="split">Two-column split</option>
                          <option value="cards">Feature cards grid</option>
                        </select>
                      </label>
                    </div>
                    <Field
                      label="Section title"
                      value={sec.title}
                      onChange={(v) => updateCustomSection(sec.id, { title: v })}
                    />
                    <label className="block text-[10px] font-bold">
                      Description
                      <textarea
                        rows={2}
                        value={sec.body}
                        onChange={(e) => updateCustomSection(sec.id, { body: e.target.value })}
                        className="mt-1.5 w-full rounded-lg border border-ink/15 p-2 text-xs font-normal"
                      />
                    </label>
                    {sec.layout !== 'banner' && (
                      <label className="block text-[10px] font-bold">
                        Highlight items (one per line, max 6)
                        <textarea
                          rows={3}
                          value={sec.items.join('\n')}
                          onChange={(e) =>
                            updateCustomSection(sec.id, {
                              items: e.target.value.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 6),
                            })
                          }
                          className="mt-1.5 w-full rounded-lg border border-ink/15 p-2 text-xs font-normal"
                        />
                      </label>
                    )}
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Field
                        label="Button label (optional)"
                        value={sec.ctaLabel}
                        onChange={(v) => updateCustomSection(sec.id, { ctaLabel: v })}
                        placeholder="View catering menu"
                      />
                      <Field
                        label="Button URL (optional)"
                        value={sec.ctaUrl}
                        onChange={(v) => updateCustomSection(sec.id, { ctaUrl: v })}
                        placeholder="https://..."
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {categories.length > 0 && (
            <div className="border-t border-ink/10 pt-3">
              <p className="mb-1.5 text-[10px] font-bold">Menu categories to display (leave all unchecked to show all)</p>
              <div className="flex flex-wrap gap-2">
                {categories.map((cat) => {
                  const checked = config.featuredCategories.includes(cat);
                  return (
                    <label key={cat} className="flex items-center gap-1.5 rounded-lg border border-ink/10 px-2.5 py-1 text-xs">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setConfig({
                            ...config,
                            featuredCategories: checked
                              ? config.featuredCategories.filter((c) => c !== cat)
                              : [...config.featuredCategories, cat],
                          })
                        }
                      />
                      {cat}
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="border-t border-ink/10 pt-3">
            <p className="mb-2 text-[10px] font-bold">Gallery images (stored in DB, max 12)</p>
            <div className="flex flex-wrap gap-2">
              <input
                value={galleryCaption}
                onChange={(e) => setGalleryCaption(e.target.value)}
                placeholder="Optional caption"
                className="flex-1 rounded-lg border border-ink/15 px-3 py-1.5 text-xs"
              />
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-ink px-3 py-1.5 text-xs font-bold text-white">
                <ImagePlus size={13} /> Add photo
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  disabled={uploading}
                  onChange={(e) => void uploadImage(e.target.files?.[0], 'gallery')}
                />
              </label>
            </div>
            {config.galleryImages.length > 0 && (
              <div className="mt-3 grid grid-cols-3 gap-2">
                {config.galleryImages.map((img) => (
                  <div key={img.id} className="relative overflow-hidden rounded-lg border border-ink/10">
                    <img src={img.url} alt={img.caption || 'Gallery'} className="h-20 w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => void removeImage(img.id)}
                      aria-label="Remove image"
                      className="absolute right-1 top-1 rounded bg-white/90 p-1 text-coral"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-ink/10 bg-white p-5 shadow-panel">
        <h2 className="m-0 text-sm font-bold">Footer &amp; Google Links</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Google Maps / Google Review link"
            value={config.googleLink}
            onChange={(v) => setConfig({ ...config, googleLink: v })}
            placeholder="https://maps.google.com/?cid=..."
          />
          <Field
            label="Opening hours"
            value={config.footerHours}
            onChange={(v) => setConfig({ ...config, footerHours: v })}
          />
          <Field
            label="Address"
            value={config.footerAddress}
            onChange={(v) => setConfig({ ...config, footerAddress: v })}
          />
          <Field
            label="Phone"
            value={config.footerPhone}
            onChange={(v) => setConfig({ ...config, footerPhone: v })}
          />
          <Field
            label="Public email"
            value={config.footerEmail}
            onChange={(v) => setConfig({ ...config, footerEmail: v })}
          />
          <Field
            label="Footer note / copyright"
            value={config.footerNote}
            onChange={(v) => setConfig({ ...config, footerNote: v })}
          />
          <Field
            label="Instagram URL (optional)"
            value={config.instagramUrl}
            onChange={(v) => setConfig({ ...config, instagramUrl: v })}
          />
          <Field
            label="Facebook URL (optional)"
            value={config.facebookUrl}
            onChange={(v) => setConfig({ ...config, facebookUrl: v })}
          />
        </div>
      </section>

      {/* Guest Review Moderation */}
      <section className="rounded-xl border border-ink/10 bg-white p-5 shadow-panel">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="m-0 text-sm font-bold">Guest review moderation</h2>
            <p className="mb-0 mt-1 text-xs text-ink/55">
              Hide inappropriate or spam reviews from <code>/site/{slug}</code> immediately. Public visitors never see table numbers.
            </p>
          </div>
          <span className="rounded-full bg-paper px-2.5 py-1 text-[10px] font-bold text-ink/65">
            {reviews.filter((r) => r.approved).length} / {reviews.length} visible
          </span>
        </div>
        {reviews.length === 0 ? (
          <p className="rounded-lg bg-paper p-4 text-center text-xs text-ink/55">No guest reviews submitted yet.</p>
        ) : (
          <div className="space-y-2">
            {reviews.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ink/10 p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-0.5 text-xs font-bold text-amber-500">
                      <Star size={12} className="fill-amber-400" /> {r.rating}/5
                    </span>
                    <span className="text-[10px] font-semibold text-ink/50">{r.tableLabel}</span>
                    <span className="text-[10px] text-ink/40">{new Date(r.createdAt).toLocaleDateString()}</span>
                  </div>
                  <p className="mb-0 mt-1 text-xs text-ink/80">{r.comment || 'No written comment.'}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void toggleReviewApproval(r)}
                  className={`rounded-lg px-3 py-1.5 text-[11px] font-bold ${
                    r.approved
                      ? 'bg-leaf text-moss hover:opacity-85'
                      : 'bg-orange-50 text-coral hover:opacity-85'
                  }`}
                >
                  {r.approved ? 'Visible · Hide' : 'Hidden · Approve'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
        </div>

        {showPreview && (
          <aside className="sticky top-20 overflow-hidden rounded-2xl border border-ink/15 bg-white shadow-panel">
            <div className="flex items-center justify-between border-b border-ink/10 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-moss" />
                <b className="text-xs">Live preview</b>
                <span className="text-[10px] text-ink/45">Updates as you edit</span>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-paper p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('desktop')}
                  aria-label="Desktop preview"
                  className={`rounded-md p-1.5 ${previewDevice === 'desktop' ? 'bg-white shadow-sm' : 'text-ink/50'}`}
                >
                  <Monitor size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  aria-label="Mobile preview"
                  className={`rounded-md p-1.5 ${previewDevice === 'mobile' ? 'bg-white shadow-sm' : 'text-ink/50'}`}
                >
                  <Smartphone size={13} />
                </button>
              </div>
            </div>
            <div className="max-h-[78vh] overflow-y-auto bg-paper/40 p-2">
              <div
                className={`mx-auto overflow-hidden rounded-xl border border-ink/10 shadow-sm transition-all ${
                  previewDevice === 'mobile' ? 'max-w-[360px]' : 'w-full'
                }`}
              >
                <HotelWebsiteView
                  restaurant={{ id: 'preview', name: restaurantName || config.heroTitle, slug }}
                  website={config}
                  menu={previewMenu}
                  reviews={reviews.filter((r) => r.approved)}
                  previewMode
                  compactPreview
                />
              </div>
            </div>
          </aside>
        )}
      </div>
      <ConfirmModal
        open={Boolean(confirmRemove)}
        title={confirmRemove?.type === 'section' ? 'Delete custom section?' : 'Remove image?'}
        message={`Are you sure you want to remove "${confirmRemove?.label || ''}"?`}
        confirmLabel="Remove"
        onCancel={() => setConfirmRemove(null)}
        onConfirm={() => {
          if (!confirmRemove) return;
          if (confirmRemove.type === 'section') removeCustomSection(confirmRemove.id);
          else void removeImage(confirmRemove.id);
          setConfirmRemove(null);
        }}
      />
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder = '',
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block text-[10px] font-bold">
      {label}
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-1.5 w-full rounded-lg border border-ink/15 p-2.5 text-xs font-normal"
      />
    </label>
  );
}
