import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import type { Server as SocketServer } from 'socket.io';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { recordAudit } from '../lib/audit.js';
import { isValidObjectId, param, withMongoId, withMongoIds } from '../lib/serializers.js';
import { validateBody } from '../lib/validate.js';
import { getStaffAssignmentsMap, requireModulePermission, saveStaffAssignments } from '../lib/staff-permissions.js';
import { generateTablePin, getTablePin, getTablePinMap, setTablePin } from '../lib/table-pin.js';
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
  status: z.enum(['available', 'seated', 'needs-help', 'ready', 'cleaning']).optional(),
}).refine((data) => Object.keys(data).length > 0, { message: 'Provide at least one editable table field.' });

const targetTableSchema = z.object({
  targetTableId: z.string().refine(isValidObjectId, { message: 'Valid target table is required.' }),
});

const DEFAULT_FLOORS = ['Main dining room'];

async function getRestaurantFloors(restaurantId: string, tableFloors: string[] = []): Promise<string[]> {
  try {
    const raw = await prisma.$runCommandRaw({
      find: 'Restaurant',
      filter: { _id: { $oid: restaurantId } },
      projection: { 'settings.floorSections': 1 },
      limit: 1,
    }) as { cursor?: { firstBatch?: Array<{ settings?: { floorSections?: unknown } }> } };
    const stored = raw?.cursor?.firstBatch?.[0]?.settings?.floorSections;
    if (Array.isArray(stored) && stored.length > 0) {
      const clean = stored.map((f) => String(f).trim()).filter(Boolean);
      const merged = [...clean];
      for (const fl of tableFloors) {
        if (fl && !merged.some((m) => m.toLowerCase() === fl.toLowerCase())) merged.push(fl);
      }
      return merged;
    }
  } catch {
    // Fall back to defaults + existing table floors
  }
  const merged = [...DEFAULT_FLOORS];
  for (const fl of tableFloors) {
    if (fl && !merged.some((m) => m.toLowerCase() === fl.toLowerCase())) merged.push(fl);
  }
  return merged;
}

async function saveRestaurantFloors(restaurantId: string, floors: string[]): Promise<void> {
  await prisma.$runCommandRaw({
    update: 'Restaurant',
    updates: [
      {
        q: { _id: { $oid: restaurantId } },
        u: { $set: { 'settings.floorSections': floors } },
      },
    ],
  });
}

router.get('/', asyncRoute(async (req, res) => {
  const [tables, pinMap] = await Promise.all([
    prisma.table.findMany({
      where: { restaurantId: req.auth!.restaurantId },
      orderBy: { label: 'asc' },
    }),
    getTablePinMap(req.auth!.restaurantId),
  ]);
  const floors = await getRestaurantFloors(
    req.auth!.restaurantId,
    tables.map((t) => t.floor),
  );
  return res.json({
    tables: withMongoIds(tables).map((t) => ({ ...t, tablePin: pinMap.get(t._id) || '' })),
    floors,
  });
}));

const floorNameSchema = z.object({ name: z.string().trim().min(1).max(60) });
const floorRenameSchema = z.object({
  oldName: z.string().trim().min(1).max(60),
  newName: z.string().trim().min(1).max(60),
});

