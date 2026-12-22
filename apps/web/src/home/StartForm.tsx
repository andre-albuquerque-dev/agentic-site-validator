/** The address field in the browser window of the home page, and what a run may do beyond looking. */
import { useState, type ReactNode, type RefObject, type SyntheticEvent } from 'react';
import { Fold } from '../components/ui.tsx';
import { useCopy } from '../i18n/copy.tsx';
import { api, ApiError, type StartOptions } from '../lib/api.ts';
import { href } from '../lib/route.ts';

/** 32 hexadecimal characters, the ownership token's shape (ADR-0004). */
export function newToken(
  random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n)),
): string {
  return [...random(16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const withScheme = (address: string) => (/^https?:\/\//i.test(address) ? address : `https://${address}`);

export function proofLocation(url: string, token: string): string | undefined {
  try {
    return `${new URL(withScheme(url)).origin}/agentic-site-validator-${token}.txt`;
  } catch {
    return undefined;
  }
}

/** Whether an address could be a page: a name with a dot, a number, or this computer. */
export function looksComplete(address: string): boolean {
  try {
    const { hostname } = new URL(withScheme(address));
    return /^\[.+\]$|^localhost$|[^.]\.[^.]/.test(hostname);
  } catch {
    return false;
  }
}

export interface Choices {
  loadTest: boolean;
  token: string;
  local: boolean;
  claude: boolean;
  designReview: boolean;
}

export function startOptions(choices: Choices, language: StartOptions['language']): StartOptions {
  const { loadTest, token, local, claude, designReview } = choices;
  return {
    ...(language ? { language } : {}),
    ...(loadTest ? { loadTest: true } : {}),
    ...(loadTest && token ? { ownershipToken: token } : {}),
    ...(local ? { allowLocal: true } : {}),
    ...(claude ? { claude: true } : {}),
    ...(claude && designReview ? { designReview: true } : {}),
  };
}

type Refusal = 'refused' | 'offline';

/** Starts a run and moves to its live screen; a busy server moves to the run already going. */
async function start(url: string, options: StartOptions): Promise<Refusal | undefined> {
  const follow = (runId: string) => {
    window.location.hash = href({ name: 'run', runId });
  };
  try {
    // One run at a time: follow the run already going instead of asking for a second.
    const active = await api.activeRun();
    follow((active && !active.end ? active : await api.startRun(url, options)).runId);
  } catch (caught) {
    if (!(caught instanceof ApiError)) return 'offline';
    if (!caught.runId) return 'refused';
    follow(caught.runId);
  }
  return undefined;
}

function Checkbox({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="choice">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
      <span>{children}</span>
    </label>
  );
}

function Ownership({
  url,
  token,
  onToken,
}: {
  url: string;
  token: string;
  onToken: (token: string) => void;
}) {
  const { options } = useCopy().ui.home;
  const proof = token ? proofLocation(url, token) : undefined;
  return (
    <div className="ownership">
      <button
        type="button"
        className="btn"
        onClick={() => {
          onToken(newToken());
        }}
      >
        {token ? options.newToken : options.createToken}
      </button>
      {token && <code translate="no">{token}</code>}
      {proof && (
        <p>
          {options.publish.before}
          <code translate="no">{proof}</code>
          {options.publish.after}
        </p>
      )}
    </div>
  );
}

/** Off by default, each one. The server says which of them it allows (`/api/config`). */
function Options({
  url,
  choices,
  set,
  allowLocal,
  allowClaude,
}: {
  url: string;
  choices: Choices;
  set: (change: Partial<Choices>) => void;
  allowLocal: boolean;
  allowClaude: boolean;
}) {
  const { options } = useCopy().ui.home;
  const toggle = (name: Exclude<keyof Choices, 'token'>) => (on: boolean) => {
    set({ [name]: on });
  };
  return (
    <div className="choices">
      <Checkbox checked={choices.loadTest} onChange={toggle('loadTest')}>
        {options.loadTest}
      </Checkbox>
      {choices.loadTest && (
        <Ownership
          url={url}
          token={choices.token}
          onToken={(token) => {
            set({ token });
          }}
        />
      )}
      {allowLocal && (
        <Checkbox checked={choices.local} onChange={toggle('local')}>
          {options.local}
        </Checkbox>
      )}
      {allowClaude && (
        <>
          <Checkbox checked={choices.claude} onChange={toggle('claude')}>
            {options.claude}
          </Checkbox>
          {choices.claude && (
            <Checkbox checked={choices.designReview} onChange={toggle('designReview')}>
              {options.designReview}
            </Checkbox>
          )}
        </>
      )}
    </div>
  );
}

const NOTHING_EXTRA: Choices = {
  loadTest: false,
  token: '',
  local: false,
  claude: false,
  designReview: false,
};

type Problem = 'empty' | 'incomplete' | Refusal;

/** The window's bar: the address, the button, and under them what is wrong or what to expect. */
function AddressBar({
  field,
  url,
  onUrl,
  busy,
  problem,
}: {
  field: RefObject<HTMLInputElement | null>;
  url: string;
  onUrl: (url: string) => void;
  busy: boolean;
  problem: Problem | undefined;
}) {
  const { home } = useCopy().ui;
  return (
    <div className="window-bar">
      <label htmlFor="url">{home.field}</label>
      <div className="address">
        <input
          ref={field}
          id="url"
          type="url"
          inputMode="url"
          autoComplete="url"
          placeholder={home.placeholder}
          value={url}
          onChange={(event) => {
            onUrl(event.target.value);
          }}
          aria-invalid={problem ? true : undefined}
          aria-describedby="url-help"
        />
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? home.busy : home.submit}
        </button>
      </div>
      <p id="url-help" className={problem ? 'help help-error' : 'help'} role={problem ? 'alert' : undefined}>
        {problem ? home[problem] : home.reassurance}
      </p>
    </div>
  );
}

/** The address, the button and the options, as one form in the window's bar. */
export function StartForm({
  field,
  initialUrl = '',
  allowLocal,
  allowClaude,
  children,
}: {
  field: RefObject<HTMLInputElement | null>;
  initialUrl?: string | undefined;
  allowLocal: boolean;
  allowClaude: boolean;
  /** What the window shows under its bar. */
  children: ReactNode;
}) {
  const { ui, language } = useCopy();
  const [url, setUrl] = useState(initialUrl);
  const [choices, setChoices] = useState(NOTHING_EXTRA);
  const [problem, setProblem] = useState<Problem | undefined>();
  const [busy, setBusy] = useState(false);
  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    const address = url.trim();
    const wrong = !address ? 'empty' : looksComplete(address) ? undefined : 'incomplete';
    setProblem(wrong);
    if (wrong) {
      field.current?.focus();
      return;
    }
    setBusy(true);
    setProblem(await start(address, startOptions(choices, language)));
    setBusy(false);
  };
  return (
    <form className="start" onSubmit={(event) => void submit(event)} noValidate>
      <div className="window">
        <AddressBar field={field} url={url} onUrl={setUrl} busy={busy} problem={problem} />
        {children}
      </div>
      <Fold summary={ui.home.options.title}>
        <Options
          url={url}
          choices={choices}
          set={(change) => {
            setChoices((now) => ({ ...now, ...change }));
          }}
          allowLocal={allowLocal}
          allowClaude={allowClaude}
        />
      </Fold>
    </form>
  );
}
