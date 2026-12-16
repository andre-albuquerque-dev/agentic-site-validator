/** The fixture site's PNG maker: valid images of the size asked for, the same bytes for the same request. */
import { describe, expect, it } from 'vitest';
import { makePng, MAX_PNG_SIDE } from './png.ts';

const size = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20)];

describe('makePng', () => {
  it('makes a PNG of the size asked for, the same bytes each time', () => {
    const png = makePng({ width: 320, height: 160, kind: 'noise', seed: 2 });
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect(size(png)).toEqual([320, 160]);
    expect(makePng({ width: 320, height: 160, kind: 'noise', seed: 2 })).toEqual(png);
    expect(makePng({ width: 320, height: 160, kind: 'noise', seed: 3 })).not.toEqual(png);
  });

  it('weighs about three bytes a pixel as noise, and almost nothing as a gradient', () => {
    expect(makePng({ width: 320, height: 160, kind: 'noise' }).length).toBeGreaterThan(320 * 160 * 2.9);
    expect(makePng({ width: 320, height: 160, kind: 'gradient' }).length).toBeLessThan(4 * 1024);
  });

  it('keeps each side between 1 and the most it makes', () => {
    expect(size(makePng({ width: 99_999, height: 0, kind: 'gradient' }))).toEqual([MAX_PNG_SIDE, 1]);
  });
});
