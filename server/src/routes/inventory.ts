import { Router } from 'express';
import multer from 'multer';
import { fileTypeFromBuffer } from 'file-type';
import { z } from 'zod';
import type { Server as SocketServer } from 'socket.io';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { recordAudit } from '../lib/audit.js';
import { syncMenuAvailabilityFromStock } from '../lib/auto86.js';
import { computeBlindCountVariance, computePriceSpikePct, estimateDaysLeft } from '../lib/ledger.js';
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
  supplierPhone: z.string().trim().max(30).optional().default(''),
  barcode: z.string().trim().max(80).optional().default(''),
  storageZone: z.enum(['Dry Store', 'Walk-in Fridge', 'Freezer', 'Bar', 'Prep Kitchen']).optional().default('Dry Store'),
  parLevel: z.number().min(0).optional().default(0),
  expiryDate: z.string().trim().max(32).optional().default(''),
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

interface InventoryExtra {
  supplier: string;
  supplierPhone: string;
  barcode: string;
  storageZone: string;
  parLevel: number;
  expiryDate: string;
  prevCostPerUnit: number;
}

const DEFAULT_INV_EXTRA: InventoryExtra = {
  supplier: '',
  supplierPhone: '',
  barcode: '',
  storageZone: 'Dry Store',
  parLevel: 0,
  expiryDate: '',
  prevCostPerUnit: 0,
};

function isExpiringWithin48h(expiryDate: string): boolean {
  if (!expiryDate) return false;
  const ts = Date.parse(expiryDate);
  if (!Number.isFinite(ts)) return false;
  const diffMs = ts - Date.now();
  return diffMs <= 48 * 60 * 60 * 1000;
}

async function getInventoryExtraMap(restaurantId: string): Promise<Map<string, InventoryExtra>> {
  const map = new Map<string, InventoryExtra>();
  try {
    const raw = (await prisma.$runCommandRaw({
      find: 'Ingredient',
      filter: { restaurantId: { $oid: restaurantId } },
      projection: { supplier: 1, supplierPhone: 1, barcode: 1, storageZone: 1, parLevel: 1, expiryDate: 1, prevCostPerUnit: 1 },
    })) as { cursor?: { firstBatch?: Array<Record<string, unknown> & { _id?: { $oid?: string } }> } };
    for (const doc of raw?.cursor?.firstBatch || []) {
      const id = doc._id?.$oid;
      if (id) {
        map.set(id, {
          supplier: typeof doc.supplier === 'string' ? doc.supplier : '',
          supplierPhone: typeof doc.supplierPhone === 'string' ? doc.supplierPhone : '',
          barcode: typeof doc.barcode === 'string' ? doc.barcode : '',
          storageZone: typeof doc.storageZone === 'string' ? doc.storageZone : 'Dry Store',
          parLevel: typeof doc.parLevel === 'number' ? doc.parLevel : 0,
          expiryDate: typeof doc.expiryDate === 'string' ? doc.expiryDate : '',
          prevCostPerUnit: typeof doc.prevCostPerUnit === 'number' ? doc.prevCostPerUnit : 0,
        });
      }
    }
  } catch {
    // ignore
  }
  return map;
}

async function setInventoryExtra(id: string, patch: Partial<InventoryExtra>): Promise<void> {
  const fields: Record<string, string | number> = {};
  if (patch.supplier !== undefined) fields.supplier = patch.supplier;
  if (patch.supplierPhone !== undefined) fields.supplierPhone = patch.supplierPhone;
  if (patch.barcode !== undefined) fields.barcode = patch.barcode;
  if (patch.storageZone !== undefined) fields.storageZone = patch.storageZone;
  if (patch.parLevel !== undefined) fields.parLevel = patch.parLevel;
  if (patch.expiryDate !== undefined) fields.expiryDate = patch.expiryDate;
  if (patch.prevCostPerUnit !== undefined) fields.prevCostPerUnit = patch.prevCostPerUnit;
  if (Object.keys(fields).length === 0) return;
  await prisma.$runCommandRaw({
    update: 'Ingredient',
    updates: [{ q: { _id: { $oid: id } }, u: { $set: fields } }],
  });
}

