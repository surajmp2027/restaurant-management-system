import { randomUUID } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { Router, type NextFunction, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { fileTypeFromBuffer } from 'file-type';
import type { Staff } from '@prisma/client';
import type { Server as SocketServer } from 'socket.io';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { recordAudit } from '../lib/audit.js';
import { storePushSubscription } from '../lib/push.js';
import { getOrderingPaused, getRestaurantExtra, setOrderingPaused, setRestaurantExtra } from '../lib/restaurant-status.js';
import { computeOrderMargin, roundMoney } from '../lib/ledger.js';
import { buildWhatsAppLink } from '../lib/notifications.js';
import { ACCESS_COOKIE, createRefreshTokenRecord, REFRESH_COOKIE, setAuthCookies } from '../lib/cookies.js';
import { signToken } from '../middleware/auth.js';
import { getHiddenReviewIds, setReviewApproval } from '../lib/reviews.js';
import { isValidObjectId, param, withMongoId, withMongoIds } from '../lib/serializers.js';
import { stripImageMetadata } from '../lib/strip-image-metadata.js';
import {
  DEFAULT_SECTION_ORDER,
  getRestaurantWebsiteConfig,
  sanitizeHttpUrl,
  saveRestaurantWebsiteConfig,
  WEBSITE_PATTERNS,
  type CustomSectionLayout,
  type CustomWebsiteSection,
  type WebsitePattern,
} from '../lib/website-config.js';
import {
  defaultPermissionsForRole,
  getStaffAssignmentsMap,
  getStaffPermissionsMap,
  requireModulePermission,
  sanitizePermissions,
  saveStaffAssignments,
  saveStaffPermissions,
} from '../lib/staff-permissions.js';
import { publicMenuRoom, publicSiteRoom, restaurantRoom } from '../realtime/socket.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const allowedRoles = ['hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff', 'kitchen'];

router.get('/auth/staff', asyncRoute(async (req, res) => {
  const [staff, permMap, assignMap] = await Promise.all([
    prisma.staff.findMany({
      where: { restaurantId: req.auth!.restaurantId },
      select: { id: true, name: true, email: true, role: true, active: true, lastLoginAt: true, createdAt: true },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    }),
    getStaffPermissionsMap(req.auth!.restaurantId),
    getStaffAssignmentsMap(req.auth!.restaurantId),
  ]);
  return res.json({
    staff: withMongoIds(staff).map((member) => {
      const assign = assignMap.get(member.id) || { assignedFloors: [], assignedTableIds: [] };
      return {
        ...member,
        permissions: permMap.get(member.id) || defaultPermissionsForRole(member.role),
        assignedFloors: assign.assignedFloors,
        assignedTableIds: assign.assignedTableIds,
      };
    }),
  });
}));

router.patch('/auth/staff/:id/assignments', asyncRoute(async (req, res) => {
  if (!['hotel-superadmin', 'hotel-admin', 'admin', 'manager'].includes(req.auth!.role)) {
    return res.status(403).json({ error: 'Manager or admin access is required to assign floors/tables.' });
  }
  const id = param(req.params.id);
  if (!isValidObjectId(id)) return res.status(404).json({ error: 'Staff member not found.' });
  const target = await prisma.staff.findFirst({
    where: { id, restaurantId: req.auth!.restaurantId },
    select: { id: true, name: true },
  });
  if (!target) return res.status(404).json({ error: 'Staff member not found.' });

  const assignedFloors: string[] = Array.isArray(req.body.assignedFloors)
    ? [...new Set<string>(req.body.assignedFloors.map((f: unknown) => String(f).trim()).filter(Boolean))]
    : [];
  const assignedTableIds: string[] = Array.isArray(req.body.assignedTableIds)
    ? [...new Set<string>(req.body.assignedTableIds.map((t: unknown) => String(t).trim()).filter((t: string) => isValidObjectId(t)))]
    : [];

  await saveStaffAssignments(target.id, assignedFloors, assignedTableIds);
  await recordAudit({
    restaurantId: req.auth!.restaurantId,
    actorId: req.auth!.id,
    actorName: req.auth!.name,
    actorRole: req.auth!.role,
    action: 'staff.assignments.updated',
    targetType: 'Staff',
    targetId: target.id,
    details: `${target.name}: floors=[${assignedFloors.join(', ')}], tables=${assignedTableIds.length}`,
  });
  return res.json({ assignedFloors, assignedTableIds });
}));

router.patch('/auth/staff/:id/permissions', asyncRoute(async (req, res) => {
  if (!['hotel-superadmin', 'hotel-admin', 'admin', 'manager'].includes(req.auth!.role)) {
    return res.status(403).json({ error: 'Manager or admin access is required to update staff permissions.' });
  }
  const id = param(req.params.id);
  if (!isValidObjectId(id)) return res.status(404).json({ error: 'Staff member not found.' });
  const target = await prisma.staff.findFirst({
    where: { id, restaurantId: req.auth!.restaurantId },
    select: { id: true, name: true, role: true },
  });
  if (!target) return res.status(404).json({ error: 'Staff member not found.' });
  if (target.id === req.auth!.id) {
    return res.status(403).json({ error: 'You cannot edit your own section access.' });
  }
  if (['hotel-superadmin', 'admin'].includes(target.role) && req.auth!.role !== 'hotel-superadmin') {
    return res.status(403).json({ error: 'Cannot restrict a superadmin account.' });
  }
  const website = await getRestaurantWebsiteConfig(req.auth!.restaurantId);
  const rawPermissions = sanitizePermissions(req.body.permissions);
  const permissions = website.enabled ? rawPermissions : rawPermissions.filter((p) => p !== 'Website');
  if (permissions.length === 0) {
    return res.status(400).json({ error: 'Select at least one workspace module.' });
  }
  await saveStaffPermissions(target.id, permissions);
  await recordAudit({
    restaurantId: req.auth!.restaurantId,
    actorId: req.auth!.id,
    actorName: req.auth!.name,
    actorRole: req.auth!.role,
    action: 'staff.permissions.updated',
    targetType: 'Staff',
    targetId: target.id,
    details: `${target.name}: ${permissions.join(', ')}`,
  });
  return res.json({ permissions });
}));

router.post('/auth/staff', asyncRoute(async (req, res) => {
  const { name, email, password, role = 'staff' } = req.body;
  if (!name || !email || !password || String(password).length < 10 || !allowedRoles.includes(role)) {
    return res.status(400).json({ error: 'Name, email, valid role and a password of at least 10 characters are required.' });
  }
  if (!canManageRole(req.auth!.role, role)) {
    return res.status(403).json({
      error: `Your role (${req.auth!.role}) cannot create ${role} accounts. Sign in as hotel-superadmin or hotel-admin.`,
    });
  }
  const staff = await prisma.staff.create({
    data: {
      restaurantId: req.auth!.restaurantId,
      name: String(name).trim().slice(0, 100),
      email: String(email).toLowerCase().trim(),
      role,
      passwordHash: await bcrypt.hash(String(password), 12),
    },
  });

  await recordAudit({
    restaurantId: req.auth!.restaurantId,
    actorId: req.auth!.id,
    actorName: req.auth!.name,
    actorRole: req.auth!.role,
    action: 'staff.created',
    targetType: 'Staff',
    targetId: staff.id,
    details: `Created ${staff.email} with role ${staff.role}`,
  });

  return res.status(201).json({ staff: publicStaff(staff) });
}));

router.patch('/auth/staff/:id', asyncRoute(async (req, res) => {
  const id = param(req.params.id);
  if (!isValidObjectId(id)) return res.status(404).json({ error: 'Staff account not found in this hotel.' });
  const staff = await prisma.staff.findFirst({
    where: { id, restaurantId: req.auth!.restaurantId },
  });
  if (!staff) return res.status(404).json({ error: 'Staff account not found in this hotel.' });
  if (staff.id === req.auth!.id) return res.status(400).json({ error: 'Use profile settings to change your own account.' });
  if (!canManageRole(req.auth!.role, staff.role) || (req.body.role && !canManageRole(req.auth!.role, req.body.role))) {
    return res.status(403).json({ error: 'Your role cannot modify this account.' });
  }

  const updated = await prisma.staff.update({
    where: { id: staff.id },
    data: {
      ...(req.body.name !== undefined ? { name: String(req.body.name).trim().slice(0, 100) } : {}),
      ...(req.body.role !== undefined ? { role: String(req.body.role) } : {}),
      ...(req.body.active !== undefined ? { active: Boolean(req.body.active) } : {}),
      tokenVersion: { increment: 1 },
    },
  });

  await recordAudit({
    restaurantId: req.auth!.restaurantId,
    actorId: req.auth!.id,
    actorName: req.auth!.name,
    actorRole: req.auth!.role,
    action: 'staff.updated',
    targetType: 'Staff',
    targetId: updated.id,
    details: `Updated ${updated.email}: role=${updated.role}, active=${updated.active}`,
  });

  return res.json({ staff: publicStaff(updated) });
}));

router.post('/auth/staff/:id/reset-password', asyncRoute(async (req, res) => {
  const password = String(req.body.password || '');
  if (password.length < 10) return res.status(400).json({ error: 'New password must be at least 10 characters.' });
  const id = param(req.params.id);
  if (!isValidObjectId(id)) return res.status(404).json({ error: 'Staff account not found in this hotel.' });

  const staff = await prisma.staff.findFirst({
    where: { id, restaurantId: req.auth!.restaurantId },
  });
  if (!staff) return res.status(404).json({ error: 'Staff account not found in this hotel.' });
  if (!canManageRole(req.auth!.role, staff.role)) return res.status(403).json({ error: 'Your role cannot reset this account.' });

  await prisma.staff.update({
    where: { id: staff.id },
    data: { passwordHash: await bcrypt.hash(password, 12), tokenVersion: { increment: 1 } },
  });

  await recordAudit({
    restaurantId: req.auth!.restaurantId,
    actorId: req.auth!.id,
    actorName: req.auth!.name,
    actorRole: req.auth!.role,
    action: 'staff.password_reset',
    targetType: 'Staff',
    targetId: staff.id,
    details: `Reset password for ${staff.email}`,
  });

  return res.json({ ok: true, message: 'Password reset. Existing sessions have been revoked.' });
}));

router.get('/auth/profile', asyncRoute(async (req, res) => {
  const staff = await prisma.staff.findFirst({
    where: { id: req.auth!.id, restaurantId: req.auth!.restaurantId },
    select: { id: true, name: true, email: true, role: true, avatarUrl: true, preferredLanguage: true, createdAt: true },
  });
  return res.json({ staff: staff ? withMongoId(staff) : null });
}));

router.patch('/auth/profile', asyncRoute(async (req, res) => {
  const update: { name?: string; preferredLanguage?: string } = {};
  if (req.body.name !== undefined) update.name = String(req.body.name).trim().slice(0, 100);
  if (req.body.preferredLanguage !== undefined) {
    if (!['en', 'hi', 'kn'].includes(req.body.preferredLanguage)) {
      return res.status(400).json({ error: 'Language must be en, hi, or kn.' });
    }
    update.preferredLanguage = req.body.preferredLanguage;
  }
  const existing = await prisma.staff.findFirst({
    where: { id: req.auth!.id, restaurantId: req.auth!.restaurantId },
    select: { id: true },
  });
  if (!existing) return res.status(404).json({ error: 'Profile not found.' });

  const staff = await prisma.staff.update({
    where: { id: existing.id },
    data: update,
    select: { id: true, name: true, email: true, role: true, avatarUrl: true, preferredLanguage: true },
  });
  return res.json({ staff: withMongoId(staff) });
}));

router.get('/network-info', (_req, res) => {
  const nets = networkInterfaces();
  const ips: string[] = [];
  for (const entries of Object.values(nets)) {
    for (const info of entries || []) {
      if (info.family === 'IPv4' && !info.internal) ips.push(info.address);
    }
  }
  return res.json({ ips });
});

router.get('/audit-logs', requireHotelManagement, asyncRoute(async (req, res) => {
  const logs = await prisma.auditLog.findMany({
    where: { restaurantId: req.auth!.restaurantId },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  return res.json({ logs: withMongoIds(logs) });
}));

router.get('/search', asyncRoute(async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ results: [] });

  const restaurantId = req.auth!.restaurantId;
  const contains = { contains: q, mode: 'insensitive' as const };

  const [tables, orders, menuItems, ingredients, staff, waitlist] = await Promise.all([
    prisma.table.findMany({
      where: { restaurantId, OR: [{ label: contains }, { floor: contains }, { status: contains }] },
      take: 6,
      select: { id: true, label: true, floor: true, seats: true, status: true },
    }),
    prisma.order.findMany({
      where: { restaurantId, OR: [{ orderNumber: contains }, { guestName: contains }, { status: contains }] },
      take: 6,
      orderBy: { createdAt: 'desc' },
      select: { id: true, orderNumber: true, guestName: true, status: true, total: true, table: { select: { label: true } } },
    }),
    prisma.menuItem.findMany({
      where: { restaurantId, OR: [{ name: contains }, { category: contains }, { station: contains }] },
      take: 6,
      select: { id: true, name: true, category: true, price: true, isAvailable: true },
    }),
    prisma.ingredient.findMany({
      where: { restaurantId, name: contains },
      take: 6,
      select: { id: true, name: true, stock: true, unit: true },
    }),
    prisma.staff.findMany({
      where: { restaurantId, OR: [{ name: contains }, { email: contains }, { role: contains }] },
      take: 6,
      select: { id: true, name: true, email: true, role: true },
    }),
    prisma.waitlistEntry.findMany({
      where: { restaurantId, status: { in: ['waiting', 'notified'] }, OR: [{ guestName: contains }, { phone: contains }] },
      take: 5,
      select: { id: true, guestName: true, partySize: true, status: true },
    }),
  ]);

  const results = [
    ...tables.map((t) => ({ id: t.id, category: 'Tables', title: t.label, subtitle: `${t.floor} · ${t.seats} seats`, badge: t.status, view: 'Floor' })),
    ...orders.map((o) => ({ id: o.id, category: 'Orders', title: o.orderNumber, subtitle: `${o.table?.label || 'Table'} · ${o.guestName} · ₹${o.total}`, badge: o.status, view: 'Orders' })),
    ...menuItems.map((m) => ({ id: m.id, category: 'Menu', title: m.name, subtitle: `${m.category} · ₹${m.price}`, badge: m.isAvailable ? 'Available' : 'Sold out', view: 'Menu' })),
    ...ingredients.map((i) => ({ id: i.id, category: 'Inventory', title: i.name, subtitle: `${i.stock} ${i.unit} in stock`, badge: 'Ingredient', view: 'Inventory' })),
    ...staff.map((s) => ({ id: s.id, category: 'Team', title: s.name, subtitle: `${s.email} · ${s.role}`, badge: s.role, view: 'Team' })),
    ...waitlist.map((w) => ({ id: w.id, category: 'Waitlist', title: w.guestName, subtitle: `Party of ${w.partySize}`, badge: w.status, view: 'Floor' })),
  ];

  return res.json({ results });
}));

