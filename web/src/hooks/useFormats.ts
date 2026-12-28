import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

/** A local day (YYYY-MM-DD) as a Date that formats to the same day everywhere. */
export const dayDate = (day: string) => new Date(`${day}T12:00:00`);

const YEAR_DAYS = 365.25;

/** Numbers, days and months the way the page's language writes them. */
export function useFormats() {
  const lng = useTranslation().i18n.language;

  return useMemo(() => {
    const number = new Intl.NumberFormat(lng);
    const day = new Intl.DateTimeFormat(lng, { day: 'numeric', month: 'long', year: 'numeric' });
    const weekday = new Intl.DateTimeFormat(lng, { weekday: 'long', day: 'numeric', month: 'long' });
    const monthShort = new Intl.DateTimeFormat(lng, { month: 'short' });
    const monthLong = new Intl.DateTimeFormat(lng, { month: 'long' });
    const monthYear = new Intl.DateTimeFormat(lng, { month: 'long', year: 'numeric' });
    const ago = new Intl.RelativeTimeFormat(lng);
    const dateTime = new Intl.DateTimeFormat(lng, { dateStyle: 'medium', timeStyle: 'short' });
    const date = new Intl.DateTimeFormat(lng, { dateStyle: 'medium' });
    const percent = new Intl.NumberFormat(lng, { style: 'percent', maximumFractionDigits: 0 });
    const change = new Intl.NumberFormat(lng, {
      style: 'percent',
      maximumFractionDigits: 0,
      signDisplay: 'exceptZero',
    });
    const weekdayName = new Intl.DateTimeFormat(lng, { weekday: 'long' });
    const weekdayShort = new Intl.DateTimeFormat(lng, { weekday: 'short' });
    const month = (n: number) => new Date(2024, n - 1, 15);

    return {
      number: (n: number) => number.format(n),
      /** One decimal below ten hours, so the first listens already show. */
      hours: (sec: number) => {
        const h = sec / 3600;
        return new Intl.NumberFormat(lng, { maximumFractionDigits: h < 10 ? 1 : 0 }).format(h);
      },
      percent: (share: number) => percent.format(share),
      /** With its sign: "+18 %". */
      change: (share: number) => change.format(share),
      /** 0 = Sunday. */
      weekdayName: (n: number) => weekdayName.format(new Date(2023, 0, 1 + n)),
      weekdayShort: (n: number) => weekdayShort.format(new Date(2023, 0, 1 + n)),
      day: (iso: string) => day.format(dayDate(iso)),
      weekday: (iso: string) => weekday.format(dayDate(iso)),
      monthShort: (n: number) => monthShort.format(month(n)),
      monthLong: (n: number) => monthLong.format(month(n)),
      monthYear: (iso: string) => monthYear.format(dayDate(iso)),
      dateTime: (at: number) => dateTime.format(at),
      /** "5 minutes ago"; the date once it is a week old. */
      ago: (at: number) => {
        const minutes = Math.max(1, Math.floor((Date.now() - at) / 60_000));
        if (minutes < 60) return ago.format(-minutes, 'minute');
        if (minutes < 1440) return ago.format(-Math.floor(minutes / 60), 'hour');
        if (minutes < 7 * 1440) return ago.format(-Math.floor(minutes / 1440), 'day');
        return date.format(at);
      },
      yearsAgo: (iso: string) =>
        ago.format(-Math.max(1, Math.floor((Date.now() - dayDate(iso).getTime()) / 86_400_000 / YEAR_DAYS)), 'year'),
    };
  }, [lng]);
}
