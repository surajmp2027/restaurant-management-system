import { Router } from 'express';
import type { Server as SocketServer } from 'socket.io';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { isValidObjectId, param, withMongoId, withMongoIds } from '../lib/serializers.js';
import { getMenuExtraMap, setMenuExtra } from '../lib/menu-extra.js';
import { validateBody } from '../lib/validate.js';
import { requireModulePermission } from '../lib/staff-permissions.js';
import { requireRoles } from '../middleware/auth.js';
import { publicMenuRoom, restaurantRoom } from '../realtime/socket.js';

const router = Router();

const menuOptionSchema = z.object({
  name: z.string().trim().min(1).max(60),
  choices: z.array(z.object({
    name: z.string().trim().min(1).max(60),
    priceDelta: z.number().default(0),
  })),
});

const recipeItemSchema = z.object({
  ingredientId: z.string().refine(isValidObjectId),
  ingredientName: z.string().trim().min(1),
  quantity: z.number().positive(),
  unit: z.string().trim().min(1),
});

const createMenuSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(500).default(''),
  category: z.string().trim().min(1).max(60),
  price: z.coerce.number().min(0),
  happyHourPrice: z.coerce.number().min(0).nullable().optional(),
  availableFrom: z.string().max(5).default(''),
  availableTo: z.string().max(5).default(''),
  isCombo: z.boolean().default(false),
  prepMinutes: z.coerce.number().int().min(1).max(120).default(12),
  dietary: z.array(z.string()).default([]),
  allergens: z.array(z.string()).default([]),
  spiceLevel: z.enum(['none', 'mild', 'medium', 'hot']).default('none'),
  portion: z.string().max(60).default(''),
  options: z.array(menuOptionSchema).default([]),
  recipe: z.array(recipeItemSchema).default([]),
  pairedItemIds: z.array(z.string()).default([]),
  isAvailable: z.boolean().default(true),
  station: z.string().trim().min(1).max(40).default('hot-line'),
  translations: z.object({
    hi: z.object({ name: z.string().max(120).optional(), description: z.string().max(500).optional() }).optional(),
    kn: z.object({ name: z.string().max(120).optional(), description: z.string().max(500).optional() }).optional(),
  }).optional(),
});

const updateMenuSchema = createMenuSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'Provide at least one editable menu field.' },
);

const DEFAULT_CATEGORIES = ['Small plates', 'Mains', 'Desserts', 'Drinks'];

async function getRestaurantCategories(restaurantId: string, itemCategories: string[] = []): Promise<string[]> {
  try {
    const raw = await prisma.$runCommandRaw({
      find: 'Restaurant',
      filter: { _id: { $oid: restaurantId } },
      projection: { 'settings.menuCategories': 1 },
      limit: 1,
    }) as { cursor?: { firstBatch?: Array<{ settings?: { menuCategories?: unknown } }> } };
    const stored = raw?.cursor?.firstBatch?.[0]?.settings?.menuCategories;
    if (Array.isArray(stored) && stored.length > 0) {
      const clean = stored.map((c) => String(c).trim()).filter(Boolean);
      const merged = [...clean];
      for (const cat of itemCategories) {
        if (cat && !merged.some((m) => m.toLowerCase() === cat.toLowerCase())) merged.push(cat);
      }
      return merged;
    }
  } catch {
    // Fall back to defaults + existing item categories
  }
  const merged = [...DEFAULT_CATEGORIES];
  for (const cat of itemCategories) {
    if (cat && !merged.some((m) => m.toLowerCase() === cat.toLowerCase())) merged.push(cat);
  }
  return merged;
}

async function saveRestaurantCategories(restaurantId: string, categories: string[]): Promise<void> {
  await prisma.$runCommandRaw({
    update: 'Restaurant',
    updates: [
      {
        q: { _id: { $oid: restaurantId } },
        u: { $set: { 'settings.menuCategories': categories } },
      },
    ],
  });
}

const DEFAULT_STATIONS = ['hot-line', 'grill', 'bar', 'dessert'];

