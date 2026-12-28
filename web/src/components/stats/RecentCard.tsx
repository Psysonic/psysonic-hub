import { Disc3 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { StatsRecentPlay } from '../../../../shared/stats.ts';
import { ART_THUMB } from '../../constants.ts';
import { useCoverUrl } from '../../hooks/useCoverUrl.ts';
import { useFormats } from '../../hooks/useFormats.ts';
import { selectActiveDevice, useHubStore } from '../../store/useHubStore.ts';
import { ArtImage } from '../common/ArtImage.tsx';

/** The track that plays right now; it joins the list below once it was heard. */
function NowRow({ device }: { device: string }) {
  const { t } = useTranslation();
  const state = useHubStore((s) => s.state);
  const active = useHubStore(selectActiveDevice);
  const cover = useCoverUrl(state?.trackId);
  if (!state?.playing || !state.title || !active || (device && active.id !== device)) return null;

  return (
    <li className="now">
      <span className="stats-cover">
        <Disc3 aria-hidden="true" />
        {cover && <img className="cover" src={cover} alt="" />}
      </span>
      <span className="txt">
        <b>{state.title}</b>
        <small>{state.artist}</small>
      </span>
      <span className="when">
        <b>{t('stats.playingNow')}</b>
        <small>{active.name}</small>
      </span>
    </li>
  );
}

/** The newest listens, the one playing now on top. */
export function RecentCard({ plays, device }: { plays: StatsRecentPlay[]; device: string }) {
  const { t } = useTranslation();
  const f = useFormats();

  return (
    <section className="card stats-w12">
      <h2>{t('stats.recent')}</h2>
      <ul className="stats-recent">
        <NowRow device={device} />
        {plays.map((p) => (
          <li key={`${p.startedAt}|${p.title}|${p.device}`}>
            <span className="stats-cover">
              <Disc3 aria-hidden="true" />
              <ArtImage coverArt={p.coverArt} size={ART_THUMB} className="cover" />
            </span>
            <span className="txt">
              <b>{p.title}</b>
              <small>{p.artist}</small>
            </span>
            <span className="when">
              <time dateTime={new Date(p.startedAt).toISOString()} title={f.dateTime(p.startedAt)}>
                {f.ago(p.startedAt)}
              </time>
              <small>{p.device}</small>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
