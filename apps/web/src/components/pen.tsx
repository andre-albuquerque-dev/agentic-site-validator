/**
 * The grader's pen (DESIGN.md): the disc of a grade, loops around what is
 * wrong, and the shape of each status. The strokes are drawn by hand on
 * purpose; nothing else in the app decorates.
 */
import type { CheckStatus } from '@agentic-site-validator/engine';
import { useCopy } from '../i18n/copy.tsx';

/** Round, but drawn by hand. */
const DISC =
  'M50 6C62 5 75 10 84 19C92 28 96 40 95 52C94 65 88 77 78 85C69 93 57 96 45 95C33 94 21 88 14 78C7 69 4 57 6 45C8 33 14 22 24 14C32 8 41 6 50 6Z';

/** Each loop with the box it fills, so that it starts where its box does. */
const LOOPS = [
  {
    box: '4.5 3 91.1 92.5',
    d: 'M8.9 26.3C12.1 23.2 20.7 11.5 28.3 8C35.8 4.4 45.3 4.8 54.2 5.1C63.1 5.4 74.9 4.8 81.4 9.8C88 14.7 91.4 26.2 93.6 34.7C95.9 43.2 96.1 51.9 94.7 60.6C93.4 69.3 91.7 81.4 85.7 87C79.7 92.6 67.7 92.9 58.8 94.1C50 95.3 41.1 96.5 32.8 94.1C24.5 91.7 13.4 86.8 8.9 79.9C4.4 72.9 6.2 61.7 5.8 52.6C5.3 43.5 2.9 33.6 6.1 25.3C9.3 17.1 21.9 6.7 25 3',
  },
  {
    box: '4.8 4.6 92.6 90.8',
    d: 'M85.3 20.4C86.9 24.3 93.1 35.7 94.6 44C96.1 52.3 97.2 62.6 94.1 70.3C91 78 83.4 86.1 76.1 90.2C68.8 94.3 59.2 94.7 50.5 95C41.8 95.4 31.1 96.3 24 92.2C16.8 88.1 11 78.4 7.8 70.6C4.7 62.7 4.5 53.7 5 45C5.5 36.3 5.7 24.9 10.7 18.5C15.7 12.1 26.8 8.9 35.1 6.7C43.4 4.4 51.9 4.1 60.6 5.2C69.3 6.4 81.2 7.8 87.3 13.6C93.4 19.4 95.7 35.5 97.4 39.9',
  },
  {
    box: '1.4 3.4 94.5 92.2',
    d: 'M7.5 65.5C7 61.2 3.8 48.3 5 39.7C6.3 31.1 8.9 19.7 14.9 13.9C20.9 8.1 32.2 6.2 41 4.8C49.8 3.3 59.6 2.5 67.8 5.2C76 8 85.8 14.2 90.4 21.3C95 28.4 94.9 39 95.3 48C95.8 57 97.1 67.9 93.1 75.3C89.2 82.8 79.5 89.4 71.5 92.8C63.5 96.1 54 95.8 45 95.3C36 94.9 24.2 95 17.5 89.9C10.8 84.8 7.5 73.4 4.8 64.6C2.1 55.8 2 41.6 1.4 37',
  },
] as const;

/** A loop that fills its box, whatever the box's proportions; `shape` keeps neighbors from looking alike. */
export function Loop({ shape = 0 }: { shape?: number }) {
  const { box, d } = LOOPS[shape % LOOPS.length] ?? LOOPS[0];
  return (
    <svg className="loop" viewBox={box} preserveAspectRatio="none" aria-hidden="true">
      <path d={d} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** A grade on a disc of its own color, green to red. The score and the meaning go beside it, in words. */
export function GradeMark({ grade, small = false }: { grade: string | null; small?: boolean }) {
  const { ui } = useCopy();
  return (
    <span className={`grade grade-${grade ?? 'none'}${small ? ' grade-small' : ''}`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <path d={DISC} />
      </svg>
      <strong>{grade ?? <span aria-label={ui.report.noGrade}>?</span>}</strong>
    </span>
  );
}

/** Points as the report writes them: whole, but for less than one. */
export const pointsShown = (points: number): number =>
  points < 1 ? Math.round(points * 10) / 10 : Math.round(points);

/** Points taken, as a grader writes them in the margin. */
export function Cost({ points }: { points: number }) {
  const { ui, format } = useCopy();
  const shown = pointsShown(points);
  return (
    <>
      <strong className="points ink-red">{`−${format.number(shown, 1)}`}</strong>
      <span>{ui.units.points(shown)}</span>
    </>
  );
}

const SHAPES: Readonly<Record<CheckStatus, string>> = {
  passed: 'M3 9.5C4.5 10.8 5.8 12.4 6.8 14C8.6 9.4 11 5.6 14.4 2.4',
  failed: 'M3.4 3.2C6.6 6 9.8 9.4 13 13.2M12.8 3C9.4 6 6.2 9.4 3.4 13.4',
  review: 'M5 5.4C5 3.4 6.4 2.4 8.2 2.4C10.2 2.4 11.6 3.6 11.4 5.4C11.2 7.4 8.2 7.4 8.1 10M8.1 13.4V13.5',
  inconclusive: 'M8 2.6A5.4 5.4 0 1 1 7.9 2.6',
  'not-applicable': 'M3.4 8.2C6 7.7 9.4 7.8 12.6 8',
};

/** A status as an ink, a shape and its word (DESIGN.md, Inks); `word` says it in other words. */
export function Status({ status, word }: { status: CheckStatus; word?: string }) {
  const { ui } = useCopy();
  return (
    <span className={`status status-${status}`}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d={SHAPES[status]} />
      </svg>
      <span>{word ?? ui.status[status]}</span>
    </span>
  );
}