router.get('/orders/calls', asyncRoute(async (req, res) => {
  const tables = await prisma.table.findMany({
    where: { restaurantId: req.auth!.restaurantId, status: 'needs-help' },
    select: { id: true, label: true, floor: true, seats: true, callAt: true },
    orderBy: { callAt: 'asc' },
  });
  return res.json({ calls: withMongoIds(tables) });
}));

router.patch('/orders/calls/:id', asyncRoute(async (req, res) => {
  if (!['acknowledged', 'resolved'].includes(req.body.status)) {
    return res.status(400).json({ error: 'Call status must be acknowledged or resolved.' });
  }
  const id = param(req.params.id);
  if (!isValidObjectId(id)) return res.status(404).json({ error: 'Open table request not found.' });

  const existing = await prisma.table.findFirst({
    where: { id, restaurantId: req.auth!.restaurantId, status: 'needs-help' },
  });
  if (!existing) return res.status(404).json({ error: 'Open table request not found.' });

  const status = req.body.status === 'resolved' ? 'seated' : 'needs-help';
  const table = await prisma.table.update({
    where: { id: existing.id },
    data: { status },
    select: { id: true, label: true, status: true, callAt: true },
  });
  (req.app.get('io') as SocketServer)
    .to(restaurantRoom(req.auth!.restaurantId))
    .emit('table:call-updated', { tableId: table.id, label: table.label, status: req.body.status });
  return res.json({ table: withMongoId(table) });
}));