async function getRestaurantStations(restaurantId: string, itemStations: string[] = []): Promise<string[]> {
  try {
    const raw = await prisma.$runCommandRaw({
      find: 'Restaurant',
      filter: { _id: { $oid: restaurantId } },
      projection: { 'settings.kitchenStations': 1 },
      limit: 1,
    }) as { cursor?: { firstBatch?: Array<{ settings?: { kitchenStations?: unknown } }> } };
    const stored = raw?.cursor?.firstBatch?.[0]?.settings?.kitchenStations;
    if (Array.isArray(stored) && stored.length > 0) {
      const clean = stored.map((s) => String(s).trim().toLowerCase()).filter(Boolean);
      const merged = [...clean];
      for (const st of itemStations) {
        const lower = st.trim().toLowerCase();
        if (lower && !merged.includes(lower)) merged.push(lower);
      }
      return merged;
    }
  } catch {
    // Fall back to defaults
  }
  const merged = [...DEFAULT_STATIONS];
  for (const st of itemStations) {
    const lower = st.trim().toLowerCase();
    if (lower && !merged.includes(lower)) merged.push(lower);
  }
  return merged;
}

async function saveRestaurantStations(restaurantId: string, stations: string[]): Promise<void> {
  await prisma.$runCommandRaw({
    update: 'Restaurant',
    updates: [
      {
        q: { _id: { $oid: restaurantId } },
        u: { $set: { 'settings.kitchenStations': stations } },
      },
    ],
  });
}

router.get('/', asyncRoute(async (req, res) => {
  const [items, extraMap] = await Promise.all([
    prisma.menuItem.findMany({
      where: { restaurantId: req.auth!.restaurantId },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    }),
    getMenuExtraMap(req.auth!.restaurantId),
  ]);
  const [categories, stations] = await Promise.all([
    getRestaurantCategories(req.auth!.restaurantId, items.map((i) => i.category)),
    getRestaurantStations(req.auth!.restaurantId, items.map((i) => i.station)),
  ]);
  const enriched = withMongoIds(items)
    .map((item) => {
      const ext = extraMap.get(item._id);
      return {
        ...item,
        sortOrder: ext?.sortOrder ?? 9999,
        translations: ext?.translations || {},
      };
    })
    .sort((a, b) => a.sortOrder - b.sortOrder);
  return res.json({ items: enriched, categories, stations });
}));

const stationCreateSchema = z.object({ name: z.string().trim().min(1).max(40) });
const stationRenameSchema = z.object({ oldName: z.string().trim().min(1).max(40), newName: z.string().trim().min(1).max(40) });

router.post(
  '/stations',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(stationCreateSchema),
  asyncRoute(async (req, res) => {
    const restaurantId = req.auth!.restaurantId;
    const name = String(req.body.name).trim().toLowerCase();
    const items = await prisma.menuItem.findMany({ where: { restaurantId }, select: { station: true } });
    const current = await getRestaurantStations(restaurantId, items.map((i) => i.station));
    if (current.includes(name)) return res.status(409).json({ error: 'This station already exists.' });
    const next = [...current, name];
    await saveRestaurantStations(restaurantId, next);
    return res.status(201).json({ stations: next });
  }),
);

router.patch(
  '/stations',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(stationRenameSchema),
  asyncRoute(async (req, res) => {
    const restaurantId = req.auth!.restaurantId;
    const oldName = String(req.body.oldName).trim().toLowerCase();
    const newName = String(req.body.newName).trim().toLowerCase();
    const items = await prisma.menuItem.findMany({ where: { restaurantId }, select: { station: true } });
    const current = await getRestaurantStations(restaurantId, items.map((i) => i.station));
    const idx = current.indexOf(oldName);
    if (idx === -1) return res.status(404).json({ error: 'Station not found.' });
    if (current.some((s, i) => i !== idx && s === newName)) {
      return res.status(409).json({ error: 'A station with that name already exists.' });
    }
    const next = current.map((s, i) => (i === idx ? newName : s));
    await saveRestaurantStations(restaurantId, next);
    await prisma.menuItem.updateMany({ where: { restaurantId, station: oldName }, data: { station: newName } });
    return res.json({ stations: next });
  }),
);

