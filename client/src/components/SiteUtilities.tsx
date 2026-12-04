import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, Check, ChevronDown, Copy, Cookie, MessageCircle, Phone, Mail, SlidersHorizontal, X } from 'lucide-react';
import { getConsentState, revokeOptionalConsent, saveConsentState } from '../lib/consent';

export function Reveal({
  children,
  delayMs = 0,
  className = '',
}: {
  children: ReactNode;
  delayMs?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.02, rootMargin: '0px 0px 40px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delayMs}ms` }}
      className={`transition-all duration-500 ease-out will-change-transform ${
        visible ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function SkipToContentLink({ targetId = 'main-content' }: { targetId?: string }) {
  return (
    <a
      href={`#${targetId}`}
      className="no-print sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-ink focus:px-4 focus:py-2 focus:text-xs focus:font-bold focus:text-white focus:shadow-lg"
    >
      Skip to content
    </a>
  );
}

export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <main className="grid min-h-screen place-items-center bg-paper p-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="h-8 w-8 animate-spin rounded-full border-2 border-moss/25 border-t-moss" />
        <p className="m-0 text-xs font-semibold text-ink/65">{label}</p>
      </div>
    </main>
  );
}

export function ScrollProgressBar({ colorClass = 'bg-[#285d50]' }: { colorClass?: string }) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const update = () => {
      const doc = document.documentElement;
      const total = doc.scrollHeight - doc.clientHeight;
      setProgress(total > 0 ? Math.min(100, Math.max(0, (window.scrollY / total) * 100)) : 0);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return (
    <div aria-hidden="true" className="no-print pointer-events-none fixed left-0 right-0 top-0 z-50 h-0.5 bg-transparent">
      <div className={`h-full transition-[width] duration-100 ${colorClass}`} style={{ width: `${progress}%` }} />
    </div>
  );
}

export function BackToTopButton() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 320);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  if (!visible) return null;
  const smoothScrollToTop = () => {
    const scrollEl = document.scrollingElement || document.documentElement;
    const startY = window.scrollY || scrollEl.scrollTop || 0;
    if (startY <= 0) return;
    const duration = 1200;
    const startTime = performance.now();
    const step = (now: number) => {
      const elapsed = Math.min(1, (now - startTime) / duration);
      const eased =
        elapsed < 0.5
          ? 4 * elapsed * elapsed * elapsed
          : 1 - Math.pow(-2 * elapsed + 2, 3) / 2;
      const nextY = Math.round(startY * (1 - eased));
      window.scrollTo({ top: nextY, behavior: 'instant' as ScrollBehavior });
      if (elapsed < 1) window.requestAnimationFrame(step);
    };
    window.requestAnimationFrame(step);
  };

  return (
    <button
      type="button"
      onClick={smoothScrollToTop}
      aria-label="Back to top"
      className="no-print fixed bottom-20 right-5 z-40 grid h-10 w-10 place-items-center rounded-full border border-moss/25 bg-white text-moss shadow-lg transition hover:-translate-y-0.5 hover:bg-moss hover:text-white"
    >
      <ArrowUp size={16} />
    </button>
  );
}

export function CopyButton({
  value,
  label = 'Copy',
  className = '',
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <button
      type="button"
      onClick={() => void copy()}
      className={`inline-flex items-center gap-1 rounded-md border border-ink/15 bg-white px-2.5 py-1 text-[11px] font-semibold text-ink transition hover:bg-paper ${className}`}
    >
      {copied ? <Check size={12} className="text-moss" /> : <Copy size={12} />}
      <span>{copied ? 'Copied' : label}</span>
    </button>
  );
}

