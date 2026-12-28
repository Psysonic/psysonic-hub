import { useCallback, useEffect, useState } from 'react';

import type { StatsStatus } from '../../../shared/stats.ts';
import { statsStatus } from '../api/stats.ts';

/** What the hub has stored, for the Settings page and the empty statistics page; `reload` after a change. */
export function useStatsStatus() {
  const [status, setStatus] = useState<StatsStatus | null>(null);
  const reload = useCallback(async () => setStatus(await statsStatus()), []);

  useEffect(() => {
    let cancelled = false;

    void statsStatus().then((s) => {
      if (!cancelled) setStatus(s);
    });

    return () => void (cancelled = true);
  }, []);

  return { status, reload };
}
