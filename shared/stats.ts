// The shared listening statistics as they travel over HTTP (docs/PROTOCOL.md "Listening statistics").

/** One listen, as a device sends it. */
export interface StatsPlay {
  /** Fixed for this listen on this device: sending it again changes nothing. */
  id: string;
  /** Start, in milliseconds since 1970 (UTC). */
  startedAt: number;
  /** Minutes east of UTC at the start, so the hub knows the local day and hour. */
  tzOffsetMin: number;
  listenedSec: number;
  durationSec?: number;
  completion?: string;
  endReason?: string;
  title: string;
  artist: string;
  album?: string;
  albumArtist?: string;
  genre?: string;
  /** Release year, the original one when it is known. */
  year?: number;
  /** Artwork id on the device's music server. */
  coverArt?: string;
}
export interface StatsDevice {
  id: string;
  name: string;
  kind?: string;
}
export interface StatsUpload {
  device: StatsDevice;
  /** The epoch the device last saw. The hub answers 409 `epoch_changed` when it no longer matches. */
  epoch?: string;
  plays: StatsPlay[];
}
export interface StatsUploadResult {
  ok: true;
  epoch: string;
  /** New listens. */
  stored: number;
  /** Listens the hub already had. */
  known: number;
  /** Listens the hub cannot use (no title, impossible time ...); sending them again does not help. */
  rejected: number;
}

export interface StatsBackupInfo {
  name: string;
  /** When it was made (ISO time). */
  madeAt: string;
  bytes: number;
}
export interface StatsRestoreResult {
  ok: true;
  /** Listens the hub has now. */
  plays: number;
  /** Listens of the backup the hub cannot use. */
  rejected: number;
}
export type StatsStatus =
  | { available: false }
  | {
      available: true;
      /** Changes when the stored listens were replaced (a new database, or a restored backup). */
      epoch: string;
      plays: number;
      backups: StatsBackupInfo[];
    };

/** Where a listening history can be taken over from. */
export type StatsImportSource = 'lastfm' | 'navidrome';
/** Why a check of a listening history stopped. */
export type StatsImportProblem =
  /** No connected Psysonic can read it. */
  | 'no_player'
  /** The source wants a new sign-in in Psysonic. */
  | 'sign_in'
  /** The source did not answer. */
  | 'source_down';
/** GET /stats/import: the one-time imports of a listening history. */
export type StatsImports = Record<StatsImportSource, StatsImport>;
export type StatsImport =
  | {
      state: 'idle';
      /** False: no connected Psysonic uses a music server that hands out its history. */
      available: boolean;
      problem?: StatsImportProblem;
    }
  | {
      state: 'checking';
      /** False: it stopped half way and can go on where it was. */
      running: boolean;
      problem?: StatsImportProblem;
      received: number;
      total?: number;
      user?: string;
      device?: string;
    }
  | {
      /** Everything is here and waits for the user's yes. */
      state: 'ready';
      user: string;
      device: string;
      found: number;
      /** Those the hub already has from Psysonic. */
      known: number;
      /** Entries the hub cannot use (no title, impossible time ...). */
      rejected: number;
    }
  | {
      state: 'done';
      taken: number;
      /** Local day of the oldest entry. */
      oldestDay: string;
    };

export interface StatsTotals {
  listenedSec: number;
  plays: number;
  tracks: number;
  days: number;
  longestStreak: number;
}
export interface StatsTopItem {
  name: string;
  artist?: string;
  plays: number;
}
export interface StatsRecords {
  biggestDay?: { day: string; plays: number };
  longestBreak?: { artist: string; days: number };
  /** 1 to 12. */
  oddestMonth?: { month: number };
  biggestJump?: { artist: string; places: number; month: number };
  eddington: number;
}
export interface StatsForgottenAlbum {
  title: string;
  artist: string;
  /** Local day of the last listen. */
  lastDay: string;
  coverArt?: string;
}
export interface StatsRecentPlay {
  /** Start, in milliseconds since 1970 (UTC). */
  startedAt: number;
  title: string;
  artist: string;
  coverArt?: string;
  /** The device's name. */
  device: string;
}
/** GET /stats/overview: everything the overview page shows for one year. */
export interface StatsOverview {
  year: number;
  /** Years with listens, oldest first. */
  years: number[];
  /** Every device that ever sent something, also those without a listen in this year. */
  allDevices: { id: string; name: string }[];
  totals: StatsTotals;
  calendar: { day: string; plays: number }[];
  top: { artists: StatsTopItem[]; albums: StatsTopItem[]; tracks: StatsTopItem[] };
  /** Listens per local hour, 0 to 23. */
  hours: number[];
  records: StatsRecords;
  devices: { id: string; name: string; plays: number }[];
  forgotten: StatsForgottenAlbum[];
  /** The newest listens of all years, newest first. */
  recent: StatsRecentPlay[];
}