router.post('/menu/:id/image', asyncRoute(async (req, res, next) => {
  if (!['hotel-superadmin', 'hotel-admin', 'admin', 'manager'].includes(req.auth!.role)) {
    return res.status(403).json({ error: 'Manager access required.' });
  }
  upload.single('image')(req, res, (error) => {
    if (error) return next(error);
    return saveMenuImage(req, res, next);
  });
}));

async function saveMenuImage(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose an image file.' });
    const detected = await fileTypeFromBuffer(req.file.buffer);
    if (!detected || !['image/jpeg', 'image/png', 'image/webp'].includes(detected.mime)) {
      return res.status(415).json({ error: 'Only JPEG, PNG and WebP images are allowed.' });
    }
    const id = param(req.params.id);
    if (!isValidObjectId(id)) return res.status(404).json({ error: 'Menu item not found in this hotel.' });
    const item = await prisma.menuItem.findFirst({
      where: { id, restaurantId: req.auth!.restaurantId },
      select: { id: true },
    });
    if (!item) return res.status(404).json({ error: 'Menu item not found in this hotel.' });

    const cleanBuffer = stripImageMetadata(req.file.buffer, detected.mime);
    const imageUrl = `data:${detected.mime};base64,${cleanBuffer.toString('base64')}`;
    const updated = await prisma.menuItem.update({ where: { id: item.id }, data: { imageUrl } });
    const io = req.app.get('io') as SocketServer;
    const payload = withMongoId(updated);
    io.to(restaurantRoom(req.auth!.restaurantId))
      .to(publicMenuRoom(req.auth!.restaurantId))
      .to(publicSiteRoom(req.auth!.restaurantId))
      .emit('menu:updated', payload);
    return res.json({ imageUrl });
  } catch (error) {
    return next(error);
  }
}

router.post('/auth/push-subscriptions', asyncRoute(async (req, res) => {
  const subscription = req.body.subscription;
  if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
    return res.status(400).json({ error: 'A valid browser push subscription is required.' });
  }
  await storePushSubscription(req.auth!.restaurantId, subscription, { staffId: req.auth!.id });
  return res.status(201).json({ ok: true });
}));

router.delete('/auth/push-subscriptions', asyncRoute(async (req, res) => {
  const endpoint = String(req.body.endpoint || '');
  await prisma.pushSubscription.deleteMany({
    where: { restaurantId: req.auth!.restaurantId, staffId: req.auth!.id, endpoint },
  });
  return res.json({ ok: true });
}));

router.get('/reports/daily', requireHotelManagement, requireModulePermission('Reports'), asyncRoute(async (req, res) => {
  const day = parseDate(req.query.date) || new Date();
  const from = new Date(day);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 1);
  return res.json(await reportForRange(req.auth!.restaurantId, from, to));
}));

router.get('/reports/range', requireHotelManagement, asyncRoute(async (req, res) => {
  const from = parseDate(req.query.from);
  const through = parseDate(req.query.to);
  if (!from || !through || through < from) {
    return res.status(400).json({ error: 'Provide a valid inclusive from/to date range.' });
  }
  const fromStart = new Date(from);
  fromStart.setHours(0, 0, 0, 0);
  const toExclusive = new Date(through);
  toExclusive.setHours(0, 0, 0, 0);
  toExclusive.setDate(toExclusive.getDate() + 1);
  if ((toExclusive.getTime() - fromStart.getTime()) / 86400000 > 366) {
    return res.status(400).json({ error: 'Date range cannot exceed 366 days.' });
  }
  return res.json(await reportForRange(req.auth!.restaurantId, fromStart, toExclusive));
}));

router.get('/reports/z-report', requireHotelManagement, asyncRoute(async (req, res) => {
  const day = parseDate(req.query.date) || new Date();
  const from = new Date(day);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 1);

  const orders = await prisma.order.findMany({
    where: { restaurantId: req.auth!.restaurantId, createdAt: { gte: from, lt: to } },
    select: { subtotal: true, tax: true, tip: true, total: true, status: true, paymentStatus: true, paymentMethod: true },
  });

  const z = {
    date: from.toISOString().slice(0, 10),
    totalOrders: 0,
    cancelledOrders: 0,
    grossSales: 0,
    netSales: 0,
    taxTotal: 0,
    tipTotal: 0,
    cashTotal: 0,
    onlineTotal: 0,
    unpaidTotal: 0,
  };

  for (const o of orders) {
    if (o.status === 'cancelled') {
      z.cancelledOrders += 1;
      continue;
    }
    z.totalOrders += 1;
    z.grossSales += o.total;
    z.netSales += o.subtotal;
    z.taxTotal += o.tax;
    z.tipTotal += o.tip;
    if (o.paymentStatus === 'paid') {
      if (o.paymentMethod === 'cash') z.cashTotal += o.total;
      else z.onlineTotal += o.total;
    } else {
      z.unpaidTotal += o.total;
    }
  }

  return res.json({ zReport: z });
}));

