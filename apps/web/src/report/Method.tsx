/** How the page was evaluated, in a few lines (ADR-0044); the criteria, the sources and the record come folded. */
import type { Report } from '@agentic-site-validator/engine';
import { DESIGN_SHARE, SEVERITY_SHARE } from '@agentic-site-validator/engine/rubric';
import { Fold, Part } from '../components/ui.tsx';
import { useCopy } from '../i18n/copy.tsx';
import { SOURCE_KINDS, type SourceKind } from '../i18n/sources.ts';
import { outcomesOf, sourcesOf } from '../lib/report.ts';
import { Checks, Exports, Privacy, Record } from './Record.tsx';

/** The standards and the study the evaluation is built on. */
function Foundations() {
  const { method } = useCopy().ui.report;
  return (
    <div className="block">
      <h3>{method.foundationsTitle}</h3>
      <ul className="bullets">
        {method.foundations.map(({ name, url, gives }) => (
          <li key={name}>
            <a href={url} target="_blank" rel="noreferrer noopener">
              {name}
            </a>
            : {gives}
          </li>
        ))}
      </ul>
      <p>{method.mps}</p>
    </div>
  );
}

/** What visitors come for on this type of page, which set the order of the tests (ADR-0046). */
function Purpose({ report }: { report: Report }) {
  const { ui } = useCopy();
  const { method } = ui.report;
  const type = report.profile?.pageType;
  if (!type || type === 'unknown') return null;
  const { goal, risks } = ui.purposes[type];
  return (
    <div className="block">
      <h3>{method.purposeTitle}</h3>
      <p>{method.purpose(ui.pageTypes[type], goal, risks)}</p>
    </div>
  );
}

function Rules() {
  const { ui, format } = useCopy();
  const { method } = ui.report;
  const { critical, major, minor } = SEVERITY_SHARE;
  return (
    <div className="block">
      <h3>{method.gradesTitle}</h3>
      <p>{method.technicalRule(format.percent(critical), format.percent(major), format.percent(minor))}</p>
      <p>{method.designRule(format.percent(DESIGN_SHARE.major), format.percent(DESIGN_SHARE.minor))}</p>
      <p>{method.scale}</p>
    </div>
  );
}

function Limits() {
  const { method } = useCopy().ui.report;
  return (
    <div className="block">
      <h3>{method.limitsTitle}</h3>
      <ul className="bullets">
        {method.limits.map((limit) => (
          <li key={limit}>{limit}</li>
        ))}
      </ul>
    </div>
  );
}

const KINDS: readonly SourceKind[] = ['standard', 'research', 'public', 'market'];

/** Every source a criterion of this report cites, and what it is. */
function Sources({ checkIds }: { checkIds: readonly string[] }) {
  const { ui, sources: meanings } = useCopy();
  const cited = sourcesOf(checkIds);
  return (
    <Fold summary={`${ui.report.method.sourcesTitle} (${String(cited.length)})`}>
      <div className="sources">
        {KINDS.map((kind) => {
          const own = cited.filter((c) => SOURCE_KINDS[c.source] === kind);
          if (own.length === 0) return null;
          return (
            <div key={kind}>
              <h4>{ui.sourceKinds[kind]}</h4>
              <ul>
                {own.map(({ source, url }) => (
                  <li key={source}>
                    {url ? (
                      <a href={url} target="_blank" rel="noreferrer noopener">
                        {source}
                      </a>
                    ) : (
                      <strong>{source}</strong>
                    )}
                    <span>{meanings[source]}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </Fold>
  );
}

export function Method({ report, deletesAt }: { report: Report; deletesAt?: string | undefined }) {
  const { ui, setLanguage } = useCopy();
  const { method, record } = ui.report;
  const outcomes = outcomesOf(report);
  const graded = report.verdict !== null;
  return (
    <Part
      id="method"
      title={graded ? method.title : record.title}
      lead={graded ? method.lead : record.lead}
      className="part-desk"
    >
      {graded && (
        <div className="method">
          <Foundations />
          <div className="block-column">
            <Purpose report={report} />
            <Rules />
            <Limits />
          </div>
        </div>
      )}
      <div className="folds">
        {outcomes.length > 0 && (
          <>
            <Fold summary={`${record.checks} (${String(outcomes.length)})`}>
              <Checks outcomes={outcomes} />
            </Fold>
            <Sources checkIds={outcomes.map((o) => o.checkId)} />
          </>
        )}
        {graded ? (
          <Fold summary={record.title}>
            <p className="quiet">{record.lead}</p>
            <Record report={report} />
          </Fold>
        ) : (
          <Record report={report} />
        )}
        {/* The other formats come from the server, so the exported file, read offline, does not offer them. */}
        {setLanguage && <Exports runId={report.runId} />}
      </div>
      {graded && <p className="on-paper small quiet">{ui.report.onPaper}</p>}
      <Privacy report={report} deletesAt={deletesAt} />
    </Part>
  );
}
