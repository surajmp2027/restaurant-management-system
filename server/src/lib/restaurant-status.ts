import type { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';

export interface PromoRule {
  code: string;
  discountPct: number;
  minOrder: number;
  label: string;
}

export interface RestaurantExtra {
  orderingPaused: boolean;
  gstin: string;
  fssaiNumber: string;
  address: string;
  promos: PromoRule[];
}

export const DEFAULT_RESTAURANT_EXTRA: RestaurantExtra = {
  orderingPaused: false,
  gstin: '',
  fssaiNumber: '',
  address: '',
  promos: [],
};

export async function getRestaurantExtra(restaurantId: string): Promise<RestaurantExtra> {
  try {
    const raw = (await prisma.$runCommandRaw({
      find: 'RestaurantExtra',
      filter: { restaurantId },
      limit: 1,
    })) as { cursor?: { firstBatch?: Array<Partial<RestaurantExtra>> } };
    const doc = raw.cursor?.firstBatch?.[0];
    if (!doc) return { ...DEFAULT_RESTAURANT_EXTRA };
    return {
      orderingPaused: Boolean(doc.orderingPaused),
      gstin: typeof doc.gstin === 'string' ? doc.gstin : '',
      fssaiNumber: typeof doc.fssaiNumber === 'string' ? doc.fssaiNumber : '',
      address: typeof doc.address === 'string' ? doc.address : '',
      promos: Array.isArray(doc.promos) ? doc.promos : [],
    };
  } catch {
    return { ...DEFAULT_RESTAURANT_EXTRA };
  }
}

export async function setRestaurantExtra(
  restaurantId: string,
  patch: Partial<RestaurantExtra>,
): Promise<RestaurantExtra> {
  const payload = JSON.parse(
    JSON.stringify({ restaurantId, ...patch, updatedAt: new Date().toISOString() }),
  ) as Prisma.InputJsonObject;
  await prisma.$runCommandRaw({
    update: 'RestaurantExtra',
    updates: [
      {
        q: { restaurantId },
        u: { $set: payload },
        upsert: true,
      },
    ],
  });
  return getRestaurantExtra(restaurantId);
}

export async function getOrderingPaused(restaurantId: string): Promise<boolean> {
  return (await getRestaurantExtra(restaurantId)).orderingPaused;
}

export async function setOrderingPaused(restaurantId: string, orderingPaused: boolean): Promise<boolean> {
  const next = await setRestaurantExtra(restaurantId, { orderingPaused: Boolean(orderingPaused) });
  return next.orderingPaused;
}

/**
 * Adds kitchen surge minutes when active open tickets exceed rush thresholds.
 */
export function computeSurgeMinutes(baseMinutes: number, activeOpenTickets: number): number {
  const base = Math.max(5, Number(baseMinutes) || 12);
  if (activeOpenTickets >= 15) return base + 10;
  if (activeOpenTickets >= 8) return base + 5;
  return base;
}

export function applyPromoCode(
  subtotal: number,
  promoCode: string | undefined,
  promos: PromoRule[],
): { discount: number; appliedCode: string } {
  const clean = String(promoCode || '').trim().toUpperCase();
  if (!clean || !Array.isArray(promos)) return { discount: 0, appliedCode: '' };
  const rule = promos.find((p) => p.code.toUpperCase() === clean);
  if (!rule || subtotal < (Number(rule.minOrder) || 0)) return { discount: 0, appliedCode: '' };
  const pct = Math.max(0, Math.min(80, Number(rule.discountPct) || 0));
  return { discount: Math.round((subtotal * pct) / 100), appliedCode: rule.code.toUpperCase() };
}
