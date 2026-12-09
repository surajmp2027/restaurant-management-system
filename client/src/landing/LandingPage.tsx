import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  CalendarCheck,
  Check,
  ChevronDown,
  ChefHat,
  Globe,
  Layers,
  Menu,
  Moon,
  PackageCheck,
  QrCode,
  Receipt,
  Search,
  ShieldCheck,
  Smartphone,
  Sun,
  X,
} from 'lucide-react';
import { apiFetch } from '../api';
import {
  BackToTopButton,
  BrandSelect,
  DraggableMarquee,
  FloatingContactButton,
  Reveal,
  ScrollProgressBar,
  SkipToContentLink,
} from '../components/SiteUtilities';
import { captureUtmParams, getUtmParams } from '../lib/utm';
import { openConsentPreferences } from '../lib/consent';
import { useTheme } from '../theme';

gsap.registerPlugin(ScrollTrigger);
const HeroScene3D = lazy(() => import('../components/HeroScene3D'));

const PROBLEMS = [
  {
    title: 'Paper KOT delays & order mix-ups',
    body: 'Handwritten tickets get lost between dining rooms and kitchen stations, slowing down peak dinner rushes.',
  },
  {
    title: 'Missed table calls & slow billing',
    body: 'Guests wave for water or cash settlement while waiters juggle other sections without live table alerts.',
  },
  {
    title: 'Blind food costs & surprise stockouts',
    body: 'Without recipe-level deduction, popular dishes sell out mid-service and true dish margins stay hidden.',
  },
  {
    title: 'Static websites & aggregator commissions',
    body: 'Paying 20–30% to third-party apps for visibility while your own website cannot show live menus or take table bookings.',
  },
];

const FEATURES = [
  {
    icon: QrCode,
    title: 'QR Table Ordering & Shared Cart',
    body: 'Guests scan a table QR in their browser—no app download—customize dishes, share a live table cart, and play table trivia while waiting.',
  },
  {
    icon: Layers,
    title: '2D & 3D Floor Map + Section Access',
    body: 'Drag-and-drop table layout with per-waiter floor/table ownership so call-staff and cash alerts go straight to the assigned server.',
  },
  {
    icon: ChefHat,
    title: 'Kitchen Display & Station Routing',
    body: 'Route tickets to Hot Line, Grill, or Bar with live elapsed timers, overdue alerts (>20 min), and one-tap printable KOTs.',
  },
  {
    icon: PackageCheck,
    title: 'Recipe Costing & Auto-Deduct Inventory',
    body: 'Link ingredients to dishes so every order automatically deducts stock, triggers low-stock alerts, and calculates exact profit per dish.',
  },
  {
    icon: Receipt,
    title: 'Combined & Split Table Billing',
    body: 'Settle single orders or an entire table in one click via UPI, Razorpay, or Cash—with GST/service-charge reports and Excel/PDF exports.',
  },
  {
    icon: Globe,
    title: 'Custom Hotel Website & Pre-Booking',
    body: 'Publish /site/your-hotel with custom themes, reorderable sections, live menu search, verified reviews, and online table reservations.',
  },
];

const STEPS = [
  {
    num: '01',
    title: 'Provision your workspace',
    body: 'Set up floors, tables, kitchen stations, and staff permissions in minutes from one admin console.',
  },
  {
    num: '02',
    title: 'Print table QRs & publish your site',
    body: 'Download ready-to-print QR cards for every table and turn on your custom-branded /site/your-hotel page.',
  },
  {
    num: '03',
    title: 'Guests scan, order, & pre-book',
    body: 'Walk-ins and online visitors browse your live menu, reserve time slots, and send orders directly to the kitchen.',
  },
  {
    num: '04',
    title: 'Kitchen, billing & reports sync live',
    body: 'Inventory deducts automatically, waiters get smart alerts, and owners track revenue and food cost in real time.',
  },
];

const BENEFITS = [
  { metric: '0 app installs', label: 'Instant browser QR menu', detail: 'Guests scan and order in under 5 seconds on any phone.', image: '/images/benefit-qr-menu.jpg', alt: 'Guest scanning a tabletop QR menu from a browser' },
  { metric: '1-click', label: 'Table-wide settlement', detail: 'Combine open orders or split bills at busy tables without calculator errors.', image: '/images/benefit-settlement.jpg', alt: 'Table-wide split bill and instant UPI settlement' },
  { metric: 'Real-time', label: 'Inventory & margin control', detail: 'Know your exact ingredient cost and low-stock items before service starts.', image: '/images/benefit-inventory.jpg', alt: 'Kitchen ingredient inventory and profit margin tracking' },
  { metric: '0% fee', label: 'Direct website reservations', detail: 'Turn website visitors into confirmed table bookings straight in your waitlist.', image: '/images/benefit-reservations.jpg', alt: 'Direct hotel website table booking calendar' },
];

