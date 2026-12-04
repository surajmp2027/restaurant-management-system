import { createHmac, randomUUID } from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { Server as SocketServer } from 'socket.io';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { enumerationGuard, recordInvalidTableLookup } from '../lib/enumeration-guard.js';
import { effectiveMenuPrice, resolveMenuOptions } from '../lib/menu-pricing.js';
import { getMenuExtraMap } from '../lib/menu-extra.js';
import { sendPushToRestaurant, storePushSubscription } from '../lib/push.js';
import { syncMenuAvailabilityFromStock } from '../lib/auto86.js';
import { applyPromoCode, computeSurgeMinutes, getOrderingPaused, getRestaurantExtra } from '../lib/restaurant-status.js';
import { getHiddenReviewIds } from '../lib/reviews.js';
import { resolveAssignedStaffIdsForTable } from '../lib/staff-permissions.js';
import { getTablePin, signTablePinToken, verifyTablePinCode, verifyTablePinToken } from '../lib/table-pin.js';
import { isValidObjectId, param, serializeOrder, withMongoId } from '../lib/serializers.js';
import { validateBody } from '../lib/validate.js';
import { getRestaurantWebsiteConfig } from '../lib/website-config.js';
import { recordAudit } from '../lib/audit.js';
import { getActiveTableReservation, getWaitlistExtraMap, setWaitlistExtra, timesOverlap, type WaitlistExtra } from './waitlist.js';
import { publicSiteRoom, restaurantRoom, tableRoom } from '../realtime/socket.js';

const router = Router();
const publicTable = (code: string | string[] | undefined) => prisma.table.findUnique({ where: { publicCode: param(code) } });
const orderLimiter = rateLimit({ windowMs: 5 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false });
const callStaffLimiter = rateLimit({ windowMs: 5 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false });
const reviewLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false });
const siteReadLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false });
const tableReadLimiter = rateLimit({ windowMs: 60 * 1000, limit: 40, standardHeaders: 'draft-8', legacyHeaders: false });
const reservationLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: 'draft-8', legacyHeaders: false });

/** Strict public DTO projection — never leaks recipe, costPerUnit, station, or restaurantId. */
function toPublicMenuItem(
  item: {
    id: string;
    name: string;
    description: string;
    category: string;
    price: number;
    happyHourPrice: number | null;
    availableFrom: string;
    availableTo: string;
    isCombo: boolean;
    prepMinutes: number;
    dietary: string[];
    allergens: string[];
    spiceLevel: string;
    portion: string;
    options: Array<{ name: string; choices: Array<{ name: string; priceDelta: number }> }>;
    pairedItemIds: string[];
    isAvailable: boolean;
    imageUrl: string;
  },
  now = new Date(),
) {
  const { effectivePrice, isHappyHour } = effectiveMenuPrice(item, now);
  return {
    _id: item.id,
    id: item.id,
    name: item.name,
    description: item.description,
    category: item.category,
    price: item.price,
    effectivePrice,
    isHappyHour,
    isCombo: item.isCombo,
    prepMinutes: item.prepMinutes,
    dietary: item.dietary,
    allergens: item.allergens,
    spiceLevel: item.spiceLevel,
    portion: item.portion,
    options: item.options,
    pairedItemIds: item.pairedItemIds,
    isAvailable: item.isAvailable,
    imageUrl: item.imageUrl,
  };
}

const orderOptionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  priceDelta: z.number().default(0),
});

const createOrderSchema = z.object({
  guestName: z.string().trim().max(80).default('Table guest'),
  tip: z.coerce.number().min(0).default(0),
  clearSharedCart: z.boolean().default(false),
  items: z.array(z.object({
    itemId: z.string().refine(isValidObjectId, { message: 'Invalid menu item ID.' }),
    quantity: z.coerce.number().int().min(1).max(30),
    options: z.array(orderOptionSchema).default([]),
    notes: z.string().max(240).default(''),
  })).min(1).max(30),
});

const sharedCartSchema = z.object({
  guestId: z.string().trim().min(1).max(60),
  guestName: z.string().trim().min(1).max(60).default('Guest'),
  itemId: z.string().refine(isValidObjectId),
  quantity: z.coerce.number().int().min(0).max(30),
  options: z.array(orderOptionSchema).default([]),
  notes: z.string().max(240).default(''),
});

