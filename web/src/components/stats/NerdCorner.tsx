import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import type { StatsNerdReport } from '../../../../shared/stats.ts';
import { useFormats } from '../../hooks/useFormats.ts';
import { useHistoryView } from '../../hooks/useHistoryView.ts';
import { useStatsNerd } from '../../hooks/useStatsNerd.ts';
import { NerdReport } from './nerd/NerdReport.tsx';
import { type NerdGroup, nerdGroups, type NerdTile } from './nerdTiles.ts';

function TileCard({ tile, onOpen }: { tile: NerdTile; onOpen: (report: StatsNerdReport) => void }) {
  const { t } = useTranslation();
  const max = Math.max(...(tile.bars ?? []));

  return (
    <li>
      <button
        type="button"
        className="card stats-nerd-tile"
        data-report={tile.report}
        onClick={() => onOpen(tile.report)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m9 6 6 6-6 6" />
        </svg>
        <span>{t(`stats.nerd.${tile.report}`)}</span>
        <b>{tile.value}</b>
        {tile.note && <small>{tile.note}</small>}
        {tile.bars && (
          <span className="stats-mini" aria-hidden="true">
            {tile.bars.map((v, i) => (
              <i key={i} style={{ height: `${(v / max) * 100}%` }} />
            ))}
          </span>
        )}
      </button>
    </li>
  );
}

function Tiles({ groups, onOpen }: { groups: NerdGroup[]; onOpen: (report: StatsNerdReport) => void }) {
  const { t } = useTranslation();
  return groups.map((g) => (
    <section key={g.title}>
      <h2 className="stats-nerd-title">{t(g.title)}</h2>
      <ul className="stats-nerd">
        {g.tiles.map((tile) => (
          <TileCard key={tile.report} tile={tile} onOpen={onOpen} />
        ))}
      </ul>
    </section>
  ));
}

/** Single findings over all years, each with its whole report behind it. */
export function NerdCorner({ device }: { device: string }) {
  const { t } = useTranslation();
  const f = useFormats();
  const { data, failed } = useStatsNerd(device);
  const { view, open, close } = useHistoryView<StatsNerdReport>('nerdReport');
  const left = useRef<{ report: StatsNerdReport; scrollY: number } | null>(null);
  const groups = data ? nerdGroups(data, t, f) : [];
  // Another device may have no such finding.
  const shown = groups.some((g) => g.tiles.some((tile) => tile.report === view)) ? view : null;

  // A report starts at its top; back at the tiles, the page is where it was left.
  useEffect(() => {
    if (shown) {
      scrollTo(0, 0);
      return;
    }

    if (!left.current) return;
    document.querySelector<HTMLElement>(`[data-report="${left.current.report}"]`)?.focus({ preventScroll: true });
    scrollTo(0, left.current.scrollY);
    left.current = null;
  }, [shown]);

  const openReport = (report: StatsNerdReport) => {
    left.current = { report, scrollY };
    open(report);
  };

  return (
    <>
      {failed && (
        <p className="msg" role="alert">
          {t('login.unreachable')}
        </p>
      )}
      {shown ? (
        <NerdReport key={shown} report={shown} device={device} onBack={close} />
      ) : (
        <Tiles groups={groups} onOpen={openReport} />
      )}
    </>
  );
}
