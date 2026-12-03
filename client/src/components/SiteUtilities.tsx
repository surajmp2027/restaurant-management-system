import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, Check, Copy, Cookie, MessageCircle, Phone, Mail, X } from 'lucide-react';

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
  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      aria-label="Back to top"
      className="no-print fixed bottom-20 right-5 z-40 grid h-10 w-10 place-items-center rounded-full border border-ink/15 bg-white text-ink shadow-lg transition hover:-translate-y-0.5 hover:bg-paper"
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
  const storageKey = 'websone-cookie-ack';
  const [dismissed, setDismissed] = useState(() => Boolean(localStorage.getItem(storageKey)));

  if (dismissed) return null;
  return (
    <aside
      aria-label="Cookie notice"
      className="no-print fixed bottom-4 left-4 right-4 z-50 mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-xl border border-ink/15 bg-white px-4 py-3 text-xs text-ink shadow-xl sm:left-6 sm:right-auto"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <Cookie size={16} className="shrink-0 text-moss" />
        <p className="m-0 leading-4 text-ink/80">
          We use essential cookies to keep your session secure and remember theme preferences.
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          localStorage.setItem(storageKey, '1');
          setDismissed(true);
        }}
        className="shrink-0 rounded-lg bg-ink px-3 py-1.5 text-[11px] font-bold text-white hover:bg-moss"
      >
        Got it
      </button>
    </aside>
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
