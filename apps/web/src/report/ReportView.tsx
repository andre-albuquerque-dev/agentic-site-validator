/** The report card, from the answer to the proof (DESIGN.md, Screens). The app and the exported file render this same tree. */
import { useMemo, type ReactNode } from 'react';
import type { Report } from '@agentic-site-validator/engine';
import { Jump } from '../components/ui.tsx';
import { useCopy } from '../i18n/copy.tsx';
import type { ReportSummary } from '../lib/api.ts';
import { facetsOf, problemsOf } from '../lib/report.ts';
import { Cover } from './Cover.tsx';
import { Design } from './Design.tsx';
import { Medals } from './Medals.tsx';
import { Method } from './Method.tsx';
import { Priorities } from './Priorities.tsx';
import { Technical } from './Technical.tsx';

function Index({ report }: { report: Report }) {
  const words = useCopy().ui.report;
  const parts = {
    medals: words.medals.title,
    start: words.priorities.title,
    ...(report.verdict?.regraded ? {} : { design: words.designPart.title }),
    technical: words.technicalPart.title,
    method: words.method.title,
  };
  return (
    <nav className="wrap index" aria-label={words.index}>
      <ul>
        {Object.entries(parts).map(([id, title]) => (
          <li key={id}>
            <Jump to={`${id}-title`}>{title}</Jump>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function ReportView({
  report,
  deletesAt,
  previous,
  actions,
}: {
  report: Report;
  deletesAt?: string | undefined;
  previous?: ReportSummary | undefined;
  /** What the reader can do with the report; the exported file has none. */
  actions?: ReactNode;
}) {
  const { problems, facets } = useMemo(
    () => ({ problems: problemsOf(report), facets: facetsOf(report) }),
    [report],
  );
  return (
    <main id="main" tabIndex={-1} className="report">
      <Cover report={report} previous={previous} actions={actions} />
      {report.verdict && <Index report={report} />}
      <Medals report={report} previous={previous} />
      <Priorities report={report} problems={problems} facets={facets} actions={actions} />
      <Design report={report} facets={facets} />
      <Technical report={report} problems={problems} />
      <Method report={report} deletesAt={deletesAt} />
    </main>
  );
}
