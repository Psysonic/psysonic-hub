import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { STORAGE } from '../../constants.ts';
import { initialHubState, useHubStore } from '../../store/useHubStore.ts';
import type { PasswordInfo } from '../../types.ts';
import { PasswordCard } from './PasswordCard.tsx';

const STRONG = 'Kj7q-Wm2x-Tz9p-Rb4c-Hn6v';
const fromEnv: PasswordInfo = {
  mode: 'password',
  user: 'admin',
  source: 'env',
  changedAt: null,
  weak: true,
  canStore: true,
};
const stored: PasswordInfo = { ...fromEnv, source: 'stored', changedAt: '2026-12-06T12:00:00.000Z', weak: false };
const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));

/** A hub that answers GET with `infos` in turn (the last one repeats) and POST with `post`. */
function hub(infos: PasswordInfo[], post: () => Promise<Response>) {
  let n = 0;
  const fetch = vi.fn((_url: string, init?: RequestInit) =>
    init?.method === 'POST' ? post() : reply(200, infos[Math.min(n++, infos.length - 1)]),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const posted = (fetch: ReturnType<typeof hub>) => fetch.mock.calls.find(([, init]) => init?.method === 'POST')!;

beforeEach(() => useHubStore.setState({ ...initialHubState, mode: 'password' }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('warns about a guessable password, changes it and says how many browsers were signed out', async () => {
  const fetch = hub([fromEnv, stored], () => reply(200, { ok: true, signedOut: 2 }));
  const { findByText, getByText, getByRole, getByLabelText, queryByText } = render(<PasswordCard />);

  await findByText('password.weak');
  getByText('admin');
  fireEvent.click(getByRole('button', { name: 'password.change' }));
  await waitFor(() => expect(document.activeElement?.id).toBe('pwCurrent'));

  const submit = getByRole('button', { name: 'password.change' }) as HTMLButtonElement;
  fireEvent.change(getByLabelText('password.current'), { target: { value: 'the-old-one' } });
  fireEvent.change(getByLabelText('password.new'), { target: { value: 'too-short' } });
  expect(queryByText('password.problem.too_short')).not.toBeNull();
  expect(getByLabelText('password.new').getAttribute('aria-invalid')).toBe('true');
  expect(submit.disabled).toBe(true);

  fireEvent.change(getByLabelText('password.new'), { target: { value: STRONG } });
  expect(submit.disabled).toBe(false);
  fireEvent.click(submit);

  const done = await findByText('password.done');
  expect(done.getAttribute('role')).toBe('status');
  await waitFor(() => expect(document.activeElement).toBe(done));
  expect(JSON.parse(String(posted(fetch)[1]?.body))).toEqual({ current: 'the-old-one', next: STRONG });
  await waitFor(() => expect(queryByText('password.weak')).toBeNull());
  expect(queryByText('password.changedOn')).not.toBeNull();
});

it('keeps the form open and says so when the current password is wrong', async () => {
  hub([fromEnv], () => reply(403, { error: 'wrong_password' }));
  const { findByRole, getByRole, getByLabelText } = render(<PasswordCard />);

  fireEvent.click(await findByRole('button', { name: 'password.change' }));
  fireEvent.change(await waitFor(() => getByLabelText('password.current')), { target: { value: 'not-it' } });
  fireEvent.change(getByLabelText('password.new'), { target: { value: STRONG } });
  fireEvent.click(getByRole('button', { name: 'password.change' }));

  await waitFor(() => expect(getByRole('alert').textContent).toBe('password.error.wrong'));
  expect(getByLabelText('password.current').getAttribute('aria-invalid')).toBe('true');
});

it('suggests a strong password, shows it and offers to copy it', async () => {
  hub([fromEnv], () => reply(200, { ok: true, signedOut: 0 }));
  const { findByRole, getByRole, getByLabelText, findByText } = render(<PasswordCard />);

  fireEvent.click(await findByRole('button', { name: 'password.change' }));
  fireEvent.click(await findByRole('button', { name: 'password.suggest' }));

  const input = getByLabelText('password.new') as HTMLInputElement;
  await waitFor(() => expect(input.value).toMatch(/^(\w{4}-){4}\w{4}$/));
  expect(input.type).toBe('text');
  await findByText('password.strength.4');
  await findByText('password.suggestHint');
  getByRole('button', { name: 'connect.copy' });
  getByRole('button', { name: 'password.suggestAgain' });
});

it('puts the focus back on the button after Cancel', async () => {
  hub([fromEnv], () => reply(200, { ok: true, signedOut: 0 }));
  const { findByRole, getByRole } = render(<PasswordCard />);

  fireEvent.click(await findByRole('button', { name: 'password.change' }));
  fireEvent.click(await findByRole('button', { name: 'connect.cancel' }));
  await waitFor(() => expect(document.activeElement).toBe(getByRole('button', { name: 'password.change' })));
});

it('without a data folder it explains where to change the password instead', async () => {
  hub([{ ...fromEnv, weak: false, canStore: false }], () => reply(409, { error: 'no_data_dir' }));
  const { findByText, queryByRole } = render(<PasswordCard />);

  await findByText('password.noDataDir');
  expect(queryByRole('button', { name: 'password.change' })).toBeNull();
});

it('in token mode sets the first password with the device token and switches the page to password mode', async () => {
  useHubStore.setState({ mode: 'token' });
  localStorage.setItem(STORAGE.token, 'the-device-token');
  const first: PasswordInfo = { mode: 'token', user: '', source: 'none', changedAt: null, weak: false, canStore: true };
  const fetch = hub([first, { ...stored, user: 'me' }], () => reply(200, { ok: true, signedOut: 0 }));
  const { findByText, getByLabelText, getByRole } = render(<PasswordCard />);

  await findByText('password.firstIntro');
  const submit = getByRole('button', { name: 'password.setFirst' }) as HTMLButtonElement;
  fireEvent.change(getByLabelText('login.username'), { target: { value: ' me ' } });
  fireEvent.change(getByLabelText('password.new'), { target: { value: STRONG } });
  expect(submit.disabled).toBe(false);
  fireEvent.click(submit);

  await findByText('password.firstDone');
  const [, init] = posted(fetch);
  expect(JSON.parse(String(init?.body))).toEqual({ user: 'me', next: STRONG });
  expect((init?.headers as Record<string, string>).authorization).toBe('Bearer the-device-token');
  expect(useHubStore.getState().mode).toBe('password');
});
