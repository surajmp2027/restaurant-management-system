import { randomBytes, createHmac } from 'node:crypto';
import { Router } from 'express';
import type { Server as SocketServer } from 'socket.io';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { recordAudit } from '../lib/audit.js';
import { computeOrderMargin, roundMoney } from '../lib/ledger.js';
import { isValidObjectId, param, serializeOrder, withMongoId } from '../lib/serializers.js';
import { requireModulePermission } from '../lib/staff-permissions.js';
import { requireRoles } from '../middleware/auth.js';
import { restaurantRoom, tableRoom } from '../realtime/socket.js';

const router = Router();

router.get('/billing/open', requireModulePermission('Billing'), asyncRoute(async (req, res) => {
  const orders = await prisma.order.findMany({
    where: {
      restaurantId: req.auth!.restaurantId,
      paymentStatus: { not: 'paid' },
      status: { not: 'cancelled' },
    },
    orderBy: { createdAt: 'asc' },
    include: { table: { select: { id: true, label: true } } },
  });
  return res.json({ orders: orders.map(serializeOrder) });
}));

router.get(
  '/billing/margin-summary',
  requireModulePermission('Billing'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager'),
  asyncRoute(async (req, res) => {
    const restaurantId = req.auth!.restaurantId;
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [openOrders, paidTodayOrders, menuItems, ingredients, inventoryAudits] = await Promise.all([
      prisma.order.findMany({
        where: {
          restaurantId,
          paymentStatus: { not: 'paid' },
          status: { not: 'cancelled' },
        },
        include: { table: { select: { id: true, label: true } } },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.order.findMany({
        where: {
          restaurantId,
          paymentStatus: 'paid',
          status: { not: 'cancelled' },
          OR: [{ paidAt: { gte: startOfToday } }, { createdAt: { gte: startOfToday } }],
        },
      }),
      prisma.menuItem.findMany({
        where: { restaurantId },
        select: { id: true, recipe: true },
      }),
      prisma.ingredient.findMany({
        where: { restaurantId },
        select: { id: true, stock: true, lowStockThreshold: true, costPerUnit: true },
      }),
      prisma.auditLog.findMany({
        where: {
          restaurantId,
          createdAt: { gte: startOfToday },
          action: { startsWith: 'inventory.' },
        },
        select: { action: true, details: true },
      }),
    ]);

    const menuRecipeMap = new Map(
      menuItems.map((m) => [m.id, m.recipe.map((r) => ({ ingredientId: r.ingredientId, quantity: r.quantity }))]),
    );
    const ingredientCostMap = new Map(ingredients.map((i) => [i.id, i.costPerUnit]));

    const openOrderMargins = openOrders.map((order) => {
      const margin = computeOrderMargin(order.subtotal, order.items, menuRecipeMap, ingredientCostMap);
      return {
        orderId: order.id,
        orderNumber: order.orderNumber,
        tableId: order.tableId,
        tableLabel: order.table?.label || 'Table',
        ...margin,
      };
    });

    let collectionsTotal = 0;
    let cashCollections = 0;
    let digitalCollections = 0;
    let revenueExTaxToday = 0;
    let recipeCogsToday = 0;

    for (const order of paidTodayOrders) {
      collectionsTotal += order.total;
      if ((order.paymentMethod || '').toLowerCase() === 'cash') {
        cashCollections += order.total;
      } else {
        digitalCollections += order.total;
      }
      const margin = computeOrderMargin(order.subtotal, order.items, menuRecipeMap, ingredientCostMap);
      revenueExTaxToday += margin.revenueExTax;
      recipeCogsToday += margin.recipeCost;
    }

    const grossProfitToday = roundMoney(revenueExTaxToday - recipeCogsToday);
    const marginPctToday = revenueExTaxToday > 0 ? roundMoney((grossProfitToday / revenueExTaxToday) * 100) : 0;

    let inventoryStockValue = 0;
    let lowStockCount = 0;
    for (const ing of ingredients) {
      inventoryStockValue += Math.max(0, ing.stock) * Math.max(0, ing.costPerUnit);
      if (ing.stock <= ing.lowStockThreshold) lowStockCount += 1;
    }

    let inventoryPurchasesToday = 0;
    for (const log of inventoryAudits) {
      const match = /₹\s*([0-9]+(?:\.[0-9]+)?)/.exec(log.details);
      if (match) inventoryPurchasesToday += Number(match[1]) || 0;
    }

    return res.json({
      openOrders: openOrderMargins,
      today: {
        paidOrderCount: paidTodayOrders.length,
        collectionsTotal: roundMoney(collectionsTotal),
        cashCollections: roundMoney(cashCollections),
        digitalCollections: roundMoney(digitalCollections),
        revenueExTax: roundMoney(revenueExTaxToday),
        recipeCogsToday: roundMoney(recipeCogsToday),
        grossProfitToday,
        marginPctToday,
        inventoryStockValue: roundMoney(inventoryStockValue),
        inventoryPurchasesToday: roundMoney(inventoryPurchasesToday),
        lowStockCount,
      },
    });
  }),
);

router.get('/payments/cash-requests', asyncRoute(async (req, res) => {
  const requests = await prisma.order.findMany({
    where: { restaurantId: req.auth!.restaurantId, paymentStatus: 'cash-pending' },
    orderBy: { updatedAt: 'asc' },
    select: {
      id: true,
      orderNumber: true,
      total: true,
      updatedAt: true,
      table: { select: { id: true, label: true, floor: true } },
    },
  });
  return res.json({
    requests: requests.map(({ table, ...rest }) => ({
      ...rest,
      _id: rest.id,
      tableId: table ? { _id: table.id, id: table.id, label: table.label, floor: table.floor } : null,
    })),
  });
}));

router.post('/payments/cash-requests/:id/confirm', requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff'), asyncRoute(async (req, res) => {
  const id = param(req.params.id);
  if (!isValidObjectId(id)) return res.status(404).json({ error: 'Pending cash request not found.' });
  const existing = await prisma.order.findFirst({
    where: { id, restaurantId: req.auth!.restaurantId, paymentStatus: 'cash-pending' },
  });
  if (!existing) return res.status(404).json({ error: 'Pending cash request not found.' });

  const order = await prisma.order.update({
    where: { id: existing.id },
    data: { paymentStatus: 'paid', paymentMethod: 'cash', paidAt: new Date() },
  });

  await recordAudit({
    restaurantId: req.auth!.restaurantId,
    actorId: req.auth!.id,
    actorName: req.auth!.name,
    actorRole: req.auth!.role,
    action: 'billing.cash_confirmed',
    targetType: 'Order',
    targetId: order.id,
    details: `Confirmed cash payment for ${order.orderNumber} (₹${order.total})`,
  });

  const io = req.app.get('io') as SocketServer;
  if (req.body?.rotateQr) {
    const rotated = await prisma.table.update({
      where: { id: order.tableId },
      data: { publicCode: randomBytes(18).toString('base64url') },
    });
    io.to(restaurantRoom(req.auth!.restaurantId)).emit('table:updated', { ...rotated, _id: rotated.id });
  }
  io.to(restaurantRoom(req.auth!.restaurantId)).emit('billing:settled', {
    orderId: order.id,
    method: 'cash',
    total: order.total,
  });
  io.to(tableRoom(order.tableId)).emit('order:updated', {
    id: order.id,
    orderNumber: order.orderNumber,
    status: 'paid',
  });

  return res.json({ order: serializeOrder(order) });
}));

router.post('/billing/:orderId/cash', requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff'), asyncRoute(async (req, res) => {
  const orderId = param(req.params.orderId);
  if (!isValidObjectId(orderId)) return res.status(404).json({ error: 'Unpaid order not found in this workspace.' });
  const existing = await prisma.order.findFirst({
    where: { id: orderId, restaurantId: req.auth!.restaurantId, paymentStatus: { not: 'paid' } },
  });
  if (!existing) return res.status(404).json({ error: 'Unpaid order not found in this workspace.' });

  const order = await prisma.order.update({
    where: { id: existing.id },
    data: { paymentStatus: 'paid', paymentMethod: 'cash', paidAt: new Date() },
  });

  await recordAudit({
    restaurantId: req.auth!.restaurantId,
    actorId: req.auth!.id,
    actorName: req.auth!.name,
    actorRole: req.auth!.role,
    action: 'billing.cash_settled',
    targetType: 'Order',
    targetId: order.id,
    details: `Settled ${order.orderNumber} in cash (₹${order.total})`,
  });

  const io = req.app.get('io') as SocketServer;
  if (req.body?.rotateQr) {
    const rotated = await prisma.table.update({
      where: { id: order.tableId },
      data: { publicCode: randomBytes(18).toString('base64url') },
    });
    io.to(restaurantRoom(req.auth!.restaurantId)).emit('table:updated', { ...rotated, _id: rotated.id });
  }
  io.to(restaurantRoom(req.auth!.restaurantId)).emit('billing:settled', {
    orderId: order.id,
    method: 'cash',
    total: order.total,
  });

  return res.json({ order: serializeOrder(order), method: 'cash', status: 'paid' });
}));

