import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { recordAudit } from '../lib/audit.js';
import { isValidObjectId, param, withMongoId, withMongoIds } from '../lib/serializers.js';
import { validateBody } from '../lib/validate.js';
import { requireAnyModulePermission, requireModulePermission } from '../lib/staff-permissions.js';
import { requireRoles } from '../middleware/auth.js';

const router = Router();

const createIngredientSchema = z.object({
  name: z.string().trim().min(1).max(80),
  unit: z.enum(['g', 'kg', 'ml', 'l', 'pcs']).default('g'),
  stock: z.number().min(0).default(0),
  lowStockThreshold: z.number().min(0).default(10),
  costPerUnit: z.number().min(0).default(0),
  supplier: z.string().trim().max(120).optional().default(''),
});

const updateIngredientSchema = createIngredientSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'Provide at least one field to update.' },
);

async function getSupplierMap(restaurantId: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const raw = (await prisma.$runCommandRaw({
      find: 'Ingredient',
      filter: { restaurantId: { $oid: restaurantId } },
      projection: { supplier: 1 },
    })) as { cursor?: { firstBatch?: Array<{ _id?: { $oid?: string }; supplier?: unknown }> } };
    for (const doc of raw?.cursor?.firstBatch || []) {
      const id = doc._id?.$oid;
      if (id && typeof doc.supplier === 'string') map.set(id, doc.supplier);
    }
  } catch {
    // ignore
  }
  return map;
}

async function setIngredientSupplier(id: string, supplier: string): Promise<void> {
  await prisma.$runCommandRaw({
    update: 'Ingredient',
    updates: [{ q: { _id: { $oid: id } }, u: { $set: { supplier } } }],
  });
}

router.get('/', requireAnyModulePermission(['Inventory', 'Menu', 'Overview']), asyncRoute(async (req, res) => {
  const [ingredients, supplierMap] = await Promise.all([
    prisma.ingredient.findMany({
      where: { restaurantId: req.auth!.restaurantId },
      orderBy: { name: 'asc' },
    }),
    getSupplierMap(req.auth!.restaurantId),
  ]);
  return res.json({
    ingredients: withMongoIds(ingredients).map((item) => ({
      ...item,
      supplier: supplierMap.get(item._id) || '',
      lowStock: item.stock <= item.lowStockThreshold,
    })),
  });
}));

router.post(
  '/',
  requireModulePermission('Inventory'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(createIngredientSchema),
  asyncRoute(async (req, res) => {
    const { supplier = '', ...prismaData } = req.body as z.infer<typeof createIngredientSchema>;
    const ingredient = await prisma.ingredient.create({
      data: { ...prismaData, restaurantId: req.auth!.restaurantId },
    });
    if (supplier) await setIngredientSupplier(ingredient.id, supplier);
    await recordAudit({
      restaurantId: req.auth!.restaurantId,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: 'inventory.created',
      targetType: 'Ingredient',
      targetId: ingredient.id,
      details: `${ingredient.name}: initial stock ${ingredient.stock} ${ingredient.unit}${supplier ? ` · Supplier: ${supplier}` : ''}`,
    });
    return res.status(201).json({
      ingredient: {
        ...withMongoId(ingredient),
        supplier,
        lowStock: ingredient.stock <= ingredient.lowStockThreshold,
      },
    });
  }),
);

router.patch(
  '/:id',
  requireModulePermission('Inventory'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'kitchen'),
  validateBody(updateIngredientSchema),
  asyncRoute(async (req, res) => {
    const id = param(req.params.id);
    if (!isValidObjectId(id)) return res.status(404).json({ error: 'Ingredient not found.' });
    const existing = await prisma.ingredient.findFirst({
      where: { id, restaurantId: req.auth!.restaurantId },
    });
    if (!existing) return res.status(404).json({ error: 'Ingredient not found.' });

    const { supplier, ...prismaData } = req.body as z.infer<typeof updateIngredientSchema>;
    const ingredient = Object.keys(prismaData).length > 0
      ? await prisma.ingredient.update({ where: { id: existing.id }, data: prismaData })
      : existing;
    if (supplier !== undefined) await setIngredientSupplier(ingredient.id, supplier);
    const currentSupplier = supplier !== undefined
      ? supplier
      : (await getSupplierMap(req.auth!.restaurantId)).get(ingredient.id) || '';
    const delta = ingredient.stock - existing.stock;
    const deltaLabel = delta > 0 ? ` (+${delta})` : delta < 0 ? ` (${delta})` : '';

    await recordAudit({
      restaurantId: req.auth!.restaurantId,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: 'inventory.updated',
      targetType: 'Ingredient',
      targetId: ingredient.id,
      details: `${ingredient.name}: stock ${existing.stock} -> ${ingredient.stock} ${ingredient.unit}${deltaLabel}${currentSupplier ? ` · Supplier: ${currentSupplier}` : ''}`,
    });

    return res.json({
      ingredient: {
        ...withMongoId(ingredient),
        supplier: currentSupplier,
        lowStock: ingredient.stock <= ingredient.lowStockThreshold,
      },
    });
  }),
);

router.get('/:id/audits', requireModulePermission('Inventory'), asyncRoute(async (req, res) => {
  const id = param(req.params.id);
  if (!isValidObjectId(id)) return res.status(404).json({ error: 'Ingredient not found.' });
  const audits = await prisma.auditLog.findMany({
    where: {
      restaurantId: req.auth!.restaurantId,
      targetType: 'Ingredient',
      targetId: id,
    },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });
  return res.json({ audits: withMongoIds(audits) });
}));

router.delete(
  '/:id',
  requireModulePermission('Inventory'),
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
