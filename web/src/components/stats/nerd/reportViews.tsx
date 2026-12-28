// How each report of the nerd corner looks. A new one needs its shape in shared/stats.ts and an entry here.
import type { TFunction } from 'i18next';
import type { ComponentType, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import type { StatsNerdReport, StatsNerdReports } from '../../../../../shared/stats.ts';
import { useFormats } from '../../../hooks/useFormats.ts';
import { useStatsNerdReport } from '../../../hooks/useStatsNerd.ts';
import { timeSpan } from '../nerdTiles.ts';
import { Columns } from './Columns.tsx';
import { Ranking } from './Ranking.tsx';
import { Spans } from './Spans.tsx';
import { WeekClock } from './WeekClock.tsx';

type Formats = ReturnType<typeof useFormats>;
type Render<R extends StatsNerdReport> = (data: StatsNerdReports[R], t: TFunction, f: Formats) => ReactNode;

const middle = (month: string) => `${month}-15`;
const today = () => new Date().toISOString().slice(0, 10);

const RENDER: { [R in StatsNerdReport]: Render<R> } = {
  artistOfMonth: (months, _t, f) => (
    <Ranking
      places={false}
      rows={months.map((m) => ({
        name: m.artist,
        detail: f.monthYear(middle(m.month)),
        amount: m.plays,
        value: f.number(m.plays),
      }))}
    />
  ),

  yearCompared: ({ year, now, before }, t, f) => {
    const hours = (sec: number, of: number) => `${of}: ${t('stats.hoursValue', { value: f.hours(sec) })}`;
    return (
      <>
        <p className="stats-key">
          <span className="before">{year - 1}</span>
          <span>{year}</span>
        </p>
        <Columns
          columns={now.map((sec, i) => ({
            label: f.monthShort(i + 1),
            amount: sec,
            value: hours(sec, year),
            before: { amount: before[i], value: hours(before[i], year - 1) },
          }))}
        />
      </>
    );
  },

  race: (stints, t, f) => (
    <Spans
      spans={stints.map(({ artist, since, to }) => {
        const [first, last] = [since.slice(0, 4), to?.slice(0, 4)];
        return {
          name: artist,
          from: middle(since),
          to: to ? middle(to) : today(),
          value: !to
            ? t('stats.nerd.raceSince', { month: f.monthYear(middle(since)) })
            : first === last
              ? first
              : `${first}–${last}`,
        };
      })}
    />
  ),

  lifeline: (artists, t) => (
    <Spans
      spans={artists.map((a) => ({ name: a.artist, from: a.first, to: a.last, value: timeSpan(a.first, a.last, t) }))}
    />
  ),

  days: (years, _t, f) => (
    <Columns columns={years.map((y) => ({ label: String(y.year), amount: y.days, value: f.number(y.days) }))} />
  ),

  everyYear: (artists, _t, f) => (
    <Ranking rows={artists.map((a) => ({ name: a.artist, amount: a.plays, value: f.number(a.plays) }))} />
  ),

  binge: (artists, _t, f) => (
    <Ranking
      rows={artists.map((a) => ({
        name: a.artist,
        detail: f.monthYear(a.lastDay),
        amount: a.plays,
        value: f.number(a.plays),
      }))}
    />
  ),

  loop: (tracks, t) => (
    <Ranking
      rows={tracks.map((l) => ({
        name: l.title,
        detail: l.artist,
        amount: l.times,
        value: t('stats.nerd.loopTimes', { times: l.times }),
      }))}
    />
  ),

  comeback: (artists, t, f) => (
    <Ranking
      rows={artists.map((a) => ({
        name: a.artist,
        detail: t('stats.nerd.comebackSince', { month: f.monthYear(a.back) }),
        amount: a.days,
        value: t('stats.nerd.comebackDays', { days: f.number(a.days) }),
      }))}
    />
  ),

  clock: (week) => <WeekClock week={week} />,

  curiosity: (months, _t, f) => (
    <Columns
      columns={months.map((m) => ({
        label: f.monthShort(Number(m.month.slice(5))),
        amount: m.artists,
        value: f.number(m.artists),
      }))}
    />
  ),

  skipped: (tracks, t) => (
    <Ranking
      rows={tracks.map((s) => ({
        name: s.title,
        detail: s.artist,
        amount: s.skipped / s.plays,
        value: t('stats.nerd.skippedTimes', { skipped: s.skipped, plays: s.plays }),
      }))}
    />
  ),

  decade: (decades, t, f) => {
    const all = decades.reduce((sum, d) => sum + d.plays, 0);
    return (
      <Columns
        columns={decades.map((d) => ({
          label: t('stats.nerd.decadeValue', { decade: d.decade }),
          amount: d.plays,
          value: f.percent(d.plays / all),
        }))}
      />
    );
  },

  discoveryAge: (groups, t, f) => (
    <Columns
      columns={groups.map(({ from, to, albums }) => ({
        label: !from
          ? t('stats.nerd.ageNew')
          : to
            ? t('stats.nerd.ageYears', { years: `${from}–${to}` })
            : t('stats.nerd.ageOlder'),
        amount: albums,
        value: f.number(albums),
      }))}
    />
  ),

  numbers: ({ next, days }, t) => (
    <>
      <p className="stats-next">{t('stats.nerd.numbersNext', { count: next - days, next })}</p>
      <div className="stats-meter" aria-hidden="true">
        <i style={{ width: `${(days / next) * 100}%` }} />
      </div>
      <p className="sub">{t('stats.nerd.numbersProgress', { days, next })}</p>
    </>
  ),
};

function viewOf<R extends StatsNerdReport>(report: R): ComponentType<{ device: string }> {
  return function ReportView({ device }) {
    const { t } = useTranslation();
    const f = useFormats();
    const { data, failed } = useStatsNerdReport(report, device);

    if (failed) {
      return (
        <p className="msg" role="alert">
          {t('login.unreachable')}
        </p>
      );
    }

    return data && <div className="card">{RENDER[report](data, t, f)}</div>;
  };
}

export const REPORT_VIEWS = Object.fromEntries(
  (Object.keys(RENDER) as StatsNerdReport[]).map((report) => [report, viewOf(report)]),
) as Record<StatsNerdReport, ComponentType<{ device: string }>>;
