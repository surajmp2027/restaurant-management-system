import { Router } from 'express';
import type { Server as SocketServer } from 'socket.io';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { isWithinTimeWindow } from '../lib/menu-pricing.js';
import { dispatchGuestNotification, normalizeGuestPhone } from '../lib/notifications.js';
import { sendPushToRestaurant } from '../lib/push.js';
import { isValidObjectId, param, withMongoId, withMongoIds } from '../lib/serializers.js';
import { validateBody } from '../lib/validate.js';
import { restaurantRoom } from '../realtime/socket.js';

const router = Router();

export interface WaitlistExtra {
  tableId: string;
  tableLabel: string;
  reservedFrom: string;
  reservedTo: string;
  isReservation: boolean;
}

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const createWaitlistSchema = z.object({
  guestName: z.string().trim().min(1).max(80),
  phone: z.string().trim().max(30).default(''),
  partySize: z.coerce.number().int().min(1).max(30),
  notes: z.string().trim().max(200).default(''),
  tableId: z.string().trim().optional().default(''),
  reservedFrom: z.string().trim().optional().default(''),
  reservedTo: z.string().trim().optional().default(''),
});

const updateWaitlistSchema = z.object({
  status: z.enum(['waiting', 'notified', 'seated', 'cancelled']),
});

export async function getWaitlistExtraMap(restaurantId: string): Promise<Map<string, WaitlistExtra>> {
  const map = new Map<string, WaitlistExtra>();
  try {
    const raw = (await prisma.$runCommandRaw({
      find: 'WaitlistEntry',
      filter: { restaurantId: { $oid: restaurantId }, status: { $in: ['waiting', 'notified'] } },
      projection: { tableId: 1, tableLabel: 1, reservedFrom: 1, reservedTo: 1, isReservation: 1 },
    })) as {
      cursor?: {
        firstBatch?: Array<{
          _id?: { $oid?: string };
          tableId?: unknown;
          tableLabel?: unknown;
          reservedFrom?: unknown;
          reservedTo?: unknown;
          isReservation?: unknown;
        }>;
      };
    };
    for (const doc of raw?.cursor?.firstBatch || []) {
      const id = doc._id?.$oid;
      if (id) {
        map.set(id, {
          tableId: typeof doc.tableId === 'string' ? doc.tableId : '',
          tableLabel: typeof doc.tableLabel === 'string' ? doc.tableLabel : '',
          reservedFrom: typeof doc.reservedFrom === 'string' ? doc.reservedFrom : '',
          reservedTo: typeof doc.reservedTo === 'string' ? doc.reservedTo : '',
          isReservation: Boolean(doc.isReservation),
        });
      }
    }
  } catch {
    // ignore
  }
  return map;
}

