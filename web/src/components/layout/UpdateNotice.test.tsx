import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { initialHubState, useHubStore } from '../../store/useHubStore.ts';
import { UPDATE_COMMAND, UpdateNotice } from './UpdateNotice.tsx';

afterEach(() => {
  cleanup();
  useHubStore.setState(initialHubState);
});

const update = {
  version: '0.5.0',
  current: '0.4.3',
  url: 'https://github.com/Psysonic/psysonic-hub/releases/tag/v0.5.0',
};

it('shows nothing while the hub found no newer version', () => {
  const { container } = render(<UpdateNotice />);
  expect(container.innerHTML).toBe('');
});

it('a button next to the status opens a small window with the release notes and how to update', () => {
  useHubStore.setState({ update });
  const { getByRole, queryByRole, getByText } = render(<UpdateNotice />);
  const button = getByRole('button', { name: 'update.button' });
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(queryByRole('region')).toBeNull();

  fireEvent.click(button);
  expect(button.getAttribute('aria-expanded')).toBe('true');
  const notes = getByText('update.whatsNew').closest('a')!;
  expect(notes.getAttribute('href')).toBe(update.url);
  expect(notes.getAttribute('target')).toBe('_blank');
  expect(notes.getAttribute('rel')).toBe('noopener noreferrer');
  expect(getByRole('group', { name: 'update.howTo' }).textContent).toContain(UPDATE_COMMAND);
  expect(UPDATE_COMMAND).toBe('docker compose pull && docker compose up -d');
});

it('cannot be dismissed: the window only opens and closes, the button stays', () => {
  useHubStore.setState({ update });
  const { getByRole, getAllByRole } = render(<UpdateNotice />);
  fireEvent.click(getByRole('button', { name: 'update.button' }));
  // the button itself and Copy, nothing that hides the notice
  expect(getAllByRole('button').map((b) => b.textContent)).toEqual(['update.button', 'connect.copy']);
  fireEvent.click(getByRole('button', { name: 'update.button' }));
  expect(getByRole('button', { name: 'update.button' }).getAttribute('aria-expanded')).toBe('false');
});

it('Esc closes the window and puts the focus back on the button; so does a click elsewhere', () => {
  useHubStore.setState({ update });
  const { getByRole, queryByRole } = render(<UpdateNotice />);
  const button = getByRole('button', { name: 'update.button' });
  fireEvent.click(button);
  fireEvent.keyDown(getByRole('region'), { key: 'Escape' });
  expect(queryByRole('region')).toBeNull();
  expect(document.activeElement).toBe(button);

  fireEvent.click(button);
  fireEvent.pointerDown(document.body);
  expect(queryByRole('region')).toBeNull();
});