function canManageRole(actorRole: string, targetRole: string) {
  if (['hotel-superadmin', 'admin'].includes(actorRole)) return ['hotel-admin', 'manager', 'staff', 'kitchen'].includes(targetRole);
  if (actorRole === 'hotel-admin') return ['manager', 'staff', 'kitchen'].includes(targetRole);
  if (actorRole === 'manager') return ['staff', 'kitchen'].includes(targetRole);
  return false;
}

function requireHotelManagement(req: Request, res: Response, next: NextFunction) {
  return ['hotel-superadmin', 'hotel-admin', 'admin', 'manager'].includes(req.auth!.role)
    ? next()
    : res.status(403).json({ error: 'Manager access is required for financial reports.' });
}

function publicStaff(staff: Pick<Staff, 'id' | 'name' | 'email' | 'role' | 'active' | 'lastLoginAt' | 'createdAt'>) {
  return {
    _id: staff.id,
    id: staff.id,
    name: staff.name,
    email: staff.email,
    role: staff.role,
    active: staff.active,
    lastLoginAt: staff.lastLoginAt,
    createdAt: staff.createdAt,
  };
}

function parseDate(value: unknown) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

async function reportForRange(restaurantId: string, from: Date, to: Date) {
  const [orders, menuItems, ingredients] = await Promise.all([
    prisma.order.findMany({
      where: { restaurantId, createdAt: { gte: from, lt: to }, status: { not: 'cancelled' } },
      select: { total: true, tip: true, paymentStatus: true, items: true, createdAt: true, updatedAt: true, servedAt: true },
    }),
    prisma.menuItem.findMany({
      where: { restaurantId },
      select: { id: true, name: true, recipe: true },
    }),
    prisma.ingredient.findMany({
      where: { restaurantId },
      select: { id: true, costPerUnit: true },
    }),
  ]);

  const costByIngredient = new Map(ingredients.map((i) => [i.id, i.costPerUnit]));
  const recipeCostByName = new Map<string, number>();
  for (const m of menuItems) {
    const unitCost = (m.recipe || []).reduce(
      (sum, r) => sum + (costByIngredient.get(r.ingredientId) || 0) * r.quantity,
      0,
    );
    recipeCostByName.set(m.name, unitCost);
  }

  const summary = { orders: orders.length, gross: 0, tips: 0, settled: 0, unpaid: 0, avgTurnoverMinutes: 0 };
  const itemMap = new Map<string, { _id: string; quantity: number; sales: number; cost: number; profit: number }>();
  const settlementMap = new Map<string, { _id: string; amount: number; count: number }>();
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, orders: 0, sales: 0 }));

  let turnoverSum = 0;
  let turnoverCount = 0;

  for (const order of orders) {
    summary.gross += order.total;
    summary.tips += order.tip;
    const h = order.createdAt.getHours();
    hourly[h].orders += 1;
    hourly[h].sales += order.total;

    if (order.servedAt) {
      turnoverSum += Math.max(1, Math.round((order.servedAt.getTime() - order.createdAt.getTime()) / 60000));
      turnoverCount += 1;
    }

    if (order.paymentStatus === 'paid') {
      summary.settled += order.total;
      const dayKey = order.updatedAt.toISOString().slice(0, 10);
      const dayEntry = settlementMap.get(dayKey) || { _id: dayKey, amount: 0, count: 0 };
      dayEntry.amount += order.total;
      dayEntry.count += 1;
      settlementMap.set(dayKey, dayEntry);
    } else {
      summary.unpaid += order.total;
    }

    for (const item of order.items) {
      const entry = itemMap.get(item.name) || { _id: item.name, quantity: 0, sales: 0, cost: 0, profit: 0 };
      const lineSales = item.quantity * item.unitPrice;
      const lineCost = (recipeCostByName.get(item.name) || 0) * item.quantity;
      entry.quantity += item.quantity;
      entry.sales += lineSales;
      entry.cost += lineCost;
      entry.profit = entry.sales - entry.cost;
      itemMap.set(item.name, entry);
    }
  }

  summary.avgTurnoverMinutes = turnoverCount ? Math.round(turnoverSum / turnoverCount) : 0;
  const popularItems = [...itemMap.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 20);
  const settlements = [...settlementMap.values()].sort((a, b) => a._id.localeCompare(b._id));
  return { from, to, summary, popularItems, settlements, peakHours: hourly };
}

router.get('/hotel/website', requireHotelManagement, asyncRoute(async (req, res) => {
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: req.auth!.restaurantId },
    select: { id: true, name: true, slug: true },
  });
  if (!restaurant) return res.status(404).json({ error: 'Hotel not found.' });
  const website = await getRestaurantWebsiteConfig(restaurant.id, restaurant.name);
  if (!website.enabled) {
    return res.status(403).json({ error: 'Live website is not enabled for this workspace.' });
  }
  const items = await prisma.menuItem.findMany({
    where: { restaurantId: restaurant.id },
    select: { category: true },
  });
  const categories = [...new Set(items.map((i) => i.category).filter(Boolean))];
  return res.json({ slug: restaurant.slug, restaurantName: restaurant.name, website, categories });
}));

