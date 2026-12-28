// The overview page's reports, put together. Each report stands alone in this folder.
import type { StatsOverview } from '../../../shared/stats.ts';
import type { StatsDb } from '../database.ts';
import { IMPORT_SOURCES } from '../plays.ts';
import { recent } from './recent.ts';
import { records } from './records.ts';
import { createQuery } from './scope.ts';
import { devices, forgotten, top } from './top.ts';
import { calendar, hours, totals } from './totals.ts';

/** Years with listens, on one device or on all. */
const yearsOf = (db: StatsDb, device?: string) =>
  db.prepare("SELECT DISTINCT CAST(substr(day, 1, 4) AS INTEGER) AS year FROM plays WHERE ? IN ('', device_id) AND source NOT LIKE '%-pending' ORDER BY year")
    .all(device ?? '').map((r) => Number(r.year));

/** Last.fm and Navidrome are listed like devices once their history was taken over. */
const DEVICES = `SELECT id, name FROM devices
  WHERE id NOT IN (${IMPORT_SOURCES.map((s) => `'${s}'`).join(', ')}) OR EXISTS (SELECT 1 FROM plays WHERE source = devices.id) ORDER BY name`;

/** The overview of one year; without a year (or for one without listens) the newest one. */
export function overview(db: StatsDb, wanted: { year?: number; device?: string }, now = new Date()): StatsOverview {
  const allDevices = db.prepare(DEVICES).all() as unknown as StatsOverview['allDevices'];
  const device = allDevices.some((d) => d.id === wanted.device) ? wanted.device : undefined;
  const years = yearsOf(db, device);
  const year = wanted.year && years.includes(wanted.year) ? wanted.year : (years.at(-1) ?? now.getFullYear());
  const q = createQuery(db, { year, device, today: now.toISOString().slice(0, 10) });
  return {
    year, years, allDevices,
    totals: totals(q),
    calendar: calendar(q),
    top: top(q),
    hours: hours(q),
    records: records(q),
    devices: devices(q),
    forgotten: forgotten(q),
    recent: recent(q),
  };
}
