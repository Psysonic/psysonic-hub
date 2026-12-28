import { useEffect, useState } from 'react';

import type { StatsOverview } from '../../../shared/stats.ts';
import { statsOverview } from '../api/stats.ts';
import { STATS_REFRESH_MS } from '../constants.ts';
import { useHubStore } from '../store/useHubStore.ts';

/** A finished track is sent right after the next one starts. */
const AFTER_TRACK_MS = 2000;

/** The numbers of one year; the last ones stay while others load. New listens show up while the page is open. */
export function useStatsOverview(year: number | undefined, device: string) {
  const [data, setData] = useState<StatsOverview | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const load = () => {
      if (document.hidden) return;

      void statsOverview(year, device).then((r) => {
        if (cancelled) return;
        setFailed(!r);
        if (r) setData(r);
      });
    };

    load();
    const timer = setInterval(load, STATS_REFRESH_MS);
    document.addEventListener('visibilitychange', load);

    let afterTrack: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = useHubStore.subscribe((s, before) => {
      if (s.state?.trackId === before.state?.trackId) return;
      clearTimeout(afterTrack);
      afterTrack = setTimeout(load, AFTER_TRACK_MS);
    });

    return () => {
      cancelled = true;
      clearInterval(timer);
      clearTimeout(afterTrack);
      unsubscribe();
      document.removeEventListener('visibilitychange', load);
    };
  }, [year, device]);

  return { data, failed };
}
