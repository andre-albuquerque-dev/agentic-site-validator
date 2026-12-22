/** What the page earned, and what stands between it and the other medals. */
import type { Report } from '@agentic-site-validator/engine';
import { Part } from '../components/ui.tsx';
import { useCopy } from '../i18n/copy.tsx';
import type { ReportSummary } from '../lib/api.ts';
import { medalsOf, type Medal, type MedalId } from '../lib/medals.ts';

/** What each medal shows, in the middle of its disc. */
const SIGNS: Readonly<Record<MedalId, string>> = {
  design: 'M36 26L39.5 33L47 34L41.5 39.5L43 47L36 43.4L29 47L30.5 39.5L25 34L32.5 33Z',
  technical: 'M26 37L33 44L47 29',
  visual: 'M23 37C28 29 44 29 49 37C44 45 28 45 23 37ZM36 34.5A2.5 2.5 0 1 1 35.9 34.5',
  responsive: 'M24 28H42V32M24 28V42H36M40 34H48V48H40Z',
  dom: 'M36 26.5A2 2 0 1 1 35.9 26.5M26 34L36 36L46 34M36 36V42M36 42L31 50M36 42L41 50',
  console: 'M31 29L24 37L31 45M41 29L48 37L41 45',
  network: 'M36 25L46 29V37C46 43 41 47 36 49C31 47 26 43 26 37V29Z',
  performance: 'M38 25L28 39H36L34 49L44 35H36Z',
  progress: 'M25 45L33 37L38 42L48 30M41 30H48V37',
};

function Drawing({ medal: { id, earned, tier } }: { medal: Medal }) {
  const look = earned ? (tier ?? 'merit') : 'locked';
  return (
    <svg className={`medal medal-${look}`} viewBox="0 0 72 84" aria-hidden="true">
      <path className="medal-ribbon" d="M21 56L15 81L27 76L34 82L36 64L38 82L45 76L57 81L51 56Z" />
      <circle className="medal-disc" cx="36" cy="37" r="32" />
      <circle className="medal-rim" cx="36" cy="37" r="26" />
      <path className="medal-sign" d={SIGNS[id]} />
    </svg>
  );
}

function useNote(): (medal: Medal) => string {
  const { medals } = useCopy().ui.report;
  return ({ id, earned, next, problems = 0, unknown }) => {
    const { won } = medals.each[id];
    if (id === 'progress') return earned ? won : medals.each.progress.how;
    if (unknown) return medals.unknown;
    if (next) return `${earned ? `${won} ` : ''}${medals.next(next.points, medals.tiers[next.tier])}`;
    return earned ? won : medals.problems(problems);
  };
}

export function Medals({ report, previous }: { report: Report; previous?: ReportSummary | undefined }) {
  const { medals } = useCopy().ui.report;
  const noteOf = useNote();
  const all = medalsOf(report, previous);
  if (all.length === 0) return null;
  const list = [...all.filter((m) => m.earned), ...all.filter((m) => !m.earned)];
  return (
    <Part
      id="medals"
      title={medals.title}
      lead={medals.count(all.length - all.filter((m) => !m.earned).length, all.length)}
      className="part-desk"
    >
      <ul className="medals">
        {list.map((medal) => (
          <li key={medal.id} data-earned={medal.earned}>
            <Drawing medal={medal} />
            <div>
              <h3>
                {medals.each[medal.id].name}
                {medal.tier && `, ${medals.tiers[medal.tier]}`}
              </h3>
              <p>
                <strong>{medal.earned ? medals.earned : medals.locked}</strong> {noteOf(medal)}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </Part>
  );
}
