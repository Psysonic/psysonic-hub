import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { initialHubState, useHubStore } from '../../store/useHubStore.ts';
import type { Device } from '../../types.ts';
import { VolumeBar } from './VolumeBar.tsx';

vi.mock('../../hub/HubConnection.ts', () => ({ hub: { command: vi.fn() } }));

afterEach(() => {
  cleanup();
  useHubStore.setState(initialHubState);
});

const device = (over: Partial<Device>): Device => ({
  id: 'd1',
  name: 'Player',
  kind: 'desktop',
  active: true,
  server: [],
  ...over,
});

it('locks the slider and says why when the playing device sets its own volume', () => {
  useHubStore.setState({ devices: [device({ kind: 'tv', fixedVolume: true })] });
  const { getByRole, getByText } = render(<VolumeBar />);
  const slider = getByRole('slider') as HTMLInputElement;
  expect(slider.disabled).toBe(true);
  const hint = getByText('player.volumeOnDevice');
  expect(slider.getAttribute('aria-describedby')).toBe(hint.id);
});

it('keeps the slider for a desktop', () => {
  useHubStore.setState({ devices: [device({})] });
  const { getByRole, queryByText } = render(<VolumeBar />);
  expect((getByRole('slider') as HTMLInputElement).disabled).toBe(false);
  expect(queryByText('player.volumeOnDevice')).toBeNull();
});
