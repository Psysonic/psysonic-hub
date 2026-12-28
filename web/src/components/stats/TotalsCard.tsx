import { useTranslation } from 'react-i18next';

import type { StatsTotals } from '../../../../shared/stats.ts';
import { useFormats } from '../../hooks/useFormats.ts';

export function TotalsCard({ totals }: { totals: StatsTotals }) {
  const { t } = useTranslation();
  const f = useFormats();
  const tiles = [
    [t('stats.hoursValue', { value: f.hours(totals.listenedSec) }), 'stats.listeningTime'],
    [f.number(totals.plays), 'stats.tracksPlayed'],
    [f.number(totals.tracks), 'stats.differentTracks'],
    [f.number(totals.days), 'stats.daysWithMusic'],
    [t('stats.days', { count: totals.longestStreak }), 'stats.longestStreak'],
  ];

  return (
    <section className="card stats-w12" aria-label={t('stats.totals')}>
      <dl className="stats-tiles">
        {tiles.map(([value, label]) => (
          <div key={label}>
            <dt>{t(label)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
