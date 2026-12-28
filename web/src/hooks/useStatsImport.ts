import { useCallback, useEffect, useState } from 'react';

import type { StatsImports } from '../../../shared/stats.ts';
import { statsImport } from '../api/stats.ts';
import { useHubStore } from '../store/useHubStore.ts';

const REFRESH_MS = 1000;

/** The imports, kept up to date while a check runs and when a player comes or goes: it may bring a source. */
export function useStatsImport() {
  const [jobs, setJobs] = useState<StatsImports | null>(null);
  const players = useHubStore((s) => s.devices.length);
  const [turn, setTurn] = useState(0);
  const checking = !!jobs && Object.values(jobs).some((job) => job.state === 'checking');

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      const now = await statsImport();
      if (cancelled) return;
      if (now) setJobs(now);
      if (checking) timer = setTimeout(() => void load(), REFRESH_MS);
    };

    void load();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [checking, turn, players]);

  return { jobs, reload: useCallback(() => setTurn((n) => n + 1), []) };
}