const CASE_STUDIES = [
  {
    type: 'Fine Dining Editorial',
    venue: 'Multi-course dining room',
    summary: 'Uses 2D floor section access for dedicated table captains, recipe costing on signature plates, and an editorial website with private-dining sections.',
  },
  {
    type: 'Warm Café & Bakery',
    venue: 'High-turnover neighborhood café',
    summary: 'Uses QR self-ordering for quick coffee & pastry add-ons, happy-hour menu windows, and mobile-first dietary filters (Veg, Vegan, Gluten-free).',
  },
  {
    type: 'Vibrant Spice & Family Dining',
    venue: '2-floor busy restaurant',
    summary: 'Routes Grill and Hot Line tickets separately on KDS, tracks walk-in waitlists with timed table holds, and moderates live guest reviews.',
  },
];

const TESTIMONIALS = [
  {
    quote: 'Having our table QRs, kitchen tickets, and public booking website in one place cut our weekend wait-time confusion in half.',
    author: 'Raghavendra K.',
    role: 'Owner, Spice Courtyard',
  },
  {
    quote: 'Section access means waiters only get pinged for their own tables, while managers still have full visibility across both floors.',
    author: 'Meera Nair',
    role: 'Operations Manager, Coastal Kitchen',
  },
  {
    quote: 'We launched our live menu website in one afternoon and started getting direct table bookings the same evening.',
    author: 'Arjun Shetty',
    role: 'Founder, Roast & Crumb Café',
  },
];

const FAQS = [
  {
    q: 'Do guests need to download an app to order or pay?',
    a: 'No. Scanning the table QR code opens your restaurant menu directly in the guest’s mobile browser with live order status, call-staff, and receipt download.',
  },
  {
    q: 'Can staff members be restricted to specific modules or tables?',
    a: 'Yes. Admins configure Section Access per teammate—controlling which workspace modules they can access and which floors or tables they own.',
  },
  {
    q: 'How does the hotel website connect to our floor & waitlist?',
    a: 'Every reservation submitted on /site/your-hotel checks open table capacity for that time slot and feeds directly into your Walk-in waitlist & table pre-bookings panel.',
  },
  {
    q: 'Can each hotel customize its website layout?',
    a: 'Yes. You can switch visual themes, reorder built-in sections, add up to 8 custom sections (banners, splits, or feature cards), and preview changes live before saving.',
  },
  {
    q: 'How does the 30-day free trial work?',
    a: 'Request a trial below. We provision your isolated hotel workspace with a superadmin login so your team can set up tables, menus, and your live website risk-free.',
  },
];