router.get('/tables/:code', tableReadLimiter, enumerationGuard, asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) {
    recordInvalidTableLookup(req);
    return res.status(404).json({ error: 'This table link is not valid.' });
  }

  const [restaurant, rawMenu, activePin, restaurantExtra, allTables, waitingParties, menuExtraMap] = await Promise.all([
    prisma.restaurant.findUnique({
      where: { id: table.restaurantId },
      select: { id: true, name: true, settings: true },
    }),
    prisma.menuItem.findMany({
      where: { restaurantId: table.restaurantId, isAvailable: true },
    }),
    getTablePin(table.id),
    getRestaurantExtra(table.restaurantId),
    prisma.table.findMany({
      where: { restaurantId: table.restaurantId },
      select: { status: true },
    }),
    prisma.waitlistEntry.count({
      where: { restaurantId: table.restaurantId, status: { in: ['waiting', 'notified'] } },
    }),
    getMenuExtraMap(table.restaurantId),
  ]);
  const orderingPaused = restaurantExtra.orderingPaused;
  const availableTables = allTables.filter((t) => t.status === 'available').length;
  const liveOccupancy = {
    availableTables,
    totalTables: allTables.length,
    estimatedWaitMinutes: availableTables > 0 ? 0 : Math.max(8, waitingParties * 8),
  };

  const now = new Date();
  const menu = rawMenu
    .map((item) => {
      const ext = menuExtraMap.get(item.id);
      return {
        ...toPublicMenuItem(item, now),
        sortOrder: ext?.sortOrder ?? 9999,
        translations: ext?.translations || {},
      };
    })
    .sort((a, b) => a.sortOrder - b.sortOrder);

  // Smart recommendations: combos, drinks/desserts, or explicitly paired items
  const recommendations = menu
    .filter((item) => item.isCombo || ['Drinks', 'Desserts'].includes(item.category))
    .slice(0, 4);

  return res.json({
    restaurant: restaurant
      ? {
          _id: restaurant.id,
          name: restaurant.name,
          settings: {
            wifiSsid: restaurant.settings.wifiSsid,
            wifiPassword: restaurant.settings.wifiPassword,
            currency: restaurant.settings.currency,
            orderingPaused,
            gstin: restaurantExtra.gstin,
            fssaiNumber: restaurantExtra.fssaiNumber,
            address: restaurantExtra.address,
            promos: restaurantExtra.promos,
          },
        }
      : null,
    table: { id: table.id, label: table.label, seats: table.seats, pinRequired: Boolean(activePin) },
    menu,
    sharedCart: table.sharedCart || [],
    recommendations,
    liveOccupancy,
  });
}));

router.post('/tables/:code/verify-pin', callStaffLimiter, enumerationGuard, asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) {
    recordInvalidTableLookup(req);
    return res.status(404).json({ error: 'This table link is not valid.' });
  }
  const activePin = await getTablePin(table.id);
  if (!activePin) {
    return res.json({ ok: true, pinRequired: false, pinToken: '' });
  }
  const provided = String(req.body?.pin || '').trim();
  if (!verifyTablePinCode(activePin, provided)) {
    return res.status(403).json({ error: 'Incorrect 4-digit table PIN. Ask your server for the active table PIN.' });
  }
  return res.json({ ok: true, pinRequired: true, pinToken: signTablePinToken(table.id, activePin) });
}));

async function ensureTablePinAuthorized(tableId: string, req: { headers: Record<string, unknown>; body?: Record<string, unknown> }): Promise<boolean> {
  const activePin = await getTablePin(tableId);
  if (!activePin) return true;
  const headerToken = String(req.headers['x-table-pin-token'] || '');
  const bodyToken = String(req.body?.pinToken || '');
  const bodyPin = String(req.body?.pin || '');
  return (
    verifyTablePinToken(tableId, activePin, headerToken) ||
    verifyTablePinToken(tableId, activePin, bodyToken) ||
    verifyTablePinCode(activePin, bodyPin)
  );
}

router.post('/tables/:code/cart', validateBody(sharedCartSchema), asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });
  if (!(await ensureTablePinAuthorized(table.id, req))) {
    return res.status(403).json({ error: 'Enter the 4-digit table PIN from your server to order.', pinRequired: true });
  }

  const menuItem = await prisma.menuItem.findFirst({
    where: { id: req.body.itemId, restaurantId: table.restaurantId, isAvailable: true },
  });
  if (!menuItem) return res.status(404).json({ error: 'Menu item is unavailable.' });

  const { effectivePrice } = effectiveMenuPrice(menuItem);
  const resolvedOptions = resolveMenuOptions(menuItem.options, req.body.options);
  const optionsDelta = resolvedOptions.reduce((sum, opt) => sum + opt.priceDelta, 0);
  const currentCart = [...(table.sharedCart || [])];
  const optionKey = JSON.stringify(resolvedOptions);
  const idx = currentCart.findIndex(
    (entry) => entry.guestId === req.body.guestId && entry.itemId === menuItem.id && JSON.stringify(entry.options) === optionKey,
  );

  if (req.body.quantity === 0) {
    if (idx >= 0) currentCart.splice(idx, 1);
  } else if (idx >= 0) {
    currentCart[idx] = {
      ...currentCart[idx],
      quantity: req.body.quantity,
      notes: req.body.notes,
      unitPrice: effectivePrice + optionsDelta,
    };
  } else {
    currentCart.push({
      guestId: req.body.guestId,
      guestName: req.body.guestName,
      itemId: menuItem.id,
      name: menuItem.name,
      quantity: req.body.quantity,
      unitPrice: effectivePrice + optionsDelta,
      options: resolvedOptions,
      notes: req.body.notes,
    });
  }

  const updated = await prisma.table.update({
    where: { id: table.id },
    data: { sharedCart: currentCart },
    select: { sharedCart: true },
  });

  (req.app.get('io') as SocketServer).to(tableRoom(table.id)).emit('cart:updated', updated.sharedCart);
  return res.json({ sharedCart: updated.sharedCart });
}));

