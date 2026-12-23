/**
 * The example under the address bar: a made-up bakery's page with the faults
 * the tool would mark, corrected by the pen as the page opens. A picture for
 * the eye: screen readers get its description instead.
 */
import { GradeMark, Loop } from '../components/pen.tsx';
import { useCopy } from '../i18n/copy.tsx';

/** What the rules give a page with these three faults (judge/score.ts). */
const DESIGN = { grade: 'D', score: 63 };
const TECHNICAL = { grade: 'B', score: 85 };

function Loaf() {
  return (
    <svg className="bakery-photo" viewBox="0 0 320 220" preserveAspectRatio="xMidYMid slice">
      <rect width="320" height="220" fill="#f3d3ae" />
      <path d="M40 220V118a120 104 0 0 1 240 0v102z" fill="#e3a15f" />
      <path d="M64 220V124a96 84 0 0 1 192 0v96z" fill="#8f4a1c" />
      <g fill="none" stroke="#fdf1e2" strokeWidth="6" strokeLinecap="round" opacity=".85">
        <path d="M122 92c-10-12 10-20 0-34" />
        <path d="M160 84c-10-12 10-22 0-38" />
        <path d="M198 92c-10-12 10-20 0-34" />
      </g>
      <path d="M74 176c0-46 38-72 86-72s86 26 86 72c0 12-8 18-20 18H94c-12 0-20-6-20-18z" fill="#c9782f" />
      <path d="M88 172c2-34 34-54 72-54 20 0 36 5 48 14-14-4-26-6-40-6-40 0-70 16-80 46z" fill="#e6a65c" />
      <g fill="none" stroke="#fbe3c0" strokeWidth="7" strokeLinecap="round">
        <path d="M118 150c8-12 16-18 28-22" />
        <path d="M150 156c8-14 18-22 32-26" />
        <path d="M184 162c8-12 16-18 26-20" />
      </g>
      <rect x="44" y="192" width="232" height="16" rx="8" fill="#5c2f12" />
    </svg>
  );
}

function Baguettes() {
  return (
    <svg viewBox="0 0 120 80" preserveAspectRatio="xMidYMid slice">
      <rect width="120" height="80" fill="#f6dfc4" />
      <g transform="rotate(-24 60 40)">
        <rect x="10" y="24" width="100" height="16" rx="8" fill="#c9782f" />
        <rect x="16" y="44" width="92" height="16" rx="8" fill="#b5652a" />
        <g stroke="#fbe3c0" strokeWidth="3" strokeLinecap="round">
          <path d="M30 28l8 8M50 28l8 8M70 28l8 8M90 28l8 8M36 48l8 8M56 48l8 8M76 48l8 8" />
        </g>
      </g>
    </svg>
  );
}

function Croissant() {
  return (
    <svg viewBox="0 0 120 80" preserveAspectRatio="xMidYMid slice">
      <rect width="120" height="80" fill="#f6dfc4" />
      <path
        d="M18 58c2-30 22-44 42-44s40 14 42 44c-8 4-16 0-18-8-4-10-12-16-24-16s-20 6-24 16c-2 8-10 12-18 8z"
        fill="#d08a3e"
      />
      <g fill="none" stroke="#9b5521" strokeWidth="3" strokeLinecap="round">
        <path d="M36 24l10 14M60 15v19M84 24l-10 14M24 40l12 8M96 40l-12 8" />
      </g>
    </svg>
  );
}

function BrokenImage({ name }: { name: string }) {
  return (
    <span className="bakery-broken">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M4 4h9l7 7v2M4 4v16h16v-3M13 4v7h7M4 16l5-5 4 4" />
      </svg>
      <span>{name}</span>
    </span>
  );
}

function Bakery() {
  const { example } = useCopy().ui.home;
  const [bread, cake, croissant] = example.products;
  return (
    <div className="bakery">
      <div className="bakery-nav">
        <strong>{example.shop}</strong>
        <span>{example.menu.join('   ')}</span>
      </div>
      <div className="bakery-hero">
        <div className="bakery-text">
          <span className="bakery-headline">{example.headline}</span>
          <span className="bakery-pale marked">
            {example.text}
            <Loop shape={1} />
            <b className="mark-number">2</b>
          </span>
          <span className="bakery-button marked">
            {example.button}
            <Loop shape={2} />
            <b className="mark-number">3</b>
          </span>
        </div>
        <Loaf />
      </div>
      <div className="bakery-products">
        <span>
          <Baguettes />
          {bread}
        </span>
        <span>
          <span className="marked">
            <BrokenImage name={cake ?? ''} />
            <Loop shape={0} />
            <b className="mark-number">1</b>
          </span>
          {cake}
        </span>
        <span>
          <Croissant />
          {croissant}
        </span>
      </div>
    </div>
  );
}

export function Example() {
  const { ui, format } = useCopy();
  const { example } = ui.home;
  const grades = [
    { name: ui.home.reports.design, ...DESIGN },
    { name: ui.home.reports.technical, ...TECHNICAL },
  ];
  return (
    <figure className="example">
      <figcaption className="visually-hidden">{example.description}</figcaption>
      <div className="example-picture" aria-hidden="true">
        <Bakery />
        <div className="example-notes">
          <p>{example.label}</p>
          <div className="example-grades">
            {grades.map(({ name, grade, score }) => (
              <span key={name}>
                <GradeMark grade={grade} />
                <span>
                  <b>{name}</b>
                  {ui.units.outOf(format.number(score))}
                </span>
              </span>
            ))}
          </div>
          <ol>
            {example.notes.map(({ text, cost }) => (
              <li key={text}>
                <span>{text}</span>
                <b className="ink-red">{cost}</b>
              </li>
            ))}
          </ol>
          <p>{example.more}</p>
        </div>
      </div>
    </figure>
  );
}
