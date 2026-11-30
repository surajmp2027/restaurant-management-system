import { recordAudit } from './audit.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

interface AttemptRecord {
  failures: number;
  firstFailureAt: number;
  lockedUntil: number;
}

const attempts = new Map<string, AttemptRecord>();

function keyFor(email: string, ip: string): string {
  return `${email.toLowerCase().trim()}::${ip}`;
}

export function checkLoginLock(email: string, ip: string): { locked: boolean; retryAfterMinutes: number } {
  const key = keyFor(email, ip);
  const rec = attempts.get(key);
  if (!rec) return { locked: false, retryAfterMinutes: 0 };
  const now = Date.now();
  if (rec.lockedUntil > now) {
    return { locked: true, retryAfterMinutes: Math.max(1, Math.ceil((rec.lockedUntil - now) / 60000)) };
  }
  if (now - rec.firstFailureAt > LOCKOUT_MS) {
    attempts.delete(key);
  }
  return { locked: false, retryAfterMinutes: 0 };
}

export async function recordLoginFailure(
  email: string,
  ip: string,
  meta?: { restaurantId?: string; scope: 'hotel' | 'platform' },
): Promise<{ locked: boolean; remainingAttempts: number }> {
  const key = keyFor(email, ip);
  const now = Date.now();
  const prev = attempts.get(key);
  const reset = !prev || now - prev.firstFailureAt > LOCKOUT_MS;
  const failures = reset ? 1 : prev.failures + 1;
  const lockedUntil = failures >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : 0;

  attempts.set(key, {
    failures,
    firstFailureAt: reset ? now : prev.firstFailureAt,
    lockedUntil,
  });

  if (meta?.restaurantId) {
    await recordAudit({
      restaurantId: meta.restaurantId,
      actorId: 'security',
      actorName: email,
      actorRole: meta.scope,
      action: lockedUntil ? 'auth.locked_out' : 'auth.login_failed',
      targetType: 'Staff',
      targetId: email,
      details: lockedUntil
        ? `Locked out for 15 min after ${failures} failed attempts from ${ip}`
        : `Failed login attempt ${failures}/${MAX_FAILED_ATTEMPTS} from ${ip}`,
    }).catch(() => undefined);
  }

  return {
    locked: Boolean(lockedUntil),
    remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - failures),
  };
}

export function clearLoginFailures(email: string, ip: string): void {
  attempts.delete(keyFor(email, ip));
}
