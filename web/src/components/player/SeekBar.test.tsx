import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { initialHubState, useHubStore } from '../../store/useHubStore.ts';
import { SeekBar } from './SeekBar.tsx';

const { command } = vi.hoisted(() => ({ command: vi.fn() }));
vi.mock('../../hub/HubConnection.ts', () => ({ hub: { command } }));

afterEach(() => {
  cleanup();
  useHubStore.setState(initialHubState);
  vi.useRealTimers();
});

it('resumes the clock when a tap changes the slider after pointer release', () => {
  vi.useFakeTimers();

  useHubStore.setState({
    state: { from: 'cast', ts: Date.now(), positionSec: 10, durationSec: 180, playing: true },
    stateAt: Date.now(),
  });

  const { getByRole, getByText } = render(<SeekBar />);
  const slider = getByRole('slider');
  fireEvent.pointerUp(slider);
  fireEvent.input(slider, { target: { value: '60' } });
  fireEvent.change(slider);
  expect(command).toHaveBeenCalledExactlyOnceWith('seek', { positionSec: 60 });
  act(() => vi.advanceTimersByTime(2100));
  expect(getByText('1:02')).toBeTruthy();
});
