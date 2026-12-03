import { Router } from 'express';
import multer from 'multer';
import { fileTypeFromBuffer } from 'file-type';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { recordAudit } from '../lib/audit.js';
import { isValidObjectId, param, withMongoId, withMongoIds } from '../lib/serializers.js';
import { validateBody } from '../lib/validate.js';
import { requireAnyModulePermission, requireModulePermission } from '../lib/staff-permissions.js';
import { requireRoles } from '../middleware/auth.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

const createIngredientSchema = z.object({
  name: z.string().trim().min(1).max(80),
  unit: z.enum(['g', 'kg', 'ml', 'l', 'pcs']).default('g'),
  stock: z.number().min(0).default(0),
  lowStockThreshold: z.number().min(0).default(10),
  costPerUnit: z.number().min(0).default(0),
  supplier: z.string().trim().max(120).optional().default(''),
  barcode: z.string().trim().max(80).optional().default(''),
});

const updateIngredientSchema = createIngredientSchema.partial().refine(
  (data) => Object.keys(data).length > 0,
  { message: 'Provide at least one field to update.' },
);

const batchReceiveSchema = z.object({
  items: z.array(z.object({
    ingredientId: z.string().trim().optional(),
    name: z.string().trim().min(1).max(80),
    unit: z.enum(['g', 'kg', 'ml', 'l', 'pcs']).default('pcs'),
    quantity: z.coerce.number().positive(),
    costPerUnit: z.coerce.number().min(0).optional(),
    supplier: z.string().trim().max(120).optional(),
    barcode: z.string().trim().max(80).optional(),
    lowStockThreshold: z.coerce.number().min(0).optional(),
  })).min(1).max(100),
});

async function getInventoryExtraMap(restaurantId: string): Promise<Map<string, { supplier: string; barcode: string }>> {
  const map = new Map<string, { supplier: string; barcode: string }>();
  try {
    const raw = (await prisma.$runCommandRaw({
      find: 'Ingredient',
      filter: { restaurantId: { $oid: restaurantId } },
      projection: { supplier: 1, barcode: 1 },
    })) as { cursor?: { firstBatch?: Array<{ _id?: { $oid?: string }; supplier?: unknown; barcode?: unknown }> } };
    for (const doc of raw?.cursor?.firstBatch || []) {
      const id = doc._id?.$oid;
      if (id) {
        map.set(id, {
          supplier: typeof doc.supplier === 'string' ? doc.supplier : '',
          barcode: typeof doc.barcode === 'string' ? doc.barcode : '',
        });
      }
    }
  } catch {
    // ignore
  }
  return map;
}

async function setInventoryExtra(id: string, patch: { supplier?: string; barcode?: string }): Promise<void> {
  const fields: Record<string, string> = {};
  if (patch.supplier !== undefined) fields.supplier = patch.supplier;
  if (patch.barcode !== undefined) fields.barcode = patch.barcode;
  if (Object.keys(fields).length === 0) return;
  await prisma.$runCommandRaw({
    update: 'Ingredient',
    updates: [{ q: { _id: { $oid: id } }, u: { $set: fields } }],
  });
}

router.get('/', requireAnyModulePermission(['Inventory', 'Menu', 'Overview']), asyncRoute(async (req, res) => {
  const [ingredients, extraMap] = await Promise.all([
    prisma.ingredient.findMany({
      where: { restaurantId: req.auth!.restaurantId },
      orderBy: { name: 'asc' },
    }),
    getInventoryExtraMap(req.auth!.restaurantId),
  ]);
  return res.json({
    ingredients: withMongoIds(ingredients).map((item) => {
      const extra = extraMap.get(item._id) || { supplier: '', barcode: '' };
      return {
        ...item,
        supplier: extra.supplier,
        barcode: extra.barcode,
        lowStock: item.stock <= item.lowStockThreshold,
      };
    }),
  });
}));

