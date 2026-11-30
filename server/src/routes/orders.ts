import { Router } from 'express';
import type { Server as SocketServer } from 'socket.io';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { recordAudit } from '../lib/audit.js';
import { sendPushToRestaurant } from '../lib/push.js';
import { isValidObjectId, param, serializeOrder } from '../lib/serializers.js';
import { validateBody } from '../lib/validate.js';
import { requireAnyModulePermission } from '../lib/staff-permissions.js';
import { requireRoles } from '../middleware/auth.js';
import { restaurantRoom, tableRoom } from '../realtime/socket.js';

const router = Router();

const statusSchema = z.object({
  status: z.enum(['received', 'preparing', 'ready', 'served', 'cancelled']),
});

router.get('/', requireAnyModulePermission(['Orders', 'Kitchen', 'Overview']), asyncRoute(async (req, res) => {
  const orders = await prisma.order.findMany({
    where: { restaurantId: req.auth!.restaurantId, status: { not: 'cancelled' } },
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: { table: { select: { id: true, label: true } } },
  });
  return res.json({ orders: orders.map(serializeOrder) });
}));

router.patch(
  '/:id/status',
  requireAnyModulePermission(['Orders', 'Kitchen']),
  requireRoles('hotel-superadmin', 'hotel-admin', 'admin', 'manager', 'staff', 'kitchen'),
  validateBody(statusSchema),
  asyncRoute(async (req, res) => {
    const id = param(req.params.id);
    if (!isValidObjectId(id)) return res.status(404).json({ error: 'Order not found.' });

    const existing = await prisma.order.findFirst({
      where: { id, restaurantId: req.auth!.restaurantId },
    });
    if (!existing) return res.status(404).json({ error: 'Order not found.' });

    const order = await prisma.order.update({
      where: { id: existing.id },
      data: {
        status: req.body.status,
        ...(req.body.status === 'served' ? { servedAt: new Date() } : {}),
      },
      include: { table: { select: { id: true, label: true } } },
    });

    if (req.body.status === 'cancelled') {
      await recordAudit({
        restaurantId: req.auth!.restaurantId,
        actorId: req.auth!.id,
        actorName: req.auth!.name,
        actorRole: req.auth!.role,
        action: 'order.cancelled',
        targetType: 'Order',
        targetId: order.id,
        details: `Cancelled ${order.orderNumber} (₹${order.total})`,
      });
    }

    const io = req.app.get('io') as SocketServer;
    const serialized = serializeOrder(order);
    io.to(restaurantRoom(req.auth!.restaurantId)).emit('order:updated', serialized);
    io.to(tableRoom(order.tableId)).emit('order:updated', {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      estimatedMinutes: order.estimatedMinutes,
    });

    if (order.status === 'ready') {
      await sendPushToRestaurant(
        req.auth!.restaurantId,
        {
          title: 'Your order is ready',
          body: `${order.orderNumber} is ready to serve.`,
          data: { orderId: order.id, tableId: order.tableId },
        },
        order.tableId,
      );
    }

    return res.json({ order: serialized });
  }),
);

export default router;