router.post(
  '/floors',
  requireModulePermission('Floor'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(floorNameSchema),
  asyncRoute(async (req, res) => {
    const restaurantId = req.auth!.restaurantId;
    const { name } = req.body as { name: string };
    const tables = await prisma.table.findMany({ where: { restaurantId }, select: { floor: true } });
    const current = await getRestaurantFloors(restaurantId, tables.map((t) => t.floor));
    if (current.some((f) => f.toLowerCase() === name.toLowerCase())) {
      return res.status(409).json({ error: 'This floor / section already exists.' });
    }
    const next = [...current, name];
    await saveRestaurantFloors(restaurantId, next);
    return res.status(201).json({ floors: next });
  }),
);

router.patch(
  '/floors',
  requireModulePermission('Floor'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(floorRenameSchema),
  asyncRoute(async (req, res) => {
    const restaurantId = req.auth!.restaurantId;
    const { oldName, newName } = req.body as { oldName: string; newName: string };
    const tables = await prisma.table.findMany({ where: { restaurantId }, select: { floor: true } });
    const current = await getRestaurantFloors(restaurantId, tables.map((t) => t.floor));
    const idx = current.findIndex((f) => f.toLowerCase() === oldName.toLowerCase());
    if (idx === -1) return res.status(404).json({ error: 'Floor / section not found.' });
    if (current.some((f, i) => i !== idx && f.toLowerCase() === newName.toLowerCase())) {
      return res.status(409).json({ error: 'A floor / section with that name already exists.' });
    }
    const exactOld = current[idx];
    const next = current.map((f, i) => (i === idx ? newName : f));
    await saveRestaurantFloors(restaurantId, next);
    await prisma.table.updateMany({
      where: { restaurantId, floor: exactOld },
      data: { floor: newName },
    });
    return res.json({ floors: next });
  }),
);

router.delete(
  '/floors',
  requireModulePermission('Floor'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  validateBody(floorNameSchema),
  asyncRoute(async (req, res) => {
    const restaurantId = req.auth!.restaurantId;
    const { name } = req.body as { name: string };
    const tables = await prisma.table.findMany({ where: { restaurantId }, select: { floor: true } });
    const current = await getRestaurantFloors(restaurantId, tables.map((t) => t.floor));
    const idx = current.findIndex((f) => f.toLowerCase() === name.toLowerCase());
    if (idx === -1) return res.status(404).json({ error: 'Floor / section not found.' });
    const exactOld = current[idx];
    const next = current.filter((_, i) => i !== idx);
    if (next.length === 0) {
      return res.status(400).json({ error: 'Keep at least one floor / section.' });
    }
    await saveRestaurantFloors(restaurantId, next);
    await prisma.table.updateMany({
      where: { restaurantId, floor: exactOld },
      data: { floor: next[0] },
    });
    return res.json({ floors: next });
  }),
);

router.patch(
  '/:id/assignees',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  asyncRoute(async (req, res) => {
    const id = param(req.params.id);
    if (!isValidObjectId(id)) return res.status(404).json({ error: 'Table not found.' });
    const table = await prisma.table.findFirst({
      where: { id, restaurantId: req.auth!.restaurantId },
      select: { id: true, label: true },
    });
    if (!table) return res.status(404).json({ error: 'Table not found.' });

    const targetIds = new Set(
      Array.isArray(req.body.staffIds)
        ? req.body.staffIds.map((s: unknown) => String(s).trim()).filter((s: string) => isValidObjectId(s))
        : [],
    );

    const [staffList, assignMap] = await Promise.all([
      prisma.staff.findMany({ where: { restaurantId: req.auth!.restaurantId }, select: { id: true } }),
      getStaffAssignmentsMap(req.auth!.restaurantId),
    ]);

    await Promise.all(
      staffList.map(async (s) => {
        const cur = assignMap.get(s.id) || { assignedFloors: [], assignedTableIds: [] };
        const hasTable = cur.assignedTableIds.includes(table.id);
        const shouldHave = targetIds.has(s.id);
        if (hasTable === shouldHave) return;
        const nextTableIds = shouldHave
          ? [...cur.assignedTableIds, table.id]
          : cur.assignedTableIds.filter((tid) => tid !== table.id);
        await saveStaffAssignments(s.id, cur.assignedFloors, nextTableIds);
      }),
    );

    await recordAudit({
      restaurantId: req.auth!.restaurantId,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: 'table.assignees.updated',
      targetType: 'Table',
      targetId: table.id,
      details: `${table.label}: assigned ${targetIds.size} staff member(s)`,
    });
    return res.json({ staffIds: [...targetIds] });
  }),
);

router.post(
  '/',
  requireModulePermission('Floor'),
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
    let currentPin = await getTablePin(table.id);
    if (req.body.status === 'seated' && !currentPin) {
      currentPin = generateTablePin();
      await setTablePin(table.id, currentPin);
    } else if (req.body.status === 'available' && currentPin) {
      currentPin = '';
      await setTablePin(table.id, '');
    }
    const payload = { ...withMongoId(table), tablePin: currentPin };
    (req.app.get('io') as SocketServer).to(restaurantRoom(req.auth!.restaurantId)).emit('table:updated', payload);
    return res.json({ table: payload });
  }),
);

router.post(
  '/:id/pin',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff'),
  asyncRoute(async (req, res) => {
    const id = param(req.params.id);
    if (!isValidObjectId(id)) return res.status(404).json({ error: 'Table not found in this hotel.' });
    const existing = await prisma.table.findFirst({
      where: { id, restaurantId: req.auth!.restaurantId },
    });
    if (!existing) return res.status(404).json({ error: 'Table not found in this hotel.' });

    const nextPin = req.body?.clear ? '' : generateTablePin();
    await setTablePin(existing.id, nextPin);
    await recordAudit({
      restaurantId: req.auth!.restaurantId,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: nextPin ? 'table.pin.generated' : 'table.pin.cleared',
      targetType: 'Table',
      targetId: existing.id,
      details: `${existing.label}: ${nextPin ? 'activated 4-digit table PIN' : 'cleared table PIN'}`,
    });
    const payload = { ...withMongoId(existing), tablePin: nextPin };
    (req.app.get('io') as SocketServer).to(restaurantRoom(req.auth!.restaurantId)).emit('table:updated', payload);
    return res.json({ tablePin: nextPin, table: payload });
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
  '/:id/transfer',
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff'),
  asyncRoute(async (req, res) => {
    const id = param(req.params.id);
    const targetTableId = String(req.body?.targetTableId || '').trim();
    if (!isValidObjectId(id) || !isValidObjectId(targetTableId)) {
      return res.status(400).json({ error: 'Select a valid destination table.' });
    }
    if (id === targetTableId) {
      return res.status(400).json({ error: 'Choose a different destination table.' });
    }
    const [source, target] = await Promise.all([
      prisma.table.findFirst({ where: { id, restaurantId: req.auth!.restaurantId } }),
      prisma.table.findFirst({ where: { id: targetTableId, restaurantId: req.auth!.restaurantId } }),
    ]);
    if (!source || !target) return res.status(404).json({ error: 'Table not found.' });

    const moved = await prisma.$transaction(async (tx) => {
      const orderMove = await tx.order.updateMany({
        where: { restaurantId: req.auth!.restaurantId, tableId: source.id, paymentStatus: { not: 'paid' } },
        data: { tableId: target.id },
      });
      const updatedSource = await tx.table.update({
        where: { id: source.id },
        data: { status: 'available', sharedCart: [], callAt: null, mergedIntoTableId: null },
      });
      const updatedTarget = await tx.table.update({
        where: { id: target.id },
        data: {
          status: 'seated',
          sharedCart: [...(target.sharedCart || []), ...(source.sharedCart || [])],
        },
      });
      return { count: orderMove.count, updatedSource, updatedTarget };
    });

    await recordAudit({
      restaurantId: req.auth!.restaurantId,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: 'table.transferred',
      targetType: 'Table',
      targetId: target.id,
      details: `Transferred party from ${source.label} to ${target.label} (${moved.count} open order(s) moved)`,
    });

    const io = req.app.get('io') as SocketServer;
    io.to(restaurantRoom(req.auth!.restaurantId)).emit('table:updated', withMongoId(moved.updatedSource));
    io.to(restaurantRoom(req.auth!.restaurantId)).emit('table:updated', withMongoId(moved.updatedTarget));
    return res.json({
      ok: true,
      movedOrders: moved.count,
      source: withMongoId(moved.updatedSource),
      target: withMongoId(moved.updatedTarget),
    });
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
