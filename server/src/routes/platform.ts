import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import ExcelJS from 'exceljs';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { isValidObjectId, param, withMongoId, withMongoIds } from '../lib/serializers.js';
import { validateBody } from '../lib/validate.js';
import {
  clearAuthCookies,
  createRefreshTokenRecord,
  parseCookies,
  PLATFORM_ACCESS_COOKIE,
  PLATFORM_REFRESH_COOKIE,
  revokeRefreshToken,
  rotateRefreshToken,
  setAuthCookies,
} from '../lib/cookies.js';
import { checkLoginLock, clearLoginFailures, recordLoginFailure } from '../lib/login-guard.js';
import {
  defaultWebsiteConfig,
  getRestaurantWebsiteConfig,
  sanitizeHttpUrl,
  saveRestaurantWebsiteConfig,
  WEBSITE_PATTERNS,
  type WebsitePattern,
} from '../lib/website-config.js';

const router = Router();

const platformLoginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(200),
});

router.post('/auth/login', validateBody(platformLoginSchema), asyncRoute(async (req, res) => {
  const { email, password } = req.body;
  const ip = req.ip || 'unknown';
  const lock = checkLoginLock(String(email), ip);
  if (lock.locked) {
    return res.status(429).json({
      error: `Too many failed login attempts. Try again in ${lock.retryAfterMinutes} minute(s).`,
    });
  }

  const admin = await prisma.platformAdmin.findFirst({
    where: { email: String(email).toLowerCase().trim(), active: true },
  });
  if (!admin || !(await bcrypt.compare(String(password), admin.passwordHash))) {
    const fail = await recordLoginFailure(String(email), ip, { scope: 'platform' });
    return res.status(fail.locked ? 429 : 401).json({
      error: fail.locked
        ? 'Too many failed login attempts. Account locked for 15 minutes.'
        : 'Platform credentials are incorrect.',
    });
  }
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    return res.status(503).json({ error: 'Platform authentication is not configured.' });
  }

  clearLoginFailures(String(email), ip);
  await prisma.platformAdmin.update({
    where: { id: admin.id },
    data: { lastLoginAt: new Date() },
  });
  const token = jwt.sign({ sub: admin.id, scope: 'platform', role: 'superadmin' }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '15m' });
  const refreshToken = await createRefreshTokenRecord({ userId: admin.id, scope: 'platform' });
  setAuthCookies(res, {
    accessCookie: PLATFORM_ACCESS_COOKIE,
    refreshCookie: PLATFORM_REFRESH_COOKIE,
    accessToken: token,
    refreshToken,
  });
  return res.json({
    token,
    admin: {
      id: admin.id,
      name: admin.name,
      email: admin.email,
      role: 'superadmin',
      preferredLanguage: admin.preferredLanguage || 'en',
    },
  });
}));

router.post('/auth/refresh', asyncRoute(async (req, res) => {
  const rawRefresh = parseCookies(req.headers.cookie)[PLATFORM_REFRESH_COOKIE];
  const rotated = await rotateRefreshToken(rawRefresh || '', 'platform');
  if (!rotated || !process.env.JWT_SECRET) {
    return res.status(401).json({ error: 'Platform session expired. Please sign in again.' });
  }
  const admin = await prisma.platformAdmin.findFirst({
    where: { id: rotated.userId, active: true },
    select: { id: true },
  });
  if (!admin) {
    clearAuthCookies(res, PLATFORM_ACCESS_COOKIE, PLATFORM_REFRESH_COOKIE);
    return res.status(401).json({ error: 'Platform access has been disabled.' });
  }
  const token = jwt.sign({ sub: admin.id, scope: 'platform', role: 'superadmin' }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '15m' });
  setAuthCookies(res, {
    accessCookie: PLATFORM_ACCESS_COOKIE,
    refreshCookie: PLATFORM_REFRESH_COOKIE,
    accessToken: token,
    refreshToken: rotated.newRefreshToken,
  });
  return res.json({ ok: true });
}));

