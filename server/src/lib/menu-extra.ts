import type { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';

export interface DishTranslation {
  name?: string;
  description?: string;
}

export interface MenuExtra {
  sortOrder: number;
  translations: {
    hi?: DishTranslation;
    kn?: DishTranslation;
  };
}

export async function getMenuExtraMap(restaurantId: string): Promise<Map<string, MenuExtra>> {
  const map = new Map<string, MenuExtra>();
  try {
    const raw = (await prisma.$runCommandRaw({
      find: 'MenuItem',
      filter: { restaurantId: { $oid: restaurantId } },
      projection: { sortOrder: 1, translations: 1 },
    })) as { cursor?: { firstBatch?: Array<Record<string, unknown> & { _id?: { $oid?: string } }> } };
    for (const doc of raw?.cursor?.firstBatch || []) {
      const id = doc._id?.$oid;
      if (!id) continue;
      const tr = (doc.translations && typeof doc.translations === 'object' ? doc.translations : {}) as MenuExtra['translations'];
      map.set(id, {
        sortOrder: typeof doc.sortOrder === 'number' ? doc.sortOrder : 9999,
        translations: {
          ...(tr.hi ? { hi: { name: String(tr.hi.name || ''), description: String(tr.hi.description || '') } } : {}),
          ...(tr.kn ? { kn: { name: String(tr.kn.name || ''), description: String(tr.kn.description || '') } } : {}),
        },
      });
    }
  } catch {
    // ignore
  }
  return map;
}

export async function setMenuExtra(id: string, patch: Partial<MenuExtra>): Promise<void> {
  const payload = JSON.parse(JSON.stringify(patch)) as Prisma.InputJsonObject;
  if (Object.keys(payload).length === 0) return;
  await prisma.$runCommandRaw({
    update: 'MenuItem',
    updates: [{ q: { _id: { $oid: id } }, u: { $set: payload } }],
  });
}
