import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { prisma } from './prisma.js';

function pinSecret(): string {
  return process.env.JWT_SECRET || 'dinecore-dev-table-pin-secret';
}

export function generateTablePin(): string {
  return String(randomInt(1000, 10000));
}

export function signTablePinToken(tableId: string, pin: string): string {
  return createHmac('sha256', pinSecret()).update(`${tableId}:${pin}`).digest('base64url');
}

export function verifyTablePinToken(tableId: string, pin: string, token: string): boolean {
  if (!pin || !token) return false;
  const expected = Buffer.from(signTablePinToken(tableId, pin));
  const actual = Buffer.from(token);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function verifyTablePinCode(expectedPin: string, providedPin: string): boolean {
  if (!expectedPin || !providedPin) return false;
  const a = Buffer.from(expectedPin);
  const b = Buffer.from(providedPin.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function getTablePin(tableId: string): Promise<string> {
  try {
    const raw = (await prisma.$runCommandRaw({
      find: 'Table',
      filter: { _id: { $oid: tableId } },
      projection: { tablePin: 1 },
      limit: 1,
    })) as { cursor?: { firstBatch?: Array<{ tablePin?: unknown }> } };
    const pin = raw?.cursor?.firstBatch?.[0]?.tablePin;
    return typeof pin === 'string' ? pin : '';
  } catch {
    return '';
  }
}

export async function getTablePinMap(restaurantId: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const raw = (await prisma.$runCommandRaw({
      find: 'Table',
      filter: { restaurantId: { $oid: restaurantId } },
      projection: { tablePin: 1 },
    })) as { cursor?: { firstBatch?: Array<{ _id?: { $oid?: string }; tablePin?: unknown }> } };
    for (const doc of raw?.cursor?.firstBatch || []) {
      const id = doc._id?.$oid;
      if (id && typeof doc.tablePin === 'string' && doc.tablePin) {
        map.set(id, doc.tablePin);
      }
    }
  } catch {
    // ignore
  }
  return map;
}

export async function setTablePin(tableId: string, pin: string): Promise<void> {
  await prisma.$runCommandRaw({
    update: 'Table',
    updates: [{ q: { _id: { $oid: tableId } }, u: { $set: { tablePin: pin } } }],
  });
}
