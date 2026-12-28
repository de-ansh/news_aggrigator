// Reading stats counted in the reader's own time zone, from the raw dates /api/reading-stats returns.

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Counts per week (weeks start on Monday) for the last `weeks` weeks, oldest first; the last is this week. */
export function weekCounts(dates: string[], now: Date, weeks: number): { start: Date; count: number }[] {
  const today = dayStart(now);
  const thisWeek = addDays(today, -((today.getDay() + 6) % 7));
  const out = Array.from({ length: weeks }, (_, i) => ({ start: addDays(thisWeek, -7 * (weeks - 1 - i)), count: 0 }));
  for (const iso of dates) {
    const t = new Date(iso);
    for (let i = weeks - 1; i >= 0; i--) {
      if (t >= out[i].start) {
        if (t < addDays(out[i].start, 7)) out[i].count++;
        break;
      }
    }
  }
  return out;
}

/** Days in a row with any reading, ending today; a streak that ended yesterday still counts until today ends. */
export function readingStreak(dates: string[], now: Date): number {
  const days = new Set(dates.map((iso) => dayStart(new Date(iso)).getTime()));
  let day = dayStart(now);
  if (!days.has(day.getTime())) day = addDays(day, -1);
  let streak = 0;
  while (days.has(day.getTime())) {
    streak++;
    day = addDays(day, -1);
  }
  return streak;
}
