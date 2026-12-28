export interface CalendarDay {
  /** YYYY-MM-DD */
  day: string;
  plays: number;
  future: boolean;
}

/** Every day of a year with its listens, and how many cells stand empty before 1 January (weeks start on Monday). */
export function yearDays(year: number, counted: { day: string; plays: number }[], today: string) {
  const plays = new Map(counted.map((d) => [d.day, d.plays]));
  const days: CalendarDay[] = [];

  for (let t = Date.UTC(year, 0, 1); new Date(t).getUTCFullYear() === year; t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    days.push({ day, plays: plays.get(day) ?? 0, future: day > today && !plays.has(day) });
  }

  return { days, blanks: (new Date(Date.UTC(year, 0, 1)).getUTCDay() + 6) % 7 };
}

/** The days reach full colour a little below the biggest one, so a single record day does not pale all others. */
export const dayStrength = (plays: number, max: number) =>
  plays && max ? Math.round(22 + 78 * Math.min(1, (plays / max) * 1.3)) : 0;
