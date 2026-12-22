/** The technical grade: how each quality characteristic did, each screen, and every problem by name. */
import type { CheckStatus, Report } from '@agentic-site-validator/engine';
import { Cost, Status } from '../components/pen.tsx';
import { Fold, Jump, Part, TableBox } from '../components/ui.tsx';
import { useCopy } from '../i18n/copy.tsx';
import {
  anchorOf,
  screenGroups,
  screenResults,
  screensReached,
  subjectsOf,
  tallyOf,
  writtenIn,
  type Problem,
  type Problems,
} from '../lib/report.ts';
import { ProblemExplained, Row, useWords } from './Explained.tsx';

const STATUS = {
  meets: 'passed',
  'partly-meets': 'review',
  'does-not-meet': 'failed',
  'not-assessed': 'inconclusive',
} as const;

/** The characteristics of ISO/IEC 25010 as school subjects (ADR-0023). */
function Subjects({ report }: { report: Report }) {
  const { ui, format } = useCopy();
  const { subjects: words } = ui.report.technicalPart;
  const subjects = subjectsOf(report);
  const outside = subjects.filter((s) => s.evaluated === 0);
  return (
    <div>
      <h3>{words.title}</h3>
      <ul className="subjects">
        {subjects
          .filter((s) => s.evaluated > 0)
          .map(({ characteristic, rating, passed, evaluated }) => (
            <li key={characteristic}>
              <span>
                <strong>{ui.characteristics[characteristic].name}</strong>{' '}
                <span className="small quiet">({ui.characteristics[characteristic].iso.toLowerCase()})</span>
              </span>
              <Status status={STATUS[rating]} word={ui.ratings[rating]} />
              <span className="count">{words.count(passed, evaluated)}</span>
            </li>
          ))}
      </ul>
      <p className="small quiet">
        {words.basis}
        {outside.length > 0 &&
          ` ${words.outside(
            format.list(outside.map((s) => ui.characteristics[s.characteristic].iso.toLowerCase())),
          )}`}
      </p>
    </div>
  );
}

type Results = ReturnType<typeof screenResults>;

function Matrix({
  report,
  results,
  problems,
}: {
  report: Report;
  results: Results;
  problems: readonly Problem[];
}) {
  const { ui, format } = useCopy();
  const { screens } = ui.report.technicalPart;
  const wordsOf = useWords();
  const checks = report.agents.flatMap((a) => a.checks);
  const statusOn = (checkId: string, screen: string): CheckStatus | undefined =>
    checks.find((c) => c.checkId === checkId && c.device === screen)?.status;
  return (
    <TableBox label={screens.title}>
      <table className="table matrix">
        <thead>
          <tr>
            <th scope="col">{screens.problem}</th>
            {results.map(({ screen }) => (
              <th scope="col" key={screen.id}>
                {format.device(screen.id)}
                <span>
                  {screen.width} × {screen.height}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {problems.map((problem) => (
            <tr key={problem.checkId}>
              <th scope="row">
                <Jump to={anchorOf(problem.checkId)}>
                  {wordsOf(problem.checkId, problem.findings).problem}
                </Jump>
              </th>
              {results.map(({ screen }) => {
                const status = statusOn(problem.checkId, screen.id);
                return <td key={screen.id}>{status && <Status status={status} />}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </TableBox>
  );
}

/** The same page on every screen it was opened on, in a few sentences. */
function ScreensText({ report, results }: { report: Report; results: Results }) {
  const { ui, format } = useCopy();
  const { screens } = ui.report.technicalPart;
  const missed = screensReached(report).missed.map((s) => format.device(s.id));
  const groups = screenGroups(results);
  const [first] = groups;
  return (
    <div className="screens-text">
      <h3>{screens.title}</h3>
      {first ? (
        <>
          <p>{screens.lead(results.length)}</p>
          {groups.length === 1 ? (
            <p>{screens.same(first.problems)}</p>
          ) : (
            <ul className="plain-list">
              {groups.map(({ screens: ids, problems }) => (
                <li key={problems}>{screens.group(format.list(ids.map(format.device)), problems)}</li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p>{screens.none}</p>
      )}
      {first && missed.length > 0 && <p>{screens.missed(format.list(missed))}</p>}
    </div>
  );
}

function Rows({
  title,
  lead,
  problems,
  readable,
}: {
  title: string;
  lead?: string;
  problems: readonly Problem[];
  readable: boolean;
}) {
  const wordsOf = useWords();
  if (problems.length === 0) return null;
  return (
    <div className="rows">
      <h3>{title}</h3>
      {lead && <p className="quiet">{lead}</p>}
      <ul>
        {problems.map((problem) => (
          <Row
            key={problem.checkId}
            id={anchorOf(problem.checkId)}
            margin={problem.points > 0 && <Cost points={problem.points} />}
            title={wordsOf(problem.checkId, problem.findings).problem}
          >
            <ProblemExplained problem={problem} readable={readable} />
          </Row>
        ))}
      </ul>
    </div>
  );
}

export function Technical({ report, problems }: { report: Report; problems: Problems }) {
  const { ui, language } = useCopy();
  const { technicalPart } = ui.report;
  if (report.agents.length === 0) return null;
  const { failed, toCheck, free } = problems;
  const all = [...failed, ...toCheck, ...free];
  const results = screenResults(report, all);
  const shown = all.filter((p) => results.some((r) => r.problems.includes(p)));
  const readable = writtenIn(report) === language;
  const { evaluated, passed, failed: failures, review } = tallyOf(report);
  return (
    <Part
      id="technical"
      title={technicalPart.title}
      lead={technicalPart.lead(evaluated, passed, failures, review)}
    >
      <div className="technical-top">
        {report.verdict && <Subjects report={report} />}
        <ScreensText report={report} results={results} />
      </div>
      {shown.length > 0 && (
        <Fold summary={technicalPart.screens.matrix}>
          <Matrix report={report} results={results} problems={shown} />
        </Fold>
      )}
      <Rows
        title={technicalPart.failed}
        lead={technicalPart.failedLead}
        problems={failed}
        readable={readable}
      />
      <Rows
        title={technicalPart.toCheck}
        lead={technicalPart.toCheckLead}
        problems={toCheck}
        readable={readable}
      />
      <Rows title={technicalPart.free} problems={free} readable={readable} />
    </Part>
  );
}
