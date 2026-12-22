/** The eight screens drawn to scale, each with the page's layout a screen of its width gets. */
import type { CSSProperties } from 'react';
import { useCopy } from '../i18n/copy.tsx';
import { SCREENS, type Screen } from '../lib/screens.ts';

const INK = 'var(--ink)';
const PICTURE = 'var(--link)';
const LINE = 'var(--edge)';

/** A page in miniature: a header, a picture and text, in one, two or three columns. */
function Miniature({ width, height }: Pick<Screen, 'width' | 'height'>) {
  const columns = width < 600 ? 1 : width < 1200 ? 2 : 3;
  const edge = width * 0.07;
  const row = height / 16;
  const gap = edge * 0.6;
  const column = (width - 2 * edge - gap * (columns - 1)) / columns;
  const pictureHeight = height * (columns === 1 ? 0.26 : 0.34);
  const lines = columns === 1 ? 5 : 4;
  return (
    <svg viewBox={`0 0 ${String(width)} ${String(height)}`} aria-hidden="true">
      <rect x={edge} y={row} width={width * 0.3} height={row * 0.7} fill={INK} />
      <rect x={edge} y={row * 3} width={width - 2 * edge} height={pictureHeight} fill={PICTURE} />
      {Array.from({ length: columns * lines }, (_, i) => (
        <rect
          key={i}
          x={edge + (i % columns) * (column + gap)}
          y={row * 4 + pictureHeight + Math.floor(i / columns) * row * 1.35}
          width={column * (Math.floor(i / columns) === lines - 1 ? 0.6 : 1)}
          height={row * 0.6}
          fill={LINE}
        />
      ))}
    </svg>
  );
}

export function Screens() {
  const { format } = useCopy();
  return (
    <ul className="screens">
      {SCREENS.map((screen) => (
        <li key={screen.id} style={{ '--w': screen.width } as CSSProperties}>
          <Miniature width={screen.width} height={screen.height} />
          <span>{format.device(screen.id)}</span>
        </li>
      ))}
    </ul>
  );
}
