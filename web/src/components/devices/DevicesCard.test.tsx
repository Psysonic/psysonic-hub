import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { hub } from '../../hub/HubConnection.ts';
import { initialHubState, useHubStore } from '../../store/useHubStore.ts';
import type { Device } from '../../types.ts';
import { DevicesCard } from './DevicesCard.tsx';

vi.mock('../../hub/HubConnection.ts', () => ({ hub: { transfer: vi.fn(), groupOutput: vi.fn(), showRoom: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  useHubStore.setState(initialHubState);
});

const device = (over: Partial<Device>): Device => ({
  id: 'd',
  name: 'Player',
  kind: 'desktop',
  active: false,
  server: [],
  ...over,
});
const pc = (over: Partial<Device> = {}) => device({ id: 'pc', name: 'PC', active: true, groupCapable: true, ...over });
const android = (over: Partial<Device> = {}) =>
  device({ id: 'android', name: 'Android', kind: 'phone', groupCapable: true, ...over });
const cast = (over: Partial<Device> = {}) =>
  device({ id: 'cast', name: 'Living room', kind: 'phone', castFrom: 'Android', ...over });
const tv = (over: Partial<Device> = {}) => device({ id: 'tv', name: 'TV', kind: 'tv', ...over });

/** The "Play along" buttons: only beside devices that can join the playing device's group. */
const joinButtons = (el: HTMLElement) => [...el.querySelectorAll('button.join')] as HTMLButtonElement[];

it('marks the playing device with words, not a check box, and offers "Play along" only where a group is possible', () => {
  useHubStore.setState({ devices: [pc(), android(), cast(), tv()] });
  const { container, getByText } = render(<DevicesCard />);
  expect(container.querySelector('input[type="checkbox"]')).toBeNull();
  expect(getByText('devices.nowPlaying')).toBeTruthy();
  const joins = joinButtons(container);
  expect(joins).toHaveLength(1);
  expect(joins[0].getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(joins[0]);
  expect(hub.groupOutput).toHaveBeenCalledWith('android', true);
});

it('a tap on a tile always switches, also away from a playing group-capable device', () => {
  useHubStore.setState({ devices: [pc(), android(), cast(), tv()] });
  const { getByText } = render(<DevicesCard />);
  fireEvent.click(getByText('Living room'));
  expect(hub.transfer).toHaveBeenCalledWith('cast');
  fireEvent.click(getByText('TV'));
  expect(hub.transfer).toHaveBeenCalledWith('tv');
});

it('while a group plays: the leader says so, the follower can leave, a tap elsewhere switches', () => {
  useHubStore.setState({ devices: [pc(), android({ follower: true }), cast()] });
  const { container, getByText } = render(<DevicesCard />);
  expect(getByText('devices.leadsGroup')).toBeTruthy();
  const [leave] = joinButtons(container);
  expect(leave.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(leave);
  expect(hub.groupOutput).toHaveBeenCalledWith('android', false);
  fireEvent.click(getByText('Living room'));
  expect(hub.transfer).toHaveBeenCalledWith('cast');
});

it('offers no group while a Cast receiver or TV plays, or with a different music server', () => {
  useHubStore.setState({ devices: [pc({ active: false }), android(), cast({ active: true })] });
  const first = render(<DevicesCard />);
  expect(joinButtons(first.container)).toHaveLength(0);
  cleanup();
  useHubStore.setState({ devices: [pc({ server: ['aaaaaaaa'] }), android({ server: ['bbbbbbbb'] })] });
  const second = render(<DevicesCard />);
  expect(joinButtons(second.container)).toHaveLength(0);
});

/** The Cast group: the section of the heading that names Cast. */
const castGroup = (el: HTMLElement) =>
  [...el.querySelectorAll('h3, h4')].find((h) => h.textContent?.includes('devices.cast.title'))?.closest('section') ??
  undefined;

it('lists Cast receivers in a group of their own below the apps, each with the device it casts through', () => {
  useHubStore.setState({ devices: [pc(), cast(), android(), tv()] });
  const { container, getByText } = render(<DevicesCard />);
  const group = castGroup(container);
  expect(group?.textContent).toContain('Living room');
  expect(group?.textContent).toContain('devices.cast.via');
  for (const name of ['PC', 'Android', 'TV']) expect(group?.textContent).not.toContain(name);
  // Below the apps, although the hub lists the receiver before the TV.
  const order = getByText('TV').compareDocumentPosition(getByText('Living room'));
  expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(getByText('Living room'));
  expect(hub.transfer).toHaveBeenCalledWith('cast');
});

it('shows no Cast group when no phone announces a receiver', () => {
  useHubStore.setState({ devices: [pc(), android(), tv()] });
  const { container } = render(<DevicesCard />);
  expect(castGroup(container)).toBeUndefined();
});

it('says while a receiver connects, through the phone it casts through, instead of the plain line', () => {
  useHubStore.setState({ devices: [pc(), cast({ connecting: true })] });
  const { container } = render(<DevicesCard />);
  const group = castGroup(container);
  expect(group?.textContent).toContain('devices.cast.connecting');
  expect(group?.textContent).not.toContain('devices.cast.via');
});

it('says that the playing receiver plays, in its own row', () => {
  useHubStore.setState({ devices: [pc({ active: false }), cast({ active: true })] });
  const { container } = render(<DevicesCard />);
  expect(castGroup(container)?.textContent).toContain('devices.nowPlaying');
});

it('says when a switch did not happen, as a status message', () => {
  useHubStore.setState({
    devices: [pc(), tv()],
    transferError: { to: 'tv', from: 'pc', reason: 'queue_save_failed', at: 0 },
  });

  const { getByRole } = render(<DevicesCard />);
  const status = getByRole('status');
  expect(status.textContent).toContain('devices.switchFailed');
  expect(status.textContent).toContain('devices.failed.saveFailed');
});

it('says when Play on another device cancelled the switch', () => {
  useHubStore.setState({
    devices: [pc({ active: false }), tv(), android({ active: true })],
    transferError: { to: 'tv', from: 'android', reason: 'started_elsewhere', at: 0 },
  });

  const { getByRole } = render(<DevicesCard />);
  expect(getByRole('status').textContent).toContain('devices.failed.startedElsewhere');
});

it('explains a refused switch between different music servers or accounts', () => {
  useHubStore.setState({
    devices: [pc(), tv({ name: 'Psysonic TV' })],
    transferError: { to: 'tv', from: 'pc', reason: 'server_mismatch', at: 0 },
  });

  const { getByRole } = render(<DevicesCard />);
  expect(getByRole('status').textContent).toContain('devices.failed.serverMismatch');
});

describe('several music servers (the test value of docs/PROTOCOL.md, "Rooms")', () => {
  const A = 'r-5a80d5bd7179';
  const B = 'r-0d955ec0cd18';
  const rooms = [
    { id: A, name: 'Server A', active: 'pc' },
    { id: B, active: 'tv' },
  ];

  /** PC and Android on server A (the remote shows it), the TV plays on another server. */
  function twoServers() {
    useHubStore.setState({
      devices: [pc({ room: A }), android({ room: A }), tv({ room: B, active: true })],
      rooms,
      defaultRoom: A,
      roomStates: { [B]: { state: { from: 'tv', ts: 1, playing: true, title: 'Title', artist: 'Band' }, at: 1 } },
    });

    return render(<DevicesCard />);
  }

  const headings = (el: HTMLElement) => [...el.querySelectorAll('h3')].map((h) => h.textContent);

  it('one music server looks as before: no groups', () => {
    useHubStore.setState({ devices: [pc({ room: A }), tv({ room: A })], rooms: [rooms[0]], defaultRoom: A });
    const { container } = render(<DevicesCard />);
    expect(headings(container)).toEqual([]);
  });

  it('one group per server, named as in the app, else "Music server"; the shown one says so', () => {
    const { container, getByText } = twoServers();
    expect(headings(container)).toEqual(['Server A', 'devices.room.unnamed']);
    expect(getByText('devices.room.shown').closest('section')?.querySelector('h3')?.textContent).toBe('Server A');

    expect(getByText('devices.room.showHere').closest('section')?.querySelector('h3')?.textContent).toBe(
      'devices.room.unnamed',
    );
  });

  it('a tap in another group shows that server in the remote and moves no music', () => {
    const { getByText } = twoServers();
    fireEvent.click(getByText('TV'));
    expect(hub.showRoom).toHaveBeenCalledWith(B);
    expect(hub.transfer).not.toHaveBeenCalled();
    fireEvent.click(getByText('devices.room.showHere'));
    expect(hub.showRoom).toHaveBeenCalledTimes(2);
    fireEvent.click(getByText('Android'));
    expect(hub.transfer).toHaveBeenCalledWith('android');
  });

  it('a Cast receiver is listed in the group of its server, under a heading one level below the server', () => {
    useHubStore.setState({
      devices: [pc({ room: A }), cast({ room: A }), tv({ room: B, active: true })],
      rooms,
      defaultRoom: A,
    });

    const { container } = render(<DevicesCard />);
    const group = castGroup(container);
    expect(group?.querySelector('h4')?.textContent).toContain('devices.cast.title');
    expect(group?.parentElement?.closest('section')?.querySelector('h3')?.textContent).toBe('Server A');
  });

  it('the other server says in words what plays there; "Play along" stays within the shown server', () => {
    const { container, getAllByText } = twoServers();
    expect(getAllByText('devices.room.playing')).toHaveLength(1);
    expect(getAllByText('devices.nowPlaying')).toHaveLength(1); // only the PC: the TV's tile is not highlighted
    expect(joinButtons(container)).toHaveLength(1);
    expect(container.querySelector('.dev[aria-current]')?.textContent).toContain('PC');
  });
});
