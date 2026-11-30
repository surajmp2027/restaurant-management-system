import { createHmac, randomUUID } from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import type { Server as SocketServer } from 'socket.io';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { effectiveMenuPrice, resolveMenuOptions } from '../lib/menu-pricing.js';
import { sendPushToRestaurant, storePushSubscription } from '../lib/push.js';
import { resolveAssignedStaffIdsForTable } from '../lib/staff-permissions.js';
import { isValidObjectId, param, serializeOrder, withMongoId } from '../lib/serializers.js';
import { validateBody } from '../lib/validate.js';
import { getRestaurantWebsiteConfig } from '../lib/website-config.js';
import { recordAudit } from '../lib/audit.js';
import { getActiveTableReservation } from './waitlist.js';
import { publicSiteRoom, restaurantRoom, tableRoom } from '../realtime/socket.js';

const router = Router();
const publicTable = (code: string | string[] | undefined) => prisma.table.findUnique({ where: { publicCode: param(code) } });
const orderLimiter = rateLimit({ windowMs: 5 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false });
const callStaffLimiter = rateLimit({ windowMs: 5 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false });
const reviewLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false });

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

router.get('/tables/:code', asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });

  const [restaurant, rawMenu] = await Promise.all([
    prisma.restaurant.findUnique({
      where: { id: table.restaurantId },
      select: { id: true, name: true, settings: true },
    }),
    prisma.menuItem.findMany({
      where: { restaurantId: table.restaurantId, isAvailable: true },
    }),
  ]);

  const now = new Date();
  const menu = rawMenu.map((item) => {
    const { effectivePrice, isHappyHour } = effectiveMenuPrice(item, now);
    return {
      ...withMongoId(item),
      effectivePrice,
      isHappyHour,
    };
  });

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
          },
        }
      : null,
    table: { id: table.id, label: table.label, seats: table.seats },
    menu,
    sharedCart: table.sharedCart || [],
    recommendations,
  });
}));

router.post('/tables/:code/cart', validateBody(sharedCartSchema), asyncRoute(async (req, res) => {
  const table = await publicTable(req.params.code);
  if (!table) return res.status(404).json({ error: 'This table link is not valid.' });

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

  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: table.restaurantId },
    select: { settings: true },
  });
  const tax = Math.round(subtotal * (restaurant?.settings?.taxRate || 0));
  const tip = Number(req.body.tip || 0);
  if (tip > subtotal) {
    return res.status(400).json({ error: 'Tip must be between zero and the order subtotal.' });
  }

  const estimatedMinutes = Math.max(...menuItems.map((m) => m.prepMinutes || 12), 5);
  const order = await prisma.order.create({
    data: {
      restaurantId: table.restaurantId,
      tableId: table.id,
      orderNumber: `W-${randomUUID().slice(0, 8).toUpperCase()}`,
      guestName: req.body.guestName || 'Table guest',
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

router.get('/site/:slug', asyncRoute(async (req, res) => {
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
  const [menuItems, reviews] = await Promise.all([
    prisma.menuItem.findMany({
      where: { restaurantId: restaurant.id, isAvailable: true },
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    }),
    prisma.review.findMany({
      where: { restaurantId: restaurant.id },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { id: true, rating: true, comment: true, createdAt: true },
    }),
  ]);
  const now = new Date();
  const menu = menuItems.map((item) => {
    const pricing = effectiveMenuPrice(item, now);
    return { ...withMongoId(item), ...pricing };
  });
  return res.json({
    restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug, city: restaurant.city, country: restaurant.country },
    website,
    menu,
    reviews,
  });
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
    callAt: updated.callAt,
    assignedStaffIds,
  };
  const io = req.app.get('io') as SocketServer;
  io.to(restaurantRoom(table.restaurantId)).emit('table:help', call);
  io.to(tableRoom(table.id)).emit('table:help:received', { status: 'received' });
  await sendPushToRestaurant(
    table.restaurantId,
    {
      title: 'Table needs assistance',
      body: `${table.label} (${table.floor}) called for staff.`,
      data: { tableId: table.id },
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