router.delete('/tables/:code/cart', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });

  await prisma.table.update({ where: { id: table.id }, data: { sharedCart: [] } });
  (req.app.get('io') as SocketServer).to(tableRoom(table.id)).emit('cart:updated', []);
  return res.json({ sharedCart: [] });
}));

router.post('/tables/:code/orders', orderLimiter, validateBody(createOrderSchema), asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });
  if (await getOrderingPaused(table.restaurantId)) {
    return res.status(503).json({
      error: 'Online QR ordering is temporarily paused during peak kitchen rush. Please call your server or try again shortly.',
      orderingPaused: true,
    });
  }
  if (!(await ensureTablePinAuthorized(table.id, req))) {
    return res.status(403).json({ error: 'Enter the 4-digit table PIN from your server to place an order.', pinRequired: true });
  }

  const reservation = await getActiveTableReservation(table.restaurantId, table.id);
  if (reservation) {
    return res.status(403).json({
      error: `${table.label} is reserved (${reservation.reservedFrom}–${reservation.reservedTo}) for ${reservation.guestName}. Ask staff to seat your party.`,
    });
  }

  const requestedItems = req.body.items as Array<{
    itemId: string;
    quantity: number;
    options: Array<{ name: string; priceDelta: number }>;
    notes: string;
  }>;
  const ids = [...new Set<string>(requestedItems.map((item) => item.itemId))];

  const menuItems = await prisma.menuItem.findMany({
    where: { id: { in: ids }, restaurantId: table.restaurantId, isAvailable: true },
  });
  const menuById = new Map(menuItems.map((item) => [item.id, item]));
  if (menuById.size !== ids.length) {
    return res.status(400).json({ error: 'One or more items are unavailable.' });
  }

  const now = new Date();
  const items = requestedItems.map((requested) => {
    const menuItem = menuById.get(requested.itemId)!;
    const { effectivePrice } = effectiveMenuPrice(menuItem, now);
    const resolvedOptions = resolveMenuOptions(menuItem.options, requested.options);
    const optionsDelta = resolvedOptions.reduce((sum, opt) => sum + opt.priceDelta, 0);
    return {
      itemId: menuItem.id,
      name: menuItem.name,
      quantity: requested.quantity,
      unitPrice: effectivePrice + optionsDelta,
      options: resolvedOptions,
      notes: requested.notes,
    };
  });

  const rawSubtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const [restaurant, restaurantExtra, activeTicketCount] = await Promise.all([
    prisma.restaurant.findUnique({
      where: { id: table.restaurantId },
      select: { settings: true },
    }),
    getRestaurantExtra(table.restaurantId),
    prisma.order.count({
      where: { restaurantId: table.restaurantId, status: { in: ['received', 'preparing'] } },
    }),
  ]);
  const { discount: promoDiscount, appliedCode } = applyPromoCode(rawSubtotal, req.body?.promoCode, restaurantExtra.promos);
  const subtotal = Math.max(0, rawSubtotal - promoDiscount);
  const tax = Math.round(subtotal * (restaurant?.settings?.taxRate || 0));
  const tip = Number(req.body.tip || 0);
  if (tip > rawSubtotal) {
    return res.status(400).json({ error: 'Tip must be between zero and the order subtotal.' });
  }

  const baseEstimated = Math.max(...menuItems.map((m) => m.prepMinutes || 12), 5);
  const estimatedMinutes = computeSurgeMinutes(baseEstimated, activeTicketCount);
  const order = await prisma.order.create({
    data: {
      restaurantId: table.restaurantId,
      tableId: table.id,
      orderNumber: `W-${randomUUID().slice(0, 8).toUpperCase()}`,
      guestName: appliedCode ? `${req.body.guestName || 'Table guest'} (${appliedCode})` : (req.body.guestName || 'Table guest'),
      items,
      subtotal,
      tax,
      tip,
      total: subtotal + tax + tip,
      estimatedMinutes,
      station: items.length === 1 ? menuById.get(items[0].itemId)!.station : 'multiple',
    },
  });

  if (req.body.clearSharedCart) {
    await prisma.table.update({ where: { id: table.id }, data: { sharedCart: [] } });
    (req.app.get('io') as SocketServer).to(tableRoom(table.id)).emit('cart:updated', []);
  }

  // Deduct recipe-level ingredient stock and emit low-stock alerts
  const io = req.app.get('io') as SocketServer;
  for (const ordered of items) {
    const menuItem = menuById.get(ordered.itemId);
    if (!menuItem?.recipe?.length) continue;
    for (const ing of menuItem.recipe) {
      const used = ing.quantity * ordered.quantity;
      const updatedIng = await prisma.ingredient.findFirst({
        where: { id: ing.ingredientId, restaurantId: table.restaurantId },
      });
      if (!updatedIng) continue;
      const nextStock = Math.max(0, updatedIng.stock - used);
      const saved = await prisma.ingredient.update({
        where: { id: updatedIng.id },
        data: { stock: nextStock },
      });
      await recordAudit({
        restaurantId: table.restaurantId,
        actorId: 'system',
        actorName: `Order ${order.orderNumber}`,
        actorRole: 'guest',
        action: 'inventory.updated',
        targetType: 'Ingredient',
        targetId: saved.id,
        details: `${saved.name}: stock ${updatedIng.stock} -> ${saved.stock} ${saved.unit} (-${used} from ${order.orderNumber})`,
      }).catch(() => undefined);
      if (saved.stock <= saved.lowStockThreshold) {
        io.to(restaurantRoom(table.restaurantId)).emit('inventory:low', {
          ingredientId: saved.id,
          name: saved.name,
          stock: saved.stock,
          unit: saved.unit,
        });
        void sendPushToRestaurant(table.restaurantId, {
          title: 'Low-stock alert',
          body: `${saved.name} is down to ${saved.stock} ${saved.unit}.`,
          data: { ingredientId: saved.id },
        }).catch(() => undefined);
      }
    }
  }

  await syncMenuAvailabilityFromStock(table.restaurantId, io).catch(() => undefined);

  io.to(restaurantRoom(table.restaurantId)).emit('order:created', serializeOrder(order));
  io.to(tableRoom(table.id)).emit('order:created', {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    estimatedMinutes: order.estimatedMinutes,
  });

  return res.status(201).json({
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      estimatedMinutes: order.estimatedMinutes,
      subtotal,
      tax,
      total: order.total,
    },
  });
}));