router.post('/auth/logout', asyncRoute(async (req, res) => {
  const rawRefresh = parseCookies(req.headers.cookie)[PLATFORM_REFRESH_COOKIE];
  if (rawRefresh) await revokeRefreshToken(rawRefresh).catch(() => undefined);
  clearAuthCookies(res, PLATFORM_ACCESS_COOKIE, PLATFORM_REFRESH_COOKIE);
  return res.json({ ok: true });
}));

router.use(asyncRoute(async (req, res, next) => {
  const [scheme, bearer] = String(req.headers.authorization || '').split(' ');
  const cookieToken = parseCookies(req.headers.cookie)[PLATFORM_ACCESS_COOKIE];
  const token = scheme === 'Bearer' && bearer ? bearer : cookieToken;
  if (!token || !process.env.JWT_SECRET) {
    return res.status(401).json({ error: 'Platform admin sign-in required.' });
  }
  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] }) as { sub: string; scope: string; role: string };
    if (claims.scope !== 'platform' || claims.role !== 'superadmin' || !isValidObjectId(claims.sub)) {
      return res.status(403).json({ error: 'Platform admin access required.' });
    }
    const admin = await prisma.platformAdmin.findFirst({
      where: { id: claims.sub, active: true },
      select: { id: true, name: true, email: true, preferredLanguage: true },
    });
    if (!admin) return res.status(401).json({ error: 'Platform access has been disabled.' });
    req.platformAdmin = admin;
    return next();
  } catch {
    return res.status(401).json({ error: 'Platform session is invalid or expired.' });
  }
}));

router.get('/session', (req, res) =>
  res.json({
    admin: {
      id: req.platformAdmin!.id,
      name: req.platformAdmin!.name,
      email: req.platformAdmin!.email,
      role: 'superadmin',
      preferredLanguage: req.platformAdmin!.preferredLanguage || 'en',
    },
  }),
);

router.patch('/profile', asyncRoute(async (req, res) => {
  if (!['en', 'hi', 'kn'].includes(req.body.preferredLanguage)) {
    return res.status(400).json({ error: 'Language must be en, hi, or kn.' });
  }
  const updated = await prisma.platformAdmin.update({
    where: { id: req.platformAdmin!.id },
    data: { preferredLanguage: req.body.preferredLanguage },
    select: { id: true, name: true, email: true, preferredLanguage: true },
  });
  return res.json({ admin: { ...updated, role: 'superadmin' } });
}));

router.get('/overview', asyncRoute(async (_req, res) => {
  const [restaurants, invoices] = await Promise.all([
    prisma.restaurant.findMany({ select: { status: true, monthlyAmount: true } }),
    prisma.hotelInvoice.findMany({
      where: { status: { in: ['paid', 'due'] } },
      select: { status: true, amount: true },
    }),
  ]);

  const counts: Record<string, number> = {};
  let monthlyRecurring = 0;
  for (const r of restaurants) {
    const key = r.status || 'active';
    counts[key] = (counts[key] || 0) + 1;
    if (r.status !== 'suspended') monthlyRecurring += r.monthlyAmount;
  }

  const paid = { total: 0, count: 0 };
  const due = { total: 0, count: 0 };
  for (const inv of invoices) {
    if (inv.status === 'paid') {
      paid.total += inv.amount;
      paid.count += 1;
    } else if (inv.status === 'due') {
      due.total += inv.amount;
      due.count += 1;
    }
  }

  return res.json({
    hotels: {
      total: restaurants.length,
      active: (counts.active || 0) + (counts.trial || 0),
      suspended: counts.suspended || 0,
    },
    paid,
    due,
    monthlyRecurring,
  });
}));

