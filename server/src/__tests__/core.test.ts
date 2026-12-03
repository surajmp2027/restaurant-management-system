import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { effectiveMenuPrice, isWithinTimeWindow, resolveMenuOptions } from '../lib/menu-pricing.js';
import { isValidObjectId, param, withMongoId } from '../lib/serializers.js';
import { formatZodError } from '../lib/validate.js';
import { parseCookies } from '../lib/cookies.js';
import { generateTablePin, signTablePinToken, verifyTablePinCode, verifyTablePinToken } from '../lib/table-pin.js';
import { sanitizeHttpUrl } from '../lib/website-config.js';
import { stripImageMetadata } from '../lib/strip-image-metadata.js';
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

describe('stripImageMetadata', () => {
  it('strips APP1 EXIF and COM segments from JPEG while preserving SOS/EOI', () => {
    // SOI + APP1(Exif GPS) + COM + SOS + scan data + EOI
    const soi = Buffer.from([0xff, 0xd8]);
    const app1Payload = Buffer.from('Exif\0\0GPS_LAT_12.97', 'ascii');
    const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, app1Payload.length + 2]), app1Payload]);
    const comPayload = Buffer.from('Camera comment', 'ascii');
    const com = Buffer.concat([Buffer.from([0xff, 0xfe, 0x00, comPayload.length + 2]), comPayload]);
    const sos = Buffer.from([0xff, 0xda, 0x00, 0x04, 0x01, 0x00, 0x11, 0x22, 0xff, 0xd9]);
    const jpeg = Buffer.concat([soi, app1, com, sos]);

    const cleaned = stripImageMetadata(jpeg, 'image/jpeg');
    expect(cleaned.includes(Buffer.from('Exif'))).toBe(false);
    expect(cleaned.includes(Buffer.from('Camera comment'))).toBe(false);
    expect(cleaned.subarray(0, 2)).toEqual(soi);
    expect(cleaned.includes(Buffer.from([0xff, 0xda]))).toBe(true);
  });

  it('strips eXIf and tEXt chunks from PNG while preserving IHDR/IDAT/IEND', () => {
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const makeChunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length, 0);
      return Buffer.concat([len, Buffer.from(type, 'ascii'), data, Buffer.alloc(4)]);
    };
    const png = Buffer.concat([
      sig,
      makeChunk('IHDR', Buffer.alloc(13)),
      makeChunk('eXIf', Buffer.from('GPS_INFO')),
      makeChunk('tEXt', Buffer.from('Author\0Secret')),
      makeChunk('IDAT', Buffer.from([1, 2, 3])),
      makeChunk('IEND', Buffer.alloc(0)),
    ]);

    const cleaned = stripImageMetadata(png, 'image/png');
    expect(cleaned.includes(Buffer.from('eXIf'))).toBe(false);
    expect(cleaned.includes(Buffer.from('tEXt'))).toBe(false);
    expect(cleaned.includes(Buffer.from('IHDR'))).toBe(true);
    expect(cleaned.includes(Buffer.from('IDAT'))).toBe(true);
    expect(cleaned.includes(Buffer.from('IEND'))).toBe(true);
  });
});

describe('security helpers', () => {
  it('blocks javascript:, data:, and invalid URLs in sanitizeHttpUrl', () => {
    expect(sanitizeHttpUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe('');
    expect(sanitizeHttpUrl('ftp://example.com')).toBe('');
    expect(sanitizeHttpUrl('https://maps.google.com/?cid=123')).toBe('https://maps.google.com/?cid=123');
  });

  it('parses cookie headers safely without throwing on malformed encoding', () => {
    expect(parseCookies('websone_csrf=abc123; bad=%E0%A4%A')).toEqual({
      websone_csrf: 'abc123',
      bad: '%E0%A4%A',
    });
  });

  it('generates 4-digit table PINs and invalidates tokens when PIN rotates', () => {
    const pin = generateTablePin();
    expect(pin).toMatch(/^\d{4}$/);
    expect(verifyTablePinCode(pin, pin)).toBe(true);
    expect(verifyTablePinCode(pin, '0000')).toBe(pin === '0000');
    const token = signTablePinToken('table123', pin);
    expect(verifyTablePinToken('table123', pin, token)).toBe(true);
    expect(verifyTablePinToken('table123', '9999', token)).toBe(pin === '9999');
  });
});
