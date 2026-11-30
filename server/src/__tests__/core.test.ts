import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { effectiveMenuPrice, isWithinTimeWindow, resolveMenuOptions } from '../lib/menu-pricing.js';
import { isValidObjectId, param, withMongoId } from '../lib/serializers.js';
import { formatZodError } from '../lib/validate.js';
import { sanitizeValue } from '../middleware/security.js';

describe('menu-pricing', () => {
  it('applies happy hour price inside configured window', () => {
    const inside = new Date(2026, 0, 1, 16, 30);
    const outside = new Date(2026, 0, 1, 21, 0);
    const item = { price: 220, happyHourPrice: 160, availableFrom: '15:00', availableTo: '19:00' };

    expect(effectiveMenuPrice(item, inside)).toEqual({ effectivePrice: 160, isHappyHour: true });
    expect(effectiveMenuPrice(item, outside)).toEqual({ effectivePrice: 220, isHappyHour: false });
  });

  it('supports overnight time windows', () => {
    const lateNight = new Date(2026, 0, 1, 23, 30);
    const earlyMorning = new Date(2026, 0, 1, 1, 15);
    const midday = new Date(2026, 0, 1, 12, 0);

    expect(isWithinTimeWindow('22:00', '02:00', lateNight)).toBe(true);
    expect(isWithinTimeWindow('22:00', '02:00', earlyMorning)).toBe(true);
    expect(isWithinTimeWindow('22:00', '02:00', midday)).toBe(false);
  });
  it('ignores client-supplied negative priceDelta and uses DB option price', () => {
    const dbOptions = [{ name: 'Size', choices: [{ name: 'Large', priceDelta: 50 }] }];
    const tampered = [{ name: 'Size: Large', priceDelta: -999 }, { name: 'Fake', priceDelta: -500 }];
    expect(resolveMenuOptions(dbOptions, tampered)).toEqual([{ name: 'Size: Large', priceDelta: 50 }]);
  });
});

describe('serializers & validation', () => {
  it('validates 24-hex ObjectIds and normalizes Express params', () => {
    expect(isValidObjectId('507f1f77bcf86cd799439011')).toBe(true);
    expect(isValidObjectId('not-an-id')).toBe(false);
    expect(param(['abc', 'def'])).toBe('abc');
    expect(param('xyz')).toBe('xyz');
    expect(withMongoId({ id: '123', name: 'Test' })).toEqual({ id: '123', _id: '123', name: 'Test' });
  });

  it('formats Zod validation errors cleanly', () => {
    const schema = z.object({ quantity: z.number().int().min(1) });
    const parsed = schema.safeParse({ quantity: 0 });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(formatZodError(parsed.error)).toContain('quantity');
    }
  });

  it('strips NoSQL operator and prototype-pollution keys', () => {
    const malicious = JSON.parse('{"email":{"$ne":null},"a.b":"x","__proto__":{"admin":true},"ok":"yes"}');
    expect(sanitizeValue(malicious)).toEqual({ email: {}, ok: 'yes' });
  });
});
