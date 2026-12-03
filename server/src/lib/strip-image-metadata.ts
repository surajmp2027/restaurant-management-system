/**
 * Strips EXIF, GPS, XMP, IPTC, and text/comment metadata from JPEG, PNG, and WebP buffers
 * before storing images in MongoDB so camera location/device metadata is never persisted.
 */
export function stripImageMetadata(buffer: Buffer, mime: string): Buffer {
  if (mime === 'image/jpeg') return stripJpegMetadata(buffer);
  if (mime === 'image/png') return stripPngMetadata(buffer);
  if (mime === 'image/webp') return stripWebpMetadata(buffer);
  return buffer;
}

function stripJpegMetadata(buf: Buffer): Buffer {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return buf;
  const out: Buffer[] = [buf.subarray(0, 2)]; // SOI
  let pos = 2;

  while (pos < buf.length) {
    if (buf[pos] !== 0xff) break;
    while (pos < buf.length && buf[pos] === 0xff) pos++;
    if (pos >= buf.length) break;
    const marker = buf[pos++];

    if (marker === 0xd9) {
      out.push(Buffer.from([0xff, 0xd9]));
      break;
    }
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      out.push(Buffer.from([0xff, marker]));
      continue;
    }
    if (pos + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(pos);
    if (segLen < 2 || pos + segLen > buf.length) break;

    // SOS (0xDA): keep header + rest of entropy-coded image data until EOI
    if (marker === 0xda) {
      out.push(Buffer.from([0xff, marker]), buf.subarray(pos));
      break;
    }

    // Strip APP1..APP15 (EXIF/GPS/XMP/ICC/Adobe) and COM (0xFE); keep APP0 (JFIF) & image tables
    const isMetadataSegment = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadataSegment) {
      out.push(Buffer.from([0xff, marker]), buf.subarray(pos, pos + segLen));
    }
    pos += segLen;
  }

  return out.length > 1 ? Buffer.concat(out) : buf;
}

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_STRIP_CHUNKS = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

function stripPngMetadata(buf: Buffer): Buffer {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIG)) return buf;
  const out: Buffer[] = [PNG_SIG];
  let pos = 8;

  while (pos + 12 <= buf.length) {
    const length = buf.readUInt32BE(pos);
    const type = buf.subarray(pos + 4, pos + 8).toString('ascii');
    const total = 12 + length;
    if (pos + total > buf.length) break;
    if (!PNG_STRIP_CHUNKS.has(type)) {
      out.push(buf.subarray(pos, pos + total));
    }
    pos += total;
    if (type === 'IEND') break;
  }

  return out.length > 1 ? Buffer.concat(out) : buf;
}

function stripWebpMetadata(buf: Buffer): Buffer {
  if (buf.length < 12 || buf.subarray(0, 4).toString('ascii') !== 'RIFF' || buf.subarray(8, 12).toString('ascii') !== 'WEBP') {
    return buf;
  }
  const chunks: Buffer[] = [];
  let pos = 12;

  while (pos + 8 <= buf.length) {
    const fourCC = buf.subarray(pos, pos + 4).toString('ascii');
    const size = buf.readUInt32LE(pos + 4);
    const padded = size + (size % 2);
    if (pos + 8 + padded > buf.length) break;

    if (fourCC !== 'EXIF' && fourCC !== 'XMP ') {
      const chunk = Buffer.from(buf.subarray(pos, pos + 8 + padded));
      if (fourCC === 'VP8X' && size >= 4) {
        // Clear XMP (bit 2 = 0x04) and EXIF (bit 3 = 0x08) flags in VP8X header
        chunk[8] = chunk[8] & ~0x0c;
      }
      chunks.push(chunk);
    }
    pos += 8 + padded;
  }

  if (!chunks.length) return buf;
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(4 + body.length, 4);
  header.write('WEBP', 8, 'ascii');
  return Buffer.concat([header, body]);
}
