import type {
  StatsImports,
  StatsImportSource,
  StatsNerd,
  StatsNerdReport,
  StatsNerdReports,
  StatsOverview,
  StatsRestoreResult,
  StatsStatus,
} from '../../../shared/stats.ts';
import { pageAuthHeaders } from './pageAuth.ts';

export const BACKUP_TYPE = 'application/vnd.sqlite3';

const ask = (route: string, init: RequestInit = {}) =>
  fetch(`/stats/${route}`, { credentials: 'same-origin', headers: pageAuthHeaders(), ...init });

/** The JSON answer, or null when the hub cannot be reached or refuses. */
async function json<T>(route: string, init?: RequestInit): Promise<T | null> {
  try {
    const r = await ask(route, init);
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

export const statsStatus = () => json<StatsStatus>('status');

export function statsOverview(year: number | undefined, device: string) {
  const params = new URLSearchParams();
  if (year) params.set('year', String(year));
  if (device) params.set('device', device);
  return json<StatsOverview>(`overview?${params}`);
}

export const statsNerd = (device: string) =>
  json<StatsNerd>(device ? `nerd?${new URLSearchParams({ device })}` : 'nerd');

export const statsNerdReport = <R extends StatsNerdReport>(name: R, device: string) =>
  json<StatsNerdReports[R]>(`nerd/report?${new URLSearchParams({ name, ...(device && { device }) })}`);

/** A backup made right now, as a file for the browser to save. */
export async function downloadBackup(): Promise<boolean> {
  try {
    const r = await ask('backup');
    if (!r.ok) return false;
    const url = URL.createObjectURL(await r.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = `psysonic-hub-stats-${new Date().toISOString().slice(0, 10)}.db`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
  } catch {
    return false;
  }
}

/** Puts back one of the hub's own backups (its name) or a downloaded one (the file). */
export async function restoreBackup(from: string | File): Promise<StatsRestoreResult | { error: string }> {
  const init =
    typeof from === 'string'
      ? { body: JSON.stringify({ name: from }) }
      : { body: from, headers: { ...pageAuthHeaders(), 'content-type': BACKUP_TYPE } };

  try {
    return (await (await ask('restore', { method: 'POST', ...init })).json()) as StatsRestoreResult | { error: string };
  } catch {
    return { error: 'unreachable' };
  }
}

export const statsImport = () => json<StatsImports>('import');

export type ImportStep = 'start' | 'cancel' | 'apply' | 'remove';
export const importStep = (source: StatsImportSource, step: ImportStep) =>
  json<{ ok: true }>(`import/${source}/${step}`, { method: 'POST', body: '{}' });

export const deleteStats = () =>
  json<{ ok: true }>('delete', { method: 'POST', body: JSON.stringify({ confirm: true }) });
