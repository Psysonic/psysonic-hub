import { useCallback } from 'react';

import type { StatsNerdReport } from '../../../shared/stats.ts';
import { statsNerd, statsNerdReport } from '../api/stats.ts';
import { useLoaded } from './useLoaded.ts';

/** The findings over all years. Loaded once when shown: a new listen hardly changes them. */
export const useStatsNerd = (device: string) => useLoaded(useCallback(() => statsNerd(device), [device]));

/** The whole report behind one of them. */
export const useStatsNerdReport = <R extends StatsNerdReport>(name: R, device: string) =>
  useLoaded(useCallback(() => statsNerdReport(name, device), [name, device]));
