/** The pieces every screen shares: the bar, the margin, folds and the states of a region. */
import { createContext, Fragment, use, useState, type ReactNode } from 'react';
import { useCopy } from '../i18n/copy.tsx';
import { LANG_TAG } from '../i18n/language.ts';
import { Logo } from './Logo.tsx';

function LanguageSwitch() {
  const { ui, language, setLanguage } = useCopy();
  if (!setLanguage) return null;
  const other = language === 'pt' ? 'en' : 'pt';
  return (
    <button
      type="button"
      className="btn-quiet"
      lang={LANG_TAG[other]}
      aria-label={ui.bar.otherLabel}
      onClick={() => {
        setLanguage(other);
      }}
    >
      {ui.bar.otherName}
    </button>
  );
}

/** The product's name, the screen's actions and the language. The exported report keeps only the name. */
export function TopBar({ children }: { children?: ReactNode }) {
  const { ui, setLanguage } = useCopy();
  const name = (
    <>
      <Logo />
      <span translate="no">Agentic Site Validator</span>
    </>
  );
  return (
    <header className="bar">
      {/* Moves focus without touching the hash, which holds the screen's route. */}
      <a
        className="skip-link"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        {ui.bar.skip}
      </a>
      <div className="wrap bar-inner">
        {setLanguage ? (
          <a className="brand" href="#/">
            {name}
          </a>
        ) : (
          <span className="brand">{name}</span>
        )}
        <div className="bar-actions">
          {children}
          <LanguageSwitch />
        </div>
      </div>
    </header>
  );
}

/** Who made the tool. A name, so it is the same in every language and in the exported files. */
export const AUTHOR = 'Andre Albuquerque';

/** The foot of every screen and of the exported report. */
export function Footer() {
  const { footer } = useCopy().ui;
  return (
    <footer className="footer">
      <div className="wrap">
        <p>
          {footer.by} <strong translate="no">{AUTHOR}</strong>
        </p>
        <p>{footer.about}</p>
      </div>
    </footer>
  );
}

/** The grader's margin on the left of the red line, the explanation on its right. */
export function Entry({ margin, id, children }: { margin?: ReactNode; id?: string; children: ReactNode }) {
  return (
    <article className="entry" id={id}>
      <div className="entry-margin">{margin}</div>
      <div className="entry-sheet">{children}</div>
    </article>
  );
}

/** A part of the report or of the home page, with its heading and what it is about. */
export function Part({
  id,
  title,
  lead,
  children,
  className = '',
}: {
  id: string;
  title: string;
  lead?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`part ${className}`} aria-labelledby={`${id}-title`} data-testid={id}>
      <div className="wrap">
        <header className="part-head">
          <h2 id={`${id}-title`}>{title}</h2>
          {lead && <p>{lead}</p>}
        </header>
        {children}
      </div>
    </section>
  );
}

/** The exported report renders everything at once: no script will run to open a fold. */
export const WholePage = createContext(false);

/**
 * A link to a place on the same screen. The hash holds the screen's route, so
 * it stays: the jump is one step of the history, and Back returns to where the
 * reader was. In the exported report no script runs, and the plain link works.
 */
export function Jump({ to, children }: { to: string; children: ReactNode }) {
  return (
    <a
      href={`#${to}`}
      onClick={(event) => {
        const target = document.getElementById(to);
        if (!target) return;
        event.preventDefault();
        window.history.pushState(null, '');
        const summary = target.querySelector<HTMLElement>(':scope > summary');
        if (target instanceof HTMLDetailsElement) target.open = true;
        else target.tabIndex = -1;
        target.scrollIntoView();
        (summary ?? target).focus({ preventScroll: true });
      }}
    >
      {children}
    </a>
  );
}

/**
 * Details on demand: in the app, what is folded costs nothing until it opens.
 * With an `id`, a link opens it. In the exported report no script runs, and
 * browsers open a fold by themselves only for a target inside its body.
 */
export function Fold({ id, summary, children }: { id?: string; summary: ReactNode; children: ReactNode }) {
  const whole = use(WholePage);
  const [opened, setOpened] = useState(false);
  return (
    <details
      className="fold"
      id={whole ? undefined : id}
      onToggle={(event) => {
        if (event.currentTarget.open) setOpened(true);
      }}
    >
      <summary>{summary}</summary>
      {(whole || opened) && (
        <div className="fold-body" id={whole ? id : undefined}>
          {children}
        </div>
      )}
    </details>
  );
}

/** A wide table scrolls inside its own box, by keyboard too. */
export function TableBox({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="table-box" role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="state" role="status">
      <span className="writing" aria-hidden="true" />
      <p>{label}</p>
    </div>
  );
}

/** Text with an address in it: a long one breaks after a slash, not inside a word. */
export function Breaks({ children }: { children: string }) {
  return children.split(/(?<=\/)/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}

/** What went wrong or is not there, and the next step. */
export function Notice({
  title,
  detail,
  action,
  raw,
  tone = 'plain',
}: {
  title: string;
  detail?: ReactNode;
  action?: ReactNode;
  /** The original message, for whoever will look into it. */
  raw?: string | undefined;
  tone?: 'plain' | 'error' | 'marker';
}) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'error' ? 'alert' : undefined}>
      <h2>
        <Breaks>{title}</Breaks>
      </h2>
      {detail && <p>{detail}</p>}
      {raw && (
        <p className="raw" lang="en" translate="no">
          {raw}
        </p>
      )}
      {action && <div className="actions">{action}</div>}
    </div>
  );
}
