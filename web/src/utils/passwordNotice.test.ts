import { expect, it } from 'vitest';

import { passwordNotice } from './passwordNotice.ts';

it("turns the hub's refusals into messages for people", () => {
  expect(passwordNotice({ error: 'password_too_short' })).toEqual({ key: 'password.problem.too_short' });
  expect(passwordNotice({ error: 'password_too_common' })).toEqual({ key: 'password.problem.too_common' });
  expect(passwordNotice({ error: 'password_same_as_token' })).toEqual({ key: 'password.problem.same_as_token' });
  expect(passwordNotice({ error: 'wrong_password' })).toEqual({ key: 'password.error.wrong' });
  expect(passwordNotice({ error: 'no_data_dir' })).toEqual({ key: 'password.error.noDataDir' });
  expect(passwordNotice({ error: 'bad_user' })).toEqual({ key: 'password.error.badUser' });
  expect(passwordNotice({ error: 'unauthorized' })).toEqual({ key: 'password.error.signedOut' });
});

it('says how long a lockout lasts, in whole minutes', () => {
  expect(passwordNotice({ error: 'too_many_attempts', retryAfter: 300 })).toEqual({
    key: 'password.error.tooMany',
    values: { minutes: 5 },
  });

  expect(passwordNotice({ error: 'too_many_attempts', retryAfter: 20 }).values).toEqual({ minutes: 1 });
});

it('falls back to a general message for anything unknown', () => {
  expect(passwordNotice({ error: 'unreachable' })).toEqual({ key: 'password.error.failed' });
  expect(passwordNotice({ error: 'password_something_new' })).toEqual({ key: 'password.error.failed' });
});
