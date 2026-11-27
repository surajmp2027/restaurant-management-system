import { Router } from 'express';
import type { Server as SocketServer } from 'socket.io';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { sendPushToRestaurant } from '../lib/push.js';
import { isValidObjectId, param, withMongoId, withMongoIds } from '../lib/serializers.js';
import { validateBody } from '../lib/validate.js';
import { restaurantRoom } from '../realtime/socket.js';

const router = Router();

const createWaitlistSchema = z.object({
  guestName: z.string().trim().min(1).max(80),
  phone: z.string().trim().max(30).default(''),
  partySize: z.coerce.number().int().min(1).max(30),
  notes: z.string().trim().max(200).default(''),
});

const updateWaitlistSchema = z.object({
  status: z.enum(['waiting', 'notified', 'seated', 'cancelled']),
});

router.get('/', asyncRoute(async (req, res) => {
  const entries = await prisma.waitlistEntry.findMany({
    where: {
      restaurantId: req.auth!.restaurantId,
      status: { in: ['waiting', 'notified'] },
    },
    orderBy: { createdAt: 'asc' },
  });
  return res.json({ entries: withMongoIds(entries) });
}));

router.post('/', validateBody(createWaitlistSchema), asyncRoute(async (req, res) => {
  const entry = await prisma.waitlistEntry.create({
    data: { ...req.body, restaurantId: req.auth!.restaurantId },
  });
  const payload = withMongoId(entry);
  (req.app.get('io') as SocketServer).to(restaurantRoom(req.auth!.restaurantId)).emit('waitlist:updated', payload);
  return res.status(201).json({ entry: payload });
}));

router.patch('/:id', validateBody(updateWaitlistSchema), asyncRoute(async (req, res) => {
  const id = param(req.params.id);
  if (!isValidObjectId(id)) return res.status(404).json({ error: 'Waitlist entry not found.' });
  const existing = await prisma.waitlistEntry.findFirst({
    where: { id, restaurantId: req.auth!.restaurantId },
  });
  if (!existing) return res.status(404).json({ error: 'Waitlist entry not found.' });

  const entry = await prisma.waitlistEntry.update({
    where: { id: existing.id },
    data: {
      status: req.body.status,
      ...(req.body.status === 'notified' ? { notifiedAt: new Date() } : {}),
    },
  });

  if (req.body.status === 'notified') {
    await sendPushToRestaurant(req.auth!.restaurantId, {
      title: 'Waitlist table ready',
      body: `${entry.guestName} (party of ${entry.partySize}) has been notified.`,
      data: { waitlistId: entry.id },
    });
  }

  const payload = withMongoId(entry);
  (req.app.get('io') as SocketServer).to(restaurantRoom(req.auth!.restaurantId)).emit('waitlist:updated', payload);
  return res.json({ entry: payload });
}));

export default router;
