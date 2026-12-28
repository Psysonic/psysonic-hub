import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { StatsOverview } from '../../../../shared/stats.ts';
import { DeviceSelect } from './DeviceSelect.tsx';

/** Which year and which device the page shows. */
export function ScopeBar({
  data,
  device,
  onYear,
  onDevice,
}: {
  data: StatsOverview;
  device: string;
  onYear: (year: number) => void;
  onDevice: (id: string) => void;
}) {
  const { t } = useTranslation();
  const at = data.years.indexOf(data.year);
  const earlier = data.years[at - 1];
  const later = data.years[at + 1];

  return (
    <div className="stats-scope">
      <button
        type="button"
        className="icon-btn small"
        aria-label={t('stats.previousYear')}
        disabled={!earlier}
        onClick={() => onYear(earlier)}
      >
        <ChevronLeft aria-hidden="true" />
      </button>
      <h1 aria-live="polite">{data.year}</h1>
      <button
        type="button"
        className="icon-btn small"
        aria-label={t('stats.nextYear')}
        disabled={!later}
        onClick={() => onYear(later)}
      >
        <ChevronRight aria-hidden="true" />
      </button>
      <DeviceSelect devices={data.allDevices} device={device} onDevice={onDevice} />
    </div>
  );
}
