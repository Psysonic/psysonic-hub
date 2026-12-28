import { useTranslation } from 'react-i18next';

import type { StatsOverview } from '../../../../shared/stats.ts';

/** All devices together, or one of them. */
export function DeviceSelect({
  devices,
  device,
  onDevice,
}: {
  devices: StatsOverview['allDevices'];
  device: string;
  onDevice: (id: string) => void;
}) {
  const { t } = useTranslation();

  return (
    <select aria-label={t('stats.device')} value={device} onChange={(e) => onDevice(e.target.value)}>
      <option value="">{t('stats.allDevices')}</option>
      {devices.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </select>
  );
}
