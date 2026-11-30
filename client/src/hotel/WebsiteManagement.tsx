import { useEffect, useState } from 'react';
import { ExternalLink, Globe, ImagePlus, Save, Trash2 } from 'lucide-react';
import { apiFetch, apiUpload } from '../api';
import { WebsitePatternPicker, type WebsitePattern } from '../websitePatterns';

type GalleryImage = { id: string; url: string; caption: string };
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
  galleryImages: GalleryImage[];
  showReviewsSection: boolean;
  footerAddress: string;
  footerPhone: string;
  footerEmail: string;
  footerHours: string;
  footerNote: string;
  instagramUrl: string;
  facebookUrl: string;
};

export default function WebsiteManagement({ notify }: { notify: (msg: string) => void }) {
  const [slug, setSlug] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [config, setConfig] = useState<WebsiteConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [galleryCaption, setGalleryCaption] = useState('');
  const [error, setError] = useState('');
  const token = localStorage.getItem('websone-token') || '';

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ slug: string; website: WebsiteConfig; categories: string[] }>(
        '/hotel/website',
        { token },
      );
      setSlug(res.slug);
      setConfig(res.website);
      setCategories(res.categories || []);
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
      const res = await apiFetch<{ website: WebsiteConfig }>('/hotel/website', {
        method: 'PATCH',
        token,
        body: config,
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

  if (loading) return <p className="rounded-xl bg-white p-8 text-center text-xs text-ink/50">Loading website settings…</p>;
  if (!config) return <p className="rounded-xl bg-orange-50 p-6 text-xs text-coral">{error || 'Website unavailable.'}</p>;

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
            <p className="m-0 text-xs text-ink/55">
              URL: <code>/site/{slug}</code>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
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
          <h2 className="m-0 text-sm font-bold">Hero &amp; Story sections</h2>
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
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={config.showMenuSection}
                onChange={(e) => setConfig({ ...config, showMenuSection: e.target.checked })}
              />
              Show live menu section
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={config.showGallerySection}
                onChange={(e) => setConfig({ ...config, showGallerySection: e.target.checked })}
              />
              Show photo gallery section
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={config.showReviewsSection}
                onChange={(e) => setConfig({ ...config, showReviewsSection: e.target.checked })}
              />
              Show real-time guest reviews section
            </label>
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
