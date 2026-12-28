import { ChartColumn } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { useStatsStatus } from '../../hooks/useStatsStatus.ts';

/** Nothing recorded yet: where to switch it on. Without a data dir the hub has nowhere to keep listens. */
export function StatsEmpty() {
  const { t } = useTranslation();
  const { status } = useStatsStatus();

  return (
    <section className="card empty-state stats-w12">
      <span className="empty-icon">
        <ChartColumn aria-hidden="true" />
      </span>
      <h2 className="empty-title">{t('stats.empty')}</h2>
      {status && <p className="sub">{t(status.available ? 'stats.emptyHint' : 'stats.noDataDir')}</p>}
    </section>
  );
}
