import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import type { Server as SocketServer } from 'socket.io';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { recordAudit } from '../lib/audit.js';
import { isValidObjectId, param, withMongoId, withMongoIds } from '../lib/serializers.js';
import { validateBody } from '../lib/validate.js';
import { requireRoles } from '../middleware/auth.js';
import { restaurantRoom } from '../realtime/socket.js';

const router = Router();

const createTableSchema = z.object({
  label: z.string().trim().min(1).max(40),
  seats: z.coerce.number().int().min(1).max(50),
  floor: z.string().trim().min(1).max(60).default('Main dining room'),
  positionX: z.number().min(0).max(100).optional(),
  positionY: z.number().min(0).max(100).optional(),
});

const updateTableSchema = z.object({
  label: z.string().trim().min(1).max(40).optional(),
  seats: z.coerce.number().int().min(1).max(50).optional(),
  floor: z.string().trim().min(1).max(60).optional(),
  positionX: z.number().min(0).max(100).optional(),
  positionY: z.number().min(0).max(100).optional(),
  status: z.enum(['available', 'seated', 'needs-help', 'ready']).optional(),
}).refine((data) => Object.keys(data).length > 0, { message: 'Provide at least one editable table field.' });

const targetTableSchema = z.object({
  targetTableId: z.string().refine(isValidObjectId, { message: 'Valid target table is required.' }),
});

router.get('/', asyncRoute(async (req, res) => {
  const tables = await prisma.table.findMany({
    where: { restaurantId: req.auth!.restaurantId },
    orderBy: { label: 'asc' },
  });
  return res.json({ tables: withMongoIds(tables) });
}));

router.post(
  '/',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(createTableSchema),
  asyncRoute(async (req, res) => {
    const { label, seats, floor } = req.body;
    const existingCount = await prisma.table.count({
      where: { restaurantId: req.auth!.restaurantId, floor },
    });
    const table = await prisma.table.create({
      data: {
        restaurantId: req.auth!.restaurantId,
        publicCode: randomBytes(18).toString('base64url'),
        label,
        seats,
        floor,
        positionX: req.body.positionX ?? 12 + (existingCount % 4) * 22,
        positionY: req.body.positionY ?? 16 + Math.floor(existingCount / 4) * 28,
      },
    });
    return res.status(201).json({ table: { ...withMongoId(table), qrPath: `/table/${table.publicCode}` } });
  }),
);

router.patch(
  '/:id',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff'),
  validateBody(updateTableSchema),
  asyncRoute(async (req, res) => {
    const id = param(req.params.id);
    if (!isValidObjectId(id)) return res.status(404).json({ error: 'Table not found in this hotel.' });
    const existing = await prisma.table.findFirst({
      where: { id, restaurantId: req.auth!.restaurantId },
    });
    if (!existing) return res.status(404).json({ error: 'Table not found in this hotel.' });

    const table = await prisma.table.update({
      where: { id: existing.id },
      data: req.body,
    });
    const payload = withMongoId(table);
    (req.app.get('io') as SocketServer).to(restaurantRoom(req.auth!.restaurantId)).emit('table:updated', payload);
    return res.json({ table: payload });
  }),
);

