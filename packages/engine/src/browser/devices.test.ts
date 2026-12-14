import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DESKTOP, DEVICE_IDS, DEVICES } from './devices.ts';

/** Rows of the "Profiles" table in docs/DEVICES.md, keyed by the backticked ID. */
function documentedProfiles(): Map<string, string[]> {
  const text = readFileSync(new URL('../../../../docs/DEVICES.md', import.meta.url), 'utf8');
  const section = text.slice(text.indexOf('## Profiles'), text.indexOf('## Sources'));
  const rows = new Map<string, string[]>();
  for (const line of section.split('\n')) {
    const cells = line.split('|').map((cell) => cell.trim());
    const id = /^`([a-z0-9-]+)`$/.exec(cells[1] ?? '')?.[1];
    if (id) rows.set(id, cells.slice(2));
  }
  return rows;
}

describe('device matrix', () => {
  const documented = documentedProfiles();

  it('has the same devices as docs/DEVICES.md', () => {
    expect([...documented.keys()]).toEqual([...DEVICE_IDS]);
  });

  it.each(DEVICE_IDS)('%s matches its row in docs/DEVICES.md', (id) => {
    const [name, viewport, dpr, engine, touch] = documented.get(id) ?? [];
    const profile = DEVICES[id];
    expect(profile.name.replaceAll('"', '').toLowerCase()).toContain(
      (name ?? '')
        .replace(/^Apple |^Samsung /, '')
        .replaceAll('"', '')
        .toLowerCase(),
    );
    expect(`${profile.viewport.width} × ${profile.viewport.height}`).toBe(viewport);
    expect(String(profile.deviceScaleFactor)).toBe(dpr);
    expect(profile.engine).toBe(engine?.toLowerCase());
    expect(profile.hasTouch ? 'Yes' : 'No').toBe(touch);
  });

  it('keeps phones and the tablet mobile and the monitors desktop', () => {
    for (const profile of Object.values(DEVICES)) {
      expect(profile.isMobile).toBe(!profile.id.startsWith('desktop-'));
    }
  });

  it('reports the full screen when the viewport is overridden, and Safari toolbars when upstream subtracts them', () => {
    expect(DEVICES['desktop-32'].screen).toEqual({ width: 2560, height: 1440 });
    expect(DEVICES['iphone-17'].screen).toEqual({ width: 402, height: 874 });
  });

  it('uses the most common desktop resolution for the shared page load', () => {
    expect(DESKTOP.viewport).toEqual({ width: 1920, height: 1080 });
  });
});
