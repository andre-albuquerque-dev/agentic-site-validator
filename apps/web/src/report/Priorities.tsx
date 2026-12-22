/** Where to start: the problems that cost the most, explained whole, and where each grade gets with every fix. */
import type { ReactNode } from 'react';
import type { Report } from '@agentic-site-validator/engine';
import { Entry, Part } from '../components/ui.tsx';
import { useCopy } from '../i18n/copy.tsx';
import { prioritiesOf, writtenIn, type FacetView, type Problems, type Step } from '../lib/report.ts';
import { PointExplained, ProblemExplained, useWords } from './Explained.tsx';

function Gain({ step: { grade, before, after } }: { step: Step }) {
  const { ui, format } = useCopy();
  return (
    <>
      <strong className="gain ink-good">
        {ui.report.priorities.from(format.number(before), format.number(after))}
      </strong>
      <span>{ui.report[grade].toLowerCase()}</span>
    </>
  );
}

function StepEntry({
  step,
  problems,
  facets,
  readable,
}: {
  step: Step;
  problems: Problems;
  facets: readonly FacetView[];
  readable: boolean;
}) {
  const wordsOf = useWords();
  const { checkId } = step;
  const problem = [...problems.failed, ...problems.toCheck].find((p) => p.checkId === checkId);
  const point = facets.flatMap((f) => f.improve).find((p) => p.checkId === checkId);
  return (
    <li>
      <Entry margin={step.after > step.before && <Gain step={step} />}>
        <h3>{wordsOf(checkId, problem?.findings).problem}</h3>
        {problem && <ProblemExplained problem={problem} readable={readable} />}
        {point && <PointExplained point={point} />}
      </Entry>
    </li>
  );
}

export function Priorities({
  report,
  problems,
  facets,
  actions,
}: {
  report: Report;
  problems: Problems;
  facets: readonly FacetView[];
  actions?: ReactNode;
}) {
  const { ui, format, language } = useCopy();
  const { priorities, moved } = ui.report;
  if (!report.verdict) return null;
  const { steps, totals } = prioritiesOf(report);
  if (steps.length === 0)
    return <Part id="start" title={priorities.title} lead={priorities.none} children={null} />;
  const reached = totals.map(({ grade, from, to }) =>
    moved(ui.report[grade], format.number(from), format.number(to)),
  );
  const readable = writtenIn(report) === language;
  return (
    <Part id="start" title={priorities.title} lead={priorities.lead}>
      <ol className="entries">
        {steps.map((step) => (
          <StepEntry key={step.checkId} step={step} problems={problems} facets={facets} readable={readable} />
        ))}
      </ol>
      <div className="after">
        <p className="lead" data-testid="totals">
          <strong>{priorities.total(steps.length, format.list(reached))}</strong>
        </p>
        {actions && (
          <>
            <p>{priorities.next}</p>
            <div className="actions">{actions}</div>
          </>
        )}
      </div>
    </Part>
  );
}
