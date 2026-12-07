import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { initialHubState, useHubStore } from '../../store/useHubStore.ts';
import { LoginCard } from './LoginCard.tsx';

afterEach(cleanup);

it('tells how to get back in when the password is forgotten', () => {
  useHubStore.setState({ ...initialHubState, mode: 'password' });
  const { getByText } = render(<LoginCard />);

  const summary = getByText('login.forgot');
  expect(summary.tagName).toBe('SUMMARY'); // a real disclosure: keyboard and screen readers can open it
  expect(summary.closest('details')?.textContent).toContain('login.forgotHelp');
});

it('has no password hint when the page signs in with the device token', () => {
  useHubStore.setState({ ...initialHubState, mode: 'token' });
  const { queryByText } = render(<LoginCard />);

  expect(queryByText('login.forgot')).toBeNull();
});