router.patch('/tables/:code/orders/:orderId/grace', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });
  const orderId = param(req.params.orderId);
  if (!isValidObjectId(orderId)) return res.status(404).json({ error: 'Order not found.' });
  const existing = await prisma.order.findFirst({ where: { id: orderId, tableId: table.id } });
  if (!existing) return res.status(404).json({ error: 'Order not found.' });
  if (existing.status !== 'received') {
    return res.status(409).json({ error: 'Kitchen has already started preparing this order.' });
  }
  const ageMs = Date.now() - existing.createdAt.getTime();
  if (ageMs > 5 * 60 * 1000) {
    return res.status(409).json({ error: 'The 5-minute edit/cancel window has expired.' });
  }

  const action = String(req.body?.action || 'note');
  const io = req.app.get('io') as SocketServer;
  if (action === 'cancel') {
    const cancelled = await prisma.order.update({
      where: { id: existing.id },
      data: { status: 'cancelled' },
      include: { table: { select: { id: true, label: true } } },
    });
    await recordAudit({
      restaurantId: table.restaurantId,
      actorId: 'guest',
      actorName: existing.guestName,
      actorRole: 'guest',
      action: 'order.cancelled',
      targetType: 'Order',
      targetId: existing.id,
      details: `Cancelled ${existing.orderNumber} within grace window (Guest Changed Mind)`,
    });
    const serialized = serializeOrder(cancelled);
    io.to(restaurantRoom(table.restaurantId)).emit('order:updated', serialized);
    return res.json({ ok: true, cancelled: true, order: serialized });
  }

  const note = String(req.body?.notes || '').trim().slice(0, 140);
  const updatedItems = existing.items.map((item, idx) => (idx === 0 ? { ...item, notes: note } : item));
  const updated = await prisma.order.update({
    where: { id: existing.id },
    data: { items: updatedItems },
    include: { table: { select: { id: true, label: true } } },
  });
  const serialized = serializeOrder(updated);
  io.to(restaurantRoom(table.restaurantId)).emit('order:updated', serialized);
  return res.json({ ok: true, order: serialized });
}));

