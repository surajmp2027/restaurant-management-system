import { Router } from 'express';
import type { Server as SocketServer } from 'socket.io';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { isValidObjectId, param, withMongoId, withMongoIds } from '../lib/serializers.js';
import { validateBody } from '../lib/validate.js';
import { requireRoles } from '../middleware/auth.js';
import { restaurantRoom } from '../realtime/socket.js';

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
});

const updateMenuSchema = createMenuSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'Provide at least one editable menu field.' },
);

router.get('/', asyncRoute(async (req, res) => {
  const items = await prisma.menuItem.findMany({
    where: { restaurantId: req.auth!.restaurantId },
    orderBy: [{ category: 'asc' }, { name: 'asc' }],
  });
  return res.json({ items: withMongoIds(items) });
}));

router.post(
  '/',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(createMenuSchema),
  asyncRoute(async (req, res) => {
    const item = await prisma.menuItem.create({
      data: { ...req.body, restaurantId: req.auth!.restaurantId },
    });
    const payload = withMongoId(item);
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

    const item = await prisma.menuItem.update({
      where: { id: existing.id },
      data: req.body,
    });
    const payload = withMongoId(item);
    const io = req.app.get('io') as SocketServer;
    io.to(restaurantRoom(req.auth!.restaurantId)).emit('menu:updated', payload);
    io.emit('menu:updated', { restaurantId: req.auth!.restaurantId, item: payload });
    return res.json({ item: payload });
  }),
);

export default router;
