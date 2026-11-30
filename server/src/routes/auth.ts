import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/async-route.js';
import { validateBody } from '../lib/validate.js';
import {
  ACCESS_COOKIE,
  clearAuthCookies,
  createRefreshTokenRecord,
  parseCookies,
  REFRESH_COOKIE,
  revokeRefreshToken,
  rotateRefreshToken,
  setAuthCookies,
} from '../lib/cookies.js';
import { checkLoginLock, clearLoginFailures, recordLoginFailure } from '../lib/login-guard.js';
import { getRestaurantWebsiteConfig } from '../lib/website-config.js';
import { getStaffAssignment, getStaffPermissions } from '../lib/staff-permissions.js';
import { authenticate, signToken } from '../middleware/auth.js';

const router = Router();

const loginSchema = z.object({
  workspaceSlug: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(200),
  role: z.enum(['admin', 'staff']).optional(),
});

router.post('/auth/login', validateBody(loginSchema), asyncRoute(async (req, res) => {
  const { workspaceSlug, email, password } = req.body;
  const ip = req.ip || 'unknown';
  const lock = checkLoginLock(String(email), ip);
  if (lock.locked) {
    return res.status(429).json({
      error: `Too many failed login attempts. Try again in ${lock.retryAfterMinutes} minute(s).`,
    });
  }

  const restaurant = await prisma.restaurant.findUnique({
    where: { slug: String(workspaceSlug).toLowerCase().trim() },
    select: { id: true, name: true, slug: true, status: true, trialEndsAt: true },
  });
  if (!restaurant) {
    await recordLoginFailure(String(email), ip, { scope: 'hotel' });
    return res.status(401).json({ error: 'Workspace or credentials are incorrect.' });
  }
  if (restaurant.status === 'suspended') {
    return res.status(403).json({ error: 'This hotel workspace is suspended. Contact Suraj support.' });
  }
  if (restaurant.status === 'trial' && restaurant.trialEndsAt && restaurant.trialEndsAt < new Date()) {
    return res.status(403).json({ error: 'Your 30-day free trial has ended. Contact Suraj support to activate a plan.' });
  }

  const staff = await prisma.staff.findFirst({
    where: { restaurantId: restaurant.id, email: String(email).toLowerCase().trim(), active: true },
  });
  if (!staff || !(await bcrypt.compare(password, staff.passwordHash))) {
    const fail = await recordLoginFailure(String(email), ip, { restaurantId: restaurant.id, scope: 'hotel' });
    return res.status(fail.locked ? 429 : 401).json({
      error: fail.locked
        ? 'Too many failed login attempts. Account locked for 15 minutes.'
        : 'Workspace or credentials are incorrect.',
    });
  }

  if (req.body.role === 'admin' && !['hotel-superadmin', 'hotel-admin', 'admin', 'manager'].includes(staff.role)) {
    return res.status(403).json({ error: 'This account does not have admin access.' });
  }
  if (req.body.role === 'staff' && !['staff', 'kitchen'].includes(staff.role)) {
    return res.status(403).json({ error: 'Choose the admin sign-in option for this account.' });
  }

  clearLoginFailures(String(email), ip);
  await prisma.staff.update({
    where: { id: staff.id },
    data: { lastLoginAt: new Date() },
  });

  const accessToken = signToken(staff);
  const refreshToken = await createRefreshTokenRecord({
    userId: staff.id,
    scope: 'hotel',
    restaurantId: restaurant.id,
  });
  setAuthCookies(res, {
    accessCookie: ACCESS_COOKIE,
    refreshCookie: REFRESH_COOKIE,
    accessToken,
    refreshToken,
  });

  return res.json({
    token: accessToken,
    user: { id: staff.id, name: staff.name, role: staff.role, preferredLanguage: staff.preferredLanguage || 'en' },
    restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug },
  });
}));

router.post('/auth/refresh', asyncRoute(async (req, res) => {
  const rawRefresh = parseCookies(req.headers.cookie)[REFRESH_COOKIE];
  const rotated = await rotateRefreshToken(rawRefresh || '', 'hotel');
  if (!rotated) return res.status(401).json({ error: 'Session expired. Please sign in again.' });

  const staff = await prisma.staff.findFirst({
    where: { id: rotated.userId, restaurantId: rotated.restaurantId, active: true },
    select: { id: true, restaurantId: true, role: true, tokenVersion: true, restaurant: { select: { status: true } } },
  });
  if (!staff || staff.restaurant.status === 'suspended') {
    clearAuthCookies(res, ACCESS_COOKIE, REFRESH_COOKIE);
    return res.status(401).json({ error: 'Your workspace access is no longer active.' });
  }
  const accessToken = signToken(staff);
  setAuthCookies(res, {
    accessCookie: ACCESS_COOKIE,
    refreshCookie: REFRESH_COOKIE,
    accessToken,
    refreshToken: rotated.newRefreshToken,
  });
  return res.json({ ok: true });
}));

router.post('/auth/logout', asyncRoute(async (req, res) => {
  const rawRefresh = parseCookies(req.headers.cookie)[REFRESH_COOKIE];
  if (rawRefresh) await revokeRefreshToken(rawRefresh).catch(() => undefined);
  clearAuthCookies(res, ACCESS_COOKIE, REFRESH_COOKIE);
  return res.json({ ok: true });
}));

router.get('/session', authenticate, asyncRoute(async (req, res) => {
  const [restaurant, staff] = await Promise.all([
    prisma.restaurant.findUnique({
      where: { id: req.auth!.restaurantId },
      select: { id: true, name: true, slug: true, settings: true },
    }),
    prisma.staff.findFirst({
      where: { id: req.auth!.id, restaurantId: req.auth!.restaurantId },
      select: { preferredLanguage: true },
    }),
  ]);
  const [website, permissions, assignment] = await Promise.all([
    restaurant ? getRestaurantWebsiteConfig(restaurant.id, restaurant.name) : Promise.resolve(null),
    getStaffPermissions(req.auth!.id, req.auth!.role),
    getStaffAssignment(req.auth!.id),
  ]);
  return res.json({
    user: {
      id: req.auth!.id,
      name: req.auth!.name,
      role: req.auth!.role,
      preferredLanguage: staff?.preferredLanguage || 'en',
      permissions,
      assignedFloors: assignment.assignedFloors,
      assignedTableIds: assignment.assignedTableIds,
    },
    restaurant: restaurant
      ? { ...restaurant, _id: restaurant.id, websiteEnabled: Boolean(website?.enabled) }
      : null,
  });
}));

export default router;