export async function setWaitlistExtra(id: string, extra: WaitlistExtra): Promise<void> {
  await prisma.$runCommandRaw({
    update: 'WaitlistEntry',
    updates: [{ q: { _id: { $oid: id } }, u: { $set: JSON.parse(JSON.stringify(extra)) } }],
  });
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function timesOverlap(aFrom: string, aTo: string, bFrom: string, bTo: string): boolean {
  if (!hhmmRegex.test(aFrom) || !hhmmRegex.test(aTo) || !hhmmRegex.test(bFrom) || !hhmmRegex.test(bTo)) {
    return true;
  }
  return toMinutes(aFrom) < toMinutes(bTo) && toMinutes(bFrom) < toMinutes(aTo);
}

/** Checks if a table currently has an active pre-booking blocking other guests. */
export async function getActiveTableReservation(
  restaurantId: string,
  tableId: string,
  now = new Date(),
): Promise<{ guestName: string; reservedFrom: string; reservedTo: string } | null> {
  const entries = await prisma.waitlistEntry.findMany({
    where: { restaurantId, status: { in: ['waiting', 'notified'] } },
    select: { id: true, guestName: true },
  });
  if (!entries.length) return null;
  const extraMap = await getWaitlistExtraMap(restaurantId);
  for (const e of entries) {
    const ext = extraMap.get(e.id);
    if (!ext || ext.tableId !== tableId || !ext.isReservation) continue;
    if (ext.reservedFrom && ext.reservedTo && isWithinTimeWindow(ext.reservedFrom, ext.reservedTo, now)) {
      return { guestName: e.guestName, reservedFrom: ext.reservedFrom, reservedTo: ext.reservedTo };
    }
  }
  return null;
}

router.get('/', asyncRoute(async (req, res) => {
  const [entries, extraMap] = await Promise.all([
    prisma.waitlistEntry.findMany({
      where: {
        restaurantId: req.auth!.restaurantId,
        status: { in: ['waiting', 'notified'] },
      },
      orderBy: { createdAt: 'asc' },
    }),
    getWaitlistExtraMap(req.auth!.restaurantId),
  ]);
  return res.json({
    entries: withMongoIds(entries).map((entry) => ({
      ...entry,
      ...(extraMap.get(entry._id) || {
        tableId: '',
        tableLabel: '',
        reservedFrom: '',
        reservedTo: '',
        isReservation: false,
      }),
    })),
  });
}));

router.post('/', validateBody(createWaitlistSchema), asyncRoute(async (req, res) => {
  const { guestName, phone, partySize, notes, tableId, reservedFrom, reservedTo } = req.body as z.infer<typeof createWaitlistSchema>;
  let tableLabel = '';
  const isReservation = Boolean(tableId && reservedFrom && reservedTo);

  if ((reservedFrom && !reservedTo) || (!reservedFrom && reservedTo)) {
    return res.status(400).json({ error: 'Provide both start and end booking times (HH:MM).' });
  }
  if (reservedFrom && reservedTo) {
    if (!hhmmRegex.test(reservedFrom) || !hhmmRegex.test(reservedTo)) {
      return res.status(400).json({ error: 'Booking times must be in HH:MM format.' });
    }
    if (toMinutes(reservedTo) <= toMinutes(reservedFrom)) {
      return res.status(400).json({ error: 'Booking end time must be after start time.' });
    }
    if (!tableId) {
      return res.status(400).json({ error: 'Select a table for a timed pre-booking.' });
    }
  }

  if (tableId) {
    if (!isValidObjectId(tableId)) return res.status(400).json({ error: 'Invalid table selected.' });
    const table = await prisma.table.findFirst({
      where: { id: tableId, restaurantId: req.auth!.restaurantId },
      select: { id: true, label: true },
    });
    if (!table) return res.status(404).json({ error: 'Selected table not found.' });
    tableLabel = table.label;

    const existingEntries = await prisma.waitlistEntry.findMany({
      where: { restaurantId: req.auth!.restaurantId, status: { in: ['waiting', 'notified'] } },
      select: { id: true },
    });
    const extraMap = await getWaitlistExtraMap(req.auth!.restaurantId);
    for (const existing of existingEntries) {
      const ext = extraMap.get(existing.id);
      if (ext?.tableId === table.id && ext.isReservation && isReservation) {
        if (timesOverlap(reservedFrom, reservedTo, ext.reservedFrom, ext.reservedTo)) {
          return res.status(409).json({
            error: `${table.label} is already pre-booked from ${ext.reservedFrom} to ${ext.reservedTo}.`,
          });
        }
      }
    }
  }

  const entry = await prisma.waitlistEntry.create({
    data: { guestName, phone, partySize, notes, restaurantId: req.auth!.restaurantId },
  });
  const extra: WaitlistExtra = {
    tableId: tableId || '',
    tableLabel,
    reservedFrom: reservedFrom || '',
    reservedTo: reservedTo || '',
    isReservation,
  };
  if (tableId || isReservation) {
    await setWaitlistExtra(entry.id, extra);
  }

  const payload = { ...withMongoId(entry), ...extra };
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
  const extraMap = await getWaitlistExtraMap(req.auth!.restaurantId);
  const extra = extraMap.get(entry.id) || {
    tableId: '',
    tableLabel: '',
    reservedFrom: '',
    reservedTo: '',
    isReservation: false,
  };

  if (req.body.status === 'notified') {
    await sendPushToRestaurant(req.auth!.restaurantId, {
      title: 'Waitlist table ready',
      body: `${entry.guestName} (party of ${entry.partySize}) has been notified.`,
      data: { waitlistId: entry.id },
    });
  }

  const payload = { ...withMongoId(entry), ...extra };
  (req.app.get('io') as SocketServer).to(restaurantRoom(req.auth!.restaurantId)).emit('waitlist:updated', payload);
  return res.json({ entry: payload });
}));

router.get('/crm', asyncRoute(async (req, res) => {
  const restaurantId = req.auth!.restaurantId;
  const [entries, extraMap, rawProfiles] = await Promise.all([
    prisma.waitlistEntry.findMany({
      where: { restaurantId },
      orderBy: { createdAt: 'desc' },
    }),
    getWaitlistExtraMap(restaurantId),
    prisma.$runCommandRaw({
      find: 'GuestCrmProfile',
      filter: { restaurantId },
    }).catch(() => ({ cursor: { firstBatch: [] } })),
  ]);

  const profileDocs =
    ((rawProfiles as { cursor?: { firstBatch?: Array<{ phoneKey: string; favoriteDish?: string; birthday?: string; vip?: boolean; crmNotes?: string }> } })
      .cursor?.firstBatch || []);
  const profileMap = new Map(profileDocs.map((p) => [p.phoneKey, p]));

  const guestMap = new Map<
    string,
    {
      phoneKey: string;
      guestName: string;
      phone: string;
      visitCount: number;
      seatedCount: number;
      lastVisitAt: Date;
      favoriteDish: string;
      birthday: string;
      vip: boolean;
      crmNotes: string;
      lastTableLabel: string;
    }
  >();

  for (const entry of entries) {
    const key = normalizeGuestPhone(entry.phone);
    if (!key) continue;
    const ext = extraMap.get(entry.id);
    const existing = guestMap.get(key);
    const profile = profileMap.get(key);
    if (!existing) {
      guestMap.set(key, {
        phoneKey: key,
        guestName: entry.guestName,
        phone: entry.phone,
        visitCount: 1,
        seatedCount: entry.status === 'seated' ? 1 : 0,
        lastVisitAt: entry.createdAt,
        favoriteDish: profile?.favoriteDish || '',
        birthday: profile?.birthday || '',
        vip: Boolean(profile?.vip),
        crmNotes: profile?.crmNotes || entry.notes || '',
        lastTableLabel: ext?.tableLabel || '',
      });
    } else {
      existing.visitCount += 1;
      if (entry.status === 'seated') existing.seatedCount += 1;
      if (entry.createdAt > existing.lastVisitAt) {
        existing.lastVisitAt = entry.createdAt;
        existing.guestName = entry.guestName;
      }
    }
  }

  const guests = [...guestMap.values()].sort((a, b) => b.visitCount - a.visitCount || b.lastVisitAt.getTime() - a.lastVisitAt.getTime());
  return res.json({ guests });
}));

const updateCrmSchema = z.object({
  favoriteDish: z.string().trim().max(120).optional().default(''),
  birthday: z.string().trim().max(32).optional().default(''),
  vip: z.boolean().optional().default(false),
  crmNotes: z.string().trim().max(300).optional().default(''),
});

router.patch('/crm/:phone', validateBody(updateCrmSchema), asyncRoute(async (req, res) => {
  const phoneKey = normalizeGuestPhone(param(req.params.phone));
  if (!phoneKey) return res.status(400).json({ error: 'Valid guest phone number is required.' });
  const restaurantId = req.auth!.restaurantId;

  await prisma.$runCommandRaw({
    update: 'GuestCrmProfile',
    updates: [
      {
        q: { restaurantId, phoneKey },
        u: {
          $set: {
            restaurantId,
            phoneKey,
            favoriteDish: req.body.favoriteDish,
            birthday: req.body.birthday,
            vip: req.body.vip,
            crmNotes: req.body.crmNotes,
            updatedAt: new Date(),
          },
        },
        upsert: true,
      },
    ],
  });

  return res.json({
    profile: {
      phoneKey,
      favoriteDish: req.body.favoriteDish,
      birthday: req.body.birthday,
      vip: req.body.vip,
      crmNotes: req.body.crmNotes,
    },
  });
}));

router.post('/:id/notify-guest', asyncRoute(async (req, res) => {
  const id = param(req.params.id);
  if (!isValidObjectId(id)) return res.status(404).json({ error: 'Waitlist entry not found.' });
  const existing = await prisma.waitlistEntry.findFirst({
    where: { id, restaurantId: req.auth!.restaurantId },
  });
  if (!existing) return res.status(404).json({ error: 'Waitlist entry not found.' });

  const restaurant = await prisma.restaurant.findUnique({
    where: { id: req.auth!.restaurantId },
    select: { name: true },
  });
  const extraMap = await getWaitlistExtraMap(req.auth!.restaurantId);
  const extra = extraMap.get(existing.id);

  const customMessage = String(req.body?.message || '').trim();
  const defaultMessage = extra?.tableLabel
    ? `Hi ${existing.guestName}, your table (${extra.tableLabel}) at ${restaurant?.name || 'our restaurant'} is ready for ${existing.partySize} guest(s)!`
    : `Hi ${existing.guestName}, your table for ${existing.partySize} at ${restaurant?.name || 'our restaurant'} is ready now. Please check in with our host!`;

  const result = await dispatchGuestNotification(
    existing.phone,
    customMessage || defaultMessage,
    req.body?.channel === 'sms' ? 'sms' : 'whatsapp',
  );

  if (existing.status === 'waiting') {
    const updated = await prisma.waitlistEntry.update({
      where: { id: existing.id },
      data: { status: 'notified', notifiedAt: new Date() },
    });
    const payload = { ...withMongoId(updated), ...(extra || { tableId: '', tableLabel: '', reservedFrom: '', reservedTo: '', isReservation: false }) };
    (req.app.get('io') as SocketServer).to(restaurantRoom(req.auth!.restaurantId)).emit('waitlist:updated', payload);
  }

  return res.json(result);
}));

export default router;
