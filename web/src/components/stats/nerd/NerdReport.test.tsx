import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import type { StatsNerd, StatsNerdReports } from '../../../../../shared/stats.ts';

const nerd: StatsNerd = {
  race: { artist: 'Band B', since: '2026-03' },
  eddington: 3,
};
const reports: StatsNerdReports = {
  artistOfMonth: [{ artist: 'Band', month: '2026-06', plays: 2 }],
  yearCompared: { year: 2026, now: new Array<number>(12).fill(3600), before: new Array<number>(12).fill(0) },
  race: [
    { artist: 'Band A', since: '2024-01', to: '2026-03' },
    { artist: 'Band B', since: '2026-03' },
  ],
  lifeline: [{ artist: 'Band', first: '2024-01-10', last: '2026-06-01' }],
  days: [{ year: 2026, days: 5 }],
  everyYear: [{ artist: 'Band', plays: 9 }],
  binge: [{ artist: 'Band', plays: 8, lastDay: '2026-03-08' }],
  loop: [{ title: 'Title', artist: 'Band', times: 9 }],
  comeback: [{ artist: 'Band', days: 517, back: '2025-06-10' }],
  clock: Array.from({ length: 7 }, () => new Array<number>(24).fill(1)),
  curiosity: [{ month: '2026-01', artists: 20 }],
  skipped: [{ title: 'Title', artist: 'Band', skipped: 4, plays: 9 }],
  decade: [{ decade: 2020, plays: 9 }],
  discoveryAge: [{ from: 21, albums: 1 }],
  numbers: { next: 4, days: 2 },
};

vi.mock('../../../api/stats.ts', () => ({
  statsNerd: () => Promise.resolve(nerd),
  statsNerdReport: (name: keyof StatsNerdReports) => Promise.resolve(reports[name]),
}));

const { NerdCorner } = await import('../NerdCorner.tsx');
const { NerdReport } = await import('./NerdReport.tsx');

afterEach(cleanup);
// As in current browsers, which answer with a promise.
vi.stubGlobal('scrollTo', () => Promise.resolve());

it('a tile opens its report, and the browser goes back to the tiles', async () => {
  const { findByText, getByText, queryByText } = render(<NerdCorner device="" />);
  fireEvent.click(await findByText('stats.nerd.race'));
  await findByText('stats.nerd.raceAbout');
  expect((await findByText('Band A')).closest('li')?.textContent).toContain('2024–2026');

  fireEvent.click(getByText(/‹/));
  await waitFor(() => expect(queryByText('stats.nerd.raceAbout')).toBeNull());
  expect(document.activeElement?.textContent).toContain('stats.nerd.race');
});

for (const name of Object.keys(reports) as (keyof StatsNerdReports)[]) {
  it(`shows the report ${name}`, async () => {
    const { container } = render(<NerdReport report={name} device="" onBack={() => undefined} />);
    await waitFor(() => expect(container.querySelector('.card')?.textContent).toBeTruthy());
    expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined/);
  });
}
