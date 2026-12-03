import { prisma } from './prisma.js';

export type WebsitePattern = 'fine-dining' | 'modern-bistro' | 'warm-cafe' | 'vibrant-spice';

export const WEBSITE_PATTERNS: WebsitePattern[] = [
  'fine-dining',
  'modern-bistro',
  'warm-cafe',
  'vibrant-spice',
];

export interface WebsiteGalleryImage {
  id: string;
  url: string;
  caption: string;
}

export type CustomSectionLayout = 'banner' | 'split' | 'cards';

export interface CustomWebsiteSection {
  id: string;
  enabled: boolean;
  layout: CustomSectionLayout;
  eyebrow: string;
  title: string;
  body: string;
  ctaLabel: string;
  ctaUrl: string;
  items: string[];
}

export const DEFAULT_SECTION_ORDER = [
  'highlights',
  'about',
  'menu',
  'booking',
  'gallery',
  'reviews',
] as const;

export interface WebsiteConfig {
  enabled: boolean;
  pattern: WebsitePattern;
  googleLink: string;
  tagline: string;
  cuisineType: string;
  priceRange: string;
  highlights: string[];
  sectionOrder: string[];
  customSections: CustomWebsiteSection[];
  heroTitle: string;
  heroSubtitle: string;
  heroImageUrl: string;
  aboutTitle: string;
  aboutText: string;
  showMenuSection: boolean;
  featuredCategories: string[];
  showBookingSection: boolean;
  showGallerySection: boolean;
  galleryImages: WebsiteGalleryImage[];
  showReviewsSection: boolean;
  footerAddress: string;
  footerPhone: string;
  footerEmail: string;
  footerHours: string;
  footerNote: string;
  instagramUrl: string;
  facebookUrl: string;
}

export function sanitizeHttpUrl(value: unknown): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

export function defaultWebsiteConfig(
  restaurantName = 'Our Restaurant',
  overrides: Partial<WebsiteConfig> = {},
): WebsiteConfig {
  return {
    enabled: false,
    pattern: 'fine-dining',
    googleLink: '',
    tagline: 'Crafted fresh daily',
    cuisineType: 'Signature Kitchen & Dining',
    priceRange: '₹₹ · Dine-in & Reservations',
    highlights: [
      'Freshly prepared to order',
      'Warm table-side hospitality',
      'Instant online table booking',
      'Live kitchen-to-table service',
    ],
    sectionOrder: [...DEFAULT_SECTION_ORDER],
    customSections: [],
    heroTitle: restaurantName,
    heroSubtitle: 'Freshly prepared dishes, warm hospitality, and effortless table dining.',
    heroImageUrl: '',
    aboutTitle: 'Our Story',
    aboutText: `Welcome to ${restaurantName}. Every dish is crafted to order using fresh ingredients and served straight from our kitchen to your table.`,
    showMenuSection: true,
    featuredCategories: [],
    showBookingSection: true,
    showGallerySection: true,
    galleryImages: [],
    showReviewsSection: true,
    footerAddress: '',
    footerPhone: '',
    footerEmail: '',
    footerHours: 'Mon–Sun · 11:00 AM – 11:00 PM',
    footerNote: `© ${new Date().getFullYear()} ${restaurantName}. All rights reserved.`,
    instagramUrl: '',
    facebookUrl: '',
    ...overrides,
  };
}

export async function getRestaurantWebsiteConfig(
  restaurantId: string,
  restaurantName = 'Our Restaurant',
): Promise<WebsiteConfig> {
  try {
    const raw = (await prisma.$runCommandRaw({
      find: 'Restaurant',
      filter: { _id: { $oid: restaurantId } },
      projection: { 'settings.website': 1 },
      limit: 1,
    })) as { cursor?: { firstBatch?: Array<{ settings?: { website?: Partial<WebsiteConfig> } }> } };
    const stored = raw?.cursor?.firstBatch?.[0]?.settings?.website;
    if (stored && typeof stored === 'object') {
      return defaultWebsiteConfig(restaurantName, stored);
    }
  } catch {
    // Fall back to default
  }
  return defaultWebsiteConfig(restaurantName);
}

export async function saveRestaurantWebsiteConfig(
  restaurantId: string,
  config: WebsiteConfig,
): Promise<void> {
  await prisma.$runCommandRaw({
    update: 'Restaurant',
    updates: [
      {
        q: { _id: { $oid: restaurantId } },
        u: { $set: { 'settings.website': JSON.parse(JSON.stringify(config)) } },
      },
    ],
  });
}
