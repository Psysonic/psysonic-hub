import { useTranslation } from 'react-i18next';

import type { StatsRecords } from '../../../../shared/stats.ts';
import { useFormats } from '../../hooks/useFormats.ts';

type Line = { label: string; value: string; note: string };

function useRecordLines(r: StatsRecords): Line[] {
  const { t } = useTranslation();
  const f = useFormats();
  const lines: (Line | undefined)[] = [
    r.biggestDay && {
      label: 'stats.record.biggestDay',
      value: t('stats.tracks', { count: r.biggestDay.plays, value: f.number(r.biggestDay.plays) }),
      note: f.weekday(r.biggestDay.day),
    },
    r.longestBreak && {
      label: 'stats.record.longestBreak',
      value: t('stats.days', { count: r.longestBreak.days }),
      note: r.longestBreak.artist,
    },
    r.oddestMonth && {
      label: 'stats.record.oddestMonth',
      value: f.monthLong(r.oddestMonth.month),
      note: t('stats.record.oddestMonthNote'),
    },
    r.biggestJump && {
      label: 'stats.record.biggestJump',
      value: t('stats.places', { count: r.biggestJump.places }),
      note: t('stats.record.biggestJumpNote', {
        artist: r.biggestJump.artist,
        month: f.monthLong(r.biggestJump.month),
      }),
    },
    {
      label: 'stats.record.eddington',
      value: f.number(r.eddington),
      note: t('stats.record.eddingtonNote', { count: r.eddington }),
    },
  ];

  return lines.filter((l) => l !== undefined);
}

/** `wide` when no device card stands beside it. */
export function RecordsCard({ records, wide }: { records: StatsRecords; wide: boolean }) {
  const { t } = useTranslation();
  const lines = useRecordLines(records);

  return (
    <section className={`card ${wide ? 'stats-w12' : 'stats-w7'}`}>
      <h2>{t('stats.records')}</h2>
      <dl className="stats-records">
        {lines.map((l) => (
          <div key={l.label}>
            <dt>{t(l.label)}</dt>
            <dd>{l.value}</dd>
            <dd className="note">{l.note}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