router.get('/hotels', asyncRoute(async (_req, res) => {
  const hotels = await prisma.restaurant.findMany({
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      city: true,
      country: true,
      contactName: true,
      contactEmail: true,
      phone: true,
      plan: true,
      monthlyAmount: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' },
  });
  const ids = hotels.map((hotel) => hotel.id);
  const [staffList, invoices] = await Promise.all([
    prisma.staff.findMany({
      where: { restaurantId: { in: ids } },
      select: { restaurantId: true, role: true },
    }),
    prisma.hotelInvoice.findMany({
      where: { restaurantId: { in: ids } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, restaurantId: true, invoiceNumber: true, amount: true, status: true, dueAt: true, paidAt: true, method: true, reference: true },
    }),
  ]);

  const staffById = new Map<string, { staff: number; admins: number }>();
  for (const member of staffList) {
    const entry = staffById.get(member.restaurantId) || { staff: 0, admins: 0 };
    entry.staff += 1;
    if (['hotel-superadmin', 'hotel-admin'].includes(member.role)) entry.admins += 1;
    staffById.set(member.restaurantId, entry);
  }

  const paidById = new Map<string, number>();
  const invoiceById = new Map<string, typeof invoices[number] & { _id: string }>();
  for (const invoice of invoices) {
    if (invoice.status === 'paid') {
      paidById.set(invoice.restaurantId, (paidById.get(invoice.restaurantId) || 0) + invoice.amount);
    }
    if (!invoiceById.has(invoice.restaurantId)) {
      invoiceById.set(invoice.restaurantId, withMongoId(invoice));
    }
  }

  const websiteConfigs = await Promise.all(
    hotels.map((hotel) => getRestaurantWebsiteConfig(hotel.id, hotel.name)),
  );

  return res.json({
    hotels: hotels.map((hotel, index) => ({
      ...withMongoId(hotel),
      staffCount: staffById.get(hotel.id)?.staff || 0,
      adminCount: staffById.get(hotel.id)?.admins || 0,
      paidTotal: paidById.get(hotel.id) || 0,
      latestInvoice: invoiceById.get(hotel.id) || null,
      website: {
        enabled: websiteConfigs[index].enabled,
        pattern: websiteConfigs[index].pattern,
        googleLink: websiteConfigs[index].googleLink,
      },
    })),
  });
}));