router.post(
  '/:id/transfer',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff'),
  validateBody(targetTableSchema),
  asyncRoute(async (req, res) => {
    const sourceId = param(req.params.id);
    const { targetTableId } = req.body;
    if (!isValidObjectId(sourceId) || sourceId === targetTableId) {
      return res.status(400).json({ error: 'Choose a different destination table.' });
    }

    const [source, target] = await Promise.all([
      prisma.table.findFirst({ where: { id: sourceId, restaurantId: req.auth!.restaurantId } }),
      prisma.table.findFirst({ where: { id: targetTableId, restaurantId: req.auth!.restaurantId } }),
    ]);
    if (!source || !target) return res.status(404).json({ error: 'Table not found in this hotel.' });

    const moved = await prisma.$transaction(async (tx) => {
      const result = await tx.order.updateMany({
        where: { restaurantId: req.auth!.restaurantId, tableId: source.id, paymentStatus: { not: 'paid' }, status: { not: 'cancelled' } },
        data: { tableId: target.id },
      });
      const updatedSource = await tx.table.update({
        where: { id: source.id },
        data: { status: 'available', mergedIntoTableId: null },
      });
      const updatedTarget = await tx.table.update({
        where: { id: target.id },
        data: { status: 'seated' },
      });
      return { count: result.count, updatedSource, updatedTarget };
    });

    await recordAudit({
      restaurantId: req.auth!.restaurantId,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: 'table.transferred',
      targetType: 'Table',
      targetId: source.id,
      details: `Moved ${moved.count} open order(s) from ${source.label} to ${target.label}`,
    });

    const io = req.app.get('io') as SocketServer;
    io.to(restaurantRoom(req.auth!.restaurantId)).emit('table:updated', withMongoId(moved.updatedSource));
    io.to(restaurantRoom(req.auth!.restaurantId)).emit('table:updated', withMongoId(moved.updatedTarget));
    return res.json({ ok: true, movedOrders: moved.count, source: withMongoId(moved.updatedSource), target: withMongoId(moved.updatedTarget) });
  }),
);

router.post(
  '/:id/merge',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff'),
  validateBody(targetTableSchema),
  asyncRoute(async (req, res) => {
    const sourceId = param(req.params.id);
    const { targetTableId } = req.body;
    if (!isValidObjectId(sourceId) || sourceId === targetTableId) {
      return res.status(400).json({ error: 'Choose a different table to merge into.' });
    }

    const [source, target] = await Promise.all([
      prisma.table.findFirst({ where: { id: sourceId, restaurantId: req.auth!.restaurantId } }),
      prisma.table.findFirst({ where: { id: targetTableId, restaurantId: req.auth!.restaurantId } }),
    ]);
    if (!source || !target) return res.status(404).json({ error: 'Table not found in this hotel.' });

    const merged = await prisma.$transaction(async (tx) => {
      const result = await tx.order.updateMany({
        where: { restaurantId: req.auth!.restaurantId, tableId: source.id, paymentStatus: { not: 'paid' }, status: { not: 'cancelled' } },
        data: { tableId: target.id },
      });
      const updatedSource = await tx.table.update({
        where: { id: source.id },
        data: { mergedIntoTableId: target.id, status: 'seated' },
      });
      const updatedTarget = await tx.table.update({
        where: { id: target.id },
        data: { status: 'seated' },
      });
      return { count: result.count, updatedSource, updatedTarget };
    });

    await recordAudit({
      restaurantId: req.auth!.restaurantId,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: 'table.merged',
      targetType: 'Table',
      targetId: source.id,
      details: `Merged ${source.label} into ${target.label} (${merged.count} order(s) combined)`,
    });

    const io = req.app.get('io') as SocketServer;
    io.to(restaurantRoom(req.auth!.restaurantId)).emit('table:updated', withMongoId(merged.updatedSource));
    io.to(restaurantRoom(req.auth!.restaurantId)).emit('table:updated', withMongoId(merged.updatedTarget));
    return res.json({ ok: true, combinedOrders: merged.count, source: withMongoId(merged.updatedSource), target: withMongoId(merged.updatedTarget) });
  }),
);

router.post(
  '/:id/rotate-qr',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff'),
  asyncRoute(async (req, res) => {
    const id = param(req.params.id);
    if (!isValidObjectId(id)) return res.status(404).json({ error: 'Table not found in this hotel.' });
    const existing = await prisma.table.findFirst({
      where: { id, restaurantId: req.auth!.restaurantId },
    });
    if (!existing) return res.status(404).json({ error: 'Table not found in this hotel.' });

    const table = await prisma.table.update({
      where: { id: existing.id },
      data: { publicCode: randomBytes(18).toString('base64url') },
    });

    await recordAudit({
      restaurantId: req.auth!.restaurantId,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: 'table.qr_rotated',
      targetType: 'Table',
      targetId: table.id,
      details: `Rotated QR code for ${table.label}`,
    });

    const payload = withMongoId(table);
    (req.app.get('io') as SocketServer).to(restaurantRoom(req.auth!.restaurantId)).emit('table:updated', payload);
    return res.json({ table: { ...payload, qrPath: `/table/${table.publicCode}` } });
  }),
);

export default router;
