import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { StatsOverview } from '../../../../shared/stats.ts';
import { useFormats } from '../../hooks/useFormats.ts';
import { BarRow } from './BarRow.tsx';

const LISTS = [
  ['artists', 'library.artists'],
  ['albums', 'library.albums'],
  ['tracks', 'stats.tracksTab'],
] as const;

export function TopCard({ top }: { top: StatsOverview['top'] }) {
  const { t } = useTranslation();
  const f = useFormats();
  const [list, setList] = useState<keyof StatsOverview['top']>('artists');
  const items = top[list];

  return (
    <section className="card stats-w7" aria-label={t('stats.top')}>
      <div className="stats-tabs">
        {LISTS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={id === list} onClick={() => setList(id)}>
            {t(label)}
          </button>
        ))}
      </div>
      <ol className="stats-list">
        {items.map((item, i) => (
          <BarRow
            key={`${item.name}|${item.artist}`}
            place={i + 1}
            name={item.name}
            detail={item.artist}
            value={f.number(item.plays)}
            share={item.plays / items[0].plays}
          />
        ))}
      </ol>
    </section>
  );
}