router.patch('/hotel/website', requireHotelManagement, asyncRoute(async (req, res) => {
  if (!['hotel-superadmin', 'hotel-admin', 'admin'].includes(req.auth!.role)) {
    return res.status(403).json({ error: 'Hotel admin access is required to edit website settings.' });
  }
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: req.auth!.restaurantId },
    select: { id: true, name: true, slug: true },
  });
  if (!restaurant) return res.status(404).json({ error: 'Hotel not found.' });
  const current = await getRestaurantWebsiteConfig(restaurant.id, restaurant.name);
  if (!current.enabled) {
    return res.status(403).json({ error: 'Live website is not enabled for this workspace.' });
  }
  const body = req.body as Record<string, unknown>;

  const nextGoogleLink = body.googleLink !== undefined ? sanitizeHttpUrl(body.googleLink) : current.googleLink;
  if (body.googleLink && String(body.googleLink).trim() && !nextGoogleLink) {
    return res.status(400).json({ error: 'Google link must be a valid http/https URL.' });
  }
  const nextInstagram = body.instagramUrl !== undefined ? sanitizeHttpUrl(body.instagramUrl) : current.instagramUrl;
  const nextFacebook = body.facebookUrl !== undefined ? sanitizeHttpUrl(body.facebookUrl) : current.facebookUrl;
  const nextPattern: WebsitePattern =
    typeof body.pattern === 'string' && WEBSITE_PATTERNS.includes(body.pattern as WebsitePattern)
      ? (body.pattern as WebsitePattern)
      : current.pattern;

  const nextCustomSections: CustomWebsiteSection[] = Array.isArray(body.customSections)
    ? body.customSections
      .slice(0, 8)
      .map((raw): CustomWebsiteSection | null => {
        if (!raw || typeof raw !== 'object') return null;
        const s = raw as Record<string, unknown>;
        const id = String(s.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || randomUUID().slice(0, 8);
        const layout: CustomSectionLayout =
          s.layout === 'split' || s.layout === 'cards' ? s.layout : 'banner';
        return {
          id,
          enabled: s.enabled !== false,
          layout,
          eyebrow: String(s.eyebrow || '').trim().slice(0, 60),
          title: String(s.title || '').trim().slice(0, 120),
          body: String(s.body || '').trim().slice(0, 1200),
          ctaLabel: String(s.ctaLabel || '').trim().slice(0, 40),
          ctaUrl: sanitizeHttpUrl(s.ctaUrl),
          items: Array.isArray(s.items)
            ? s.items.map((item) => String(item).trim().slice(0, 140)).filter(Boolean).slice(0, 6)
            : [],
        };
      })
      .filter((s): s is CustomWebsiteSection => Boolean(s))
    : current.customSections;

  const validCustomKeys = new Set(nextCustomSections.map((s) => `custom:${s.id}`));
  const builtInSet = new Set<string>(DEFAULT_SECTION_ORDER);
  const nextSectionOrder: string[] = Array.isArray(body.sectionOrder)
    ? [
      ...new Set(
        body.sectionOrder
          .map((k) => String(k).trim())
          .filter((k) => builtInSet.has(k) || validCustomKeys.has(k)),
      ),
    ]
    : [...current.sectionOrder];
  for (const key of DEFAULT_SECTION_ORDER) {
    if (!nextSectionOrder.includes(key)) nextSectionOrder.push(key);
  }
  for (const key of validCustomKeys) {
    if (!nextSectionOrder.includes(key)) nextSectionOrder.push(key);
  }

  const next = {
    ...current,
    pattern: nextPattern,
    googleLink: nextGoogleLink,
    tagline: body.tagline !== undefined ? String(body.tagline).trim().slice(0, 80) : current.tagline,
    cuisineType: body.cuisineType !== undefined ? String(body.cuisineType).trim().slice(0, 80) : current.cuisineType,
    priceRange: body.priceRange !== undefined ? String(body.priceRange).trim().slice(0, 60) : current.priceRange,
    highlights: Array.isArray(body.highlights)
      ? body.highlights.map((h) => String(h).trim().slice(0, 80)).filter(Boolean).slice(0, 4)
      : current.highlights,
    sectionOrder: nextSectionOrder,
    customSections: nextCustomSections,
    heroTitle: body.heroTitle !== undefined ? String(body.heroTitle).trim().slice(0, 120) : current.heroTitle,
    heroSubtitle: body.heroSubtitle !== undefined ? String(body.heroSubtitle).trim().slice(0, 300) : current.heroSubtitle,
    aboutTitle: body.aboutTitle !== undefined ? String(body.aboutTitle).trim().slice(0, 120) : current.aboutTitle,
    aboutText: body.aboutText !== undefined ? String(body.aboutText).trim().slice(0, 2000) : current.aboutText,
    showMenuSection: body.showMenuSection !== undefined ? Boolean(body.showMenuSection) : current.showMenuSection,
    featuredCategories: Array.isArray(body.featuredCategories)
      ? body.featuredCategories.map((c) => String(c).trim()).filter(Boolean)
      : current.featuredCategories,
    showBookingSection: body.showBookingSection !== undefined ? Boolean(body.showBookingSection) : current.showBookingSection,
    showGallerySection: body.showGallerySection !== undefined ? Boolean(body.showGallerySection) : current.showGallerySection,
    showReviewsSection: body.showReviewsSection !== undefined ? Boolean(body.showReviewsSection) : current.showReviewsSection,
    footerAddress: body.footerAddress !== undefined ? String(body.footerAddress).trim().slice(0, 250) : current.footerAddress,
    footerPhone: body.footerPhone !== undefined ? String(body.footerPhone).trim().slice(0, 40) : current.footerPhone,
    footerEmail: body.footerEmail !== undefined ? String(body.footerEmail).trim().slice(0, 160) : current.footerEmail,
    footerHours: body.footerHours !== undefined ? String(body.footerHours).trim().slice(0, 120) : current.footerHours,
    footerNote: body.footerNote !== undefined ? String(body.footerNote).trim().slice(0, 240) : current.footerNote,
    instagramUrl: nextInstagram,
    facebookUrl: nextFacebook,
  };

  await saveRestaurantWebsiteConfig(restaurant.id, next);
  const io = req.app.get('io') as SocketServer;
  io.to(publicSiteRoom(restaurant.id)).emit('site:updated', next);
  return res.json({ website: next });
}));

router.post('/hotel/website/images', requireHotelManagement, upload.single('image'), asyncRoute(async (req, res) => {
  if (!['hotel-superadmin', 'hotel-admin', 'admin'].includes(req.auth!.role)) {
    return res.status(403).json({ error: 'Hotel admin access is required to upload website images.' });
  }
  if (!req.file) return res.status(400).json({ error: 'Choose a JPEG, PNG or WebP image under 5 MB.' });
  const detected = await fileTypeFromBuffer(req.file.buffer);
  if (!detected || !['image/jpeg', 'image/png', 'image/webp'].includes(detected.mime)) {
    return res.status(415).json({ error: 'Only JPEG, PNG and WebP images are allowed.' });
  }
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: req.auth!.restaurantId },
    select: { id: true, name: true },
  });
  if (!restaurant) return res.status(404).json({ error: 'Hotel not found.' });

  const current = await getRestaurantWebsiteConfig(restaurant.id, restaurant.name);
  if (!current.enabled) {
    return res.status(403).json({ error: 'Live website is not enabled for this workspace.' });
  }
  const cleanBuffer = stripImageMetadata(req.file.buffer, detected.mime);
  const dataUrl = `data:${detected.mime};base64,${cleanBuffer.toString('base64')}`;
  const target = String(req.body.target || 'gallery');
  const caption = String(req.body.caption || '').trim().slice(0, 120);

  let next = current;
  if (target === 'hero') {
    next = { ...current, heroImageUrl: dataUrl };
  } else {
    const newImage = { id: randomUUID(), url: dataUrl, caption };
    next = { ...current, galleryImages: [...current.galleryImages, newImage].slice(-12) };
  }
  await saveRestaurantWebsiteConfig(restaurant.id, next);
  const io = req.app.get('io') as SocketServer;
  io.to(publicSiteRoom(restaurant.id)).emit('site:updated', next);
  return res.status(201).json({ website: next });
}));