router.post(
  '/billing/table/:tableId/settle',
  requireModulePermission('Billing'),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff'),
  asyncRoute(async (req, res) => {
    const tableId = param(req.params.tableId);
    if (!isValidObjectId(tableId)) return res.status(404).json({ error: 'Table not found.' });
    const table = await prisma.table.findFirst({
      where: { id: tableId, restaurantId: req.auth!.restaurantId },
      select: { id: true, label: true },
    });
    if (!table) return res.status(404).json({ error: 'Table not found.' });

    const unpaid = await prisma.order.findMany({
      where: {
        restaurantId: req.auth!.restaurantId,
        tableId: table.id,
        paymentStatus: { not: 'paid' },
        status: { not: 'cancelled' },
      },
      select: { id: true, orderNumber: true, total: true },
    });
    if (!unpaid.length) return res.status(404).json({ error: 'No open orders for this table.' });

    const methodRaw = String(req.body?.method || 'cash').toLowerCase();
    const method = ['cash', 'upi', 'card', 'split'].includes(methodRaw) ? methodRaw : 'cash';
    const splits = Array.isArray(req.body?.splits) ? req.body.splits : [];
    const totalAmount = unpaid.reduce((s, o) => s + o.total, 0);

    await prisma.order.updateMany({
      where: { id: { in: unpaid.map((o) => o.id) }, restaurantId: req.auth!.restaurantId },
      data: { paymentStatus: 'paid', paymentMethod: method, paidAt: new Date() },
    });

    const splitSummary = splits.length
      ? ` (${splits.map((s: { method?: string; amount?: number }) => `${s.method}: ₹${s.amount}`).join(', ')})`
      : '';
    await recordAudit({
      restaurantId: req.auth!.restaurantId,
      actorId: req.auth!.id,
      actorName: req.auth!.name,
      actorRole: req.auth!.role,
      action: 'billing.table_settled',
      targetType: 'Table',
      targetId: table.id,
      details: `${table.label}: settled ${unpaid.length} order(s) totaling ₹${totalAmount} via ${method}${splitSummary}`,
    });

    const io = req.app.get('io') as SocketServer;
    const updatedTable = req.body?.rotateQr
      ? await prisma.table.update({
          where: { id: table.id },
          data: { publicCode: randomBytes(18).toString('base64url'), status: 'cleaning', sharedCart: [] },
        })
      : await prisma.table.update({
          where: { id: table.id },
          data: { status: 'cleaning', sharedCart: [] },
        });
    io.to(restaurantRoom(req.auth!.restaurantId)).emit('table:updated', withMongoId(updatedTable));
    io.to(restaurantRoom(req.auth!.restaurantId)).emit('billing:table-settled', {
      tableId: table.id,
      method,
      total: totalAmount,
      count: unpaid.length,
    });
    io.to(tableRoom(table.id)).emit('billing:settled', { method, total: totalAmount });

    return res.json({ ok: true, settledCount: unpaid.length, total: totalAmount, method });
  }),
);

router.post('/billing/:orderId/checkout', asyncRoute(async (req, res) => {
  const orderId = param(req.params.orderId);
  if (!isValidObjectId(orderId)) return res.status(404).json({ error: 'Order not found in this workspace.' });
  const order = await prisma.order.findFirst({
    where: { id: orderId, restaurantId: req.auth!.restaurantId },
  });
  if (!order) return res.status(404).json({ error: 'Order not found in this workspace.' });

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    return res.status(503).json({
      error: 'Online payments require RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in server/.env.',
    });
  }

  const amountPaise = Math.round(order.total * 100);
  const rpResponse = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
    },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt: order.orderNumber }),
  });
  const rpData = (await rpResponse.json()) as { id?: string; error?: { description?: string } };
  if (!rpResponse.ok || !rpData.id) {
    return res.status(502).json({ error: rpData.error?.description || 'Could not create Razorpay order.' });
  }
  const signatureHint = createHmac('sha256', keySecret).update(`${rpData.id}|${order.id}`).digest('hex').slice(0, 12);
  return res.json({ provider: 'razorpay', keyId, razorpayOrderId: rpData.id, amount: amountPaise, currency: 'INR', signatureHint });
}));

export default router;
