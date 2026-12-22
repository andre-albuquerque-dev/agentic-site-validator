import { describe, expect, it } from 'vitest';
import { makePng } from '../testing/png.ts';
import { contoursOf, decodePng, type Pixels } from './pixels.ts';

/** An image painted by a rule, black where it says so and white elsewhere. */
function painted(size: number, black: (x: number, y: number) => boolean): Pixels {
  const rgb = new Uint8Array(size * size * 3).fill(255);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) if (black(x, y)) rgb.fill(0, (y * size + x) * 3, (y * size + x) * 3 + 3);
  return { width: size, height: size, rgb };
}

describe('reading the pixels of a screenshot', () => {
  it('decodes the size and the colors of a PNG', () => {
    const read = decodePng(makePng({ width: 40, height: 10, kind: 'gradient' }));
    expect(read).toMatchObject({ width: 40, height: 10 });
    expect([...(read?.rgb.subarray(0, 3) ?? [])]).toEqual([0, 120, 200]);
    expect([...(read?.rgb.subarray(39 * 3, 40 * 3) ?? [])]).toEqual([195, 120, 5]);
  });

  it('refuses what is not a PNG it can read', () => {
    expect(decodePng(Buffer.from('RIFF....WEBP'))).toBeUndefined();
  });

  it('finds no contour in a flat image, few around one shape and many in noise', () => {
    expect(contoursOf(painted(100, () => false))).toBe(0);
    const box = contoursOf(painted(100, (x, y) => x >= 30 && x < 70 && y >= 30 && y < 70));
    expect(box).toBeGreaterThan(0.02);
    expect(box).toBeLessThan(0.05);
    const noise = decodePng(makePng({ width: 100, height: 100, kind: 'noise' }));
    expect(noise && contoursOf(noise)).toBeGreaterThan(0.6);
  });
});
