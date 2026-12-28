import { useTranslation } from 'react-i18next';

import type { StatsOverview } from '../../../../shared/stats.ts';
import { useFormats } from '../../hooks/useFormats.ts';
import { BarRow } from './BarRow.tsx';

export function DeviceSharesCard({ devices }: { devices: StatsOverview['devices'] }) {
  const { t } = useTranslation();
  const f = useFormats();

  return (
    <section className="card stats-w5">
      <h2>{t('stats.devices')}</h2>
      <ol className="stats-list">
        {devices.map((d, i) => (
          <BarRow key={d.id} place={i + 1} name={d.name} value={f.number(d.plays)} share={d.plays / devices[0].plays} />
        ))}
      </ol>
    </section>
  );
}
