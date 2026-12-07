import type { PasswordFailure } from '../api/webPassword.ts';
import type { Notice } from '../types.ts';

const PROBLEMS = ['too_short', 'too_long', 'too_common', 'same_as_token'];

/** What to tell the user when the hub refuses a password change. */
export function passwordNotice({ error, retryAfter }: PasswordFailure): Notice {
  const problem = error.replace(/^password_/, '');
  if (error.startsWith('password_') && PROBLEMS.includes(problem)) return { key: `password.problem.${problem}` };

  switch (error) {
    case 'wrong_password':
      return { key: 'password.error.wrong' };
    case 'too_many_attempts':
      return { key: 'password.error.tooMany', values: { minutes: Math.max(1, Math.ceil((retryAfter || 60) / 60)) } };
    case 'no_data_dir':
      return { key: 'password.error.noDataDir' };
    case 'bad_user':
      return { key: 'password.error.badUser' };
    case 'unauthorized':
      return { key: 'password.error.signedOut' };
    default:
      return { key: 'password.error.failed' };
  }
}