router.delete(
  '/stations',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(stationCreateSchema),
  asyncRoute(async (req, res) => {
    const restaurantId = req.auth!.restaurantId;
    const name = String(req.body.name).trim().toLowerCase();
    const items = await prisma.menuItem.findMany({ where: { restaurantId }, select: { station: true } });
    const current = await getRestaurantStations(restaurantId, items.map((i) => i.station));
    if (!current.includes(name)) return res.status(404).json({ error: 'Station not found.' });
    const next = current.filter((s) => s !== name);
    if (next.length === 0) return res.status(400).json({ error: 'Keep at least one kitchen station.' });
    await saveRestaurantStations(restaurantId, next);
    await prisma.menuItem.updateMany({ where: { restaurantId, station: name }, data: { station: next[0] } });
    return res.json({ stations: next });
  }),
);

const categoryCreateSchema = z.object({
  name: z.string().trim().min(1).max(60),
});

const categoryRenameSchema = z.object({
  oldName: z.string().trim().min(1).max(60),
  newName: z.string().trim().min(1).max(60),
});

router.post(
  '/categories',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(categoryCreateSchema),
  asyncRoute(async (req, res) => {
    const restaurantId = req.auth!.restaurantId;
    const { name } = req.body as { name: string };
    const items = await prisma.menuItem.findMany({ where: { restaurantId }, select: { category: true } });
    const current = await getRestaurantCategories(restaurantId, items.map((i) => i.category));
    if (current.some((c) => c.toLowerCase() === name.toLowerCase())) {
      return res.status(409).json({ error: 'This category already exists.' });
    }
    const next = [...current, name];
    await saveRestaurantCategories(restaurantId, next);
    return res.status(201).json({ categories: next });
  }),
);

router.patch(
  '/categories',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(categoryRenameSchema),
  asyncRoute(async (req, res) => {
    const restaurantId = req.auth!.restaurantId;
    const { oldName, newName } = req.body as { oldName: string; newName: string };
    const items = await prisma.menuItem.findMany({ where: { restaurantId }, select: { category: true } });
    const current = await getRestaurantCategories(restaurantId, items.map((i) => i.category));
    const idx = current.findIndex((c) => c.toLowerCase() === oldName.toLowerCase());
    if (idx === -1) return res.status(404).json({ error: 'Category not found.' });
    if (current.some((c, i) => i !== idx && c.toLowerCase() === newName.toLowerCase())) {
      return res.status(409).json({ error: 'A category with that name already exists.' });
    }
    const exactOld = current[idx];
    const next = current.map((c, i) => (i === idx ? newName : c));
    await saveRestaurantCategories(restaurantId, next);
    await prisma.menuItem.updateMany({
      where: { restaurantId, category: exactOld },
      data: { category: newName },
    });
    return res.json({ categories: next });
  }),
);

router.delete(
  '/categories',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(categoryCreateSchema),
  asyncRoute(async (req, res) => {
    const restaurantId = req.auth!.restaurantId;
    const { name } = req.body as { name: string };
    const items = await prisma.menuItem.findMany({ where: { restaurantId }, select: { category: true } });
    const current = await getRestaurantCategories(restaurantId, items.map((i) => i.category));
    const idx = current.findIndex((c) => c.toLowerCase() === name.toLowerCase());
    if (idx === -1) return res.status(404).json({ error: 'Category not found.' });
    const exactOld = current[idx];
    const next = current.filter((_, i) => i !== idx);
    if (next.length === 0) {
      return res.status(400).json({ error: 'Keep at least one menu category.' });
    }
    await saveRestaurantCategories(restaurantId, next);
    await prisma.menuItem.updateMany({
      where: { restaurantId, category: exactOld },
      data: { category: next[0] },
    });
    return res.json({ categories: next });
  }),
);

