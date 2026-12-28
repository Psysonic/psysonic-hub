import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { StatsOverview } from '../../../../shared/stats.ts';
import { useStatsOverview } from '../../hooks/useStatsOverview.ts';
import { CalendarCard } from './CalendarCard.tsx';
import { DeviceSelect } from './DeviceSelect.tsx';
import { DeviceSharesCard } from './DeviceSharesCard.tsx';
import { ForgottenCard } from './ForgottenCard.tsx';
import { HoursCard } from './HoursCard.tsx';
import { NerdCorner } from './NerdCorner.tsx';
import { RecentCard } from './RecentCard.tsx';
import { RecordsCard } from './RecordsCard.tsx';
import { ScopeBar } from './ScopeBar.tsx';
import { StatsEmpty } from './StatsEmpty.tsx';
import { TopCard } from './TopCard.tsx';
import { TotalsCard } from './TotalsCard.tsx';

function Overview({ data, device }: { data: StatsOverview; device: string }) {
  return (
    <>
      <TotalsCard totals={data.totals} />
      <CalendarCard year={data.year} calendar={data.calendar} />
      <RecentCard plays={data.recent} device={device} />
      <TopCard top={data.top} />
      <HoursCard hours={data.hours} />
      <RecordsCard records={data.records} wide={!!device} />
      {!device && <DeviceSharesCard devices={data.devices} />}
      {data.forgotten.length > 0 && <ForgottenCard albums={data.forgotten} />}
    </>
  );
}

const VIEWS = [
  ['overview', 'stats.overview'],
  ['nerd', 'stats.nerd'],
] as const;
type View = (typeof VIEWS)[number][0];

function ViewTabs({ view, onView }: { view: View; onView: (view: View) => void }) {
  const { t } = useTranslation();
  return (
    <div className="stats-tabs stats-views">
      {VIEWS.map(([id, label]) => (
        <button key={id} type="button" aria-pressed={id === view} onClick={() => onView(id)}>
          {t(label)}
        </button>
      ))}
    </div>
  );
}

/** The shared listening statistics of all devices. */
export function StatsPage() {
  const { t } = useTranslation();
  const [view, setView] = useState<View>('overview');
  const [year, setYear] = useState<number>();
  const [device, setDevice] = useState('');
  const { data, failed } = useStatsOverview(year, device);

  if (!data) return <div className="stats-page">{failed && <StatsEmpty />}</div>;

  if (!data.allDevices.length) {
    return (
      <div className="stats-page">
        <StatsEmpty />
      </div>
    );
  }

  if (view === 'nerd') {
    return (
      <div className="stats-page">
        <ViewTabs view={view} onView={setView} />
        <div className="stats-scope">
          <p className="sub">{t('stats.nerd.scope')}</p>
          <DeviceSelect devices={data.allDevices} device={device} onDevice={setDevice} />
        </div>
        <NerdCorner device={device} />
      </div>
    );
  }

  return (
    <div className="stats-page">
      <ViewTabs view={view} onView={setView} />
      <ScopeBar data={data} device={device} onYear={setYear} onDevice={setDevice} />
      {failed && (
        <p className="msg stats-w12" role="alert">
          {t('login.unreachable')}
        </p>
      )}
      {data.totals.plays ? (
        <Overview data={data} device={device} />
      ) : (
        <p className="card sub stats-w12">{t('stats.nothingHere')}</p>
      )}
    </div>
  );
}