export function CookieBanner() {
  const [consent, setConsent] = useState(() => getConsentState());
  const [modalOpen, setModalOpen] = useState(false);
  const [analytics, setAnalytics] = useState(consent.analytics);
  const [preferences, setPreferences] = useState(consent.preferences);

  useEffect(() => {
    const handler = () => {
      const cur = getConsentState();
      setConsent(cur);
      setAnalytics(cur.analytics);
      setPreferences(cur.preferences);
      setModalOpen(true);
    };
    window.addEventListener('websone:open-consent', handler);
    return () => window.removeEventListener('websone:open-consent', handler);
  }, []);

  const acceptAll = () => {
    const saved = saveConsentState({ analytics: true, preferences: true });
    setConsent(saved);
    setModalOpen(false);
  };

  const essentialOnly = () => {
    const saved = saveConsentState({ analytics: false, preferences: false });
    setConsent(saved);
    setModalOpen(false);
  };

  return (
    <>
      {!consent.decided && !modalOpen && (
        <aside
          aria-label="Cookie and privacy consent"
          className="no-print fixed bottom-4 left-4 right-4 z-50 mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-xl border border-ink/15 bg-white px-4 py-3 text-xs text-ink shadow-xl sm:left-6 sm:right-auto"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <Cookie size={16} className="mt-0.5 shrink-0 text-moss" />
            <p className="m-0 leading-4 text-ink/80">
              We use essential cookies for secure sessions and optional cookies for analytics &amp; preferences.{' '}
              <a href="/privacy" className="font-bold text-moss underline">Privacy Policy</a> ·{' '}
              <a href="/terms" className="font-bold text-moss underline">Terms</a>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-ink/15 px-2.5 py-1.5 text-[11px] font-bold text-ink hover:bg-paper"
            >
              <SlidersHorizontal size={12} /> Customize
            </button>
            <button
              type="button"
              onClick={essentialOnly}
              className="rounded-lg border border-ink/15 px-2.5 py-1.5 text-[11px] font-bold text-ink hover:bg-paper"
            >
              Essential only
            </button>
            <button
              type="button"
              onClick={acceptAll}
              className="rounded-lg bg-ink px-3 py-1.5 text-[11px] font-bold text-white hover:bg-moss"
            >
              Accept all
            </button>
          </div>
        </aside>
      )}
      {modalOpen && (
        <div className="no-print fixed inset-0 z-[70] grid place-items-center bg-ink/60 p-4">
          <section className="w-full max-w-md rounded-2xl border border-ink/15 bg-white p-5 text-xs text-ink shadow-2xl">
            <header className="mb-3 flex items-start justify-between">
              <div>
                <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-moss">Your Privacy Choices</p>
                <h2 className="m-0 mt-0.5 font-display text-xl font-extrabold">Cookies &amp; Consent</h2>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Close"><X size={18} /></button>
            </header>
            <p className="mt-0 text-ink/75">
              Choose which cookies and tracking options you allow. You can change or withdraw your consent at any time from the footer.
            </p>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between rounded-xl border border-ink/10 bg-paper p-3">
                <div>
                  <b className="block">Strictly Essential</b>
                  <small className="text-ink/65">Authentication, CSRF protection &amp; Table PIN verification</small>
                </div>
                <span className="rounded-full bg-leaf px-2.5 py-0.5 text-[10px] font-bold text-moss">Always On</span>
              </div>
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-ink/10 p-3">
                <div>
                  <b className="block">Preferences &amp; Convenience</b>
                  <small className="text-ink/65">Remembers dark mode, language &amp; dietary filters</small>
                </div>
                <input type="checkbox" checked={preferences} onChange={(e) => setPreferences(e.target.checked)} className="h-4 w-4" />
              </label>
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-ink/10 p-3">
                <div>
                  <b className="block">Analytics &amp; Campaign Tracking</b>
                  <small className="text-ink/65">Captures UTM referral tags to measure booking sources</small>
                </div>
                <input type="checkbox" checked={analytics} onChange={(e) => setAnalytics(e.target.checked)} className="h-4 w-4" />
              </label>
            </div>
            <footer className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-ink/10 pt-3">
              <button
                type="button"
                onClick={() => {
                  const revoked = revokeOptionalConsent();
                  setConsent(revoked);
                  setAnalytics(false);
                  setPreferences(false);
                  setModalOpen(false);
                }}
                className="rounded-lg border border-coral/30 bg-orange-50 px-3 py-1.5 text-[11px] font-bold text-coral"
              >
                Revoke optional consent
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const saved = saveConsentState({ analytics, preferences });
                    setConsent(saved);
                    setModalOpen(false);
                  }}
                  className="rounded-lg bg-ink px-4 py-1.5 text-[11px] font-bold text-white hover:bg-moss"
                >
                  Save choices
                </button>
              </div>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}

export function DraggableMarquee({
  children,
  speedPxPerSec = 45,
  className = '',
}: {
  children: ReactNode;
  speedPxPerSec?: number;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pausedRef = useRef(false);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const startOffsetRef = useRef(0);
  const offsetRef = useRef(0);

  const applyTransform = () => {
    const track = trackRef.current;
    if (!track) return;
    const half = track.scrollWidth / 2;
    if (half > 0) {
      while (offsetRef.current >= half) offsetRef.current -= half;
      while (offsetRef.current < 0) offsetRef.current += half;
    }
    track.style.transform = `translate3d(-${offsetRef.current}px, 0, 0)`;
  };

  useEffect(() => {
    let rafId = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      if (!pausedRef.current && !draggingRef.current) {
        offsetRef.current += speedPxPerSec * dt;
        applyTransform();
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [speedPxPerSec]);

  return (
    <div
      onMouseEnter={() => { pausedRef.current = true; }}
      onMouseLeave={() => {
        pausedRef.current = false;
        draggingRef.current = false;
      }}
      onPointerDown={(e) => {
        draggingRef.current = true;
        startXRef.current = e.clientX;
        startOffsetRef.current = offsetRef.current;
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current) return;
        const dx = e.clientX - startXRef.current;
        offsetRef.current = startOffsetRef.current - dx;
        applyTransform();
      }}
      onPointerUp={(e) => {
        draggingRef.current = false;
        (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
      }}
      onPointerCancel={() => { draggingRef.current = false; }}
      className={`cursor-grab select-none overflow-hidden pb-2 active:cursor-grabbing ${className}`}
      style={{
        WebkitMaskImage: 'linear-gradient(to right, transparent, black 4%, black 96%, transparent)',
        maskImage: 'linear-gradient(to right, transparent, black 4%, black 96%, transparent)',
      }}
    >
      <div ref={trackRef} className="flex w-max flex-nowrap gap-4 will-change-transform">
        <div className="flex shrink-0 flex-nowrap gap-4">{children}</div>
        <div aria-hidden="true" className="flex shrink-0 flex-nowrap gap-4">{children}</div>
      </div>
    </div>
  );
}

export function BrandSelect({
  value,
  onChange,
  options,
  className = '',
}: {
  value: string;
  onChange: (next: string) => void;
  options: Array<{ value: string; label: string }>;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const currentLabel = options.find((o) => o.value === value)?.label || value;

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between rounded-lg border border-ink/15 bg-white px-3 py-2 text-left text-xs font-normal text-ink transition hover:border-moss focus:border-moss focus:outline-none"
      >
        <span className="truncate">{currentLabel}</span>
        <ChevronDown size={14} className={`shrink-0 text-moss transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 z-[80] mt-1.5 max-h-56 overflow-y-auto rounded-xl border border-ink/15 bg-white p-1 text-xs shadow-xl"
        >
          {options.map((opt) => {
            const selected = opt.value === value;
            return (
              <li key={opt.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition ${
                    selected
                      ? 'bg-moss font-bold text-white'
                      : 'text-ink hover:bg-leaf hover:text-moss'
                  }`}
                >
                  <span>{opt.label}</span>
                  {selected && <Check size={13} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function FloatingContactButton({
  title = 'Need help or a demo?',
  phone,
  email,
  ctaHref = '#trial',
  ctaLabel = 'Request 30-day trial',
}: {
  title?: string;
  phone?: string;
  email?: string;
  ctaHref?: string;
  ctaLabel?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="no-print fixed bottom-5 right-5 z-40">
      {open && (
        <div className="mb-2.5 w-64 rounded-2xl border border-ink/15 bg-white p-4 text-xs text-ink shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <b className="text-sm">{title}</b>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close contact menu" className="text-ink/50 hover:text-ink">
              <X size={15} />
            </button>
          </div>
          <div className="space-y-2">
            {phone && (
              <a
                href={`tel:${phone}`}
                className="flex items-center gap-2 rounded-lg border border-ink/10 px-3 py-2 font-semibold text-ink hover:bg-paper"
              >
                <Phone size={13} className="text-moss" /> {phone}
              </a>
            )}
            {email && (
              <a
                href={`mailto:${email}`}
                className="flex items-center gap-2 rounded-lg border border-ink/10 px-3 py-2 font-semibold text-ink hover:bg-paper"
              >
                <Mail size={13} className="text-moss" /> {email}
              </a>
            )}
            {ctaHref && (
              <a
                href={ctaHref}
                onClick={() => setOpen(false)}
                className="block rounded-lg bg-ink px-3 py-2 text-center font-bold text-white hover:bg-moss"
              >
                {ctaLabel}
              </a>
            )}
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Contact us"
        className="flex items-center gap-2 rounded-full bg-ink px-4 py-3 text-xs font-bold text-white shadow-lg transition hover:-translate-y-0.5 hover:bg-moss"
      >
        <MessageCircle size={15} />
        <span className="hidden sm:inline">Contact</span>
      </button>
    </div>
  );
}
