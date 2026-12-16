import { createHash, randomBytes } from 'node:crypto';
import type { Response } from 'express';
import { prisma } from './prisma.js';

export const ACCESS_COOKIE = 'dinecore_access';
export const REFRESH_COOKIE = 'dinecore_refresh';
export const PLATFORM_ACCESS_COOKIE = 'dinecore_platform_access';
export const PLATFORM_REFRESH_COOKIE = 'dinecore_platform_refresh';
export const CSRF_COOKIE = 'dinecore_csrf';

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export function setAuthCookies(
  res: Response,
  opts: {
    accessCookie: string;
    refreshCookie: string;
    accessToken: string;
    refreshToken: string;
  },
) {
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie(opts.accessCookie, opts.accessToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 15 * 60 * 1000,
  });
  res.cookie(opts.refreshCookie, opts.refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/api',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  res.cookie(CSRF_COOKIE, randomBytes(24).toString('base64url'), {
    httpOnly: false,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(res: Response, accessCookie: string, refreshCookie: string) {
  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie(accessCookie, { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/' });
  res.clearCookie(refreshCookie, { httpOnly: true, secure: isProd, sameSite: 'lax', path: '/api' });
}

export async function createRefreshTokenRecord(params: {
  userId: string;
  scope: 'hotel' | 'platform';
  restaurantId?: string;
}): Promise<string> {
  const raw = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  await prisma.$runCommandRaw({
    insert: 'RefreshToken',
    documents: [
      {
        tokenHash: hashToken(raw),
        userId: params.userId,
        scope: params.scope,
        restaurantId: params.restaurantId || '',
        revoked: false,
        createdAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
      },
    ],
  });
  return raw;
}

export async function rotateRefreshToken(
  rawToken: string,
  expectedScope: 'hotel' | 'platform',
): Promise<{ userId: string; restaurantId: string; newRefreshToken: string } | null> {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const raw = (await prisma.$runCommandRaw({
    find: 'RefreshToken',
    filter: { tokenHash, scope: expectedScope, revoked: false },
    limit: 1,
  })) as {
    cursor?: {
      firstBatch?: Array<{
        userId?: string;
        restaurantId?: string;
        expiresAt?: string;
      }>;
    };
  };
  const doc = raw?.cursor?.firstBatch?.[0];
  if (!doc?.userId || !doc.expiresAt || new Date(doc.expiresAt) <= new Date()) {
    return null;
  }
  await prisma.$runCommandRaw({
    update: 'RefreshToken',
    updates: [{ q: { tokenHash }, u: { $set: { revoked: true } } }],
  });
  const newRefreshToken = await createRefreshTokenRecord({
    userId: doc.userId,
    scope: expectedScope,
    restaurantId: doc.restaurantId,
  });
  return { userId: doc.userId, restaurantId: doc.restaurantId || '', newRefreshToken };
}

export async function revokeRefreshToken(rawToken: string): Promise<void> {
  if (!rawToken) return;
  await prisma.$runCommandRaw({
    update: 'RefreshToken',
    updates: [{ q: { tokenHash: hashToken(rawToken) }, u: { $set: { revoked: true } } }],
  });
}

export async function revokeAllUserRefreshTokens(userId: string): Promise<void> {
  if (!userId) return;
  await prisma.$runCommandRaw({
    update: 'RefreshToken',
    updates: [{ q: { userId, revoked: false }, u: { $set: { revoked: true } }, multi: true }],
  });
}