router.post('/hotels', asyncRoute(async (req, res) => {
  const {
    restaurantName,
    workspaceSlug,
    contactName,
    contactEmail,
    phone,
    city,
    country,
    plan,
    monthlyAmount,
    hotelAdminName,
    hotelAdminEmail,
    hotelAdminPassword,
    liveWebsiteEnabled,
    websitePattern,
    googleLink,
  } = req.body;
  const amount = Number(monthlyAmount ?? 0);
  const cleanGoogleLink = googleLink ? sanitizeHttpUrl(googleLink) : '';
  if (googleLink && !cleanGoogleLink) {
    return res.status(400).json({ error: 'Please enter a valid http/https Google Maps or Business link.' });
  }
  const chosenPattern: WebsitePattern = WEBSITE_PATTERNS.includes(websitePattern)
    ? websitePattern
    : 'fine-dining';
  if (
    !restaurantName ||
    !workspaceSlug ||
    !contactName ||
    !contactEmail ||
    !hotelAdminName ||
    !hotelAdminEmail ||
    !hotelAdminPassword ||
    String(hotelAdminPassword).length < 10 ||
    !Number.isFinite(amount) ||
    amount < 0
  ) {
    return res.status(400).json({ error: 'Hotel details and a hotel-superadmin account (10+ char password) are required.' });
  }

  const slug = String(workspaceSlug).toLowerCase().trim().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');
  const existing = await prisma.restaurant.findUnique({ where: { slug }, select: { id: true } });
  if (existing) return res.status(409).json({ error: 'That workspace slug is already in use.' });

  const passwordHash = await bcrypt.hash(String(hotelAdminPassword), 12);
  const trialEndsAt = new Date(Date.now() + 30 * 86400000);
  const { restaurant, admin } = await prisma.$transaction(async (tx) => {
    const createdRestaurant = await tx.restaurant.create({
      data: {
        name: String(restaurantName).trim().slice(0, 120),
        slug,
        contactName: String(contactName).trim().slice(0, 100),
        contactEmail: String(contactEmail).toLowerCase().trim().slice(0, 160),
        phone: String(phone || '').slice(0, 40),
        city: String(city || '').slice(0, 80),
        country: String(country || '').slice(0, 80),
        plan: String(plan || '30-Day Free Trial').slice(0, 40),
        monthlyAmount: 0,
        status: 'trial',
        trialEndsAt,
        settings: {},
      },
    });
    const createdAdmin = await tx.staff.create({
      data: {
        restaurantId: createdRestaurant.id,
        name: String(hotelAdminName).trim().slice(0, 100),
        email: String(hotelAdminEmail).toLowerCase().trim(),
        passwordHash,
        role: 'hotel-superadmin',
      },
    });
    return { restaurant: createdRestaurant, admin: createdAdmin };
  });

  await saveRestaurantWebsiteConfig(
    restaurant.id,
    defaultWebsiteConfig(restaurant.name, {
      enabled: Boolean(liveWebsiteEnabled),
      pattern: chosenPattern,
      googleLink: cleanGoogleLink,
      footerAddress: [city, country].filter(Boolean).join(', '),
      footerPhone: String(phone || '').slice(0, 40),
      footerEmail: String(contactEmail).toLowerCase().trim().slice(0, 160),
    }),
  );

  return res.status(201).json({
    hotel: {
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      status: restaurant.status,
      trialEndsAt: restaurant.trialEndsAt,
      website: {
        enabled: Boolean(liveWebsiteEnabled),
        pattern: chosenPattern,
        googleLink: cleanGoogleLink,
      },
    },
    hotelSuperadmin: { id: admin.id, name: admin.name, email: admin.email },
    invoice: null,
  });
}));

router.patch('/hotels/:hotelId/website', asyncRoute(async (req, res) => {
  const hotelId = param(req.params.hotelId);
  if (!isValidObjectId(hotelId)) return res.status(404).json({ error: 'Hotel not found.' });
  const hotel = await prisma.restaurant.findUnique({ where: { id: hotelId }, select: { id: true, name: true } });
  if (!hotel) return res.status(404).json({ error: 'Hotel not found.' });

  const current = await getRestaurantWebsiteConfig(hotel.id, hotel.name);
  const { enabled, pattern, googleLink } = req.body as {
    enabled?: boolean;
    pattern?: WebsitePattern;
    googleLink?: string;
  };
  let nextGoogleLink = current.googleLink;
  if (googleLink !== undefined) {
    const clean = googleLink.trim() ? sanitizeHttpUrl(googleLink) : '';
    if (googleLink.trim() && !clean) {
      return res.status(400).json({ error: 'Please enter a valid http/https Google link.' });
    }
    nextGoogleLink = clean;
  }
  const next = {
    ...current,
    enabled: enabled !== undefined ? Boolean(enabled) : current.enabled,
    pattern: pattern && WEBSITE_PATTERNS.includes(pattern) ? pattern : current.pattern,
    googleLink: nextGoogleLink,
  };
  await saveRestaurantWebsiteConfig(hotel.id, next);
  return res.json({ website: { enabled: next.enabled, pattern: next.pattern, googleLink: next.googleLink } });
}));

