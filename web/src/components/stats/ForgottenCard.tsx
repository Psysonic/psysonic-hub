import { Disc3 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import type { StatsForgottenAlbum } from '../../../../shared/stats.ts';
import { ART_TILE } from '../../constants.ts';
import { useFormats } from '../../hooks/useFormats.ts';
import { ArtImage } from '../common/ArtImage.tsx';

/** Albums that were played a lot once and not for a long time. */
export function ForgottenCard({ albums }: { albums: StatsForgottenAlbum[] }) {
  const { t } = useTranslation();
  const f = useFormats();

  return (
    <section className="card stats-w12">
      <h2>{t('stats.forgotten')}</h2>
      <ul className="stats-albums">
        {albums.map((a) => (
          <li key={`${a.title}|${a.artist}`}>
            <span className="stats-cover">
              <Disc3 aria-hidden="true" />
              <ArtImage coverArt={a.coverArt} size={ART_TILE} className="cover" />
            </span>
            <b>{a.title}</b>
            <small>{a.artist}</small>
            <small>{t('stats.lastHeard', { when: f.yearsAgo(a.lastDay) })}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}
