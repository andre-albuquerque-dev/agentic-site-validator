/**
 * A criterion explained in text (ADR-0044): what it does to a visitor, how to
 * fix it, words from the page that show it and, in one small line, what was
 * measured, against what, and on whose word. Every part of the report explains
 * with these pieces, so a problem reads the same wherever it shows.
 */
import type { ReactNode } from 'react';
import type { Finding } from '@agentic-site-validator/engine';
import { Fold } from '../components/ui.tsx';
import { useCopy } from '../i18n/copy.tsx';
import { fixedBy } from '../lib/fixed-by.ts';
import {
  definition,
  evidenceLine,
  measuredOf,
  screensOf,
  type DesignPoint,
  type Problem,
} from '../lib/report.ts';
import { PHONE } from '../lib/screens.ts';

/** A criterion's words, or its finding's own when this version no longer has the criterion. */
export function useWords() {
  const { check } = useCopy();
  return (checkId: string, [first]: readonly Finding[] = []) =>
    check(checkId) ?? {
      problem: first?.title ?? checkId,
      why: first?.description ?? '',
      fix: first?.recommendation ?? '',
    };
}

/** Whose word a criterion takes: the source with its clause; what that source is comes in the method part. */
export function Source({ checkId }: { checkId: string }) {
  const { ui, sources } = useCopy();
  const { explained } = ui.report;
  const oracle = definition(checkId)?.oracle;
  if (!oracle) return null;
  if (!('reference' in oracle)) return oracle.kind === 'consistency' ? explained.ownRule : explained.practice;
  const { source, clause, url } = oracle.reference;
  const label = clause ? `${source}, ${clause}` : source;
  if (!url) return label;
  return (
    <a href={url} title={sources[source]} target="_blank" rel="noreferrer noopener">
      {label}
    </a>
  );
}

/** What happens to a visitor, then the fix. */
export function Effect({ why, fix }: { why: string; fix: string }) {
  const { explained } = useCopy().ui.report;
  return (
    <>
      {why && <p>{why}</p>}
      {fix && (
        <p>
          <strong>{explained.fix}.</strong> {fix}
        </p>
      )}
    </>
  );
}

/** What was measured, the source and who usually fixes it. */
export function InShort({ checkId, children }: { checkId: string; children: string }) {
  const { ui } = useCopy();
  const { explained } = ui.report;
  return (
    <p className="small quiet">
      {children} {explained.basis}: <Source checkId={checkId} />.{' '}
      {explained.who(ui.roles[fixedBy(checkId)].toLowerCase())}
    </p>
  );
}

/** How often it showed, on which screens, and how far the measure is from its limit. */
function useProblemFacts() {
  const { ui, format, check } = useCopy();
  const { explained } = ui.report;
  const showed = (problem: Problem) => {
    const { ids, all } = screensOf(problem);
    const screens = all ? explained.everywhere : format.list(ids.map(format.device));
    const times = problem.findings.length;
    return times > 0 || screens ? explained.showed(times, all, screens) : '';
  };
  const measured = (problem: Problem) => {
    const found = measuredOf(problem);
    const threshold = definition(problem.checkId)?.threshold;
    const label = check(problem.checkId)?.measure;
    if (!found || !threshold || !label) return '';
    // The only screen a criterion was evaluated on says nothing about the others.
    const where = found.device && problem.evaluatedOn !== 1 ? ` (${format.device(found.device)})` : '';
    const value = `${format.measure(found.value, found.unit)}${where}`;
    return explained.measured(label, value, format.limit(threshold));
  };
  return (problem: Problem) =>
    [problem.status === 'failed' && `${ui.severity[problem.severity]}.`, showed(problem), measured(problem)]
      .filter(Boolean)
      .join(' ');
}

