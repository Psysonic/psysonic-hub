import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { CopyCommand } from './CopyCommand.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const COMMAND = 'docker compose pull && docker compose up -d';

it('shows the whole command under its label, as one group with the Copy button', () => {
  const { getByRole } = render(<CopyCommand label="How to update" command={COMMAND} />);
  const group = getByRole('group', { name: 'How to update' });
  const code = group.querySelector('code')!;
  expect(code.textContent).toBe(COMMAND);
  expect(group.contains(getByRole('button', { name: 'connect.copy' }))).toBe(true);
});

it('keeps each command of a chain together, so a narrow screen breaks the line only between them', () => {
  const { container } = render(<CopyCommand label="How to update" command={COMMAND} />);
  const parts = [...container.querySelectorAll('code .copy-command-part')].map((p) => p.textContent);
  expect(parts).toEqual(['docker compose pull &&', 'docker compose up -d']);
  // the command keeps room for its longest part; where that does not fit beside Copy, Copy moves below
  expect(container.querySelector('code')!.style.getPropertyValue('--longest')).toBe('22ch');
});

it('Copy puts the command on the clipboard and says so for a moment', async () => {
  vi.useFakeTimers();
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const { getByRole } = render(<CopyCommand label="How to update" command={COMMAND} />);
  await act(async () => fireEvent.click(getByRole('button', { name: 'connect.copy' })));
  expect(writeText).toHaveBeenCalledWith(COMMAND);
  expect(getByRole('button').textContent).toBe('connect.copied');
  act(() => vi.advanceTimersByTime(1500));
  expect(getByRole('button').textContent).toBe('connect.copy');
});