router.post('/site/:slug/takeaway', orderLimiter, asyncRoute(async (req, res) => {
  const slug = param(req.params.slug).toLowerCase().trim();
  const restaurant = await prisma.restaurant.findUnique({
    where: { slug },
    select: { id: true, name: true, status: true, settings: true },
  });
  if (!restaurant || restaurant.status === 'suspended') {
    return res.status(404).json({ error: 'Restaurant not found.' });
  }
  const guestName = String(req.body?.guestName || 'Takeaway Guest').trim().slice(0, 80);
  const phone = String(req.body?.phone || '').trim().slice(0, 30);
  const requestedItems = Array.isArray(req.body?.items) ? (req.body.items as Array<{ itemId: string; quantity: number }>) : [];
  if (!requestedItems.length) return res.status(400).json({ error: 'Select at least one dish for takeaway.' });

  const ids = [...new Set(requestedItems.map((i) => i.itemId).filter(isValidObjectId))];
  const menuItems = await prisma.menuItem.findMany({ where: { id: { in: ids }, restaurantId: restaurant.id, isAvailable: true } });
  const byId = new Map(menuItems.map((m) => [m.id, m]));
  if (byId.size !== ids.length) return res.status(400).json({ error: 'One or more dishes are unavailable.' });

  let counterTable = await prisma.table.findFirst({
    where: { restaurantId: restaurant.id, label: 'Takeaway Counter' },
  });
  if (!counterTable) {
    counterTable = await prisma.table.create({
      data: {
        restaurantId: restaurant.id,
        publicCode: `tk-${randomUUID().slice(0, 8)}`,
        label: 'Takeaway Counter',
        seats: 1,
        floor: 'Takeaway',
        status: 'available',
      },
    });
  }

  const now = new Date();
  const items = requestedItems.map((r) => {
    const m = byId.get(r.itemId)!;
    const { effectivePrice } = effectiveMenuPrice(m, now);
    return { itemId: m.id, name: m.name, quantity: Math.max(1, Number(r.quantity) || 1), unitPrice: effectivePrice, options: [], notes: phone ? `Parcel · ${phone}` : 'Parcel' };
  });
  const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  const tax = Math.round(subtotal * (restaurant.settings?.taxRate || 0));
  const tokenNum = 100 + Math.floor(Math.random() * 900);
  const tokenLabel = `P-${tokenNum}`;
  const activeCount = await prisma.order.count({ where: { restaurantId: restaurant.id, status: { in: ['received', 'preparing'] } } });
  const estimatedMinutes = computeSurgeMinutes(Math.max(...menuItems.map((m) => m.prepMinutes || 12), 8), activeCount);

  const order = await prisma.order.create({
    data: {
      restaurantId: restaurant.id,
      tableId: counterTable.id,
      orderNumber: tokenLabel,
      guestName: `${guestName} (Takeaway)`,
      items,
      subtotal,
      tax,
      tip: 0,
      total: subtotal + tax,
      estimatedMinutes,
      station: 'multiple',
    },
  });

  const io = req.app.get('io') as SocketServer;
  io.to(restaurantRoom(restaurant.id)).emit('order:created', serializeOrder(order));
  io.to(publicSiteRoom(restaurant.id)).emit('takeaway:updated', { token: tokenLabel, status: 'received' });

  return res.status(201).json({
    token: tokenLabel,
    order: { id: order.id, orderNumber: order.orderNumber, estimatedMinutes, subtotal, tax, total: order.total },
  });
}));

router.get('/site/:slug/display', siteReadLimiter, asyncRoute(async (req, res) => {
  const slug = param(req.params.slug).toLowerCase().trim();
  const restaurant = await prisma.restaurant.findUnique({ where: { slug }, select: { id: true, name: true } });
  if (!restaurant) return res.status(404).json({ error: 'Restaurant not found.' });
  const since = new Date(Date.now() - 4 * 60 * 60 * 1000);
  const recent = await prisma.order.findMany({
    where: {
      restaurantId: restaurant.id,
      createdAt: { gte: since },
      status: { in: ['received', 'preparing', 'ready'] },
    },
    orderBy: { createdAt: 'desc' },
    take: 40,
    select: { id: true, orderNumber: true, status: true, guestName: true, estimatedMinutes: true, createdAt: true },
  });
  return res.json({
    restaurantName: restaurant.name,
    ready: recent.filter((o) => o.status === 'ready'),
    preparing: recent.filter((o) => o.status !== 'ready'),
  });
}));

router.get('/tables/:code/orders', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });

  const orders = await prisma.order.findMany({
    where: {
      restaurantId: table.restaurantId,
      tableId: table.id,
      paymentStatus: { not: 'paid' },
      status: { not: 'cancelled' },
    },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      paymentStatus: true,
      station: true,
      estimatedMinutes: true,
      items: true,
      subtotal: true,
      tax: true,
      tip: true,
      total: true,
      createdAt: true,
    },
  });

  return res.json({ orders });
}));

router.post('/tables/:code/checkout', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });

  const orders = await prisma.order.findMany({
    where: {
      restaurantId: table.restaurantId,
      tableId: table.id,
      paymentStatus: { not: 'paid' },
      status: { not: 'cancelled' },
    },
    select: { id: true, total: true },
  });
  if (!orders.length) return res.status(404).json({ error: 'There are no unpaid orders for this table.' });

  const totalAmount = Number(req.body.amount) > 0
    ? Math.min(Number(req.body.amount), orders.reduce((s, o) => s + o.total, 0))
    : orders.reduce((s, o) => s + o.total, 0);

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (keyId && keySecret) {
    const rpRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
      },
      body: JSON.stringify({
        amount: Math.round(totalAmount * 100),
        currency: 'INR',
        receipt: `TBL-${table.id.slice(-8)}`,
      }),
    });
    const rpData = (await rpRes.json()) as { id?: string; error?: { description?: string } };
    if (!rpRes.ok || !rpData.id) {
      return res.status(502).json({ error: rpData.error?.description || 'Could not initialize Razorpay checkout.' });
    }
    return res.json({
      provider: 'razorpay',
      keyId,
      orderId: rpData.id,
      amount: totalAmount,
      currency: 'INR',
    });
  }

  if (process.env.NODE_ENV === 'production') {
    return res.status(503).json({
      error: 'Online checkout requires configured payment gateway credentials in production.',
    });
  }

  // Signed UPI intent fallback for test/local verification only
  const sessionSecret = process.env.JWT_SECRET || 'local-dev-secret';
  const paymentOrderId = `upi_${randomUUID().slice(0, 12)}`;
  const verificationToken = createHmac('sha256', sessionSecret).update(`${table.id}|${paymentOrderId}`).digest('hex');
  return res.json({
    provider: 'upi-intent',
    orderId: paymentOrderId,
    amount: totalAmount,
    currency: 'INR',
    upiUri: `upi://pay?pa=merchant@upi&pn=Suraj&am=${totalAmount.toFixed(2)}&cu=INR&tn=${paymentOrderId}`,
    verificationToken,
  });
}));

