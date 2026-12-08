import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';

interface Props {
  /** Heading level: 3 below the card's title, 4 inside a music server's group. */
  level: 3 | 4;
  children: ReactNode;
}

/**
 * The Cast receivers that phones announce, below the apps. Apart from them, a tap on a receiver is not
 * mistaken for the TV app on the same screen.
 */
export function CastGroup({ level, children }: Props) {
  const { t } = useTranslation();
  const headingId = useId();
  const Heading = level === 3 ? 'h3' : 'h4';

  return (
    <section className="cast-group" aria-labelledby={headingId}>
      <Heading id={headingId} className="cast-head">
        {t('devices.cast.title')} <span>{t('devices.cast.hint')}</span>
      </Heading>
      <div className="device-list">{children}</div>
    </section>
  );
}