router.delete('/hotel/website/images/:imageId', requireHotelManagement, asyncRoute(async (req, res) => {
  if (!['hotel-superadmin', 'hotel-admin', 'admin'].includes(req.auth!.role)) {
    return res.status(403).json({ error: 'Hotel admin access is required to remove website images.' });
  }
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: req.auth!.restaurantId },
    select: { id: true, name: true },
  });
  if (!restaurant) return res.status(404).json({ error: 'Hotel not found.' });
  const current = await getRestaurantWebsiteConfig(restaurant.id, restaurant.name);
  if (!current.enabled) {
    return res.status(403).json({ error: 'Live website is not enabled for this workspace.' });
  }
  const imageId = param(req.params.imageId);
  const next =
    imageId === 'hero'
      ? { ...current, heroImageUrl: '' }
      : { ...current, galleryImages: current.galleryImages.filter((img) => img.id !== imageId) };
  await saveRestaurantWebsiteConfig(restaurant.id, next);
  const io = req.app.get('io') as SocketServer;
  io.to(publicSiteRoom(restaurant.id)).emit('site:updated', next);
  return res.json({ website: next });
}));

router.get('/hotel/reviews', requireHotelManagement, asyncRoute(async (req, res) => {
  const [reviews, hiddenIds] = await Promise.all([
    prisma.review.findMany({
      where: { restaurantId: req.auth!.restaurantId },
      orderBy: { createdAt: 'desc' },
      take: 60,
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        table: { select: { label: true } },
      },
    }),
    getHiddenReviewIds(req.auth!.restaurantId),
  ]);
  return res.json({
    reviews: reviews.map((r) => ({
      id: r.id,
      rating: r.rating,
      comment: r.comment,
      tableLabel: r.table?.label || 'Table',
      approved: !hiddenIds.has(r.id),
      createdAt: r.createdAt,
    })),
  });
}));

router.patch('/hotel/reviews/:id', requireHotelManagement, asyncRoute(async (req, res) => {
  if (!['hotel-superadmin', 'hotel-admin', 'admin', 'manager'].includes(req.auth!.role)) {
    return res.status(403).json({ error: 'Manager or admin access is required to moderate reviews.' });
  }
  const id = param(req.params.id);
  if (!isValidObjectId(id)) return res.status(404).json({ error: 'Review not found.' });
  const existing = await prisma.review.findFirst({
    where: { id, restaurantId: req.auth!.restaurantId },
    select: { id: true, rating: true, comment: true, createdAt: true },
  });
  if (!existing) return res.status(404).json({ error: 'Review not found.' });

  const approved = Boolean(req.body.approved);
  await setReviewApproval(existing.id, approved);
  await recordAudit({
    restaurantId: req.auth!.restaurantId,
    actorId: req.auth!.id,
    actorName: req.auth!.name,
    actorRole: req.auth!.role,
    action: approved ? 'review.approved' : 'review.hidden',
    targetType: 'Review',
    targetId: existing.id,
    details: `${existing.rating}★ review ${approved ? 'approved for' : 'hidden from'} public website`,
  });
  (req.app.get('io') as SocketServer).to(publicSiteRoom(req.auth!.restaurantId)).emit('review:moderated', {
    id: existing.id,
    approved,
    review: approved ? existing : undefined,
  });
  return res.json({ id: existing.id, approved });
}));

router.get('/hotel/settings', requireHotelManagement, asyncRoute(async (req, res) => {
  const [restaurant, extra] = await Promise.all([
    prisma.restaurant.findUnique({
      where: { id: req.auth!.restaurantId },
      select: { settings: true },
    }),
    getRestaurantExtra(req.auth!.restaurantId),
  ]);
  if (!restaurant) return res.status(404).json({ error: 'Hotel not found.' });
  return res.json({
    settings: {
      wifiSsid: restaurant.settings.wifiSsid || '',
      wifiPassword: restaurant.settings.wifiPassword || '',
      taxRate: restaurant.settings.taxRate,
      serviceCharge: restaurant.settings.serviceCharge,
      orderingPaused: extra.orderingPaused,
      gstin: extra.gstin,
      fssaiNumber: extra.fssaiNumber,
      address: extra.address,
      promos: extra.promos,
    },
  });
}));

router.patch('/hotel/settings', requireHotelManagement, asyncRoute(async (req, res) => {
  if (!['hotel-superadmin', 'hotel-admin', 'admin', 'manager'].includes(req.auth!.role)) {
    return res.status(403).json({ error: 'Manager or admin access is required to update hotel settings.' });
  }
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: req.auth!.restaurantId },
    select: { id: true, settings: true },
  });
  if (!restaurant) return res.status(404).json({ error: 'Hotel not found.' });

  const body = req.body as Record<string, unknown>;
  const nextSettings = {
    ...restaurant.settings,
    wifiSsid: body.wifiSsid !== undefined ? String(body.wifiSsid).trim().slice(0, 64) : restaurant.settings.wifiSsid,
    wifiPassword: body.wifiPassword !== undefined ? String(body.wifiPassword).trim().slice(0, 64) : restaurant.settings.wifiPassword,
    taxRate: body.taxRate !== undefined ? Math.max(0, Math.min(0.5, Number(body.taxRate) || 0)) : restaurant.settings.taxRate,
    serviceCharge: body.serviceCharge !== undefined ? Math.max(0, Math.min(0.5, Number(body.serviceCharge) || 0)) : restaurant.settings.serviceCharge,
  };
  await prisma.restaurant.update({
    where: { id: restaurant.id },
    data: { settings: nextSettings },
  });

  const extraPatch: Record<string, unknown> = {};
  if (body.gstin !== undefined) extraPatch.gstin = String(body.gstin).trim().slice(0, 24);
  if (body.fssaiNumber !== undefined) extraPatch.fssaiNumber = String(body.fssaiNumber).trim().slice(0, 24);
  if (body.address !== undefined) extraPatch.address = String(body.address).trim().slice(0, 200);
  if (Array.isArray(body.promos)) {
    extraPatch.promos = (body.promos as Array<Record<string, unknown>>)
      .map((p) => ({
        code: String(p.code || '').trim().toUpperCase().slice(0, 20),
        discountPct: Math.max(1, Math.min(80, Number(p.discountPct) || 10)),
        minOrder: Math.max(0, Number(p.minOrder) || 0),
        label: String(p.label || '').trim().slice(0, 60),
      }))
      .filter((p) => p.code);
  }

  let extra = Object.keys(extraPatch).length > 0
    ? await setRestaurantExtra(restaurant.id, extraPatch)
    : await getRestaurantExtra(restaurant.id);

  let orderingPaused = extra.orderingPaused;
  if (typeof body.orderingPaused === 'boolean') {
    orderingPaused = await setOrderingPaused(restaurant.id, body.orderingPaused);
    await recordAudit({
      restaurantId: restaurant.id,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: orderingPaused ? 'service.ordering_paused' : 'service.ordering_resumed',
      targetType: 'Restaurant',
      targetId: restaurant.id,
      details: orderingPaused ? 'Paused guest QR ordering for rush control' : 'Resumed guest QR ordering',
    });
    const io = req.app.get('io') as SocketServer;
    io.to(restaurantRoom(restaurant.id)).emit('restaurant:status', { orderingPaused });
    io.to(publicSiteRoom(restaurant.id)).emit('restaurant:status', { orderingPaused });
  }

  return res.json({
    settings: {
      wifiSsid: nextSettings.wifiSsid,
      wifiPassword: nextSettings.wifiPassword,
      taxRate: nextSettings.taxRate,
      serviceCharge: nextSettings.serviceCharge,
      orderingPaused,
      gstin: extra.gstin,
      fssaiNumber: extra.fssaiNumber,
      address: extra.address,
      promos: extra.promos,
    },
  });
}));

