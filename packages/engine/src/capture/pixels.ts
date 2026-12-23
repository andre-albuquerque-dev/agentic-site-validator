/**
 * How busy the first screen looks (ADR-0043): the share of its pixels on a
 * contour, a measure of visual clutter. The screenshot is read in this
 * process and goes nowhere.
 */
import { inflateSync } from 'node:zlib';

/** Rows of pixels, three bytes each: red, green and blue. */
export interface Pixels {
  width: number;
  height: number;
  rgb: Uint8Array;
}

/** The PNG's size, bytes per pixel and compressed rows; undefined for a kind browsers do not write. */
function readChunks(png: Buffer) {
  const rows: Buffer[] = [];
  let size: { width: number; height: number; channels: number } | undefined;
  for (let at = 8; at + 12 <= png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === 'IDAT') rows.push(body);
    else if (type === 'IHDR') {
      // Eight bits per channel, RGB (2) or RGBA (6), not interlaced.
      const [depth, color, interlaced] = [body[8], body[9], body[12]];
      if (depth !== 8 || interlaced !== 0 || (color !== 2 && color !== 6)) return undefined;
      size = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), channels: color === 2 ? 3 : 4 };
    }
    at += length + 12;
  }
  return size ? { ...size, rows } : undefined;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** What each kind of filter guesses a byte to be, from its neighbors on the left, above and between them. */
const GUESSES: readonly ((left: number, up: number, corner: number) => number)[] = [
  () => 0,
  (left) => left,
  (_, up) => up,
  (left, up) => (left + up) >> 1,
  paeth,
];

/** Undoes a row's filter in place (PNG, section 9): each byte was stored as its difference from the guess. */
function unfilter(raw: Buffer, row: { at: number; size: number; channels: number; kind: number }): void {
  const { at, size, channels, kind } = row;
  const guess = GUESSES[kind];
  if (kind === 0 || !guess) return;
  const above = at - size - 1;
  // Nothing is above the first row, nor on the left of the first pixel: both count as zero.
  const byte = (start: number, i: number) => (start > 0 && i >= 0 ? (raw[start + i] ?? 0) : 0);
  for (let i = 0; i < size; i++) {
    const near = guess(byte(at, i - channels), byte(above, i), byte(above, i - channels));
    raw[at + i] = byte(at, i) + near;
  }
}

/** A browser's PNG screenshot as pixels. */
export function decodePng(png: Buffer): Pixels | undefined {
  const read = readChunks(png);
  if (!read) return undefined;
  const { width, height, channels, rows } = read;
  const size = width * channels;
  const raw = inflateSync(Buffer.concat(rows));
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const at = y * (size + 1) + 1;
    unfilter(raw, { at, size, channels, kind: raw[at - 1] ?? 0 });
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) rgb[(y * width + x) * 3 + c] = raw[at + x * channels + c] ?? 0;
    }
  }
  return { width, height, rgb };
}

/** The lightness step between a pixel's neighbors that reads as a contour, from 0 to 255. */
const CONTOUR_STEP = 40;

/** The share of pixels on a contour: near 0 for a calm page, over a quarter for one that fills every gap. */
export function contoursOf({ width, height, rgb }: Pixels): number {
  const gray = new Float32Array(width * height);
  const channel = (i: number) => rgb[i] ?? 0;
  for (let i = 0; i < gray.length; i++)
    gray[i] = 0.2126 * channel(i * 3) + 0.7152 * channel(i * 3 + 1) + 0.0722 * channel(i * 3 + 2);
  const light = (i: number) => gray[i] ?? 0;
  let contours = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const at = y * width + x;
      const across = light(at + 1) - light(at - 1);
      const down = light(at + width) - light(at - width);
      if (across * across + down * down > CONTOUR_STEP * CONTOUR_STEP) contours++;
    }
  }
  return contours / gray.length;
}
