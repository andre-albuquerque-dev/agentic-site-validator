/**
 * Golden tests: performance.media-weight on captures, without a browser. The
 * stored desktop capture gets the images of each case, with the requests
 * that fetched them; the phone's are the same capture on galaxy-s25, whose
 * screen has 3 pixels per CSS pixel and is 780 pixels tall.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Capture, type CaptureData } from '../schemas/capture.ts';
import {
  analyzeImageFormat,
  analyzeImageSize,
  analyzeOffscreenImages,
  MIN_IMAGE_BYTES,
  wastedBytes,
  weighImages,
  type WeighedImage,
} from './performance-media.ts';

const stored = Capture.parse(
  JSON.parse(
    readFileSync(new URL('../../../../fixtures/captures/clean-desktop.json', import.meta.url), 'utf8'),
  ),
);

type Image = CaptureData['layout']['images'][number];
interface Case {
  image: Partial<Image> & { src: string };
  bytes: number;
  type?: string;
  status?: number;
}

const KB = 1024;

function capture(cases: readonly Case[], device = 'desktop-24'): CaptureData {
  return {
    ...stored,
    device,
    layout: {
      ...stored.layout,
      images: cases.map(({ image }) => ({
        complete: true,
        naturalWidth: 320,
        naturalHeight: 160,
        x: 16,
        y: 100,
        width: 320,
        height: 160,
        selector: `img[src="${image.src}"]`,
        ...image,
      })),
    },
    requests: cases.map(({ image, bytes, type, status = 200 }) => ({
      method: 'GET',
      url: image.src,
      resourceType: 'image',
      status,
      bodyBytes: bytes,
      ...(type ? { headers: { 'content-type': type } } : {}),
    })),
  };
}

const titles = (analysis: { findings: { title: string }[] }) => analysis.findings.map((f) => f.title);

describe('weighImages', () => {
  it('keeps each loaded, shown image once, with its bytes and its type', () => {
    const images = weighImages(
      capture([
        { image: { src: 'https://shop.example/a.jpg' }, bytes: 40 * KB },
        { image: { src: 'https://shop.example/a.jpg' }, bytes: 40 * KB },
        { image: { src: 'https://shop.example/b', hidden: true }, bytes: 40 * KB, type: 'image/png' },
        { image: { src: 'https://shop.example/c', complete: false }, bytes: 40 * KB },
        { image: { src: 'https://shop.example/d', naturalWidth: 0 }, bytes: 40 * KB },
        { image: { src: 'https://shop.example/e', width: 0 }, bytes: 40 * KB },
        { image: { src: 'https://shop.example/f.png' }, bytes: 40 * KB, status: 404 },
        { image: { src: 'https://shop.example/g', lazy: 'native' }, bytes: 50 * KB, type: 'image/webp; q=1' },
      ]),
    );
    expect(images.map((i) => [i.url, i.bytes, i.type, i.lazy])).toEqual([
      ['https://shop.example/a.jpg', 40 * KB, 'image/jpeg', false],
      ['https://shop.example/g', 50 * KB, 'image/webp', true],
    ]);
  });
});

describe('wastedBytes', () => {
  const image = {
    width: 320,
    height: 160,
    naturalWidth: 1280,
    naturalHeight: 640,
    bytes: 160 * KB,
  } as WeighedImage;

  it('counts the share of the pixels the screen cannot show, by area', () => {
    expect(wastedBytes(image, 1)).toBe(150 * KB);
    expect(wastedBytes(image, 2)).toBe(120 * KB);
    expect(wastedBytes(image, 4)).toBe(0);
    // Smaller than the screen can show: nothing wasted, never a negative waste.
    expect(wastedBytes(image, 8)).toBe(0);
  });
});

describe('analyzeImageSize', () => {
  const oversized = {
    image: { src: 'https://shop.example/hero.png', naturalWidth: 1200, naturalHeight: 600 },
    bytes: 700 * KB,
  };

  it('reports an image far larger than it shows, by its waste on the device', () => {
    const desktop = analyzeImageSize(capture([oversized]));
    expect(desktop.report.status).toBe('review');
    expect(desktop.findings[0]?.title).toBe(
      'An image is sent far larger than it shows: img[src="https://shop.example/hero.png"]',
    );
    expect(desktop.findings[0]?.description).toContain(
      '1200×600 pixels and shows at 320×160 on a screen with 1 pixels',
    );
    expect(desktop.findings[0]?.evidence).toContainEqual({
      kind: 'request',
      method: 'GET',
      url: 'https://shop.example/hero.png',
      resourceType: 'image',
    });
    // The phone shows 3 pixels per CSS pixel: less of the image is wasted, but still more than 20 KB.
    expect(analyzeImageSize(capture([oversized], 'galaxy-s25')).findings[0]?.description).toContain(
      'on a screen with 3 pixels per CSS pixel, so about 252 KB of its 700 KB',
    );
  });

  it('leaves out a waste under 20 KB, and a page with no loaded image is not applicable', () => {
    const slight = {
      image: { src: 'https://shop.example/s.png', naturalWidth: 400, naturalHeight: 200 },
      bytes: 50 * KB,
    };
    expect(analyzeImageSize(capture([slight])).report.status).toBe('passed');
    expect(analyzeImageSize(capture([])).report.status).toBe('not-applicable');
  });
});

describe('analyzeImageFormat', () => {
  it('reports heavy JPEG, PNG and GIF images, heaviest first, and not WebP, AVIF, SVG or light ones', () => {
    const analysis = analyzeImageFormat(
      capture([
        { image: { src: 'https://shop.example/photo.jpg' }, bytes: 60 * KB },
        { image: { src: 'https://shop.example/big' }, bytes: 90 * KB, type: 'image/png' },
        { image: { src: 'https://shop.example/anim.gif' }, bytes: MIN_IMAGE_BYTES },
        { image: { src: 'https://shop.example/small.jpg' }, bytes: MIN_IMAGE_BYTES - 1 },
        { image: { src: 'https://shop.example/modern.webp' }, bytes: 90 * KB },
        { image: { src: 'https://shop.example/modern' }, bytes: 90 * KB, type: 'image/avif' },
        { image: { src: 'https://shop.example/logo.svg' }, bytes: 90 * KB },
      ]),
    );
    expect(titles(analysis)).toEqual([
      'A heavy image is sent as PNG: img[src="https://shop.example/big"]',
      'A heavy image is sent as JPEG: img[src="https://shop.example/photo.jpg"]',
      'A heavy image is sent as GIF: img[src="https://shop.example/anim.gif"]',
    ]);
  });
});

describe('analyzeOffscreenImages', () => {
  it('reports a heavy eager image two screens or more down, and not a lazy, light or near one', () => {
    const far = 2 * 1080;
    const analysis = analyzeOffscreenImages(
      capture([
        { image: { src: 'https://shop.example/footer.jpg', y: far }, bytes: 90 * KB },
        { image: { src: 'https://shop.example/lazy.jpg', y: far, lazy: 'native' }, bytes: 90 * KB },
        { image: { src: 'https://shop.example/light.jpg', y: far }, bytes: 10 * KB },
        { image: { src: 'https://shop.example/near.jpg', y: far - 1 }, bytes: 90 * KB },
      ]),
    );
    expect(titles(analysis)).toEqual([
      'A heavy image far below the fold loads with the page: img[src="https://shop.example/footer.jpg"]',
    ]);
    expect(analysis.findings[0]?.description).toContain('It starts 2 screens down and weighs 90 KB');
  });

  it('measures the screens by the device: two screens of a phone are 1,560 pixels', () => {
    const phone = capture(
      [{ image: { src: 'https://shop.example/f.jpg', y: 1560 }, bytes: 90 * KB }],
      'galaxy-s25',
    );
    expect(analyzeOffscreenImages(phone).findings).toHaveLength(1);
  });
});
