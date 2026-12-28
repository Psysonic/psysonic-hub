import { useTranslation } from 'react-i18next';

/** Listens per hour of the day. */
export function HoursCard({ hours }: { hours: number[] }) {
  const { t } = useTranslation();
  const max = Math.max(1, ...hours);

  return (
    <section className="card stats-w5 stats-hours-card">
      <h2>{t('stats.whenYouListen')}</h2>
      <div
        className="stats-hours"
        role="img"
        aria-label={t('stats.busiestHour', { hour: hours.indexOf(Math.max(...hours)) })}
      >
        {hours.map((plays, hour) => (
          <i
            key={hour}
            title={`${t('stats.hour', { hour })}: ${t('stats.tracks', { count: plays, value: plays })}`}
            style={{ height: `${(plays / max) * 100}%` }}
          />
        ))}
      </div>
      <div className="stats-axis" aria-hidden="true">
        {[0, 6, 12, 18].map((h) => (
          <span key={h}>{h}</span>
        ))}
        <span>{t('stats.hour', { hour: 24 })}</span>
      </div>
    </section>
  );
}
