// What a web password set in the page must be, and how strong it looks. The hub enforces the rules;
// the web page uses the same code for its strength meter while typing.

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 200;
export const USER_MAX = 64;

/** 0 = nothing typed, 1 = weak, 2 = fair, 3 = good, 4 = strong. */
export type PasswordStrength = 0 | 1 | 2 | 3 | 4;
export type PasswordProblem = 'too_short' | 'too_long' | 'too_common';
export interface PasswordRating {
  strength: PasswordStrength;
  /** Why the hub refuses it, or null when it is accepted. */
  problem: PasswordProblem | null;
}

// Words and patterns that guessing starts with. Removed before measuring what is left.
// Short words like "hub" are left out on purpose: inside a passphrase they are harmless.
const COMMON =
  /password|passwort|passwd|qwert[yz]?|azerty|asdf|letmein|admin|changeme|secret|psysonic|welcome|willkommen|iloveyou|0123|1234|2345|3456|4567|5678|6789|abcd|(.)\1{2,}/giu;
const MIN_LEFT = 8; // characters that must remain once the common parts are removed
const MIN_DISTINCT = 5;

const chars = (s: string) => [...s];

/** A rough estimate of the guessing effort in bits: the smaller of an alphabet-based and a repetition-based bound. */
function bits(s: string): number {
  const list = chars(s);
  if (!list.length) return 0;
  let pool = 0;
  if (/[a-z]/.test(s)) pool += 26;
  if (/[A-Z]/.test(s)) pool += 26;
  if (/[0-9]/.test(s)) pool += 10;
  if (/[ -/:-@[-`{-~]/.test(s)) pool += 33;
  if (/[^\x20-\x7e]/u.test(s)) pool += 100;
  const distinct = new Set(list).size;
  return list.length * Math.log2(Math.max(2, Math.min(pool, distinct)));
}

const strengthOf = (b: number): PasswordStrength => (b < 36 ? 1 : b < 50 ? 2 : b < 70 ? 3 : 4);

/** Rates a new web password: accepted or not (and why), and how strong it looks. */
export function ratePassword(password: string): PasswordRating {
  const length = chars(password).length;
  if (!length) return { strength: 0, problem: 'too_short' };
  const left = password.replace(COMMON, '');
  const problem: PasswordProblem | null =
    length < PASSWORD_MIN
      ? 'too_short'
      : length > PASSWORD_MAX
        ? 'too_long'
        : chars(left).length < MIN_LEFT || new Set(chars(password)).size < MIN_DISTINCT
          ? 'too_common'
          : null;
  const strength = strengthOf(bits(left));
  return { strength: problem ? (Math.min(strength, 1) as PasswordStrength) : strength, problem };
}

/** A user name for the web login: 1 to 64 characters, not only spaces, no control characters. */
export function userNameOk(user: unknown): user is string {
  if (typeof user !== 'string') return false;
  const length = chars(user).length;
  return user.trim().length > 0 && length <= USER_MAX && !/\p{Cc}/u.test(user);
}