router.post('/tables/:code/checkout/verify', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });

  const { provider, orderId, paymentId, signature, verificationToken, splitMode = '' } = req.body;
  if (provider === 'razorpay') {
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) return res.status(503).json({ error: 'Razorpay is not configured.' });
    const expected = createHmac('sha256', keySecret).update(`${orderId}|${paymentId}`).digest('hex');
    if (expected !== signature) return res.status(400).json({ error: 'Invalid payment signature.' });
  } else {
    if (process.env.NODE_ENV === 'production') {
      return res.status(503).json({ error: 'Unverified UPI intent settlement is disabled in production.' });
    }
    const sessionSecret = process.env.JWT_SECRET || 'local-dev-secret';
    const expected = createHmac('sha256', sessionSecret).update(`${table.id}|${orderId}`).digest('hex');
    if (expected !== verificationToken) return res.status(400).json({ error: 'Invalid UPI verification token.' });
  }

  const unpaid = await prisma.order.findMany({
    where: { restaurantId: table.restaurantId, tableId: table.id, paymentStatus: { not: 'paid' }, status: { not: 'cancelled' } },
    select: { id: true, total: true, orderNumber: true },
  });
  if (!unpaid.length) return res.status(404).json({ error: 'No unpaid orders left to settle.' });

  await prisma.order.updateMany({
    where: { id: { in: unpaid.map((o) => o.id) }, restaurantId: table.restaurantId },
    data: {
      paymentStatus: 'paid',
      paymentMethod: provider === 'razorpay' ? 'razorpay' : 'upi',
      paymentReference: String(paymentId || orderId || ''),
      splitMode: String(splitMode || ''),
      paidAt: new Date(),
    },
  });

  const io = req.app.get('io') as SocketServer;
  const totalPaid = unpaid.reduce((s, o) => s + o.total, 0);
  io.to(restaurantRoom(table.restaurantId)).emit('billing:settled', {
    tableId: table.id,
    method: provider === 'razorpay' ? 'razorpay' : 'upi',
    total: totalPaid,
  });
  io.to(tableRoom(table.id)).emit('order:updated', { status: 'paid' });

  return res.json({ ok: true, settledCount: unpaid.length, total: totalPaid });
}));

router.post('/tables/:code/reviews', reviewLimiter, asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });

  const rating = Number(req.body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Rating must be between 1 and 5.' });
  }

  const review = await prisma.review.create({
    data: {
      restaurantId: table.restaurantId,
      tableId: table.id,
      rating,
      comment: String(req.body.comment || '').slice(0, 500),
    },
  });

  const io = req.app.get('io') as SocketServer;
  io.to(restaurantRoom(table.restaurantId)).emit('review:created', {
    tableId: table.id,
    rating,
    createdAt: review.createdAt,
  });
  io.to(publicSiteRoom(table.restaurantId)).emit('review:created', {
    id: review.id,
    rating,
    comment: review.comment,
    createdAt: review.createdAt,
  });

  return res.status(201).json({ ok: true });
}));

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
const publicReservationSchema = z.object({
  guestName: z.string().trim().min(1, 'Name is required').max(80),
  phone: z.string().trim().min(6, 'Phone number is required').max(30),
  partySize: z.coerce.number().int().min(1).max(20),
  reservedFrom: z.string().trim().regex(hhmmRegex, 'Select a valid start time (HH:MM).'),
  reservedTo: z.string().trim().optional().default(''),
  preferredZone: z.string().trim().max(40).optional().default(''),
  notes: z.string().trim().max(200).default(''),
});

