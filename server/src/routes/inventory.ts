import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { recordAudit } from '../lib/audit.js';
import { isValidObjectId, param, withMongoId, withMongoIds } from '../lib/serializers.js';
import { validateBody } from '../lib/validate.js';
import { requireRoles } from '../middleware/auth.js';

const router = Router();

const createIngredientSchema = z.object({
  name: z.string().trim().min(1).max(80),
  unit: z.enum(['g', 'kg', 'ml', 'l', 'pcs']).default('g'),
  stock: z.number().min(0).default(0),
  lowStockThreshold: z.number().min(0).default(10),
  costPerUnit: z.number().min(0).default(0),
});

const updateIngredientSchema = createIngredientSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'Provide at least one field to update.' },
);

router.get('/', asyncRoute(async (req, res) => {
  const ingredients = await prisma.ingredient.findMany({
    where: { restaurantId: req.auth!.restaurantId },
    orderBy: { name: 'asc' },
  });
  return res.json({
    ingredients: withMongoIds(ingredients).map((item) => ({
      ...item,
      lowStock: item.stock <= item.lowStockThreshold,
    })),
  });
}));

router.post(
  '/',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(createIngredientSchema),
  asyncRoute(async (req, res) => {
    const ingredient = await prisma.ingredient.create({
      data: { ...req.body, restaurantId: req.auth!.restaurantId },
    });
    return res.status(201).json({
      ingredient: { ...withMongoId(ingredient), lowStock: ingredient.stock <= ingredient.lowStockThreshold },
    });
  }),
);

router.patch(
  '/:id',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'kitchen'),
  validateBody(updateIngredientSchema),
  asyncRoute(async (req, res) => {
    const id = param(req.params.id);
    if (!isValidObjectId(id)) return res.status(404).json({ error: 'Ingredient not found.' });
    const existing = await prisma.ingredient.findFirst({
      where: { id, restaurantId: req.auth!.restaurantId },
    });
    if (!existing) return res.status(404).json({ error: 'Ingredient not found.' });

    const ingredient = await prisma.ingredient.update({
      where: { id: existing.id },
      data: req.body,
    });

    await recordAudit({
      restaurantId: req.auth!.restaurantId,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: 'inventory.updated',
      targetType: 'Ingredient',
      targetId: ingredient.id,
      details: `${ingredient.name}: stock ${existing.stock} -> ${ingredient.stock} ${ingredient.unit}`,
    });

    return res.json({
      ingredient: { ...withMongoId(ingredient), lowStock: ingredient.stock <= ingredient.lowStockThreshold },
    });
  }),
);

router.delete(
  '/:id',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  asyncRoute(async (req, res) => {
    const id = param(req.params.id);
    if (!isValidObjectId(id)) return res.status(404).json({ error: 'Ingredient not found.' });
    const existing = await prisma.ingredient.findFirst({
      where: { id, restaurantId: req.auth!.restaurantId },
    });
    if (!existing) return res.status(404).json({ error: 'Ingredient not found.' });

    await prisma.ingredient.delete({ where: { id: existing.id } });
    return res.json({ ok: true });
  }),
);

export default router;