export default function LandingPage() {
  const { theme, toggleTheme } = useTheme();
  const hasSession = Boolean(localStorage.getItem('websone-token'));
  const [heroTab, setHeroTab] = useState<'floor' | 'kitchen' | 'website'>('floor');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [faqQuery, setFaqQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [form, setForm] = useState({
    restaurantName: '',
    contactName: '',
    email: '',
    phone: '',
    city: '',
    plan: '30-Day Free Trial',
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [activeShowcase, setActiveShowcase] = useState<{ img: string; title: string; sub: string; detail: string } | null>(null);
  const openShowcaseMorph = (card: { img: string; title: string; sub: string; detail: string }) => {
    setActiveShowcase(card);
  };

  const pageRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    captureUtmParams();
    const ctx = gsap.context(() => {
      gsap.from('.hero-stagger', {
        y: 22,
        opacity: 0,
        duration: 0.65,
        stagger: 0.09,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
      gsap.from('.gsap-benefit-card', {
        y: 24,
        opacity: 0,
        duration: 0.55,
        stagger: 0.08,
        ease: 'power2.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: '.gsap-benefits-grid',
          start: 'top 85%',
          once: true,
        },
      });
    }, pageRef);
    return () => ctx.revert();
  }, []);

  const filteredFaqs = FAQS.filter((f) => {
    const q = faqQuery.trim().toLowerCase();
    return !q || f.q.toLowerCase().includes(q) || f.a.toLowerCase().includes(q);
  });

  const submitLead = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await apiFetch('/public/leads', {
        method: 'POST',
        body: { ...form, utm: getUtmParams() },
      });
      setSubmitted(true);
      setForm({
        restaurantName: '',
        contactName: '',
        email: '',
        phone: '',
        city: '',
        plan: '30-Day Free Trial',
        notes: '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div ref={pageRef} className="min-h-screen bg-paper text-ink">
      <SkipToContentLink targetId="main-content" />
      <ScrollProgressBar />
      {/* 1. Nav Bar */}
      <header className="sticky top-0 z-30 border-b border-ink/10 bg-paper/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5">
          <a href="#top" className="flex items-center gap-2.5 text-ink no-underline">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#173026] font-display text-base font-extrabold text-white">
              S
            </span>
            <span className="font-display text-lg font-extrabold tracking-tight">Suraj Labs</span>
          </a>
          <nav className="hidden items-center gap-6 text-xs font-semibold text-ink/75 md:flex">
            <a href="#features" className="hover:text-ink">Features</a>
            <a href="#how-it-works" className="hover:text-ink">How it works</a>
            <a href="#case-studies" className="hover:text-ink">Case studies</a>
            <a href="#faqs" className="hover:text-ink">FAQs</a>
          </nav>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle dark mode"
              className="grid h-9 w-9 place-items-center rounded-lg border border-ink/15 bg-white text-ink/75 hover:bg-paper"
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <a
              href={hasSession ? '/workspace' : '/login'}
              className="hidden rounded-lg border border-ink/15 bg-white px-3.5 py-2 text-xs font-bold text-ink hover:bg-paper sm:inline-block"
            >
              {hasSession ? 'Open Workspace' : 'Hotel Login'}
            </a>
            <a
              href="#trial"
              className="hidden items-center gap-1.5 rounded-lg bg-[#173026] px-4 py-2 text-xs font-bold text-white hover:bg-[#285d50] sm:inline-flex"
            >
              Start Free Trial <ArrowRight size={13} />
            </a>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="grid h-9 w-9 place-items-center rounded-lg border border-ink/15 bg-white text-ink md:hidden"
            >
              {mobileMenuOpen ? <X size={16} /> : <Menu size={16} />}
            </button>
          </div>
        </div>
        {mobileMenuOpen && (
          <div className="border-t border-ink/10 bg-white px-5 py-4 md:hidden">
            <nav className="flex flex-col gap-3 text-xs font-semibold">
              <a href="#features" onClick={() => setMobileMenuOpen(false)}>Features</a>
              <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)}>How it works</a>
              <a href="#case-studies" onClick={() => setMobileMenuOpen(false)}>Case studies</a>
              <a href="#faqs" onClick={() => setMobileMenuOpen(false)}>FAQs</a>
              <div className="flex gap-2 pt-2">
                <a href={hasSession ? '/workspace' : '/login'} className="flex-1 rounded-lg border border-ink/15 py-2 text-center font-bold">
                  {hasSession ? 'Workspace' : 'Hotel Login'}
                </a>
                <a href="#trial" onClick={() => setMobileMenuOpen(false)} className="flex-1 rounded-lg bg-[#173026] py-2 text-center font-bold text-white">
                  Free Trial
                </a>
              </div>
            </nav>
          </div>
        )}
      </header>
      <main id="main-content">

        {/* 2. Hero Section (Zomato-inspired full-bleed food photography + floating preview) */}
        <section id="top" className="relative overflow-hidden bg-[#11241c] text-white">
          <img
            src="/images/hero-feast.jpg"
            alt="Artisan restaurant dining table spread"
            className="absolute inset-0 h-full w-full object-cover opacity-35"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0c1c15]/95 via-[#0c1c15]/80 to-[#0c1c15]/60"
          />
          <Suspense fallback={null}>
            <HeroScene3D />
          </Suspense>
          <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-5 py-16 lg:grid-cols-12 lg:py-24">
            <div className="lg:col-span-7">
              <p className="hero-stagger mb-3 inline-flex items-center gap-2 rounded-full border border-[#c59d5f]/40 bg-[#c59d5f]/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[.2em] text-[#c59d5f]">
                HOSPITALITY OPERATIONS PLATFORM
              </p>
              <h1 className="hero-stagger m-0 font-display text-4xl font-extrabold tracking-tight sm:text-5xl lg:text-[52px] lg:leading-[1.08]">
                QR table ordering, live kitchen display, and your hotel website in one workspace.
              </h1>
              <p className="hero-stagger mt-4 max-w-xl text-sm leading-6 text-white/80 sm:text-base">
                Run your dining floor, kitchen stations, barcode &amp; bill inventory, split billing, and online table reservations from a single real-time system built for modern restaurants.
              </p>
              <div className="hero-stagger mt-7 flex flex-wrap items-center gap-3">
                <a
                  href="#trial"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#c59d5f] px-5 py-3 text-xs font-extrabold text-[#173026] transition duration-200 hover:-translate-y-0.5 hover:opacity-95"
                >
                  Start 30-day free trial <ArrowRight size={14} />
                </a>
                <a
                  href="#how-it-works"
                  className="inline-flex items-center gap-2 rounded-lg border border-white/25 px-5 py-3 text-xs font-bold text-white transition duration-200 hover:bg-white/10"
                >
                  See how it works
                </a>
              </div>
              <div className="mt-8 grid max-w-lg grid-cols-3 gap-4 border-t border-white/10 pt-5 text-xs">
                <div>
                  <b className="block font-display text-xl font-extrabold tabular-nums text-[#c59d5f]">0%</b>
                  <span className="text-[11px] text-white/65">Booking commission</span>
                </div>
                <div>
                  <b className="block font-display text-xl font-extrabold tabular-nums text-white">&lt;5s</b>
                  <span className="text-[11px] text-white/65">QR menu load</span>
                </div>
                <div>
                  <b className="block font-display text-xl font-extrabold tabular-nums text-[#86efac]">30 days</b>
                  <span className="text-[11px] text-white/65">Free full trial</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="animate-float-slow rounded-2xl border border-white/15 bg-[#10231b] p-5 shadow-2xl">
                <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
                  <div>
                    <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-[#c59d5f]">LIVE WORKSPACE</p>
                    <b className="text-sm text-white">Real-time Restaurant Sync</b>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#285d50]/50 px-2.5 py-1 text-[10px] font-bold text-[#a7f3d0]">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#34d399]" /> Live
                  </span>
                </div>
                <div className="relative mb-3 grid grid-cols-3 gap-1 rounded-xl bg-white/5 p-1 text-[11px] font-bold">
                  {(
                    [
                      ['floor', 'Floor & QR'],
                      ['kitchen', 'Kitchen Pass'],
                      ['website', 'Hotel Site'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setHeroTab(id)}
                      className={`relative z-10 rounded-lg py-1.5 transition-colors duration-200 ${heroTab === id ? 'text-[#173026]' : 'text-white/70 hover:text-white'}`}
                    >
                      {heroTab === id && (
                        <motion.span
                          layoutId="hero-tab-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 -z-10 rounded-lg bg-[#c59d5f]"
                        />
                      )}
                      {label}
                    </button>
                  ))}
                </div>
                <AnimatePresence mode="wait">
                  <motion.div
                    key={heroTab}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  >
                {heroTab === 'floor' && (
                  <>
                    <div className="grid grid-cols-3 gap-2.5 text-center">
                      <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                        <b className="block font-display text-xl tabular-nums text-white">14/18</b>
                        <span className="text-[10px] text-white/65">Tables seated</span>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                        <b className="block font-display text-xl tabular-nums text-[#c59d5f]">2</b>
                        <span className="text-[10px] text-white/65">Staff alerts</span>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                        <b className="block font-display text-xl tabular-nums text-[#86efac]">4.8★</b>
                        <span className="text-[10px] text-white/65">Guest rating</span>
                      </div>
                    </div>
                    <div className="mt-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
                        <span className="text-white/85">Table 4 · QR Order #1042</span>
                        <span className="rounded bg-[#285d50] px-2 py-0.5 text-[10px] font-bold text-white">Assigned: Ravi</span>
                      </div>
                      <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
                        <span className="text-white/85">Table 7 · Cash Settlement</span>
                        <span className="rounded bg-[#c59d5f] px-2 py-0.5 text-[10px] font-bold text-[#173026]">₹1,480</span>
                      </div>
                    </div>
                  </>
                )}
                {heroTab === 'kitchen' && (
                  <>
                    <div className="grid grid-cols-3 gap-2.5 text-center">
                      <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                        <b className="block font-display text-xl tabular-nums text-white">6</b>
                        <span className="text-[10px] text-white/65">Open tickets</span>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                        <b className="block font-display text-xl tabular-nums text-[#86efac]">9 min</b>
                        <span className="text-[10px] text-white/65">Avg prep</span>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                        <b className="block font-display text-xl tabular-nums text-[#c59d5f]">Auto</b>
                        <span className="text-[10px] text-white/65">Stock deduct</span>
                      </div>
                    </div>
                    <div className="mt-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
                        <span className="text-white/85">Hot Line · 2× Masala Dosa</span>
                        <span className="rounded bg-[#285d50] px-2 py-0.5 text-[10px] font-bold text-white">6m elapsed</span>
                      </div>
                      <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
                        <span className="text-white/85">Grill · 1× Paneer Tikka</span>
                        <span className="rounded bg-[#c59d5f] px-2 py-0.5 text-[10px] font-bold text-[#173026]">Ready to pass</span>
                      </div>
                    </div>
                  </>
                )}
                {heroTab === 'website' && (
                  <>
                    <div className="grid grid-cols-3 gap-2.5 text-center">
                      <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                        <b className="block font-display text-xl tabular-nums text-white">0%</b>
                        <span className="text-[10px] text-white/65">Booking fee</span>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                        <b className="block font-display text-xl tabular-nums text-[#c59d5f]">4</b>
                        <span className="text-[10px] text-white/65">Themes</span>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-white/5 p-3">
                        <b className="block font-display text-xl tabular-nums text-[#86efac]">Live</b>
                        <span className="text-[10px] text-white/65">Menu sync</span>
                      </div>
                    </div>
                    <div className="mt-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
                        <span className="text-white/85">Website Booking · 4 guests · 20:00</span>
                        <span className="rounded bg-[#285d50] px-2 py-0.5 text-[10px] font-bold text-white">Table 7 held</span>
                      </div>
                      <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
                        <span className="text-white/85">Verified Review · 5 ★</span>
                        <span className="rounded bg-[#c59d5f] px-2 py-0.5 text-[10px] font-bold text-[#173026]">Published</span>
                      </div>
                    </div>
                  </>
                )}
                  </motion.div>
                </AnimatePresence>
                <p className="mb-0 mt-3 flex items-center gap-1.5 text-[10px] text-white/55">
                  <ShieldCheck size={12} className="text-[#86efac]" />
                  Encrypted sessions · Tenant-isolated · Built for busy service
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Trust Bar & Smooth Marquee */}
        <section className="border-b border-ink/10 bg-white">
          <div className="mx-auto grid max-w-6xl divide-y divide-ink/10 px-5 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
            {[
              ['Zero guest app install', 'Instant browser QR ordering'],
              ['Real-time Socket.IO sync', 'Floor, kitchen & billing connected'],
              ['30-day free trial', 'Full workspace setup included'],
              ['Tenant-isolated data', 'Strict per-hotel access control'],
            ].map(([title, sub]) => (
              <div key={title} className="py-4 lg:px-5 lg:first:pl-0 lg:last:pr-0">
                <b className="block text-xs font-extrabold text-ink">{title}</b>
                <span className="text-[11px] text-ink/60">{sub}</span>
              </div>
            ))}
          </div>
          <div className="overflow-hidden border-t border-ink/10 bg-paper py-2.5">
            <div className="animate-marquee gap-6 text-[11px] font-semibold text-ink/70">
              {[
                'QR Table Ordering',
                '2D & 3D Floor Map',
                'Station Kitchen Display',
                'Barcode & Bill Scan Inventory',
                'Recipe Food-Costing',
                'Split UPI & Cash Billing',
                'Custom Hotel Website',
                'Direct Table Pre-Booking',
                'QR Table Ordering',
                '2D & 3D Floor Map',
                'Station Kitchen Display',
                'Barcode & Bill Scan Inventory',
                'Recipe Food-Costing',
                'Split UPI & Cash Billing',
                'Custom Hotel Website',
                'Direct Table Pre-Booking',
              ].map((label, idx) => (
                <span key={idx} className="inline-flex items-center gap-2 whitespace-nowrap px-3">
                  <span className="h-1.5 w-1.5 rounded-full bg-moss" />
                  {label}
                </span>
              ))}
            </div>
          </div>
          <div className="mx-auto grid max-w-6xl gap-4 px-5 py-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { img: '/images/dish-dosa.jpg', title: 'QR Self-Ordering', sub: 'High-res dish cards with dietary tags & add-ons', detail: 'Guests scan the table QR, verify the 4-digit table PIN, filter by Veg/Vegan/Spice, and track live kitchen prep with a countdown progress bar.' },
              { img: '/images/dish-biryani.jpg', title: 'Live Kitchen Pass', sub: 'Route Hot Line & Grill tickets with prep timers', detail: 'Station-specific KDS screens with sticky All-Day item totals, bump-bar keyboard shortcuts, course hold/fire pacing, and SLA color alerts.' },
              { img: '/images/dish-dessert.jpg', title: 'Cafe & Happy Hour', sub: 'Scheduled happy-hour pricing & combo pairings', detail: 'Automatic time-window happy hour pricing, smart drink/dessert upsell strips inside the cart, and 1-tap Repeat Round pills.' },
              { img: '/images/hero-feast.jpg', title: 'Custom Hotel Site', sub: 'Publish /site/your-hotel with direct table booking', detail: 'Launch a branded hotel website with live occupancy wait-time badges, visual floor-zone table reservations, and takeaway token queues.' },
            ].map((card, idx) => (
              <Reveal key={card.title} delayMs={idx * 70} className="h-full">
                <article
                  role="button"
                  tabIndex={0}
                  onClick={() => openShowcaseMorph(card)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openShowcaseMorph(card); } }}
                  className="group flex h-full cursor-pointer flex-col overflow-hidden rounded-xl border border-ink/10 bg-paper transition duration-300 hover:-translate-y-1 hover:shadow-panel"
                >
                  <div className="shrink-0 overflow-hidden">
                    <img
                      src={card.img}
                      alt={card.title}
                      loading="lazy"
                      className="h-36 w-full object-cover transition duration-500 group-hover:scale-105"
                    />
                  </div>
                  <div className="flex flex-1 flex-col p-3.5">
                    <b className="block text-xs font-extrabold text-ink">{card.title}</b>
                    <span className="mt-1 text-[11px] leading-4 text-ink/65">{card.sub}</span>
                  </div>
                </article>
              </Reveal>
            ))}
          </div>
        </section>

        {/* 4. Problem Statement */}
        <section className="mx-auto max-w-6xl px-5 py-16">
          <Reveal>
            <div className="mb-8 max-w-2xl">
              <p className="mb-1 text-[11px] font-bold uppercase tracking-[.18em] text-moss">THE PROBLEM</p>
              <h2 className="m-0 font-display text-3xl font-extrabold">Why disconnected restaurant tools slow down service</h2>
            </div>
          </Reveal>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PROBLEMS.map((p, idx) => (
              <Reveal key={p.title} delayMs={idx * 70}>
                <article className="h-full rounded-xl border border-ink/10 bg-white p-5 transition duration-200 hover:-translate-y-0.5 hover:border-moss/30 hover:shadow-panel">
                  <span className="font-mono text-xs font-bold text-moss/70">0{idx + 1}</span>
                  <h3 className="mb-1.5 mt-2 text-sm font-bold">{p.title}</h3>
                  <p className="m-0 text-xs leading-5 text-ink/70">{p.body}</p>
                </article>
              </Reveal>
            ))}
          </div>
        </section>

        {/* 5. Solution */}
        <section className="border-y border-ink/10 bg-white py-16">
          <div className="mx-auto grid max-w-6xl items-center gap-8 px-5 lg:grid-cols-2">
            <div>
              <p className="mb-1 text-[11px] font-bold uppercase tracking-[.18em] text-moss">THE SOLUTION</p>
              <h2 className="m-0 font-display text-3xl font-extrabold">One live system from website booking to final receipt</h2>
              <p className="mt-3 text-sm leading-6 text-ink/75">
                Instead of stitching together separate QR menus, kitchen printers, spreadsheets, and an external website builder, Suraj Labs runs every touchpoint off one source of truth.
              </p>
              <ul className="mt-5 space-y-2.5 p-0 text-xs font-semibold text-ink/85">
                {[
                  'Website table bookings flow straight into your host waitlist',
                  'Guest QR orders route to kitchen stations and deduct recipe stock',
                  'Waiters receive calls and cash alerts only for their assigned tables',
                  'Verified table ratings publish live to your hotel website after moderation',
                ].map((line) => (
                  <li key={line} className="flex items-center gap-2.5 list-none">
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-leaf text-moss">
                      <Check size={12} />
                    </span>
                    {line}
                  </li>
                ))}
              </ul>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                { icon: Smartphone, title: 'Guest QR App', desc: 'Scan, browse dietary tags, customize dishes, & pay.' },
                { icon: ChefHat, title: 'Kitchen Pass', desc: 'Station queues, prep timers, & printable KOTs.' },
                { icon: BarChart3, title: 'Owner Reports', desc: 'Revenue, food-cost margins, & Excel/PDF exports.' },
                { icon: CalendarCheck, title: 'Hotel Website', desc: 'Custom themes, reorderable sections, & table booking.' },
              ].map(({ icon: Icon, title, desc }) => (
                <div key={title} className="rounded-xl border border-ink/10 bg-paper p-4 transition hover:border-moss/30">
                  <Icon size={18} className="text-moss" />
                  <b className="mt-2.5 block text-sm">{title}</b>
                  <p className="mb-0 mt-1 text-xs leading-5 text-ink/70">{desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. Product & Features */}
        <section id="features" className="mx-auto max-w-6xl px-5 py-16">
          <Reveal>
            <div className="mb-8 max-w-2xl">
              <p className="mb-1 text-[11px] font-bold uppercase tracking-[.18em] text-moss">PRODUCT &amp; FEATURES</p>
              <h2 className="m-0 font-display text-3xl font-extrabold">Everything your floor, kitchen, and front desk need</h2>
            </div>
          </Reveal>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, body }, idx) => (
              <Reveal key={title} delayMs={idx * 60}>
                <article className="h-full rounded-xl border border-ink/10 bg-white p-5 transition duration-200 hover:-translate-y-0.5 hover:border-moss/35 hover:shadow-panel">
                  <span className="grid h-9 w-9 place-items-center rounded-lg bg-leaf text-moss">
                    <Icon size={18} />
                  </span>
                  <h3 className="mb-1.5 mt-3 text-sm font-bold">{title}</h3>
                  <p className="m-0 text-xs leading-5 text-ink/70">{body}</p>
                </article>
              </Reveal>
            ))}
          </div>
        </section>

        {/* 7. How It Works */}
        <section id="how-it-works" className="border-y border-ink/10 bg-white py-16">
          <div className="mx-auto max-w-6xl px-5">
            <div className="mb-8 max-w-2xl">
              <p className="mb-1 text-[11px] font-bold uppercase tracking-[.18em] text-moss">HOW IT WORKS</p>
              <h2 className="m-0 font-display text-3xl font-extrabold">From onboarding to live service in four steps</h2>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s) => (
                <div key={s.num} className="rounded-xl border border-ink/10 bg-paper p-5">
                  <span className="font-mono text-xs font-bold text-moss">{s.num}</span>
                  <h3 className="mb-1.5 mt-2 text-sm font-bold">{s.title}</h3>
                  <p className="m-0 text-xs leading-5 text-ink/70">{s.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 8. Benefits */}
        <section className="mx-auto max-w-6xl px-5 py-16">
          <div className="mb-8 max-w-2xl">
            <p className="mb-1 text-[11px] font-bold uppercase tracking-[.18em] text-moss">BENEFITS</p>
            <h2 className="m-0 font-display text-3xl font-extrabold">Built for faster turns and cleaner margins</h2>
          </div>
          <div className="gsap-benefits-grid grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {BENEFITS.map((b) => (
              <div key={b.label} className="gsap-benefit-card flex h-full flex-col overflow-hidden rounded-xl border border-ink/10 bg-white transition hover:border-moss/30 hover:shadow-panel">
                <div className="aspect-[16/10] w-full overflow-hidden border-b border-ink/10 bg-paper/70">
                  <img
                    src={b.image}
                    alt={b.alt}
                    loading="lazy"
                    className="h-full w-full object-cover transition duration-500 hover:scale-[1.03]"
                  />
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <b className="font-display text-2xl font-extrabold tabular-nums text-moss">{b.metric}</b>
                  <p className="mb-1 mt-1 text-xs font-bold">{b.label}</p>
                  <p className="m-0 text-xs leading-5 text-ink/70">{b.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 9. Case Studies */}
        <section id="case-studies" className="border-y border-ink/10 bg-white py-16">
          <div className="mx-auto max-w-6xl px-5">
            <div className="mb-8 max-w-2xl">
              <p className="mb-1 text-[11px] font-bold uppercase tracking-[.18em] text-moss">CASE STUDIES</p>
              <h2 className="m-0 font-display text-3xl font-extrabold">Tailored for every hospitality format</h2>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              {CASE_STUDIES.map((cs) => (
                <article key={cs.type} className="rounded-xl border border-ink/10 bg-paper p-5">
                  <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-moss">{cs.type}</p>
                  <h3 className="mb-2 mt-1.5 text-base font-bold">{cs.venue}</h3>
                  <p className="m-0 text-xs leading-5 text-ink/75">{cs.summary}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 10. Testimonials */}
        <section className="mx-auto max-w-6xl px-5 py-16">
          <div className="mb-8 max-w-2xl">
            <p className="mb-1 text-[11px] font-bold uppercase tracking-[.18em] text-moss">TESTIMONIALS</p>
            <h2 className="m-0 font-display text-3xl font-extrabold">Trusted by busy dining teams</h2>
          </div>
          <DraggableMarquee speedPxPerSec={32}>
            {TESTIMONIALS.map((t, idx) => (
              <blockquote key={`${t.author}-${idx}`} className="m-0 flex w-[290px] shrink-0 flex-col justify-between rounded-xl border border-ink/10 bg-white p-5 sm:w-[350px]">
                <p className="m-0 text-xs leading-6 text-ink/85">“{t.quote}”</p>
                <footer className="mt-4 border-t border-ink/10 pt-3">
                  <b className="block text-xs">{t.author}</b>
                  <span className="text-[11px] text-ink/60">{t.role}</span>
                </footer>
              </blockquote>
            ))}
          </DraggableMarquee>
        </section>

        {/* 11. FAQs */}
        <section id="faqs" className="border-y border-ink/10 bg-white py-16">
          <div className="mx-auto max-w-4xl px-5">
            <div className="mb-6 text-center">
              <p className="mb-1 text-[11px] font-bold uppercase tracking-[.18em] text-moss">FAQS</p>
              <h2 className="m-0 font-display text-3xl font-extrabold">Common questions</h2>
              <div className="relative mx-auto mt-4 max-w-sm">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/45" />
                <input
                  value={faqQuery}
                  onChange={(e) => setFaqQuery(e.target.value)}
                  placeholder="Search questions…"
                  className="w-full rounded-lg border border-ink/15 bg-paper py-2 pl-9 pr-3 text-xs"
                />
              </div>
            </div>
            <div className="divide-y divide-ink/10 rounded-xl border border-ink/10 bg-paper">
              {filteredFaqs.map((faq, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={faq.q} className="p-4 sm:px-6">
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="flex w-full items-center justify-between gap-4 text-left text-sm font-bold text-ink"
                    >
                      <span>{faq.q}</span>
                      <ChevronDown size={16} className={`shrink-0 transition duration-200 ${isOpen ? 'rotate-180' : ''}`} />
                    </button>
                    <div className={`grid transition-all duration-300 ease-out ${isOpen ? 'mt-2.5 grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
                      <p className="m-0 overflow-hidden text-xs leading-6 text-ink/75">{faq.a}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 12. Final CTA (Feeds into Platform Control Room) */}
        <section id="trial" className="mx-auto max-w-6xl px-5 py-16">
          <div className="grid gap-8 rounded-2xl bg-[#173026] p-6 text-white sm:p-10 lg:grid-cols-5">
            <div className="space-y-4 lg:col-span-2">
              <p className="m-0 text-[11px] font-bold uppercase tracking-[.18em] text-[#c59d5f]">START YOUR TRIAL</p>
              <h2 className="m-0 font-display text-3xl font-extrabold">Launch your restaurant workspace</h2>
              <p className="m-0 text-xs leading-6 text-white/80">
                Submit your restaurant details below. Our platform team receives your request immediately and provisions your workspace with a 30-day free trial.
              </p>
              <div className="flex items-center gap-2 pt-2 text-xs text-white/80">
                <ShieldCheck size={16} className="text-[#c59d5f]" />
                <span>No credit card required to start.</span>
              </div>
            </div>
            <form onSubmit={(e) => void submitLead(e)} className="space-y-3 rounded-xl bg-white p-5 text-ink lg:col-span-3">
              {submitted && (
                <div role="status" className="rounded-lg border border-moss/30 bg-leaf p-3.5 text-xs">
                  <b className="block text-sm text-ink">Trial request received</b>
                  <span className="text-ink/80">We will provision your workspace and send login credentials shortly.</span>
                </div>
              )}
              {error && (
                <p role="alert" className="rounded-lg bg-orange-50 p-3 text-xs font-semibold text-coral">
                  {error}
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-[11px] font-bold">
                  Restaurant / Hotel name
                  <input
                    required
                    value={form.restaurantName}
                    onChange={(e) => setForm({ ...form, restaurantName: e.target.value })}
                    placeholder="Spice Courtyard"
                    className="mt-1 w-full rounded-lg border border-ink/15 px-3 py-2 text-xs font-normal"
                  />
                </label>
                <label className="block text-[11px] font-bold">
                  Your name
                  <input
                    required
                    value={form.contactName}
                    onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                    placeholder="Full name"
                    className="mt-1 w-full rounded-lg border border-ink/15 px-3 py-2 text-xs font-normal"
                  />
                </label>
                <label className="block text-[11px] font-bold">
                  Work email
                  <input
                    type="email"
                    required
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="owner@restaurant.com"
                    className="mt-1 w-full rounded-lg border border-ink/15 px-3 py-2 text-xs font-normal"
                  />
                </label>
                <label className="block text-[11px] font-bold">
                  Phone number
                  <input
                    required
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="+91 98..."
                    className="mt-1 w-full rounded-lg border border-ink/15 px-3 py-2 text-xs font-normal"
                  />
                </label>
                <label className="block text-[11px] font-bold">
                  City
                  <input
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder="Bengaluru"
                    className="mt-1 w-full rounded-lg border border-ink/15 px-3 py-2 text-xs font-normal"
                  />
                </label>
                <div className="block text-[11px] font-bold">
                  <span className="mb-1 block">Plan</span>
                  <BrandSelect
                    value={form.plan}
                    onChange={(plan) => setForm({ ...form, plan })}
                    options={[
                      { value: '30-Day Free Trial', label: '30-Day Free Trial' },
                      { value: 'Starter', label: 'Starter' },
                      { value: 'Growth', label: 'Growth' },
                      { value: 'Enterprise', label: 'Enterprise' },
                    ]}
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-ink px-5 py-3 text-xs font-bold text-white hover:bg-moss disabled:opacity-50"
              >
                {submitting ? 'Submitting request…' : 'Request 30-day free trial'}
                <ArrowRight size={14} />
              </button>
            </form>
          </div>
        </section>

        {/* 13. Footer */}
        <footer className="border-t border-ink/10 bg-white">
          <div className="mx-auto grid max-w-6xl gap-6 px-5 py-10 text-xs sm:grid-cols-4">
            <div>
              <b className="font-display text-base">Suraj Labs</b>
              <p className="mb-0 mt-1.5 text-ink/65">
                Hospitality operations, QR table ordering, KDS, and custom hotel websites in one system.
              </p>
            </div>
            <div className="space-y-1.5">
              <b className="text-[10px] uppercase tracking-wider text-ink/55">Product</b>
              <a href="#features" className="block text-ink/80 hover:text-ink">Features</a>
              <a href="#how-it-works" className="block text-ink/80 hover:text-ink">How it works</a>
              <a href="#case-studies" className="block text-ink/80 hover:text-ink">Case studies</a>
              <a href="#faqs" className="block text-ink/80 hover:text-ink">FAQs</a>
            </div>
            <div className="space-y-1.5">
              <b className="text-[10px] uppercase tracking-wider text-ink/55">Legal &amp; Security</b>
              <a href="/privacy" className="block text-ink/80 hover:text-ink">Privacy Policy</a>
              <a href="/terms" className="block text-ink/80 hover:text-ink">Terms &amp; Conditions</a>
              <a href="/security" className="block text-ink/80 hover:text-ink">Data Security &amp; SSL</a>
              <button
                type="button"
                onClick={openConsentPreferences}
                className="block p-0 text-left font-semibold text-moss hover:underline"
              >
                Cookie &amp; Consent Settings
              </button>
            </div>
            <div className="space-y-1.5">
              <b className="text-[10px] uppercase tracking-wider text-ink/55">Portals</b>
              <a href="/login" className="block font-semibold text-ink hover:underline">Hotel Workspace Login</a>
              <a href="/platform" className="block font-semibold text-ink hover:underline">Platform Control Room</a>
              <p className="pt-2 text-[11px] text-ink/50">© {new Date().getFullYear()} Suraj Labs · TLS/SSL Secured</p>
            </div>
          </div>
        </footer>
      </main>
      <BackToTopButton />
      <FloatingContactButton
        title="Talk to Suraj Labs"
        email="support@surajlabs.in"
        ctaHref="#trial"
        ctaLabel="Request 30-day free trial"
      />
      {activeShowcase && (
        <div
          onClick={() => setActiveShowcase(null)}
          className="fixed inset-0 z-[999] grid place-items-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <motion.article
            initial={{ opacity: 0, scale: 0.92, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-ink/15 bg-white shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setActiveShowcase(null)}
              aria-label="Close detail"
              className="absolute right-3 top-3 z-10 grid h-8 w-8 place-items-center rounded-full bg-white/90 text-ink shadow"
            >
              <X size={16} />
            </button>
            <img src={activeShowcase.img} alt={activeShowcase.title} className="h-56 w-full object-cover sm:h-64" />
            <div className="p-6">
              <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-moss">Feature Spotlight</p>
              <h3 className="mb-1 mt-1 font-display text-2xl font-extrabold">{activeShowcase.title}</h3>
              <p className="m-0 text-xs font-semibold text-ink/65">{activeShowcase.sub}</p>
              <p className="mt-3 text-xs leading-6 text-ink/80">{activeShowcase.detail}</p>
              <div className="mt-4 flex justify-end gap-2">
                <a
                  href="#trial"
                  onClick={() => setActiveShowcase(null)}
                  className="rounded-lg bg-ink px-4 py-2 text-xs font-bold text-white no-underline hover:bg-moss"
                >
                  Start 30-day free trial
                </a>
              </div>
            </div>
          </motion.article>
        </div>
      )}
    </div>
  );
}