router.patch(
  '/reorder',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  asyncRoute(async (req, res) => {
    const restaurantId = req.auth!.restaurantId;
    const orderedIds = Array.isArray(req.body?.orderedIds) ? (req.body.orderedIds as string[]).filter(isValidObjectId) : [];
    const categoryOrder = Array.isArray(req.body?.categoryOrder) ? (req.body.categoryOrder as string[]).map((c) => String(c).trim()).filter(Boolean) : [];
    for (let i = 0; i < orderedIds.length; i += 1) {
      await setMenuExtra(orderedIds[i], { sortOrder: i });
    }
    if (categoryOrder.length > 0) {
      await saveRestaurantCategories(restaurantId, categoryOrder);
    }
    const io = req.app.get('io') as SocketServer;
    io.to(restaurantRoom(restaurantId)).to(publicMenuRoom(restaurantId)).emit('menu:updated', { reordered: true });
    return res.json({ ok: true });
  }),
);

router.post(
  '/',
  requireModulePermission('Menu'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(createMenuSchema),
  asyncRoute(async (req, res) => {
    const { translations, ...prismaBody } = req.body as z.infer<typeof createMenuSchema>;
    const item = await prisma.menuItem.create({
      data: { ...prismaBody, restaurantId: req.auth!.restaurantId },
    });
    if (translations) await setMenuExtra(item.id, { translations });
    const payload = { ...withMongoId(item), translations: translations || {} };
    (req.app.get('io') as SocketServer).to(restaurantRoom(req.auth!.restaurantId)).emit('menu:updated', payload);
    return res.status(201).json({ item: payload });
  }),
);

router.patch(
  '/:id',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff', 'kitchen'),
  validateBody(updateMenuSchema),
  asyncRoute(async (req, res) => {
    const id = param(req.params.id);
    if (!isValidObjectId(id)) return res.status(404).json({ error: 'Menu item not found.' });
    const existing = await prisma.menuItem.findFirst({
      where: { id, restaurantId: req.auth!.restaurantId },
    });
    if (!existing) return res.status(404).json({ error: 'Menu item not found.' });

    // Staff & kitchen can quick-toggle availability (86'd); full edits require manager+
    const keys = Object.keys(req.body);
    const isQuickToggle = keys.length === 1 && keys[0] === 'isAvailable';
    if (!isQuickToggle && !['hotel-superadmin', 'hotel-admin', 'admin', 'manager'].includes(req.auth!.role)) {
      return res.status(403).json({ error: 'Manager access is required to edit dish details.' });
    }

    const { translations, ...prismaBody } = req.body as z.infer<typeof updateMenuSchema>;
    const item = Object.keys(prismaBody).length > 0
      ? await prisma.menuItem.update({ where: { id: existing.id }, data: prismaBody })
      : existing;
    if (translations) await setMenuExtra(item.id, { translations });
    const extra = (await getMenuExtraMap(req.auth!.restaurantId)).get(item.id);
    const payload = { ...withMongoId(item), translations: translations || extra?.translations || {} };
    const io = req.app.get('io') as SocketServer;
    io.to(restaurantRoom(req.auth!.restaurantId)).to(publicMenuRoom(req.auth!.restaurantId)).emit('menu:updated', payload);
    return res.json({ item: payload });
  }),
);

router.delete(
  '/:id',
  requireModulePermission('Menu'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  asyncRoute(async (req, res) => {
    const id = param(req.params.id);
    if (!isValidObjectId(id)) return res.status(404).json({ error: 'Menu item not found.' });
    const existing = await prisma.menuItem.findFirst({
      where: { id, restaurantId: req.auth!.restaurantId },
      select: { id: true },
    });
    if (!existing) return res.status(404).json({ error: 'Menu item not found.' });
    await prisma.menuItem.delete({ where: { id: existing.id } });
    return res.json({ ok: true });
  }),
);

export default router;