router.get('/hotel/shift-summary', requireHotelManagement, asyncRoute(async (req, res) => {
  const restaurantId = req.auth!.restaurantId;
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [ordersToday, auditsToday, openCallTables, pendingCashOrders] = await Promise.all([
    prisma.order.findMany({
      where: { restaurantId, createdAt: { gte: startOfToday }, status: { not: 'cancelled' } },
      select: { id: true, station: true, status: true, createdAt: true, servedAt: true, total: true },
    }),
    prisma.auditLog.findMany({
      where: { restaurantId, createdAt: { gte: startOfToday } },
      orderBy: { createdAt: 'desc' },
      select: { actorName: true, actorRole: true, action: true, details: true },
    }),
    prisma.table.count({
      where: { restaurantId, callAt: { not: null } },
    }),
    prisma.order.findMany({
      where: { restaurantId, paymentStatus: 'cash-pending', status: { not: 'cancelled' } },
      include: { table: { select: { label: true } } },
    }),
  ]);

  const waiterMap = new Map<string, { waiterName: string; role: string; billsSettled: number; cashCollected: number }>();
  let resolvedCallsToday = 0;

  for (const log of auditsToday) {
    if (log.action === 'table.call_resolved' || log.action === 'table.help_resolved') {
      resolvedCallsToday += 1;
    }
    if (
      log.action === 'billing.cash' ||
      log.action === 'billing.cash_confirmed' ||
      log.action === 'billing.table_settled'
    ) {
      const amountMatch = /₹\s*([0-9]+(?:\.[0-9]+)?)/.exec(log.details);
      const amount = amountMatch ? Number(amountMatch[1]) || 0 : 0;
      const isCash = log.action !== 'billing.table_settled' || /\bvia cash\b/i.test(log.details);
      const key = log.actorName || 'Staff';
      const entry = waiterMap.get(key) || { waiterName: key, role: log.actorRole, billsSettled: 0, cashCollected: 0 };
      entry.billsSettled += 1;
      if (isCash) entry.cashCollected = Math.round((entry.cashCollected + amount) * 100) / 100;
      waiterMap.set(key, entry);
    }
  }

  const stationMap = new Map<string, { station: string; totalOrders: number; servedCount: number; totalPrepMinutes: number }>();
  for (const ord of ordersToday) {
    const st = ord.station || 'hot-line';
    const cur = stationMap.get(st) || { station: st, totalOrders: 0, servedCount: 0, totalPrepMinutes: 0 };
    cur.totalOrders += 1;
    if (ord.servedAt) {
      const mins = Math.max(1, (ord.servedAt.getTime() - ord.createdAt.getTime()) / 60000);
      cur.servedCount += 1;
      cur.totalPrepMinutes += mins;
    }
    stationMap.set(st, cur);
  }

  const stationPrep = [...stationMap.values()].map((s) => ({
    station: s.station,
    totalOrders: s.totalOrders,
    servedCount: s.servedCount,
    avgPrepMinutes: s.servedCount > 0 ? Math.round((s.totalPrepMinutes / s.servedCount) * 10) / 10 : null,
  }));

  const pendingCashHandovers = pendingCashOrders.map((o) => ({
    orderId: o.id,
    orderNumber: o.orderNumber,
    tableLabel: o.table?.label || 'Table',
    total: o.total,
  }));

  const rawPetty = (await prisma.$runCommandRaw({
    find: 'PettyCashLog',
    filter: { restaurantId, createdAt: { $gte: startOfToday } },
    sort: { createdAt: -1 },
  }).catch(() => ({ cursor: { firstBatch: [] } }))) as {
    cursor?: { firstBatch?: Array<{ id?: string; amount: number; reason: string; receiptNote?: string; actorName: string; createdAt: string }> };
  };
  const pettyCashEntries = rawPetty.cursor?.firstBatch || [];
  const pettyCashTotal = pettyCashEntries.reduce((s, p) => s + (Number(p.amount) || 0), 0);

  return res.json({
    waiterCollections: [...waiterMap.values()].sort((a, b) => b.cashCollected - a.cashCollected),
    stationPrep,
    tableCalls: {
      resolvedToday: resolvedCallsToday,
      openNow: openCallTables,
    },
    pendingCashHandovers,
    pendingCashTotal: pendingCashHandovers.reduce((sum, item) => sum + item.total, 0),
    pettyCashEntries,
    pettyCashTotal,
  });
}));

router.post('/hotel/petty-cash', requireHotelManagement, asyncRoute(async (req, res) => {
  const amount = Math.max(0.01, Number(req.body?.amount) || 0);
  const reason = String(req.body?.reason || '').trim().slice(0, 120);
  const receiptNote = String(req.body?.receiptNote || '').trim().slice(0, 120);
  if (!reason || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Valid amount and reason are required.' });
  }
  const entry = {
    id: randomUUID(),
    restaurantId: req.auth!.restaurantId,
    amount: Math.round(amount * 100) / 100,
    reason,
    receiptNote,
    actorName: req.auth!.name,
    createdAt: new Date(),
  };
  await prisma.$runCommandRaw({
    insert: 'PettyCashLog',
    documents: [entry],
  });
  await recordAudit({
    restaurantId: req.auth!.restaurantId,
    actorId: req.auth!.id,
    actorName: req.auth!.name,
    actorRole: req.auth!.role,
    action: 'cash.petty_payout',
    targetType: 'Restaurant',
    targetId: req.auth!.restaurantId,
    details: `Petty cash payout ₹${entry.amount} — ${reason}${receiptNote ? ` (${receiptNote})` : ''}`,
  });
  return res.status(201).json({ entry });
}));