function addMinutesToHHMM(hhmm: string, mins: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const total = Math.min(23 * 60 + 59, h * 60 + m + mins);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

router.get('/site/:slug', siteReadLimiter, asyncRoute(async (req, res) => {
  const slug = param(req.params.slug).toLowerCase().trim();
  const restaurant = await prisma.restaurant.findUnique({
    where: { slug },
    select: { id: true, name: true, slug: true, city: true, country: true, status: true },
  });
  if (!restaurant || restaurant.status === 'suspended') {
    return res.status(404).json({ error: 'This restaurant website is not available.' });
  }
  const website = await getRestaurantWebsiteConfig(restaurant.id, restaurant.name);
  if (!website.enabled) {
    return res.status(404).json({ error: 'Live website is not enabled for this hotel.' });
  }
  const [menuItems, rawReviews, hiddenReviewIds, allTables, waitingParties] = await Promise.all([
    prisma.menuItem.findMany({
      where: { restaurantId: restaurant.id, isAvailable: true },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    }),
    prisma.review.findMany({
      where: { restaurantId: restaurant.id },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: { id: true, rating: true, comment: true, createdAt: true },
    }),
    getHiddenReviewIds(restaurant.id),
    prisma.table.findMany({
      where: { restaurantId: restaurant.id },
      select: { status: true },
    }),
    prisma.waitlistEntry.count({
      where: { restaurantId: restaurant.id, status: { in: ['waiting', 'notified'] } },
    }),
  ]);
  const availableTables = allTables.filter((t) => t.status === 'available').length;
  const liveOccupancy = {
    availableTables,
    totalTables: allTables.length,
    estimatedWaitMinutes: availableTables > 0 ? 0 : Math.max(8, waitingParties * 8),
  };
  const now = new Date();
  const menu = menuItems.map((item) => toPublicMenuItem(item, now));
  const reviews = rawReviews.filter((r) => !hiddenReviewIds.has(r.id)).slice(0, 30);
  return res.json({
    restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug, city: restaurant.city, country: restaurant.country },
    website,
    menu,
    reviews,
    liveOccupancy,
  });
}));

router.post('/site/:slug/reservations', reservationLimiter, validateBody(publicReservationSchema), asyncRoute(async (req, res) => {
  const slug = param(req.params.slug).toLowerCase().trim();
  const restaurant = await prisma.restaurant.findUnique({
    where: { slug },
    select: { id: true, name: true, status: true },
  });
  if (!restaurant || restaurant.status === 'suspended') {
    return res.status(404).json({ error: 'This restaurant website is not available.' });
  }
  const website = await getRestaurantWebsiteConfig(restaurant.id, restaurant.name);
  if (!website.enabled) {
    return res.status(404).json({ error: 'Online booking is not enabled for this restaurant.' });
  }

  const { guestName, phone, partySize, reservedFrom, preferredZone, notes } = req.body as z.infer<typeof publicReservationSchema>;
  const reservedTo = req.body.reservedTo && hhmmRegex.test(req.body.reservedTo)
    ? String(req.body.reservedTo)
    : addMinutesToHHMM(reservedFrom, 90);
  if (reservedTo <= reservedFrom) {
    return res.status(400).json({ error: 'End time must be after start time.' });
  }

  const [tables, existingEntries, extraMap] = await Promise.all([
    prisma.table.findMany({
      where: { restaurantId: restaurant.id, seats: { gte: partySize } },
      select: { id: true, label: true, seats: true, floor: true },
      orderBy: { seats: 'asc' },
    }),
    prisma.waitlistEntry.findMany({
      where: { restaurantId: restaurant.id, status: { in: ['waiting', 'notified'] } },
      select: { id: true },
    }),
    getWaitlistExtraMap(restaurant.id),
  ]);

  const zoneLower = (preferredZone || '').toLowerCase();
  const sortedTables = zoneLower
    ? [...tables].sort((a, b) => {
        const aMatch = `${a.floor} ${a.label}`.toLowerCase().includes(zoneLower) ? 0 : 1;
        const bMatch = `${b.floor} ${b.label}`.toLowerCase().includes(zoneLower) ? 0 : 1;
        return aMatch - bMatch;
      })
    : tables;

  const activeIds = new Set(existingEntries.map((e) => e.id));
  const chosenTable = sortedTables.find((tbl) => {
    for (const [entryId, ext] of extraMap) {
      if (!activeIds.has(entryId)) continue;
      if (ext.tableId === tbl.id && ext.isReservation && timesOverlap(reservedFrom, reservedTo, ext.reservedFrom, ext.reservedTo)) {
        return false;
      }
    }
    return true;
  });

  if (!chosenTable) {
    return res.status(409).json({
      error: 'All tables for this party size are already pre-booked during that time slot. Please choose another time.',
    });
  }

  const entry = await prisma.waitlistEntry.create({
    data: {
      restaurantId: restaurant.id,
      guestName,
      phone,
      partySize,
      notes: notes ? `[Website] ${notes}` : '[Website booking]',
    },
  });
  const extra: WaitlistExtra = {
    tableId: chosenTable.id,
    tableLabel: chosenTable.label,
    reservedFrom,
    reservedTo,
    isReservation: true,
  };
  await setWaitlistExtra(entry.id, extra);

  const payload = { ...withMongoId(entry), ...extra };
  (req.app.get('io') as SocketServer).to(restaurantRoom(restaurant.id)).emit('waitlist:updated', payload);
  await sendPushToRestaurant(restaurant.id, {
    title: 'New website table booking',
    body: `${guestName} (${partySize} guests) booked ${chosenTable.label} for ${reservedFrom}–${reservedTo}.`,
    data: { waitlistId: entry.id },
  });

  return res.status(201).json({
    ok: true,
    reservation: {
      id: entry.id,
      guestName: entry.guestName,
      partySize: entry.partySize,
      tableLabel: chosenTable.label,
      reservedFrom,
      reservedTo,
    },
  });
}));