router.get('/hotels/:hotelId', asyncRoute(async (req, res) => {
  const hotelId = param(req.params.hotelId);
  if (!isValidObjectId(hotelId)) return res.status(404).json({ error: 'Hotel not found.' });
  const [hotel, team, invoices] = await Promise.all([
    prisma.restaurant.findUnique({ where: { id: hotelId } }),
    prisma.staff.findMany({
      where: { restaurantId: hotelId },
      select: { id: true, name: true, email: true, role: true, active: true, lastLoginAt: true, createdAt: true },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    }),
    prisma.hotelInvoice.findMany({
      where: { restaurantId: hotelId },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  if (!hotel) return res.status(404).json({ error: 'Hotel not found.' });
  return res.json({ hotel: withMongoId(hotel), team: withMongoIds(team), invoices: withMongoIds(invoices) });
}));

router.patch('/hotels/:hotelId/status', asyncRoute(async (req, res) => {
  if (!['active', 'trial', 'suspended'].includes(req.body.status)) {
    return res.status(400).json({ error: 'Status must be active, trial, or suspended.' });
  }
  const hotelId = param(req.params.hotelId);
  if (!isValidObjectId(hotelId)) return res.status(404).json({ error: 'Hotel not found.' });
  const existing = await prisma.restaurant.findUnique({ where: { id: hotelId }, select: { id: true } });
  if (!existing) return res.status(404).json({ error: 'Hotel not found.' });

  const hotel = await prisma.restaurant.update({
    where: { id: existing.id },
    data: { status: req.body.status },
    select: { id: true, name: true, slug: true, status: true },
  });
  return res.json({ hotel: withMongoId(hotel) });
}));

router.post('/hotels/:hotelId/invoices', asyncRoute(async (req, res) => {
  const hotelId = param(req.params.hotelId);
  if (!isValidObjectId(hotelId)) return res.status(404).json({ error: 'Hotel not found.' });
  const hotel = await prisma.restaurant.findUnique({
    where: { id: hotelId },
    select: { id: true, settings: true },
  });
  const amount = Number(req.body.amount);
  if (!hotel) return res.status(404).json({ error: 'Hotel not found.' });
  if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Invoice amount must be greater than zero.' });

  const invoice = await prisma.hotelInvoice.create({
    data: {
      restaurantId: hotel.id,
      invoiceNumber: `WS-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`,
      amount,
      currency: req.body.currency || hotel.settings?.currency || 'INR',
      status: 'due',
      dueAt: req.body.dueAt ? new Date(req.body.dueAt) : new Date(Date.now() + 7 * 86400000),
      periodStart: req.body.periodStart ? new Date(req.body.periodStart) : new Date(),
      periodEnd: req.body.periodEnd ? new Date(req.body.periodEnd) : new Date(Date.now() + 30 * 86400000),
    },
  });
  return res.status(201).json({ invoice: withMongoId(invoice) });
}));

router.post('/hotels/:hotelId/invoices/:invoiceId/record-payment', asyncRoute(async (req, res) => {
  const hotelId = param(req.params.hotelId);
  const invoiceId = param(req.params.invoiceId);
  if (!isValidObjectId(hotelId) || !isValidObjectId(invoiceId)) {
    return res.status(404).json({ error: 'Due invoice not found for this hotel.' });
  }
  const existing = await prisma.hotelInvoice.findFirst({
    where: { id: invoiceId, restaurantId: hotelId, status: 'due' },
    select: { id: true },
  });
  if (!existing) return res.status(404).json({ error: 'Due invoice not found for this hotel.' });

  const invoice = await prisma.hotelInvoice.update({
    where: { id: existing.id },
    data: {
      status: 'paid',
      method: String(req.body.method || 'bank-transfer').slice(0, 40),
      reference: String(req.body.reference || '').slice(0, 120),
      paidAt: new Date(),
    },
  });
  return res.json({ invoice: withMongoId(invoice) });
}));

router.get('/export/hotels.xlsx', asyncRoute(async (_req, res) => {
  const [hotels, invoices] = await Promise.all([
    prisma.restaurant.findMany({
      select: { id: true, name: true, slug: true, status: true, city: true, country: true, contactName: true, contactEmail: true, phone: true, plan: true, monthlyAmount: true, createdAt: true },
      orderBy: { name: 'asc' },
    }),
    prisma.hotelInvoice.findMany({
      select: { restaurantId: true, invoiceNumber: true, amount: true, currency: true, status: true, method: true, reference: true, dueAt: true, paidAt: true, periodStart: true, periodEnd: true },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  const hotelById = new Map(hotels.map((hotel) => [hotel.id, hotel]));
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Suraj Labs';
  const hotelSheet = workbook.addWorksheet('Hotels');
  hotelSheet.columns = [
    { header: 'Hotel', key: 'name', width: 28 }, { header: 'Workspace', key: 'slug', width: 24 }, { header: 'Status', key: 'status', width: 14 },
    { header: 'Plan', key: 'plan', width: 16 }, { header: 'Monthly fee', key: 'monthlyAmount', width: 16 }, { header: 'Contact', key: 'contactName', width: 24 },
    { header: 'Contact email', key: 'contactEmail', width: 30 }, { header: 'Phone', key: 'phone', width: 18 }, { header: 'City', key: 'city', width: 20 }, { header: 'Country', key: 'country', width: 18 },
  ];
  hotelSheet.addRows(hotels);
  const paymentSheet = workbook.addWorksheet('Subscription ledger');
  paymentSheet.columns = [
    { header: 'Invoice', key: 'invoiceNumber', width: 24 }, { header: 'Hotel', key: 'hotel', width: 28 }, { header: 'Amount', key: 'amount', width: 16 },
    { header: 'Currency', key: 'currency', width: 12 }, { header: 'Status', key: 'status', width: 14 }, { header: 'Method', key: 'method', width: 20 },
    { header: 'Reference', key: 'reference', width: 26 }, { header: 'Due', key: 'dueAt', width: 20 }, { header: 'Paid at', key: 'paidAt', width: 20 },
  ];
  paymentSheet.addRows(invoices.map((invoice) => ({ ...invoice, hotel: hotelById.get(invoice.restaurantId)?.name || 'Unknown hotel' })));
  for (const sheet of workbook.worksheets) {
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF18332F' } };
    sheet.autoFilter = { from: 'A1', to: `${String.fromCharCode(64 + sheet.columnCount)}1` };
  }
  const buffer = await workbook.xlsx.writeBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="suraj-hotel-revenue.xlsx"');
  return res.send(Buffer.from(buffer));
}));

router.get('/leads', asyncRoute(async (_req, res) => {
  const raw = (await prisma.$runCommandRaw({
    find: 'PlatformLead',
    sort: { createdAt: -1 },
    limit: 100,
  })) as {
    cursor?: {
      firstBatch?: Array<{
        _id?: { $oid?: string };
        leadId?: string;
        restaurantName?: string;
        contactName?: string;
        email?: string;
        phone?: string;
        city?: string;
        plan?: string;
        notes?: string;
        utm?: Record<string, string>;
        status?: string;
        createdAt?: string;
      }>;
    };
  };
  const leads = (raw?.cursor?.firstBatch || []).map((doc) => ({
    id: doc._id?.$oid || doc.leadId || '',
    restaurantName: doc.restaurantName || '',
    contactName: doc.contactName || '',
    email: doc.email || '',
    phone: doc.phone || '',
    city: doc.city || '',
    plan: doc.plan || '30-Day Free Trial',
    notes: doc.notes || '',
    utm: doc.utm || {},
    status: doc.status || 'new',
    createdAt: doc.createdAt || '',
  }));
  return res.json({ leads });
}));

const updateLeadSchema = z.object({
  status: z.enum(['new', 'contacted', 'provisioned', 'archived']),
});

router.patch('/leads/:id', validateBody(updateLeadSchema), asyncRoute(async (req, res) => {
  const id = param(req.params.id);
  if (!isValidObjectId(id)) return res.status(404).json({ error: 'Lead not found.' });
  await prisma.$runCommandRaw({
    update: 'PlatformLead',
    updates: [{ q: { _id: { $oid: id } }, u: { $set: { status: req.body.status } } }],
  });
  return res.json({ id, status: req.body.status });
}));

export default router;