/** GET /stats/history/year: one year over all devices, for the player statistics in Psysonic. */
export interface StatsHistoryYear {
  summary: StatsHistoryDayTotals & { uniqueTrackCount: number; listeningDayCount: number };
  heatmap: { date: string; trackPlayCount: number }[];
  /** The first and the last year with listens, null without any. */
  bounds: { minYear: number | null; maxYear: number | null };
}
export interface StatsHistoryDayTotals {
  totalListenedSec: number;
  sessionCount: number;
  trackPlayCount: number;
  fullCount: number;
  partialCount: number;
}
/** GET /stats/history/day: the listens of one local day, newest first. */
export interface StatsHistoryDay {
  totals: StatsHistoryDayTotals;
  tracks: {
    title: string;
    artist: string;
    listenedSec: number;
    /** `full` or `partial`; null for an imported listen. */
    completion: string | null;
    startedAtMs: number;
  }[];
}
export interface StatsRecapItem {
  name: string;
  /** The artist of an album or track. */
  secondary: string | null;
  listenedSec: number;
  playCount: number;
}
/** GET /stats/history/recap: what the yearly recap in Psysonic tells. */
export interface StatsHistoryRecap {
  topArtists: StatsRecapItem[];
  topAlbums: StatsRecapItem[];
  topTracks: StatsRecapItem[];
  topGenres: StatsRecapItem[];
  /** The most listened tracks of the leading artist. */
  topArtistTracks: StatsRecapItem[];
  topArtistSessionCount: number;
  /** Listens per local hour, 0 to 23. */
  hourlyPlayCounts: number[];
  totalListenedSec: number;
  longestSessionSec: number;
  /** Artists heard for the first time in this year. */
  newArtistCount: number;
  busiestDay: { date: string; listenedSec: number; playCount: number } | null;
}

/** GET /stats/nerd: single findings over all years. One without enough listens behind it is left out. */
export interface StatsNerd {
  // time travel
  /** Of the newest month with music. `month`: YYYY-MM. */
  artistOfMonth?: { artist: string; month: string; plays: number };
  /** Listening time of the newest year against the year before, both up to today's date. `change`: 0.18 = 18 % more. */
  yearCompared?: { change: number; previousYear: number };
  /** Leads in listens over all years, at every month's end since `since` (YYYY-MM). */
  race?: { artist: string; since: string };
  /** The longest time between the first and the last listen of an artist. */
  lifeline?: { artist: string; first: string; last: string };
  days?: { days: number; firstYear: number };
  everyYear?: { artists: number };
  // habits
  binge?: { artist: string; plays: number; lastDay: string };
  loop?: { title: string; artist: string; times: number };
  comeback?: { artist: string; days: number };
  /** `weekday`: 0 = Sunday. `hours`: the listens of that weekday per hour. */
  clock?: { weekday: number; hour: number; hours: number[] };
  /** Different artists in 100 listens. `months`: up to the twelve newest that have as many. */
  curiosity?: { month: string; artists: number; months: number[] };
  skipped?: { title: string; artist: string; skipped: number; plays: number };
  // music and numbers
  /** `share`: 0 to 1, of the listens whose release year is known. `decades`: listens per decade, without gaps. */
  decade?: { decade: number; share: number; decades: number[] };
  discoveryAge?: { years: number };
  eddington?: number;
}

/** The whole report behind each finding of the nerd corner. Rankings: the best first, ten at most. */
export interface StatsNerdReports {
  /** Every month with music, the newest first. */
  artistOfMonth: { artist: string; month: string; plays: number }[];
  /** Listening time per month in seconds, of the newest year and the one before. */
  yearCompared: { year: number; now: number[]; before: number[] };
  /** Who led, oldest first, the ten newest. `to` (YYYY-MM): the month the next one took over; missing for the leader. */
  race: { artist: string; since: string; to?: string }[];
  lifeline: { artist: string; first: string; last: string }[];
  /** Days with music in every year since the first. */
  days: { year: number; days: number }[];
  /** All of them, the most played first. */
  everyYear: { artist: string; plays: number }[];
  binge: { artist: string; plays: number; lastDay: string }[];
  loop: { title: string; artist: string; times: number }[];
  /** `back`: the day the artist was heard again. */
  comeback: { artist: string; days: number; back: string }[];
  /** Listens per weekday (0 = Sunday) and hour. */
  clock: number[][];
  /** Oldest first, up to the twelve newest months. */
  curiosity: { month: string; artists: number }[];
  skipped: { title: string; artist: string; skipped: number; plays: number }[];
  /** Without gaps. */
  decade: { decade: number; plays: number }[];
  /** Albums by their age in years when first heard. `to` is missing for the oldest group. */
  discoveryAge: { from: number; to?: number; albums: number }[];
  /** `days`: how many days reach `next` listens already; `next` of them are needed. */
  numbers: { next: number; days: number };
}
export type StatsNerdReport = keyof StatsNerdReports;