router.get('/hotel/wastage-summary', requireHotelManagement, asyncRoute(async (req, res) => {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const logs = await prisma.auditLog.findMany({
    where: {
      restaurantId: req.auth!.restaurantId,
      createdAt: { gte: since },
      action: { in: ['inventory.waste', 'order.cancelled'] },
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });

  const reasonMap = new Map<string, { reason: string; count: number; totalLoss: number }>();
  for (const log of logs) {
    let reason = 'Other';
    if (log.action === 'order.cancelled') {
      const m = /Reason:\s*([^)]+)/i.exec(log.details) || /\(([^)]+)\)$/.exec(log.details);
      reason = m ? m[1].trim() : 'Kitchen Void';
    } else {
      const m = /:\s*([^(]+)\s*\(/.exec(log.details);
      reason = m ? m[1].trim() : 'Spoilage';
    }
    const amtMatch = /(?:loss\s*₹|₹)\s*([0-9]+(?:\.[0-9]+)?)/i.exec(log.details);
    const loss = amtMatch ? Number(amtMatch[1]) || 0 : 0;
    const cur = reasonMap.get(reason) || { reason, count: 0, totalLoss: 0 };
    cur.count += 1;
    cur.totalLoss = Math.round((cur.totalLoss + loss) * 100) / 100;
    reasonMap.set(reason, cur);
  }

  return res.json({
    reasons: [...reasonMap.values()].sort((a, b) => b.totalLoss - a.totalLoss || b.count - a.count),
    totalLoss: [...reasonMap.values()].reduce((s, r) => s + r.totalLoss, 0),
  });
}));

router.get('/hotel/branches', requireHotelManagement, asyncRoute(async (req, res) => {
  const currentStaff = await prisma.staff.findUnique({
    where: { id: req.auth!.id },
    select: { email: true },
  });
  if (!currentStaff) return res.json({ branches: [] });
  const memberships = await prisma.staff.findMany({
    where: { email: currentStaff.email, active: true },
    include: { restaurant: { select: { id: true, name: true, slug: true, city: true, status: true } } },
  });
  return res.json({
    branches: memberships
      .filter((m) => m.restaurant && m.restaurant.status !== 'suspended')
      .map((m) => ({
        restaurantId: m.restaurant.id,
        name: m.restaurant.name,
        slug: m.restaurant.slug,
        city: m.restaurant.city,
        role: m.role,
        current: m.restaurant.id === req.auth!.restaurantId,
      })),
  });
}));

router.post('/hotel/switch-branch', requireHotelManagement, asyncRoute(async (req, res) => {
  const targetRestaurantId = String(req.body?.restaurantId || '').trim();
  const currentStaff = await prisma.staff.findUnique({
    where: { id: req.auth!.id },
    select: { email: true },
  });
  if (!currentStaff || !targetRestaurantId) {
    return res.status(400).json({ error: 'Valid branch ID is required.' });
  }
  const targetStaff = await prisma.staff.findFirst({
    where: { email: currentStaff.email, restaurantId: targetRestaurantId, active: true },
    include: { restaurant: { select: { id: true, name: true, slug: true, status: true } } },
  });
  if (!targetStaff || targetStaff.restaurant.status === 'suspended') {
    return res.status(403).json({ error: 'You do not have active access to that branch.' });
  }
  const accessToken = signToken(targetStaff);
  const refreshToken = await createRefreshTokenRecord({
    userId: targetStaff.id,
    scope: 'hotel',
    restaurantId: targetStaff.restaurant.id,
  });
  setAuthCookies(res, {
    accessCookie: ACCESS_COOKIE,
    refreshCookie: REFRESH_COOKIE,
    accessToken,
    refreshToken,
  });
  return res.json({
    ok: true,
    token: accessToken,
    restaurant: targetStaff.restaurant,
  });
}));

router.get('/hotel/eod-digest', requireHotelManagement, asyncRoute(async (req, res) => {
  const restaurantId = req.auth!.restaurantId;
  const ownerPhone = String(req.query.phone || '').trim();
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [restaurant, paidToday, menuItems, ingredients, wasteLogs] = await Promise.all([
    prisma.restaurant.findUnique({ where: { id: restaurantId }, select: { name: true } }),
    prisma.order.findMany({
      where: {
        restaurantId,
        paymentStatus: 'paid',
        status: { not: 'cancelled' },
        OR: [{ paidAt: { gte: startOfToday } }, { createdAt: { gte: startOfToday } }],
      },
    }),
    prisma.menuItem.findMany({ where: { restaurantId }, select: { id: true, recipe: true } }),
    prisma.ingredient.findMany({ where: { restaurantId }, select: { id: true, costPerUnit: true, stock: true, lowStockThreshold: true } }),
    prisma.auditLog.findMany({
      where: { restaurantId, createdAt: { gte: startOfToday }, action: { in: ['inventory.waste', 'order.cancelled'] } },
      select: { details: true },
    }),
  ]);

  const recipeMap = new Map(menuItems.map((m) => [m.id, m.recipe.map((r) => ({ ingredientId: r.ingredientId, quantity: r.quantity }))]));
  const costMap = new Map(ingredients.map((i) => [i.id, i.costPerUnit]));

  let grossSales = 0;
  let cashTotal = 0;
  let digitalTotal = 0;
  let revenueExTax = 0;
  let recipeCogs = 0;

  for (const ord of paidToday) {
    grossSales += ord.total;
    if ((ord.paymentMethod || '').toLowerCase() === 'cash') cashTotal += ord.total;
    else digitalTotal += ord.total;
    const m = computeOrderMargin(ord.subtotal, ord.items, recipeMap, costMap);
    revenueExTax += m.revenueExTax;
    recipeCogs += m.recipeCost;
  }

  const marginPct = revenueExTax > 0 ? roundMoney(((revenueExTax - recipeCogs) / revenueExTax) * 100) : 0;
  const lowStockCount = ingredients.filter((i) => i.stock <= i.lowStockThreshold).length;
  let wastageLoss = 0;
  for (const w of wasteLogs) {
    const m = /(?:loss\s*₹|₹)\s*([0-9]+(?:\.[0-9]+)?)/i.exec(w.details);
    if (m) wastageLoss += Number(m[1]) || 0;
  }

  const dateLabel = startOfToday.toLocaleDateString('en-IN');
  const text = [
    `*${restaurant?.name || 'Restaurant'} — EOD Digest (${dateLabel})*`,
    `• Gross Sales (${paidToday.length} bills): ₹${roundMoney(grossSales).toLocaleString('en-IN')}`,
    `• Cash: ₹${roundMoney(cashTotal).toLocaleString('en-IN')} | Digital/UPI: ₹${roundMoney(digitalTotal).toLocaleString('en-IN')}`,
    `• Food Margin: ${marginPct}% (COGS ₹${roundMoney(recipeCogs).toLocaleString('en-IN')})`,
    `• Wastage / Voids Today: ₹${roundMoney(wastageLoss).toLocaleString('en-IN')}`,
    `• Low-Stock Alerts for Tomorrow: ${lowStockCount} item(s)`,
  ].join('\n');

  return res.json({
    summaryText: text,
    whatsappUrl: ownerPhone ? buildWhatsAppLink(ownerPhone, text) : '',
    metrics: {
      billCount: paidToday.length,
      grossSales: roundMoney(grossSales),
      cashTotal: roundMoney(cashTotal),
      digitalTotal: roundMoney(digitalTotal),
      marginPct,
      wastageLoss: roundMoney(wastageLoss),
      lowStockCount,
    },
  });
}));

export default router;
