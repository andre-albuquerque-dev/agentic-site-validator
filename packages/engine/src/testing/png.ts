/**
 * PNG images made on request, for the fixture site: a test asks for the size
 * and the kind it needs instead of the repository storing heavy files.
 * Noise does not compress, so its weight follows its size; a gradient
 * compresses to almost nothing. The same arguments give the same bytes.
 */
import { crc32, deflateSync } from 'node:zlib';

export interface PngRequest {
  width: number;
  height: number;
  /** `noise` weighs about three bytes a pixel; `gradient` a few hundred bytes in all. */
  kind: 'noise' | 'gradient';
  seed?: number;
}

/** The largest side the fixture site makes, so a request cannot ask for gigabytes. */
export const MAX_PNG_SIDE = 2_400;

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typed = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed));
  return Buffer.concat([length, typed, crc]);
}

export function makePng({ width, height, kind, seed = 1 }: PngRequest): Buffer {
  const w = Math.min(Math.max(1, Math.round(width)), MAX_PNG_SIDE);
  const h = Math.min(Math.max(1, Math.round(height)), MAX_PNG_SIDE);
  let state = seed >>> 0 || 1;
  const random = () => (state = (Math.imul(state, 1103515245) + 12345) >>> 0) >>> 24;
  const row = w * 3 + 1;
  const raw = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const at = y * row + 1 + x * 3;
      const shade = Math.round((x / w) * 200);
      raw[at] = kind === 'noise' ? random() : shade;
      raw[at + 1] = kind === 'noise' ? random() : 120;
      raw[at + 2] = kind === 'noise' ? random() : 200 - shade;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // truecolour
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
