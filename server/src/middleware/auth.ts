import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Staff } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { ACCESS_COOKIE, parseCookies } from '../lib/cookies.js';
import { isValidObjectId } from '../lib/serializers.js';

interface HotelClaims {
  sub: string;
  restaurantId: string;
  role: string;
  scope: string;
  ver: number;
}

export function signToken(staff: Pick<Staff, 'id' | 'restaurantId' | 'role' | 'tokenVersion'>): string {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw Object.assign(new Error('Server JWT_SECRET must be at least 32 characters.'), { status: 503 });
  }
  return jwt.sign(
    { sub: staff.id, restaurantId: staff.restaurantId, role: staff.role, scope: 'hotel', ver: staff.tokenVersion || 0 },
    process.env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '15m' },
  );
}

export function authenticate(req: Request, res: Response, next: NextFunction) {
  const [scheme, bearer] = String(req.headers.authorization || '').split(' ');
  const cookieToken = parseCookies(req.headers.cookie)[ACCESS_COOKIE];
  const token = scheme === 'Bearer' && bearer ? bearer : cookieToken;
  if (!token || !process.env.JWT_SECRET) {
    return res.status(401).json({ error: 'Sign in to a restaurant workspace.' });
  }
  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] }) as HotelClaims;
    if (claims.scope !== 'hotel' || !isValidObjectId(claims.restaurantId) || !isValidObjectId(claims.sub)) {
      return res.status(401).json({ error: 'Invalid session.' });
    }
    return prisma.staff
      .findFirst({
        where: { id: claims.sub, restaurantId: claims.restaurantId, active: true },
        select: {
          id: true,
          name: true,
          role: true,
          restaurantId: true,
          tokenVersion: true,
          restaurant: { select: { status: true, trialEndsAt: true } },
        },
      })
      .then((staff) => {
        if (!staff || staff.tokenVersion !== claims.ver || staff.restaurant.status === 'suspended') {
          return res.status(401).json({ error: 'Your workspace access is no longer active.' });
        }
        if (staff.restaurant.status === 'trial' && staff.restaurant.trialEndsAt && staff.restaurant.trialEndsAt < new Date()) {
          return res.status(403).json({ error: 'Your 30-day free trial has ended. Contact Suraj support to activate a plan.' });
        }
        req.auth = { id: staff.id, name: staff.name, role: staff.role, restaurantId: staff.restaurantId };
        return next();
      })
      .catch(next);
  } catch {
    return res.status(401).json({ error: 'Your session is invalid or expired.' });
  }
}

export function requireRoles(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      return res.status(403).json({ error: 'Your role cannot perform this action.' });
    }
    return next();
  };
}
