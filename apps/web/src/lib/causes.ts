/** Why a run ended without a grade, from the engine's own reason, so the report can say what to do about it. */
import type { Ui } from '../i18n/types.ts';

export type Cause = keyof Ui['report']['causes'];

/** The engine's words (url-intake.ts, classify.ts, run-validation.ts), the first match wins. */
const WORDS: readonly (readonly [RegExp, Cause])[] = [
  [/could not be resolved|has no addresses|ERR_NAME_NOT_RESOLVED/, 'notFound'],
  [/is not a public website/, 'private'],
  [/is not a valid URL|has no host|only http and https|user name or password|enter a URL/, 'invalid'],
  [/^bot-challenge/, 'robots'],
  [/^rate-limited/, 'busy'],
  [/^auth-wall/, 'login'],
  [/^geo-block/, 'region'],
  [/^access-denied/, 'denied'],
  [/time budget|deadline|ERR_TIMED_OUT|Timeout/, 'slow'],
  [/cancelled/, 'cancelled'],
  [/^reconnaissance failed/, 'unreachable'],
];

export const causeOf = (reason = ''): Cause => WORDS.find(([words]) => words.test(reason))?.[1] ?? 'other';