/** The measure on the computer and on the phone, beside the ideal of each. */
function usePointFacts() {
  const { ui, format, check } = useCopy();
  const { explained } = ui.report;
  return ({ checkId, measures }: DesignPoint) => {
    const design = definition(checkId)?.design;
    const label = check(checkId)?.measure;
    if (!design || !label) return '';
    const seen = measures.flatMap(({ device, value }) =>
      value === undefined
        ? []
        : [
            {
              value: format.measure(value, design.unit),
              where: device === PHONE ? explained.phone : explained.computer,
              ideal: explained.ideal(format.ideal(design, device === PHONE)),
            },
          ],
    );
    const [first] = seen;
    if (!first) return '';
    const shared = (key: 'value' | 'ideal') => seen.every((s) => s[key] === first[key]);
    if (!shared('ideal'))
      return `${label}: ${format.list(seen.map((s) => `${s.value} ${s.where} (${s.ideal})`))}.`;
    const values = shared('value')
      ? `${first.value} ${format.list(seen.map((s) => s.where))}`
      : format.list(seen.map((s) => `${s.value} ${s.where}`));
    return `${label}: ${values} (${first.ideal}).`;
  };
}

/** Claude's words about this very page, when the run asked for them in the reader's language. */
function Here({ findings }: { findings: readonly Finding[] }) {
  const { explained } = useCopy().ui.report;
  const own = findings.find((f) => f.explanation === 'claude');
  if (!own) return null;
  return (
    <p>
      <strong>{explained.here}.</strong> {own.description} {own.recommendation}{' '}
      <span className="small quiet">({explained.byClaude})</span>
    </p>
  );
}

/** The engine's own words and proof, as they were recorded, for whoever fixes it. */
function Proof({ findings }: { findings: readonly Finding[] }) {
  const { explained } = useCopy().ui.report;
  if (findings.length === 0) return null;
  return (
    <Fold summary={explained.proof}>
      <p className="small quiet">{explained.proofNote}</p>
      <ul className="proof" lang="en">
        {findings.map(({ id, title, evidence, recommendation }) => (
          <li key={id}>
            <strong>{title}</strong>
            {evidence.length > 0 && (
              <pre translate="no">{[...new Set(evidence.map(evidenceLine))].join('\n')}</pre>
            )}
            <p className="small">{recommendation}</p>
          </li>
        ))}
      </ul>
    </Fold>
  );
}

/** A technical problem; `readable` is whether Claude's words are in the reader's language. */
export function ProblemExplained({ problem, readable }: { problem: Problem; readable: boolean }) {
  const { explained } = useCopy().ui.report;
  const wordsOf = useWords();
  const factsOf = useProblemFacts();
  const { checkId, findings, countedWith, unsure } = problem;
  return (
    <>
      <Effect {...wordsOf(checkId, findings)} />
      {readable && <Here findings={findings} />}
      {countedWith && <p className="note">{explained.sameCause(wordsOf(countedWith).problem)}</p>}
      {unsure && <p className="note">{explained.likely}</p>}
      <InShort checkId={checkId}>{factsOf(problem)}</InShort>
      <Proof findings={findings} />
    </>
  );
}

export function PointExplained({ point }: { point: DesignPoint }) {
  const { ui, format } = useCopy();
  const { explained } = ui.report;
  const wordsOf = useWords();
  const factsOf = usePointFacts();
  const { checkId, examples } = point;
  return (
    <>
      <Effect {...wordsOf(checkId)} />
      {examples.length > 0 && (
        <p>{explained.examples(examples.length, format.list(examples.map(explained.quote)))}</p>
      )}
      <InShort checkId={checkId}>{factsOf(point)}</InShort>
    </>
  );
}

/** One line of a list: the points in the margin, the problem by name, its explanation a click away. */
export function Row({
  id,
  margin,
  title,
  children,
}: {
  id: string;
  margin?: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="entry row">
      <div className="entry-margin">{margin}</div>
      <div className="entry-sheet">
        <Fold id={id} summary={title}>
          {children}
        </Fold>
      </div>
    </li>
  );
}
