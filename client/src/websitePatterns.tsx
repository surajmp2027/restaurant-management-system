export type WebsitePattern = 'fine-dining' | 'modern-bistro' | 'warm-cafe' | 'vibrant-spice';

export type WebsitePatternMeta = {
  id: WebsitePattern;
  name: string;
  tagline: string;
  bg: string;
  headerBg: string;
  accent: string;
  cardBg: string;
  text: string;
};

export const WEBSITE_PATTERNS: WebsitePatternMeta[] = [
  {
    id: 'fine-dining',
    name: 'Fine Dining Editorial',
    tagline: 'Deep forest hero, refined typography & classic menu',
    bg: 'bg-[#f8f6f1]',
    headerBg: 'bg-[#173026] text-white',
    accent: 'bg-[#c59d5f] text-[#173026]',
    cardBg: 'bg-white border-[#173026]/10',
    text: 'text-[#173026]',
  },
  {
    id: 'modern-bistro',
    name: 'Modern Bistro Grid',
    tagline: 'Crisp minimalist layout with bold dish cards',
    bg: 'bg-[#f4f7f5]',
    headerBg: 'bg-[#14201b] text-white',
    accent: 'bg-[#2f6f52] text-white',
    cardBg: 'bg-white border-[#14201b]/10',
    text: 'text-[#14201b]',
  },
  {
    id: 'warm-cafe',
    name: 'Warm Café & Bakery',
    tagline: 'Cozy cream & espresso tones with story-first flow',
    bg: 'bg-[#fdf8f2]',
    headerBg: 'bg-[#3d251e] text-[#fdf8f2]',
    accent: 'bg-[#d97706] text-white',
    cardBg: 'bg-[#fffaf4] border-[#3d251e]/15',
    text: 'text-[#3d251e]',
  },
  {
    id: 'vibrant-spice',
    name: 'Vibrant Spice & Street',
    tagline: 'High-contrast dark header with saffron & coral accents',
    bg: 'bg-[#18181b]',
    headerBg: 'bg-gradient-to-r from-[#7c2d12] to-[#c2410c] text-white',
    accent: 'bg-[#f59e0b] text-[#18181b]',
    cardBg: 'bg-[#27272a] border-white/10 text-white',
    text: 'text-white',
  },
];

export function WebsitePatternPicker({
  value,
  onChange,
}: {
  value: WebsitePattern;
  onChange: (pattern: WebsitePattern) => void;
}) {
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      {WEBSITE_PATTERNS.map((p) => {
        const selected = value === p.id;
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => onChange(p.id)}
            className={`group overflow-hidden rounded-xl border text-left transition ${
              selected
                ? 'border-moss ring-2 ring-moss/30'
                : 'border-ink/15 hover:border-ink/35'
            }`}
          >
            {/* Mini visual pattern preview */}
            <div className={`p-2.5 ${p.bg}`}>
              <div className={`rounded-lg px-2.5 py-2 ${p.headerBg}`}>
                <div className="flex items-center justify-between">
                  <span className="h-1.5 w-10 rounded-full bg-current opacity-85" />
                  <span className={`rounded px-1.5 py-0.5 text-[7px] font-bold ${p.accent}`}>
                    MENU
                  </span>
                </div>
                <div className="mt-2 h-2 w-20 rounded bg-current opacity-90" />
                <div className="mt-1 h-1 w-14 rounded bg-current opacity-50" />
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className={`rounded border p-1.5 ${p.cardBg}`}>
                    <div className="h-3 rounded bg-current opacity-15" />
                    <div className="mt-1 h-1 w-6 rounded bg-current opacity-50" />
                  </div>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 bg-white px-3 py-2">
              <div className="min-w-0">
                <b className="block truncate text-[11px]">{p.name}</b>
                <small className="block truncate text-[9px] text-ink/55">{p.tagline}</small>
              </div>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold ${
                  selected ? 'bg-moss text-white' : 'bg-paper text-ink/55'
                }`}
              >
                {selected ? 'Selected' : 'Choose'}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
