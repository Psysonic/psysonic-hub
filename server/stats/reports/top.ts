import type { StatsForgottenAlbum, StatsOverview, StatsTopItem } from '../../../shared/stats.ts';
import type { Report } from './scope.ts';

const TOP = 5;
const FORGOTTEN = 5;
const FORGOTTEN_AFTER = '-1 year';
/** Fewer listens than this were a try, not an album that was once liked. */
const FORGOTTEN_MIN_PLAYS = 8;

// The names come from the newest listen of each group (SQLite takes bare columns from the row with the max).
const topOf = (key: string, columns: string): Report<StatsTopItem[]> => ({ inYear, all }) =>
  all<StatsTopItem & { newest: number }>(
    `SELECT ${columns}, count(*) AS plays, max(started_at) AS newest FROM ${inYear}
     WHERE ${key} IS NOT NULL GROUP BY ${key} ORDER BY plays DESC, newest DESC LIMIT ${TOP}`,
  ).map(({ newest: _, ...item }) => item);

const topArtists = topOf('artist_key', 'artist AS name');
const topAlbums = topOf('album_key', 'album AS name, coalesce(album_artist, artist) AS artist');
const topTracks = topOf('track_key', 'title AS name, artist');

export const top: Report<StatsOverview['top']> = (q) => ({ artists: topArtists(q), albums: topAlbums(q), tracks: topTracks(q) });

/** Albums played a lot once and not at all for a year, whatever year the page shows. */
export const forgotten: Report<StatsForgottenAlbum[]> = ({ ever, all }) =>
  all<StatsForgottenAlbum & { plays: number; newest: number }>(
    `SELECT album AS title, coalesce(album_artist, artist) AS artist, day AS lastDay, cover_art AS coverArt,
       count(*) AS plays, max(started_at) AS newest
     FROM ${ever} WHERE album_key IS NOT NULL GROUP BY album_key
     HAVING plays >= ${FORGOTTEN_MIN_PLAYS} AND max(day) <= date(:today, '${FORGOTTEN_AFTER}')
     ORDER BY plays DESC, newest DESC LIMIT ${FORGOTTEN}`,
  ).map(({ title, artist, lastDay, coverArt }) => ({ title, artist, lastDay, coverArt: coverArt ?? undefined }));

export const devices: Report<StatsOverview['devices']> = ({ inYear, all }) =>
  all(`SELECT p.device_id AS id, coalesce(d.name, p.device_id) AS name, count(*) AS plays
       FROM ${inYear} p LEFT JOIN devices d ON d.id = p.device_id GROUP BY p.device_id ORDER BY plays DESC, name`);
