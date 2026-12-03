import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { codeDigits } from '../../api/quickConnect.ts';
import { QuickConnectCard } from './QuickConnectCard.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));

it('reads the code like the hub does (fixed test values)', () => {
  expect(codeDigits(' 482-913 ')).toBe('482913');
  expect(codeDigits('482 913')).toBe('482913');
  expect(codeDigits('48291')).toBeNull();
  expect(codeDigits('48a913')).toBeNull();
});

it('checks the code, shows the device, then connects it', async () => {
  const fetch = vi.fn((url: string, _init?: RequestInit) =>
    reply(200, url.endsWith('/approve') ? { ok: true, name: 'Living room TV' } : { name: 'Living room TV' }),
  );
  vi.stubGlobal('fetch', fetch);
  const { getByLabelText, getByRole, findByText } = render(<QuickConnectCard />);

  const submit = getByRole('button', { name: 'qc.continue' }) as HTMLButtonElement;
  expect(submit.disabled).toBe(true);
  fireEvent.change(getByLabelText('qc.code'), { target: { value: '482 913' } });
  fireEvent.click(submit);
  await findByText('qc.confirm');
  expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toEqual({ code: '482913' });

  fireEvent.click(getByRole('button', { name: 'qc.connect' }));
  await findByText('qc.done');
  expect(fetch.mock.calls[1]?.[0]).toBe('/quick-connect/approve');
});

it('says when a code is not valid', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => reply(404, { error: 'invalid_code' })),
  );

  const { getByLabelText, getByRole } = render(<QuickConnectCard />);
  fireEvent.change(getByLabelText('qc.code'), { target: { value: '111111' } });
  fireEvent.click(getByRole('button', { name: 'qc.continue' }));
  await waitFor(() => expect(getByRole('alert').textContent).toBe('qc.invalid'));
  expect((getByLabelText('qc.code') as HTMLInputElement).getAttribute('aria-invalid')).toBe('true');
});