router.post(
  '/',
  requireModulePermission('Inventory'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(createIngredientSchema),
  asyncRoute(async (req, res) => {
    const { supplier = '', barcode = '', ...prismaData } = req.body as z.infer<typeof createIngredientSchema>;
    const ingredient = await prisma.ingredient.create({
      data: { ...prismaData, restaurantId: req.auth!.restaurantId },
    });
    if (supplier || barcode) await setInventoryExtra(ingredient.id, { supplier, barcode });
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
        barcode,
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

    const { supplier, barcode, ...prismaData } = req.body as z.infer<typeof updateIngredientSchema>;
    const ingredient = Object.keys(prismaData).length > 0
      ? await prisma.ingredient.update({ where: { id: existing.id }, data: prismaData })
      : existing;
    if (supplier !== undefined || barcode !== undefined) {
      await setInventoryExtra(ingredient.id, { supplier, barcode });
    }
    const prevExtra = (await getInventoryExtraMap(req.auth!.restaurantId)).get(ingredient.id) || { supplier: '', barcode: '' };
    const currentSupplier = supplier !== undefined ? supplier : prevExtra.supplier;
    const currentBarcode = barcode !== undefined ? barcode : prevExtra.barcode;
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
        barcode: currentBarcode,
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

router.post(
  '/batch-receive',
  requireModulePermission('Inventory'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'kitchen'),
  validateBody(batchReceiveSchema),
  asyncRoute(async (req, res) => {
    const { items } = req.body as z.infer<typeof batchReceiveSchema>;
    const restaurantId = req.auth!.restaurantId;
    const [existingList, extraMap] = await Promise.all([
      prisma.ingredient.findMany({ where: { restaurantId } }),
      getInventoryExtraMap(restaurantId),
    ]);

    const byId = new Map(existingList.map((i) => [i.id, i]));
    const byName = new Map(existingList.map((i) => [i.name.toLowerCase(), i]));
    const byBarcode = new Map<string, typeof existingList[number]>();
    for (const item of existingList) {
      const code = extraMap.get(item.id)?.barcode;
      if (code) byBarcode.set(code.toLowerCase(), item);
    }

    let updatedCount = 0;
    let createdCount = 0;

    for (const row of items) {
      const match =
        (row.ingredientId && isValidObjectId(row.ingredientId) ? byId.get(row.ingredientId) : undefined) ||
        (row.barcode ? byBarcode.get(row.barcode.toLowerCase()) : undefined) ||
        byName.get(row.name.toLowerCase());

      if (match) {
        const nextStock = Number((match.stock + row.quantity).toFixed(3));
        const updated = await prisma.ingredient.update({
          where: { id: match.id },
          data: {
            stock: nextStock,
            ...(row.costPerUnit !== undefined && row.costPerUnit >= 0 ? { costPerUnit: row.costPerUnit } : {}),
          },
        });
        if (row.supplier || row.barcode) {
          await setInventoryExtra(match.id, {
            ...(row.supplier ? { supplier: row.supplier } : {}),
            ...(row.barcode ? { barcode: row.barcode } : {}),
          });
        }
        byId.set(updated.id, updated);
        updatedCount += 1;
      } else {
        const created = await prisma.ingredient.create({
          data: {
            restaurantId,
            name: row.name,
            unit: row.unit,
            stock: Number(row.quantity.toFixed(3)),
            lowStockThreshold: row.lowStockThreshold ?? Math.max(1, Math.round(row.quantity * 0.2)),
            costPerUnit: row.costPerUnit ?? 0,
          },
        });
        if (row.supplier || row.barcode) {
          await setInventoryExtra(created.id, {
            supplier: row.supplier || '',
            barcode: row.barcode || '',
          });
        }
        byId.set(created.id, created);
        byName.set(created.name.toLowerCase(), created);
        if (row.barcode) byBarcode.set(row.barcode.toLowerCase(), created);
        createdCount += 1;
      }
    }

    await recordAudit({
      restaurantId,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: 'inventory.batch_received',
      targetType: 'Ingredient',
      targetId: restaurantId,
      details: `Batch received ${items.length} line(s): ${updatedCount} updated, ${createdCount} created`,
    });

    const [fresh, freshExtra] = await Promise.all([
      prisma.ingredient.findMany({ where: { restaurantId }, orderBy: { name: 'asc' } }),
      getInventoryExtraMap(restaurantId),
    ]);
    return res.json({
      updatedCount,
      createdCount,
      ingredients: withMongoIds(fresh).map((item) => {
        const extra = freshExtra.get(item._id) || { supplier: '', barcode: '' };
        return { ...item, supplier: extra.supplier, barcode: extra.barcode, lowStock: item.stock <= item.lowStockThreshold };
      }),
    });
  }),
);

router.post(
  '/parse-bill',
  requireModulePermission('Inventory'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'kitchen'),
  upload.single('bill'),
  asyncRoute(async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'Upload a bill/invoice photo (JPEG, PNG or WebP).' });
    const detected = await fileTypeFromBuffer(req.file.buffer);
    if (!detected || !['image/jpeg', 'image/png', 'image/webp'].includes(detected.mime)) {
      return res.status(415).json({ error: 'Only JPEG, PNG and WebP images are supported.' });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return res.json({
        aiPowered: false,
        items: [],
        notice: 'Bill photo AI extraction requires GEMINI_API_KEY in server/.env. You can still scan barcodes or paste/import CSV lines below.',
      });
    }

    const prompt =
      'Extract all purchased food/kitchen inventory line items from this supplier invoice or delivery bill. ' +
      'Return ONLY a JSON array of objects with keys: name (string), quantity (number), unit (one of: g, kg, ml, l, pcs), costPerUnit (number, unit price in INR or 0 if unclear), supplier (string, vendor name if visible or empty).';

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inline_data: { mime_type: detected.mime, data: req.file.buffer.toString('base64') } },
              ],
            },
          ],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      },
    );

    if (!geminiRes.ok) {
      return res.status(502).json({ error: 'Could not extract items from bill photo. Try pasting lines or CSV instead.' });
    }

    const data = (await geminiRes.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
    let parsed: unknown = [];
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = [];
    }
    const validUnits = new Set(['g', 'kg', 'ml', 'l', 'pcs']);
    const items = Array.isArray(parsed)
      ? parsed
          .map((r: Record<string, unknown>) => ({
            name: String(r.name || '').trim().slice(0, 80),
            quantity: Math.max(0.01, Number(r.quantity) || 1),
            unit: validUnits.has(String(r.unit || '').toLowerCase()) ? String(r.unit).toLowerCase() : 'pcs',
            costPerUnit: Math.max(0, Number(r.costPerUnit) || 0),
            supplier: String(r.supplier || '').trim().slice(0, 120),
          }))
          .filter((r) => r.name)
      : [];

    return res.json({ aiPowered: true, items });
  }),
);

export default router;
