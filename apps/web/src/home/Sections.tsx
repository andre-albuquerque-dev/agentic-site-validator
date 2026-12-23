/** What a newcomer reads under the address bar: what they get, why it matters, how it works and on what basis. */
import { Cost } from '../components/pen.tsx';
import { Entry, Fold, Part } from '../components/ui.tsx';
import { Screens } from '../components/screens.tsx';
import { useCopy } from '../i18n/copy.tsx';
import type { SourceKind } from '../i18n/sources.ts';
import { CRITERIA, criteriaOf } from '../lib/report.ts';
import { Effect, InShort } from '../report/Explained.tsx';

const SAMPLE = 'dom.accessible-names';
/** What it takes from a page with no other failure (judge/rubric.ts). */
const SAMPLE_POINTS = 11;

/** The same failure as a common test logs it and as the report card tells it, with the report's own pieces. */
function Sample() {
  const { ui, check } = useCopy();
  const { receive } = ui.home;
  const words = check(SAMPLE);
  if (!words) return null;
  return (
    <div className="receive-sample">
      <div className="receive-usual">
        <h3>{receive.usual}</h3>
        <pre translate="no" lang="en">
          {receive.usualText}
        </pre>
      </div>
      <div className="receive-ours">
        <h3>{receive.ours}</h3>
        <Entry margin={<Cost points={SAMPLE_POINTS} />}>
          <h3>{words.problem}</h3>
          <Effect {...words} />
          <InShort checkId={SAMPLE}>{`${ui.severity.major}.`}</InShort>
        </Entry>
      </div>
    </div>
  );
}

/** What the grade covers: the pasted page and no other, shown on three addresses of one site. */
function Scope() {
  const { scope } = useCopy().ui.home;
  const last = scope.pages.length - 1;
  return (
    <Part id="scope" title={scope.title} lead={scope.lead}>
      <figure className="scope">
        <figcaption className="small">{scope.caption}</figcaption>
        <ul>
          {scope.pages.map(({ address, note }, i) => (
            <li key={address} className={i === last ? 'scope-graded' : undefined}>
              <span translate="no">{address}</span>
              <span>{note}</span>
            </li>
          ))}
        </ul>
      </figure>
      <p className="lead scope-close">{scope.close}</p>
    </Part>
  );
}

function Receive() {
  const { receive } = useCopy().ui.home;
  return (
    <Part id="receive" title={receive.title} lead={receive.lead}>
      <div className="receive">
        <Sample />
        <dl className="receive-parts">
          {receive.parts.map(({ title, text }) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Part>
  );
}

function Why() {
  const { why } = useCopy().ui.home;
  return (
    <Part id="why" title={why.title} lead={why.lead} className="part-desk">
      <ul className="facts">
        {why.facts.map(({ text, source, url }) => (
          <li key={url}>
            <p>{text}</p>
            <a className="small" href={url} target="_blank" rel="noreferrer noopener">
              {source}
            </a>
          </li>
        ))}
      </ul>
    </Part>
  );
}

function How() {
  const { how } = useCopy().ui.home;
  return (
    <Part id="how" title={how.title}>
      <ol className="steps">
        {how.steps.map(({ title, text }) => (
          <li key={title}>
            <h3>{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ol>
      <div className="how-screens">
        <h3>{how.screens}</h3>
        <Screens />
      </div>
    </Part>
  );
}

const SPECIALISTS = ['visual', 'responsive', 'dom', 'console', 'network', 'performance'] as const;

function Who() {
  const { ui } = useCopy();
  const { who } = ui.home;
  return (
    <Part id="who" title={who.title} lead={who.lead(CRITERIA)} className="part-desk">
      <dl className="who">
        {SPECIALISTS.map((id) => (
          <div key={id}>
            <dt>{ui.agents[id].name}</dt>
            <dd>{ui.agents[id].looks}</dd>
            <dd>{who.criteria(criteriaOf(id))}</dd>
          </div>
        ))}
      </dl>
    </Part>
  );
}

const KINDS: readonly SourceKind[] = ['standard', 'research', 'public', 'market'];

function Basis() {
  const { ui } = useCopy();
  const { basis } = ui.home;
  return (
    <Part id="basis" title={basis.title} lead={basis.lead}>
      <div className="basis">
        <dl>
          {KINDS.map((kind) => (
            <div key={kind}>
              <dt>{ui.sourceKinds[kind]}</dt>
              <dd>{basis.groups[kind]}</dd>
            </div>
          ))}
        </dl>
        <aside className="basis-mps">
          <h3>{basis.mpsTitle}</h3>
          <p>{basis.mps}</p>
        </aside>
      </div>
    </Part>
  );
}

function Questions() {
  const { faq } = useCopy().ui.home;
  return (
    <Part id="faq" title={faq.title}>
      <div className="faq">
        {faq.items.map(({ question, answer }) => (
          <Fold key={question} summary={question}>
            <p>{answer}</p>
          </Fold>
        ))}
      </div>
    </Part>
  );
}

export function Sections() {
  return (
    <>
      <Scope />
      <Receive />
      <Why />
      <How />
      <Who />
      <Basis />
      <Questions />
    </>
  );
}
