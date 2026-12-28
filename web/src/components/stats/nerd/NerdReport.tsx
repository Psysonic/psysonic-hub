import { useTranslation } from 'react-i18next';

import type { StatsNerdReport } from '../../../../../shared/stats.ts';
import { REPORT_VIEWS } from './reportViews.tsx';

/** The whole report behind a finding. */
export function NerdReport({
  report,
  device,
  onBack,
}: {
  report: StatsNerdReport;
  device: string;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const View = REPORT_VIEWS[report];

  return (
    <section className="stats-report">
      <button type="button" className="link-btn" autoFocus onClick={onBack}>
        ‹ {t('stats.nerd')}
      </button>
      <div className="stats-report-title">
        <h2>{t(`stats.nerd.${report}`)}</h2>
        <p>{t(`stats.nerd.${report}About`)}</p>
      </div>
      <View device={device} />
    </section>
  );
}