router.get('/', requireAnyModulePermission(['Inventory', 'Menu', 'Overview']), asyncRoute(async (req, res) => {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [ingredients, extraMap, recentUsageLogs] = await Promise.all([
    prisma.ingredient.findMany({
      where: { restaurantId: req.auth!.restaurantId },
      orderBy: { name: 'asc' },
    }),
    getInventoryExtraMap(req.auth!.restaurantId),
    prisma.auditLog.findMany({
      where: {
        restaurantId: req.auth!.restaurantId,
        targetType: 'Ingredient',
        createdAt: { gte: sevenDaysAgo },
        action: { in: ['inventory.updated', 'inventory.waste'] },
      },
      select: { targetId: true, details: true },
    }),
  ]);

  const usageMap = new Map<string, number>();
  for (const log of recentUsageLogs) {
    const match = /\(-([0-9]+(?:\.[0-9]+)?)/.exec(log.details);
    if (match && log.targetId) {
      usageMap.set(log.targetId, (usageMap.get(log.targetId) || 0) + (Number(match[1]) || 0));
    }
  }

  return res.json({
    ingredients: withMongoIds(ingredients).map((item) => {
      const extra = extraMap.get(item._id) || DEFAULT_INV_EXTRA;
      const sevenDayUsed = usageMap.get(item._id) || 0;
      const daysLeft = estimateDaysLeft(item.stock, sevenDayUsed);
      const priceSpikePct = computePriceSpikePct(item.costPerUnit, extra.prevCostPerUnit);
      const expiringSoon = isExpiringWithin48h(extra.expiryDate);
      return {
        ...item,
        ...extra,
        lowStock: item.stock <= item.lowStockThreshold,
        daysLeft,
        priceSpikePct,
        expiringSoon,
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
    const {
      supplier = '',
      supplierPhone = '',
      barcode = '',
      storageZone = 'Dry Store',
      parLevel = 0,
      expiryDate = '',
      ...prismaData
    } = req.body as z.infer<typeof createIngredientSchema>;
    const ingredient = await prisma.ingredient.create({
      data: { ...prismaData, restaurantId: req.auth!.restaurantId },
    });
    await setInventoryExtra(ingredient.id, { supplier, supplierPhone, barcode, storageZone, parLevel, expiryDate, prevCostPerUnit: 0 });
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
        supplierPhone,
        barcode,
        storageZone,
        parLevel,
        expiryDate,
        prevCostPerUnit: 0,
        lowStock: ingredient.stock <= ingredient.lowStockThreshold,
        daysLeft: null,
        priceSpikePct: 0,
        expiringSoon: isExpiringWithin48h(expiryDate),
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

    const { supplier, supplierPhone, barcode, storageZone, parLevel, expiryDate, ...prismaData } = req.body as z.infer<typeof updateIngredientSchema>;
    const prevCostPatch =
      prismaData.costPerUnit !== undefined && existing.costPerUnit > 0 && prismaData.costPerUnit !== existing.costPerUnit
        ? { prevCostPerUnit: existing.costPerUnit }
        : {};
    const ingredient = Object.keys(prismaData).length > 0
      ? await prisma.ingredient.update({ where: { id: existing.id }, data: prismaData })
      : existing;
    if (supplier !== undefined || supplierPhone !== undefined || barcode !== undefined || storageZone !== undefined || parLevel !== undefined || expiryDate !== undefined || Object.keys(prevCostPatch).length > 0) {
      await setInventoryExtra(ingredient.id, { supplier, supplierPhone, barcode, storageZone, parLevel, expiryDate, ...prevCostPatch });
    }
    const prevExtra = (await getInventoryExtraMap(req.auth!.restaurantId)).get(ingredient.id) || DEFAULT_INV_EXTRA;
    const currentSupplier = supplier !== undefined ? supplier : prevExtra.supplier;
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

    await syncMenuAvailabilityFromStock(req.auth!.restaurantId, req.app.get('io') as SocketServer).catch(() => undefined);

    const mergedExtra = {
      ...prevExtra,
      ...(supplier !== undefined ? { supplier } : {}),
      ...(supplierPhone !== undefined ? { supplierPhone } : {}),
      ...(barcode !== undefined ? { barcode } : {}),
      ...(storageZone !== undefined ? { storageZone } : {}),
      ...(parLevel !== undefined ? { parLevel } : {}),
      ...(expiryDate !== undefined ? { expiryDate } : {}),
      ...prevCostPatch,
    };

    return res.json({
      ingredient: {
        ...withMongoId(ingredient),
        ...mergedExtra,
        lowStock: ingredient.stock <= ingredient.lowStockThreshold,
        priceSpikePct: computePriceSpikePct(ingredient.costPerUnit, mergedExtra.prevCostPerUnit),
        expiringSoon: isExpiringWithin48h(mergedExtra.expiryDate),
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

const blindCountSchema = z.object({
  items: z.array(
    z.object({
      ingredientId: z.string().trim().min(1),
      physicalStock: z.coerce.number().min(0),
    }),
  ).min(1).max(200),
  applyUpdate: z.boolean().optional().default(true),
});

router.post(
  '/blind-count',
  requireModulePermission('Inventory'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'kitchen'),
  validateBody(blindCountSchema),
  asyncRoute(async (req, res) => {
    const restaurantId = req.auth!.restaurantId;
    const { items, applyUpdate } = req.body as z.infer<typeof blindCountSchema>;
    const ids = items.map((i) => i.ingredientId).filter(isValidObjectId);
    const ingredients = await prisma.ingredient.findMany({
      where: { id: { in: ids }, restaurantId },
    });
    const byId = new Map(ingredients.map((i) => [i.id, i]));

    const paired = items
      .map((entry) => {
        const ing = byId.get(entry.ingredientId);
        if (!ing) return null;
        return {
          ingredientId: ing.id,
          name: ing.name,
          unit: ing.unit,
          expectedStock: ing.stock,
          physicalStock: entry.physicalStock,
          costPerUnit: ing.costPerUnit,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const variance = computeBlindCountVariance(paired);

    if (applyUpdate) {
      for (const row of variance.rows) {
        await prisma.ingredient.update({
          where: { id: row.ingredientId },
          data: { stock: row.physicalStock },
        });
      }
      await syncMenuAvailabilityFromStock(restaurantId, req.app.get('io') as SocketServer).catch(() => undefined);
    }

    await recordAudit({
      restaurantId,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: 'inventory.blind_count',
      targetType: 'Ingredient',
      targetId: restaurantId,
      details: `Blind stock count on ${variance.rows.length} item(s) · Net variance ₹${variance.totalVarianceValue}`,
    });

    return res.json(variance);
  }),
);

const wasteSchema = z.object({
  quantity: z.coerce.number().positive(),
  reason: z.enum(['Expired', 'Spilled / Burnt', 'Prep Trim', 'Staff Meal', 'Spoiled']),
  notes: z.string().trim().max(120).optional().default(''),
});

router.post(
  '/:id/waste',
  requireModulePermission('Inventory'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'kitchen'),
  validateBody(wasteSchema),
  asyncRoute(async (req, res) => {
    const id = param(req.params.id);
    if (!isValidObjectId(id)) return res.status(404).json({ error: 'Ingredient not found.' });
    const existing = await prisma.ingredient.findFirst({
      where: { id, restaurantId: req.auth!.restaurantId },
    });
    if (!existing) return res.status(404).json({ error: 'Ingredient not found.' });

    const { quantity, reason, notes } = req.body as z.infer<typeof wasteSchema>;
    const nextStock = Math.max(0, Number((existing.stock - quantity).toFixed(3)));
    const updated = await prisma.ingredient.update({
      where: { id: existing.id },
      data: { stock: nextStock },
    });
    const lossValue = Math.round(quantity * existing.costPerUnit * 100) / 100;

    await recordAudit({
      restaurantId: req.auth!.restaurantId,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: 'inventory.waste',
      targetType: 'Ingredient',
      targetId: updated.id,
      details: `${updated.name}: ${reason} (-${quantity} ${updated.unit} · loss ₹${lossValue})${notes ? ` — ${notes}` : ''}`,
    });

    await syncMenuAvailabilityFromStock(req.auth!.restaurantId, req.app.get('io') as SocketServer).catch(() => undefined);
    return res.json({ ingredient: { ...withMongoId(updated), lowStock: updated.stock <= updated.lowStockThreshold }, lossValue });
  }),
);

const batchPrepSchema = z.object({
  targetIngredientId: z.string().trim().min(1),
  producedQuantity: z.coerce.number().positive(),
  components: z.array(z.object({
    ingredientId: z.string().trim().min(1),
    quantity: z.coerce.number().positive(),
  })).min(1).max(30),
});

router.post(
  '/batch-prep',
  requireModulePermission('Inventory'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'kitchen'),
  validateBody(batchPrepSchema),
  asyncRoute(async (req, res) => {
    const restaurantId = req.auth!.restaurantId;
    const { targetIngredientId, producedQuantity, components } = req.body as z.infer<typeof batchPrepSchema>;
    if (!isValidObjectId(targetIngredientId)) return res.status(404).json({ error: 'Target prep item not found.' });
    const target = await prisma.ingredient.findFirst({ where: { id: targetIngredientId, restaurantId } });
    if (!target) return res.status(404).json({ error: 'Target prep item not found.' });

    const compIds = components.map((c) => c.ingredientId).filter(isValidObjectId);
    const rawItems = await prisma.ingredient.findMany({ where: { id: { in: compIds }, restaurantId } });
    const byId = new Map(rawItems.map((i) => [i.id, i]));

    for (const comp of components) {
      const ing = byId.get(comp.ingredientId);
      if (!ing) continue;
      const next = Math.max(0, Number((ing.stock - comp.quantity).toFixed(3)));
      await prisma.ingredient.update({ where: { id: ing.id }, data: { stock: next } });
    }

    const updatedTarget = await prisma.ingredient.update({
      where: { id: target.id },
      data: { stock: Number((target.stock + producedQuantity).toFixed(3)) },
    });

    await recordAudit({
      restaurantId,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: 'inventory.batch_prep',
      targetType: 'Ingredient',
      targetId: target.id,
      details: `Batch prep: produced +${producedQuantity} ${target.unit} of ${target.name} from ${components.length} ingredient(s)`,
    });

    await syncMenuAvailabilityFromStock(restaurantId, req.app.get('io') as SocketServer).catch(() => undefined);
    return res.json({ ok: true, target: withMongoId(updatedTarget) });
  }),
);

export default router;
