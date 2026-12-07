import { useTranslation } from 'react-i18next';

import type { Device } from '../../types.ts';

/** A device's name, the phone a Cast receiver plays through, and an optional line about what plays. */
export function DeviceLabel({ device, line }: { device: Device; line?: string }) {
  const { t } = useTranslation();

  return (
    <span className="label">
      <span className="name">{device.name}</span>
      {device.castFrom && <span className="sub-line">{t('devices.cast.via', { name: device.castFrom })}</span>}
      {line && <span className="sub-line">{line}</span>}
    </span>
  );
}
