import type { NextFunction, Request, Response } from 'express';

const WINDOW_MS = 10 * 60 * 1000;
const MAX_NOT_FOUND = 15;
const notFoundTracker = new Map<string, { count: number; resetAt: number }>();

function clientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

/** Blocks IPs that repeatedly probe invalid table QR codes (404 enumeration). */
export function enumerationGuard(req: Request, res: Response, next: NextFunction) {
  const ip = clientIp(req);
  const now = Date.now();
  const entry = notFoundTracker.get(ip);
  if (entry && entry.resetAt > now && entry.count >= MAX_NOT_FOUND) {
    const retrySeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retrySeconds));
    return res.status(429).json({ error: 'Too many invalid table lookups. Please wait and try again.' });
  }
  if (entry && entry.resetAt <= now) {
    notFoundTracker.delete(ip);
  }
  return next();
}

export function recordInvalidTableLookup(req: Request): void {
  const ip = clientIp(req);
  const now = Date.now();
  const entry = notFoundTracker.get(ip);
  if (!entry || entry.resetAt <= now) {
    notFoundTracker.set(ip, { count: 1, resetAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
  if (notFoundTracker.size > 5000) {
    for (const [k, v] of notFoundTracker) {
      if (v.resetAt <= now) notFoundTracker.delete(k);
    }
  }
}