const leadSchema = z.object({
  restaurantName: z.string().trim().min(2, 'Restaurant name is required').max(100),
  contactName: z.string().trim().min(2, 'Your name is required').max(80),
  email: z.string().trim().email('Valid email is required').max(160),
  phone: z.string().trim().min(6, 'Phone number is required').max(30),
  city: z.string().trim().max(80).default(''),
  plan: z.string().trim().max(40).default('30-Day Free Trial'),
  notes: z.string().trim().max(300).default(''),
  utm: z.record(z.string().max(200)).optional().default({}),
});

router.post('/leads', reservationLimiter, validateBody(leadSchema), asyncRoute(async (req, res) => {
  const { restaurantName, contactName, email, phone, city, plan, notes, utm } = req.body as z.infer<typeof leadSchema>;
  const leadId = randomUUID();
  await prisma.$runCommandRaw({
    insert: 'PlatformLead',
    documents: [
      {
        leadId,
        restaurantName,
        contactName,
        email: email.toLowerCase(),
        phone,
        city,
        plan,
        notes,
        utm: JSON.parse(JSON.stringify(utm || {})),
        status: 'new',
        createdAt: new Date().toISOString(),
      },
    ],
  });
  return res.status(201).json({ ok: true, leadId });
}));

router.post('/tables/:code/cash-request', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });

  const orders = await prisma.order.findMany({
    where: {
      restaurantId: table.restaurantId,
      tableId: table.id,
      paymentStatus: 'unpaid',
      status: { not: 'cancelled' },
    },
    select: { id: true, total: true },
  });
  if (!orders.length) return res.status(404).json({ error: 'There are no unpaid orders for this table.' });

  await prisma.order.updateMany({
    where: { id: { in: orders.map((order) => order.id) }, restaurantId: table.restaurantId },
    data: { paymentStatus: 'cash-pending' },
  });

  const assignedStaffIds = await resolveAssignedStaffIdsForTable(table.restaurantId, table.id, table.floor);
  const call = {
    tableId: table.id,
    label: table.label,
    floor: table.floor,
    amount: orders.reduce((sum, order) => sum + order.total, 0),
    status: 'cash-pending',
    assignedStaffIds,
  };
  const io = req.app.get('io') as SocketServer;
  io.to(restaurantRoom(table.restaurantId)).emit('cash:request', call);
  await sendPushToRestaurant(
    table.restaurantId,
    {
      title: 'Cash requested',
      body: `${table.label} (${table.floor}) asked staff to collect the bill.`,
      data: { tableId: table.id },
    },
    null,
    assignedStaffIds,
  );

  return res.json({ ok: true, request: call });
}));

router.post('/tables/:code/call-staff', callStaffLimiter, asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });

  const reasonLabels: Record<string, string> = {
    water: 'Water / Ice',
    cutlery: 'Extra Cutlery',
    pack: 'Pack Leftovers',
    bill: 'Ready for Bill',
    help: 'Need Help',
  };
  const reasonKey = String(req.body?.reason || 'help').toLowerCase();
  const reason = reasonLabels[reasonKey] ? reasonKey : 'help';
  const reasonLabel = reasonLabels[reason];

  const updated = await prisma.table.update({
    where: { id: table.id },
    data: { status: 'needs-help', callAt: new Date() },
    select: { id: true, label: true, status: true, callAt: true },
  });

  const assignedStaffIds = await resolveAssignedStaffIdsForTable(table.restaurantId, table.id, table.floor);
  const call = {
    tableId: table.id,
    label: table.label,
    floor: table.floor,
    status: 'needs-help',
    reason,
    reasonLabel,
    callAt: updated.callAt,
    assignedStaffIds,
  };
  const io = req.app.get('io') as SocketServer;
  io.to(restaurantRoom(table.restaurantId)).emit('table:help', call);
  io.to(tableRoom(table.id)).emit('table:help:received', { status: 'received', reason, reasonLabel });
  await sendPushToRestaurant(
    table.restaurantId,
    {
      title: `${table.label}: ${reasonLabel}`,
      body: `${table.label} (${table.floor}) requested: ${reasonLabel}.`,
      data: { tableId: table.id, reason },
    },
    null,
    assignedStaffIds,
  );

  return res.json({ ok: true, table: { ...updated, _id: updated.id } });
}));

router.post('/tables/:code/push-subscriptions', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });

  const subscription = req.body?.subscription;
  if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
    return res.status(400).json({ error: 'A valid browser push subscription is required.' });
  }

  await storePushSubscription(table.restaurantId, subscription, { tableId: table.id });
  return res.status(201).json({ ok: true });
}));

export default router;
