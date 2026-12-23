import { DEVICES } from '@agentic-site-validator/engine';
import { describe, expect, it } from 'vitest';
import { copy as en } from '../i18n/copy.en.ts';
import { copy as pt } from '../i18n/copy.pt.ts';
import { causeOf } from './causes.ts';
import { clock, firstSentence, formatOf, midSentence, scaleOf, shortUrl } from './format.ts';
import { definition } from './report.ts';
import { SCREENS } from './screens.ts';

const [english, portuguese] = [formatOf(en), formatOf(pt)];
const designOf = (id: string) => {
  const design = definition(id)?.design;
  if (!design) throw new Error(`${id} is not a design criterion`);
  return design;
};
const limitOf = (id: string) => {
  const threshold = definition(id)?.threshold;
  if (!threshold) throw new Error(`${id} has no limit`);
  return threshold;
};

describe('numbers', () => {
  it.each([
    [450, '450 ms', '450 ms'],
    [4100, '4.1 s', '4,1 s'],
    [42_000, '42 s', '42 s'],
    [59_700, '60 s', '60 s'],
    [125_000, '2 min 5 s', '2 min 5 s'],
    [120_000, '2 min', '2 min'],
  ])('writes %i ms in each language', (ms, inEnglish, inPortuguese) => {
    expect(english.duration(ms)).toBe(inEnglish);
    expect(portuguese.duration(ms)).toBe(inPortuguese);
  });

  it.each([
    [80.62, '%', '81%'],
    [4.06, '%', '4,1%'],
    [1.3636, 'x', '1,4×'],
    [17, 'px', '17 px'],
    [0.234, 'score', '0,23'],
    [3.216, 'ratio', '3,2'],
    [48_300, 'bytes', '48 KB'],
    [2_340_000, 'bytes', '2,3 MB'],
    [1200, 'count', '1.200'],
    [7.25, 'furlongs', '7,3 furlongs'],
  ])('writes %d in %s as %s', (value, unit, text) => {
    expect(portuguese.measure(value, unit)).toBe(text);
  });

  it('writes clocks, dates and lists', () => {
    expect(clock(47_900)).toBe('0:47');
    expect(clock(723_000)).toBe('12:03');
    expect(clock(-5)).toBe('0:00');
    expect(portuguese.date('2026-12-22T15:00:00Z')).toBe('22 de dezembro de 2026');
    expect(english.date('2026-12-22T15:00:00Z')).toBe('December 22, 2026');
    expect(portuguese.list(['design', 'cores', 'texto'])).toBe('design, cores e texto');
    expect(english.list(['design', 'text'])).toBe('design and text');
  });

  it('writes what Claude cost, a cent at least', () => {
    expect(portuguese.dollars(0.1234)).toBe('US$ 0,12');
    expect([english.dollars(1.5), english.dollars(0.0004)]).toEqual(['US$1.50', 'US$0.01']);
  });
});

describe('limits', () => {
  it('says which side of a limit is right, in its unit', () => {
    expect(english.limit(limitOf('performance.lcp'))).toBe('up to 2.5 s');
    expect(english.limit({ metric: 'm', unit: 'count', direction: 'at-most', pass: 0 })).toBe('none');
    expect(english.limit({ metric: 'm', unit: 'px', direction: 'at-least', pass: 24 })).toBe('24 px or more');
  });

  it('writes the scale of a share in percent, as its measure is, and a phone’s own scale', () => {
    const small = designOf('visual.text-size');
    expect(small.unit).toBe('%');
    expect(scaleOf(small, false)).toEqual({ good: small.scale.good * 100, poor: small.scale.poor * 100 });
    const height = designOf('visual.control-size');
    expect(scaleOf(height, false)).toEqual(height.scale);
    expect(height.phone).toBeDefined();
    expect(scaleOf(height, true)).toEqual(height.phone);
    expect(english.ideal(height, true)).toBe(`${String(height.phone?.good)} px or more`);
  });
});

describe('screens', () => {
  it('are the eight the engine opens, in its order', () => {
    expect(SCREENS.map((s) => s.id)).toEqual(Object.keys(DEVICES));
    for (const { id, width, height, browser } of SCREENS) {
      const device = Object.entries(DEVICES).find(([key]) => key === id)?.[1];
      expect({ id, width, height, engine: browser.toLowerCase() }).toEqual({
        id,
        ...device?.viewport,
        engine: device?.engine,
      });
    }
  });

  it('are named as people know them, Lighthouse’s stand-ins included', () => {
    expect(portuguese.device('galaxy-s25')).toBe('Galaxy S25');
    expect(portuguese.device('desktop-24')).toBe('Monitor de 24″');
    expect(english.device('lighthouse:mobile')).toBe('a simulated phone on a slow connection');
    expect(english.device('lighthouse:watch')).toBe('lighthouse:watch');
  });
});

describe('sentences', () => {
  it('shorten an address to what tells it apart', () => {
    expect(shortUrl('https://shop.example/product/x?y=1')).toBe('shop.example/product/x');
    expect(shortUrl('https://shop.example/')).toBe('shop.example');
    expect(shortUrl('not a url')).toBe('not a url');
  });

  it('take the first one, and go on after a colon without shouting', () => {
    expect(firstSentence('The page takes 2.5 s. People leave.')).toBe('The page takes 2.5 s.');
    expect(firstSentence('No full stop')).toBe('No full stop');
    expect(midSentence('Some images do not load')).toBe('some images do not load');
    expect(midSentence('HTTPS is off')).toBe('HTTPS is off');
    expect(midSentence('A button hides')).toBe('a button hides');
  });
});

describe('why a run ended', () => {
  it.each([
    ['the host could not be resolved', 'notFound'],
    ['net::ERR_NAME_NOT_RESOLVED at https://x.example', 'notFound'],
    ['127.0.0.1 is not a public website', 'private'],
    ['only http and https addresses can be validated', 'invalid'],
    ['bot-challenge: the page asks for a check', 'robots'],
    ['rate-limited: HTTP 429', 'busy'],
    ['auth-wall: HTTP 401', 'login'],
    ['geo-block: HTTP 451', 'region'],
    ['access-denied: HTTP 403', 'denied'],
    ['the run passed its time budget', 'slow'],
    ['cancelled by the user', 'cancelled'],
    ['reconnaissance failed: net::ERR_CONNECTION_REFUSED', 'unreachable'],
    ['something new', 'other'],
    [undefined, 'other'],
  ])('reads “%s” as %s', (reason, cause) => {
    expect(causeOf(reason)).toBe(cause);
  });
});
