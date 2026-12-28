import type { StatsRecentPlay } from '../../../shared/stats.ts';
import type { Report } from './scope.ts';

const RECENT = 10;

/** The newest listens, whatever year the page shows. */
export const recent: Report<StatsRecentPlay[]> = ({ ever, all }) =>
  all<Omit<StatsRecentPlay, 'coverArt'> & { coverArt: string | null }>(
    `SELECT p.started_at AS startedAt, p.title, p.artist, p.cover_art AS coverArt, coalesce(d.name, p.device_id) AS device
     FROM ${ever} p LEFT JOIN devices d ON d.id = p.device_id ORDER BY p.started_at DESC, p.n DESC LIMIT ${RECENT}`,
  ).map(({ coverArt, ...play }) => ({ ...play, coverArt: coverArt ?? undefined }));
